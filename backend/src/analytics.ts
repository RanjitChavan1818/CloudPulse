import { Types } from 'mongoose'
import { z } from 'zod'
import { HealthCheck, retentionDays } from './checks.ts'
import { Incident } from './incidents.ts'
import { Service } from './services.ts'
import { cap, statuses } from './serviceRules.ts'

const day = 86400000
export const instant = z.iso.datetime({ offset: true }).transform(value => new Date(value))
export const analyticsInput = z.strictObject({
  range: z.enum(['24h', '7d', '30d']).optional(),
  from: instant.optional(), to: instant.optional(), bucket: z.enum(['hour', 'day']).optional(),
})

export function windowFor(input: z.infer<typeof analyticsInput>, now = Date.now()) {
  if (input.range && (input.from || input.to)) return null
  const days = input.range === '30d' ? 30 : input.range === '7d' ? 7 : 1
  const to = input.to ?? new Date(now)
  const from = input.from ?? new Date(+to - days * day)
  if (!(+from < +to && +to <= now && +from >= now - retentionDays * day)) return null
  const bucket = input.bucket ?? (+to - +from <= day ? 'hour' : 'day')
  return { from, to, bucket }
}
type Window = NonNullable<ReturnType<typeof windowFor>>
export type Totals = { completed: number, successful: number, blocked: number, latencySum: number, measured: number }
function empty(): Totals {
  return { completed: 0, successful: 0, blocked: 0, latencySum: 0, measured: 0 }
}
export function metrics({ completed, successful, blocked, latencySum, measured }: Totals) {
  return { completed, successful, failed: completed - successful, blocked,
    uptimePct: completed ? 100 * successful / completed : null,
    averageResponseMs: measured ? latencySum / measured : null }
}

type Group = Totals & { _id: Date }
export function trends({ from, to, bucket }: Window, groups: Group[]) {
  const step = bucket === 'hour' ? day / 24 : day
  const byTime = new Map(groups.map(group => [+group._id, group]))
  const total = empty()
  const buckets = []
  for (let start = Math.floor(+from / step) * step; start < +to; start += step) {
    const row = byTime.get(start) ?? empty()
    for (const key of Object.keys(total) as (keyof Totals)[]) total[key] += row[key]
    buckets.push({ start: new Date(start), ...metrics(row) })
  }
  return { ...metrics(total), buckets }
}

type IncidentTotals = { activeIncidentCount: number, resolvedIncidentCount: number,
  recoveredCount: number, estimatedDowntimeMs: number }
export async function analytics(owner: string, id: string | undefined, window: Window) {
  const ownerId = new Types.ObjectId(owner)
  const parents = await Service.find({ ownerId, ...(id && { _id: id }) })
    .select('status lastFailureCode').limit(cap).lean()
  if (id && !parents.length) return null
  const countsByStatus = Object.fromEntries(statuses.map(status =>
    [status, parents.filter(row => row.status === status).length]))
  const scope = { ownerId, serviceId: { $in: parents.map(row => row._id) } }
  const { from, to, bucket } = window
  const valid = { $ne: [{ $ifNull: ['$failureCode', null] }, 'UNSAFE_TARGET'] }
  const success = { $and: [valid, { $in: ['$status', ['ONLINE', 'DEGRADED']] }] }
  const timed = { $and: [success, { $isNumber: '$latencyMs' }] }
  const count = (condition: object | string) => ({ $sum: { $cond: [condition, 1, 0] } })
  const resolved = { $and: [{ $eq: ['$active', false] }, { $gte: ['$resolvedAt', from] }, { $lt: ['$resolvedAt', to] }] }
  const [samples, incidents] = await Promise.all([
    HealthCheck.aggregate<Group>([
      { $match: { ...scope, checkedAt: { $gte: from, $lt: to }, status: { $in: ['ONLINE', 'DEGRADED', 'OFFLINE'] } } },
      { $group: {
        _id: { $dateTrunc: { date: '$checkedAt', unit: bucket, timezone: 'UTC' } },
        completed: count(valid), successful: count(success), blocked: count({ $not: [valid] }),
        measured: count(timed), latencySum: { $sum: { $cond: [timed, '$latencyMs', 0] } },
      } },
    ]).option({ maxTimeMS: 8000 }),
    Incident.aggregate<IncidentTotals>([
      { $match: { ...scope, $or: [{ active: true }, { resolvedAt: { $gte: from }, openedAt: { $lt: to } }] } },
      { $group: {
        _id: null, activeIncidentCount: count('$active'), resolvedIncidentCount: count(resolved),
        recoveredCount: count({ $and: [resolved, { $eq: ['$resolution', 'RECOVERED'] }] }),
        estimatedDowntimeMs: { $sum: { $max: [0, { $subtract: [
          { $min: [to, { $ifNull: ['$resolvedAt', to] }] }, { $max: [from, '$openedAt'] },
        ] }] } },
      } },
    ]).option({ maxTimeMS: 8000 }),
  ])
  const summary = trends(window, samples)
  const { activeIncidentCount = 0, resolvedIncidentCount = 0, recoveredCount = 0, estimatedDowntimeMs = 0 } = incidents[0] ?? {}
  return {
    ...window, ...summary, countsByStatus, totalServices: parents.length,
    blockedServiceCount: parents.filter(row => row.status === 'OFFLINE' && row.lastFailureCode === 'UNSAFE_TARGET').length,
    activeIncidentCount, resolvedIncidentCount, recoveredCount,
    estimatedDowntimeMs: estimatedDowntimeMs || (summary.completed ? 0 : null),
  }
}
