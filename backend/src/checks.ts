import { recordOutcome } from './incidents.ts'
import mongoose, { Schema, model } from 'mongoose'
import { z } from 'zod'
import { Service } from './services.ts'
import { cursor } from './serviceRules.ts'
import { failures, type Outcome } from './probe.ts'

export const retentionDays = 30
const dayMs = 86400000
const triggers = ['INITIAL', 'SCHEDULED', 'MANUAL'] as const
const schema = new Schema({
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  serviceId: { type: Schema.Types.ObjectId, ref: 'Service', required: true },
  runId: { type: String, required: true },
  checkedAt: { type: Date, required: true },
  status: { type: String, enum: ['ONLINE', 'OFFLINE', 'DEGRADED'], required: true },
  trigger: { type: String, enum: triggers, required: true },
  httpStatus: { type: Number, default: null },
  latencyMs: { type: Number, min: 0, default: null },
  failureCode: { type: String, enum: failures, default: null },
}, { timestamps: { updatedAt: false }, autoIndex: false, autoCreate: false, bufferCommands: false })
schema.index({ serviceId: 1, runId: 1 }, { unique: true })
schema.index({ ownerId: 1, serviceId: 1, checkedAt: -1, _id: -1 })
schema.index({ checkedAt: 1 }, { expireAfterSeconds: retentionDays * 86400 })
export const HealthCheck = model('HealthCheck', schema)

const instant = z.iso.datetime({ offset: true }).transform(value => new Date(value))
export const historyInput = z.strictObject({
  from: instant.optional(), to: instant.optional(), cursor: cursor.optional(),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).transform(Number).pipe(z.number().max(100)).default(20),
})
export async function history(ownerId: string, serviceId: string, input: z.infer<typeof historyInput>) {
  const now = Date.now()
  const { to = new Date(now), from = new Date(+to - dayMs), cursor, limit } = input
  if (from >= to || +from < now - retentionDays * dayMs || +to > now) return 'INVALID_INPUT'
  if (!await Service.exists({ _id: serviceId, ownerId })) return null
  const after = cursor && new Date(cursor[0])
  const rows = await HealthCheck.find({
    ownerId, serviceId, checkedAt: { $gte: from, $lt: to },
    ...(cursor && { $or: [{ checkedAt: { $lt: after } }, { checkedAt: after, _id: { $lt: cursor[1] } }] }),
  }).sort({ checkedAt: -1, _id: -1 }).limit(limit + 1).lean()
  const last = rows[limit - 1]
  return {
    items: rows.slice(0, limit).map(({ _id, runId, trigger, checkedAt, status, latencyMs, httpStatus, failureCode }) =>
      ({ id: String(_id), serviceId, runId, trigger, checkedAt, status, latencyMs, httpStatus, failureCode })),
    nextCursor: rows.length > limit
      ? Buffer.from(last.checkedAt.toISOString() + '|' + last._id).toString('base64url') : null,
  }
}

export type Target = { ownerId: string, serviceId: string }
export type Job = Target & { startedAt: Date, revision: number, runId: string, url: string, trigger: typeof triggers[number] }
const available = (now: Date) => ({ $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }] })
const due = (now: Date) => ({ $or: [{ nextCheckAt: null }, { nextCheckAt: { $lte: now } }] })

export const checkStore = {
  async due(excluded: string[], limit: number): Promise<Target[]> {
    const now = new Date()
    const rows = await Service.find({ monitoringEnabled: true, ownerId: { $nin: excluded },
      $and: [available(now), due(now)] }).sort({ nextCheckAt: 1 }).limit(limit).select('ownerId').lean()
    return rows.map(row => ({ ownerId: String(row.ownerId), serviceId: String(row._id) }))
  },
  async claim(target: Target, runId: string, manual: boolean): Promise<Job | null> {
    const now = new Date()
    const row = await Service.findOneAndUpdate({
      ownerId: target.ownerId, _id: target.serviceId, monitoringEnabled: true,
      $and: manual ? [available(now)] : [available(now), due(now)],
    }, { $set: { leaseId: runId, leaseUntil: new Date(+now + 60000) } },
    { returnDocument: 'after', timestamps: false }).lean()
    if (!row) return null
    return { ...target, startedAt: now, revision: row.revision, runId, url: row.url,
      trigger: manual ? 'MANUAL' : row.lastCheckedAt ? 'SCHEDULED' : 'INITIAL' }
  },
  async complete(job: Job, result: Outcome, intervalMs: number) {
    const { serviceId, ownerId, runId, revision, trigger } = job
    const checkedAt = new Date()
    return mongoose.connection.transaction(async session => {
      const update = await Service.updateOne({
        _id: serviceId, ownerId, revision, monitoringEnabled: true, leaseId: runId, leaseUntil: { $gt: new Date() },
      }, {
        $set: { status: result.status, lastFailureCode: result.failureCode, latencyMs: result.latencyMs, lastCheckedAt: checkedAt,
           ...(trigger === 'MANUAL' ? {} : { nextCheckAt: new Date(Math.max(+checkedAt, +job.startedAt + intervalMs)) }) },
        $unset: { leaseId: 1, leaseUntil: 1 },
      }, { session })
      if (!update.modifiedCount) return false
      await new HealthCheck({ serviceId, ownerId, runId, trigger, checkedAt, ...result }).save({ session })
      await recordOutcome({ ownerId, serviceId }, result, checkedAt, session)
      return true
    })
  },
  async release({ ownerId, serviceId, runId }: Job) {
    await Service.updateOne({ _id: serviceId, ownerId, leaseId: runId },
      { $unset: { leaseId: 1, leaseUntil: 1 } }, { timestamps: false })
  },
}
