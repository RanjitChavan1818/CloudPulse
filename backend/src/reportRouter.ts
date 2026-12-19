import express, { type RequestHandler } from 'express'
import { z } from 'zod'
import { authenticate } from './authRouter.ts'
import type { Auth } from './auth.ts'
import { analytics, analyticsInput, instant, windowFor } from './analytics.ts'
import { Incident, incidentStates, elapsedMs } from './incidents.ts'
import { Service } from './services.ts'
import { cap, cursor, identifier } from './serviceRules.ts'

const invalid = { error: 'INVALID_INPUT' }
const missing = { error: 'NOT_FOUND' }
const filters = z.strictObject({
  search: z.string().trim().max(100).optional(), serviceId: identifier.optional(), active: z.enum(['true', 'false']).optional(),
  status: z.enum(incidentStates).optional(), from: instant.optional(), to: instant.optional(),
  cursor: cursor.optional(),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).transform(Number).pipe(z.number().max(100)).default(20),
}).refine(q => !(q.active && q.status) && !(q.from && q.to && q.from >= q.to))

export function reportRouter(auth: Auth, ready: () => boolean) {
  const router = express.Router()
  const guard: RequestHandler[] = [(_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  }, authenticate(auth), (_req, res, next) => {
    if (!ready()) return res.status(503).json({ error: 'UNAVAILABLE' })
    next()
  }, (req, res, next) => {
    if (req.params.id !== undefined && !identifier.safeParse(req.params.id).success)
      return res.status(400).json(invalid)
    next()
  }]
  router.get(['/dashboard', '/services/:id/analytics'], ...guard, async (req, res) => {
    const input = analyticsInput.safeParse(req.query)
    const window = input.success && windowFor(input.data)
    if (!window) return res.status(400).json(invalid)
    const data = await analytics(res.locals.userId, req.params.id && String(req.params.id), window)
    if (!data) return res.status(404).json(missing)
    res.json(data)
  })
  router.get(['/incidents', '/incidents/:id'], ...guard, async (req, res) => {
    const id = req.params.id && String(req.params.id)
    const input = filters.safeParse(req.query)
    if (!input.success || (id && Object.keys(req.query).length)) return res.status(400).json(invalid)
    const { serviceId, active, status, cursor, from, to, limit } = input.data
    const ownerId = res.locals.userId
    const owned = await Service.find({ ownerId, ...(serviceId && { _id: serviceId }) })
      .select('name').limit(cap).lean()
    if (serviceId && !owned.length) return res.status(404).json(missing)
    const search = input.data.search?.toLowerCase()
    const parents = search ? owned.filter(row => row.name.toLowerCase().includes(search)) : owned
    const names = new Map(parents.map(row => [String(row._id), row.name]))
    const after = cursor && new Date(cursor[0])
    const rows = await Incident.find({
      ownerId, serviceId: { $in: parents.map(row => row._id) }, ...(id && { _id: id }),
      ...(active || status ? { active: active === 'true' || status === 'OPEN' } : {}),
      ...((from || to) && { openedAt: { ...(from && { $gte: from }), ...(to && { $lt: to }) } }),
      ...(cursor && { $or: [{ openedAt: { $lt: after } }, { openedAt: after, _id: { $lt: cursor[1] } }] }),
    }).sort({ openedAt: -1, _id: -1 }).limit(id ? 1 : limit + 1).maxTimeMS(5000).lean()
    const now = new Date()
    const items = rows.slice(0, limit).map(row => ({
      id: String(row._id), serviceId: String(row.serviceId), serviceName: names.get(String(row.serviceId)),
      active: row.active, status: row.status, openedAt: row.openedAt, resolvedAt: row.resolvedAt,
      resolution: row.resolution, firstFailureCode: row.firstFailureCode, httpStatus: row.httpStatus,
      estimatedDurationMs: row.estimatedDurationMs ?? elapsedMs(row.openedAt, now),
      createdAt: row.createdAt, updatedAt: row.updatedAt,
    }))
    if (id) return items.length ? res.json(items[0]) : res.status(404).json(missing)
    const last = rows[limit - 1]
    res.json({ items, nextCursor: rows.length > limit
      ? Buffer.from(last.openedAt.toISOString() + '|' + last._id).toString('base64url') : null })
  })
  return router
}
