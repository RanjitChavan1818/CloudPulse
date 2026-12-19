import express, { type RequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import { loginInput, registerInput, type Auth } from './auth.ts'

const unauthorized = { error: 'UNAUTHORIZED' }
const invalid = { error: 'INVALID_INPUT' }
const limits = {
  windowMs: 15 * 60_000, standardHeaders: true, legacyHeaders: false,
  message: { error: 'RATE_LIMITED' },
}

export function authenticate(auth: Auth): RequestHandler {
  return (req, res, next) => {
    const token = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') ?? '')?.[1]
    const id = token && auth.verify(token)
    if (!id) return res.status(401).json(unauthorized)
    res.locals.userId = id
    next()
  }
}

export function authRouter(auth: Auth, ready: () => boolean, monitorIntervalMs?: number) {
  const router = express.Router()
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (!ready()) return res.status(503).json({ error: 'UNAVAILABLE' })
    next()
  })
  const ip = rateLimit({ ...limits, limit: 20 })
  const json = express.json({ limit: '4kb' })
  const account = rateLimit({
    ...limits, limit: 5, skipSuccessfulRequests: true,
    keyGenerator: (_req, res) => res.locals.input.email,
  })
  router.post('/register', ip, json, async (req, res) => {
    const input = registerInput.safeParse(req.body)
    if (!input.success) return res.status(400).json(invalid)
    try {
      res.status(201).json({ user: await auth.register(input.data) })
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 11000)
        return res.status(409).json({ error: 'EMAIL_IN_USE' })
      throw error
    }
  })
  router.post('/login', ip, json, (req, res, next) => {
    const input = loginInput.safeParse(req.body)
    if (!input.success) return res.status(400).json(invalid)
    res.locals.input = input.data
    next()
  }, account, async (_req, res) => {
    const session = await auth.login(res.locals.input)
    if (!session) return res.status(401).json(unauthorized)
    res.json(session)
  })
  router.get('/me', authenticate(auth), async (_req, res) => {
    const user = await auth.profile(res.locals.userId)
    if (!user) return res.status(401).json(unauthorized)
    res.json({ user, monitorIntervalMs })
  })
  return router
}
