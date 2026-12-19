import { serviceApi } from './src/features/serviceApi.ts'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accountState, expired, getProfile } from './src/features/session.ts'

test('logout and expiry clear both the token and profile', () => {
  const initial = { session: null, notice: '' }
  const session = {
    accessToken: randomUUID(), expiresAt: new Date(Date.now() + 900000).toISOString(),
    user: { id: randomUUID(), name: 'Test', email: 'test@example.org' },
  }
  const active = accountState(initial, { type: 'login', session })
  assert.equal(active.session, session)
  assert.deepEqual(accountState(active, { type: 'logout' }), initial)
  assert.deepEqual(accountState(active, { type: 'expired' }), { ...initial, notice: expired })
})

test('profile requests reject expiry, malformed data and API failures without exposing server details', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('private', { status: 401 }))
  await assert.rejects(getProfile(randomUUID()), { message: expired })
  fetch.mock.mockImplementation(async () => new Response('private', { status: 503 }))
  await assert.rejects(getProfile(randomUUID()), { message: 'CloudPulse is unavailable. Please try again.' })
  fetch.mock.mockImplementation(async () => Response.json({ user: {} }))
  await assert.rejects(getProfile(randomUUID()), { message: 'Invalid account response.' })
})

test('a scheduled sample cannot complete a pending manual check', async t => {
  const runId = randomUUID()
  const api = serviceApi(randomUUID())
  const id = '1234567890abcdef12345678'
  const items = [{ id, runId: randomUUID(), checkedAt: new Date().toISOString(),
    trigger: 'SCHEDULED', status: 'ONLINE', httpStatus: 200, latencyMs: 50, failureCode: null }]
  t.mock.method(globalThis, 'fetch', async (_, options) => options.method === 'POST'
    ? Response.json({ runId }, { status: 202 }) : Response.json({ items, nextCursor: null }))
  const requested = await api.check(id)
  assert.equal(requested, runId)
  assert.equal(await api.hasResult(id, requested), false)
  items.unshift({ ...items[0], trigger: 'MANUAL', runId })
  assert.equal(await api.hasResult(id, requested), true)
})
