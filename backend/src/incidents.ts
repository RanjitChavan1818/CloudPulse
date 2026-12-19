import { Schema, model, type ClientSession } from 'mongoose'
import { failures, type Outcome } from './probe.ts'

export const incidentStates = ['OPEN', 'RESOLVED'] as const
const resolutions = ['RECOVERED', 'URL_CHANGED', 'DELETED'] as const
const schema = new Schema({
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  serviceId: { type: Schema.Types.ObjectId, ref: 'Service', required: true },
  status: { type: String, enum: incidentStates, required: true },
  active: { type: Boolean, required: true },
  openedAt: { type: Date, required: true },
  resolvedAt: { type: Date, default: null },
  resolution: { type: String, enum: resolutions, default: null },
  estimatedDurationMs: { type: Number, min: 0, default: null },
  firstFailureCode: { type: String, enum: failures, required: true },
  httpStatus: { type: Number, default: null },
}, { timestamps: true, autoCreate: false, autoIndex: false, bufferCommands: false })

schema.index({ serviceId: 1 }, { unique: true, partialFilterExpression: { active: true } })
schema.index({ ownerId: 1, active: 1, openedAt: -1, _id: -1 })
schema.index({ ownerId: 1, serviceId: 1, openedAt: -1, _id: -1 })
schema.index({ ownerId: 1, openedAt: -1, _id: -1 })
schema.index({ ownerId: 1, serviceId: 1, resolvedAt: 1 })
export const Incident = model('Incident', schema)

type Parent = { ownerId: string, serviceId: string }
export function elapsedMs(start: Date, end: Date) {
  return Math.max(0, +end - +start)
}

export async function closeIncident(parent: Parent, reason: typeof resolutions[number], at: Date, session: ClientSession) {
  const filter = { ...parent, active: true }
  const open = await Incident.findOne(filter).select('openedAt').session(session).lean()
  if (!open) return
  await Incident.updateOne({ ...filter, _id: open._id }, { $set: {
    resolvedAt: at, active: false, status: 'RESOLVED', resolution: reason,
    estimatedDurationMs: elapsedMs(open.openedAt, at),
  } }, { session })
}

export async function recordOutcome(parent: Parent, result: Outcome, at: Date, session: ClientSession) {
  if (result.failureCode === 'UNSAFE_TARGET') return
  if (result.status === 'ONLINE' || result.status === 'DEGRADED')
    return closeIncident(parent, 'RECOVERED', at, session)
  if (result.status !== 'OFFLINE' || !result.failureCode) return
  // Avoid changing the opening evidence or timestamps on repeated failures.
  await Incident.updateOne({ ...parent, active: true }, {
    $setOnInsert: { ...parent, status: 'OPEN', active: true, openedAt: at,
      firstFailureCode: result.failureCode, httpStatus: result.httpStatus, createdAt: at, updatedAt: at },
  }, { session, upsert: true, timestamps: false, runValidators: true })
}
