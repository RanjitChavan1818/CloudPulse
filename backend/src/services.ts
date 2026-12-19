import { closeIncident } from './incidents.ts'
import mongoose, { Schema, model, type InferSchemaType, type Types } from 'mongoose'
import { User } from './users.ts'
import { cap, changes, kinds, statuses, type Create, type Patch, type List } from './serviceRules.ts'

const schema = new Schema({
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true, maxlength: 100 },
  kind: { type: String, enum: kinds, required: true },
  url: { type: String, required: true, maxlength: 2048 },
  description: { type: String, maxlength: 500, default: '' },
  status: { type: String, required: true, enum: statuses, default: 'PENDING' },
  monitoringEnabled: { type: Boolean, required: true, default: true },
  nextCheckAt: { type: Date, default: Date.now },
  leaseId: String,
  leaseUntil: Date,
  revision: { type: Number, required: true, default: 0, min: 0 },
  lastFailureCode: { type: String, default: null },
  lastCheckedAt: { type: Date, default: null },
  latencyMs: { type: Number, default: null, min: 0 },
}, { timestamps: true, autoIndex: false, autoCreate: false, bufferCommands: false })
schema.index({ ownerId: 1, createdAt: -1, _id: -1 })
schema.index({ nextCheckAt: 1 }, { partialFilterExpression: { monitoringEnabled: true } })
schema.index({ leaseUntil: 1 }, { sparse: true })
export const Service = model('Service', schema)

function present(row: InferSchemaType<typeof schema> & { _id: Types.ObjectId }) {
  const { name, kind, url, description, status, monitoringEnabled, lastCheckedAt, latencyMs, createdAt, updatedAt } = row
  return { id: String(row._id), blocked: row.lastFailureCode === 'UNSAFE_TARGET' && monitoringEnabled, name, kind, url, description, status, monitoringEnabled,
    lastCheckedAt, latencyMs, createdAt, updatedAt }
}

export const services = {
  async create(ownerId: string, input: Create) {
    return mongoose.connection.transaction(async session => {
      const result = await User.updateOne({ _id: ownerId, serviceCount: { $lt: cap } },
        { $inc: { serviceCount: 1 } }, { session })
      if (!result.modifiedCount) return null
      const row = new Service({ ...input, ownerId })
      await row.save({ session })
      return present(row)
    })
  },
  async list(ownerId: string, { limit, status, cursor }: List) {
    const after = cursor && new Date(cursor[0])
    const rows = await Service.find({
      ownerId, ...(status && { status }),
      ...(cursor && { $or: [{ createdAt: { $lt: after } }, { createdAt: after, _id: { $lt: cursor[1] } }] }),
    }).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean()
    const last = rows[limit - 1]
    return {
      items: rows.slice(0, limit).map(present),
      nextCursor: rows.length > limit
        ? Buffer.from(last.createdAt.toISOString() + '|' + last._id).toString('base64url') : null,
    }
  },
  async get(ownerId: string, _id: string) {
    const row = await Service.findOne({ ownerId, _id }).lean()
    return row && present(row)
  },
  async patch(ownerId: string, _id: string, input: Patch) {
    return mongoose.connection.transaction(async session => {
      const current = await Service.findOne({ ownerId, _id }).session(session).lean()
      if (!current) return null
      const changedUrl = input.url !== undefined && input.url !== current.url
      if (changedUrl) await closeIncident({ ownerId, serviceId: _id }, 'URL_CHANGED', new Date(), session)
      const row = await Service.findOneAndUpdate({ ownerId, _id }, {
        $set: { ...changes(current, input), ...(changedUrl ||
          input.paused === false && !current.monitoringEnabled ? { nextCheckAt: new Date(), lastFailureCode: null } : {}) }, $inc: { revision: 1 },
      }, { session, returnDocument: 'after', runValidators: true }).lean()
      return row && present(row)
    })
  },
  async remove(ownerId: string, _id: string) {
    return mongoose.connection.transaction(async session => {
      const result = await Service.deleteOne({ ownerId, _id }, { session })
      if (!result.deletedCount) return false
      await closeIncident({ ownerId, serviceId: _id }, 'DELETED', new Date(), session)
      const counter = await User.updateOne({ _id: ownerId, serviceCount: { $gt: 0 } },
        { $inc: { serviceCount: -1 } }, { session })
      if (!counter.modifiedCount) throw Error('Service count inconsistent')
      return true
    })
  },
}
