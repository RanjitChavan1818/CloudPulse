import express from 'express'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'

const states = {
  Healthy: [200, 0],
  Unhealthy: [500, 0],
  Degraded: [200, 5000],
  Unavailable: [503, 0],
  Timeout: [200, 15000],
} as const
type State = keyof typeof states
const routes = { success: 'Healthy', error: 'Unhealthy', unavailable: 'Unavailable',
  slow: 'Degraded', timeout: 'Timeout' } as const

export function createDemo(port: number) {
  const app = express()
  const host = '127.0.0.1:' + port
  const token = randomBytes(32).toString('hex')
  const input = z.strictObject({ token: z.literal(token), state: z.enum(statesKeys()) })
  let current: State = 'Healthy'
  app.disable('x-powered-by')
  app.enable('strict routing')
  app.enable('case sensitive routing')
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    })
    if (!['127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') ||
        req.headers.host !== host || req.originalUrl !== req.path) return res.sendStatus(403)
    next()
  })
  function respond(res: express.Response, state: State) {
    const [status, delay] = states[state]
    const send = () => res.status(status).json({ state })
    if (!delay) return send()
    const timer = setTimeout(send, delay)
    res.once('close', () => clearTimeout(timer))
  }
  for (const [path, state] of Object.entries(routes)) {
    app.get('/' + path, (_, res) => respond(res, state))
  }
  app.get('/health', (_, res) => respond(res, current))
  app.get('/control', (_, res) => {
    // no-referrer makes browsers send Origin: null on native form POSTs.
    res.set('Referrer-Policy', 'same-origin')
    res.type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CloudPulse | Demo controls</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#091626;color:#edf6ff;font:16px/1.5 system-ui}
main{max-width:40rem;margin:8vh auto;padding:1.5rem}small{color:#5eead4;letter-spacing:.14em}
h1{margin:.4rem 0}code{overflow-wrap:anywhere;color:#9ecbff}form{display:grid;gap:.6rem;margin-top:2rem}
button{display:flex;justify-content:space-between;align-items:center;gap:1rem;background:#11253c;
border:1px solid #365474;border-radius:.75rem;color:inherit;font:inherit;cursor:pointer;padding:1rem}
button:hover,button:focus-visible{outline:2px solid #94caff}button[aria-pressed=true]{background:#124746;border-color:#5eead4}
span{font-size:.85rem;color:#cbe4f8}
</style><main><small>CLOUDPULSE / LOCAL DEMO</small><h1>Endpoint controls</h1>
<code>http://${host}/health</code><p>Current state <strong>${current}</strong></p>
<form method="post" action="/control"><input type="hidden" name="token" value="${token}">
${statesKeys().map(state => {
    const [status, ms] = states[state]
    return `<button name="state" value="${state}" aria-pressed="${state === current}">${state}<span>HTTP ${status} · ${ms ? ms / 1000 + ' s' : 'Immediate'}</span></button>`
  }).join('')}</form><p>Choose a state, then run a check in CloudPulse. In-flight checks keep their starting state.</p></main></html>`)
  })
  app.post('/control', express.urlencoded({ extended: false, limit: '1kb' }), (req, res) => {
    const parsed = input.safeParse(req.body)
    if (req.headers.origin !== 'http://' + host || !parsed.success) return res.sendStatus(403)
    current = parsed.data.state
    res.redirect(303, '/control')
  })
  app.use((_error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) return _next(_error)
    res.sendStatus(400)
  })
  return app
}

function statesKeys() {
  return Object.keys(states) as State[]
}
