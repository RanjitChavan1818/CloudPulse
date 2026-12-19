import request from 'supertest'
import { expect, it } from 'vitest'
import { createApp } from './app.ts'

it.each([true, false])('reports connectivity %s', async ready => {
  const response = await request(createApp(() => ready)).get('/api/health')
    .expect(ready ? 200 : 503).expect('Cache-Control', 'no-store')
  expect(response.body).toEqual({
    backend: 'ok', database: ready ? 'connected' : 'disconnected',
  })
  expect(response.headers['x-powered-by']).toBeUndefined()
})

it('sanitizes unexpected errors', async () => {
  await request(createApp(() => { throw Error('private') }))
    .get('/api/health').expect(500, { error: 'INTERNAL_ERROR' })
})

it('permits only the configured browser origin and leaves credentials disabled', async () => {
  const origin = 'https://app.example.org'
  const api = request(createApp(() => true, origin))
  const allowed = await api.options('/api/services').set('Origin', origin)
    .set('Access-Control-Request-Headers', 'authorization').expect(204)
  expect(allowed.headers['access-control-allow-origin']).toBe(origin)
  expect(allowed.headers['access-control-allow-credentials']).toBeUndefined()
  for (const other of ['null', 'http://app.example.org', 'https://other.example.org']) {
    const result = await api.get('/api/health').set('Origin', other).expect(200)
    expect(result.headers['access-control-allow-origin']).toBeUndefined()
  }
})
