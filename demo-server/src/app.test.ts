import { expect, it } from 'vitest'
import request from 'supertest'
import { createDemo } from './app.ts'

function fixture() {
  const api = request(createDemo(5001))
  const host = '127.0.0.1:5001'
  const get = (path: string) => api.get(path).set('Host', host)
  const set = (state: string, token: string, origin = 'http://' + host) =>
    api.post('/control').set('Host', host).set('Origin', origin).type('form').send({ state, token })
  async function controlToken() {
    const page = await get('/control').expect(200)
    return page.text.match(/name="token" value="([a-f0-9]+)"/)![1]
  }
  return { api, get, set, controlToken }
}

it('has stable immediate routes and rejects alternate hosts and invalid controls', async () => {
  const { api, get, set, controlToken } = fixture()
  await get('/success').expect(200)
  await get('/error').expect(500)
  await get('/unavailable').expect(503)
  await api.get('/control').set('Host','localhost:5001').expect(403)
  const token = await controlToken()
  await set('Unhealthy', '').expect(403)
  await set('Timeout', token, 'https://example.org').expect(403)
  await set('Unknown', token).expect(403)
  await get('/health').expect(200, {state:'Healthy'})
})

it('preserves the browser form origin and refuses missing or opaque origins even with a valid token', async () => {
  const { api, get, set, controlToken } = fixture()
  await get('/control').expect('Referrer-Policy', 'same-origin')
  const token = await controlToken()
  await set('Unhealthy', token, 'null').expect(403)
  await api.post('/control').set('Host', '127.0.0.1:5001').type('form').send({ state: 'Unhealthy', token }).expect(403)
  await get('/health').expect(200, { state: 'Healthy' })
  await set('Unhealthy', token).expect(303).expect('Location', '/control')
  await get('/health').expect(500, { state: 'Unhealthy' })
})

it('switches the same endpoint and holds back headers for the requested delays', async () => {
  const { get, set, controlToken } = fixture()
  const token = await controlToken()
  for (const [state, code] of [['Unhealthy',500],['Unavailable',503],['Healthy',200]] as const) {
    await set(state,token).expect(303)
    await get('/health').expect(code, {state})
  }
  async function delayed(path: string, state: string, ms: number) {
    const start = performance.now()
    await get(path).expect(200, {state})
    expect(performance.now() - start).toBeGreaterThanOrEqual(ms - 10)
  }
  await set('Degraded',token).expect(303)
  await Promise.all([delayed('/slow','Degraded',5000), delayed('/health','Degraded',5000)])
  await set('Timeout',token).expect(303)
  await Promise.all([delayed('/timeout','Timeout',15000), delayed('/health','Timeout',15000)])
}, 30000)
