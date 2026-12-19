import { reportRouter } from './reportRouter.ts'
import type { Monitor } from './monitor.ts'
import { serviceRouter } from './serviceRouter.ts'
import { authRouter } from './authRouter.ts'
import type { Auth } from './auth.ts'
import express, { type ErrorRequestHandler } from 'express'
import helmet from 'helmet'
import cors from 'cors'
import { rateLimit } from 'express-rate-limit'

const handleError: ErrorRequestHandler = (_error, _req, res, next) => {
  if (res.headersSent) return next(_error)
  if ([400, 413, 415].includes(_error?.status)) return res.status(400).json({ error: 'INVALID_INPUT' })
  res.status(500).json({ error: 'INTERNAL_ERROR' })
}

export function createApp(connected: () => boolean, origin: string | false = false, auth?: Auth, ready = connected, servicesReady = ready, engine?: Monitor) {
  const app = express()
  app.disable('x-powered-by')
  app.use(helmet())
  app.use(cors({ origin: origin ? [origin] : false }))
  app.use(rateLimit({
    windowMs: 60000, limit: 120, standardHeaders: true, legacyHeaders: false,
    message: { error: 'RATE_LIMITED' },
  }))
  if (auth) app.use('/api/auth', authRouter(auth, ready, engine?.intervalMs))
  if (auth) app.use('/api', reportRouter(auth, servicesReady))
  if (auth) app.use('/api/services', serviceRouter(auth, servicesReady, engine))
  app.get('/api/health', (_req, res) => {
    const ready = connected()
    res.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({
      backend: 'ok', database: ready ? 'connected' : 'disconnected',
    })
  })
  app.use((_req, res) => { res.status(404).json({ error: 'NOT_FOUND' }) })
  app.use(handleError)
  return app
}
