import { rateLimit } from 'express-rate-limit'
import { history, historyInput, HealthCheck } from './checks.ts'
import type { Monitor } from './monitor.ts'
import express from 'express'
import type { ZodError } from 'zod'
import type { Auth } from './auth.ts'
import { authenticate } from './authRouter.ts'
import { createInput, identifier, listInput, patchInput } from './serviceRules.ts'
import { services } from './services.ts'

const missing = { error: 'NOT_FOUND' }
const invalid = { error: 'INVALID_INPUT' }
function reject(res: express.Response, error: ZodError) {
  if (error.issues.some(issue => issue.message === 'UNSAFE_TARGET'))
    return res.status(422).json({ error: 'UNSAFE_TARGET' })
  return res.status(400).json(invalid)
}

export function serviceRouter(auth: Auth, ready: () => boolean, engine?: Monitor) {
  const router = express.Router()
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  }, authenticate(auth), (req, res, next) => {
    if (!ready()) return res.status(503).json({ error: 'UNAVAILABLE' })
    if (!(req.method === 'GET' && (req.path === '/' || req.path.endsWith('/checks'))) && Object.keys(req.query).length)
      return res.status(400).json(invalid)
    next()
  })
  router.param('id', (_req, res, next, id) => {
    if (!identifier.safeParse(id).success) return res.status(400).json(invalid)
    next()
  })
  const json = express.json({ limit: '16kb' })
  router.post('/', json, async (req, res) => {
    const input = createInput.safeParse(req.body)
    if (!input.success) return reject(res, input.error)
    const row = await services.create(res.locals.userId, input.data)
    if (!row) return res.status(409).json({ error: 'SERVICE_LIMIT' })
    void engine?.tick()
    res.status(201).json(row)
  })
  router.get('/', async (req, res) => {
    const input = listInput.safeParse(req.query)
    if (!input.success) return reject(res, input.error)
    res.json(await services.list(res.locals.userId, input.data))
  })
  router.get('/:id', async (req, res) => {
    const row = await services.get(res.locals.userId, req.params.id)
    if (!row) return res.status(404).json(missing)
    res.json(row)
  })
  router.patch('/:id', json, async (req, res) => {
    const input = patchInput.safeParse(req.body)
    if (!input.success) return reject(res, input.error)
    const row = await services.patch(res.locals.userId, req.params.id, input.data)
    if (!row) return res.status(404).json(missing)
    if (row.monitoringEnabled && row.status === 'PENDING') void engine?.tick()
    res.json(row)
  })
  router.delete('/:id', async (req, res) => {
    if (!await services.remove(res.locals.userId, req.params.id)) return res.status(404).json(missing)
    if (engine) void HealthCheck.deleteMany({ ownerId: res.locals.userId, serviceId: req.params.id })
      .catch(() => console.error('Sample cleanup deferred to TTL'))
    res.status(204).end()
  })
  const limits = { windowMs: 60000, standardHeaders: true, legacyHeaders: false,
    message: { error: 'RATE_LIMITED' } }
  const ownerLimit = rateLimit({ ...limits, limit: 10, keyGenerator: (_req, res) => res.locals.userId })
  const serviceLimit = rateLimit({ ...limits, limit: 2, keyGenerator: (req, res) =>
    res.locals.userId + ':' + String(req.params.id).toLowerCase() })
  router.post('/:id/checks', ownerLimit, serviceLimit, json, async (req, res) => {
    if (req.body !== undefined || req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0)
      return res.status(400).json(invalid)
    const ownerId = res.locals.userId
    const row = await services.get(ownerId, String(req.params.id))
    if (!row) return res.status(404).json(missing)
    if (!row.monitoringEnabled) return res.status(409).json({ error: 'PAUSED' })
    const result = engine ? await engine.manual({ ownerId, serviceId: row.id }) : 'UNAVAILABLE'
    if (typeof result === 'string') return res.status(result === 'UNAVAILABLE' ? 503 : 409).json({ error: result })
    res.status(202).json(result)
  })
  router.get('/:id/checks', async (req, res) => {
    const input = historyInput.safeParse(req.query)
    if (!input.success) return reject(res, input.error)
    const result = await history(res.locals.userId, req.params.id, input.data)
    if (!result) return res.status(404).json(missing)
    if (result === 'INVALID_INPUT') return res.status(400).json(invalid)
    res.json(result)
  })
  return router
}
