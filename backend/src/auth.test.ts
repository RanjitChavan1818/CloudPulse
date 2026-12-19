import { monitor } from './monitor.ts'
import { randomBytes } from 'node:crypto'
import request from 'supertest'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcrypt'
import { expect, it } from 'vitest'
import { createApp } from './app.ts'
import { authService } from './auth.ts'
import { User, type Profile, type Users } from './users.ts'

const secret = randomBytes(32).toString('hex')
const password = randomBytes(20).toString('hex')
const input = { name: ' Test ', email: ' User@example.org ', password }
const login = { email: 'user@example.org', password }
const profile = { id: randomBytes(12).toString('hex'), email: login.email, name: 'Test' }

function setup(interval?: number) {
  let row: (Profile & { passwordHash: string }) | null = null
  const store: Users = {
    async insert(data) {
      if (row) throw Object.assign(Error('private'), { code: 11000 })
      row = { id: profile.id, ...data }
      return { id: row.id, name: row.name, email: row.email }
    },
    async credentials(email) { return row?.email === email ? row : null },
    async profile(id) { return row?.id === id ? profile : null },
  }
  return { api: request(createApp(() => true, false, authService(store, secret), undefined, undefined,
    interval ? monitor(1, interval, () => false) : undefined)), store }
}

it('declares a unique email index and hides hashes by default', () => {
  expect(User.schema.indexes()).toContainEqual([{ normalizedEmail: 1 }, expect.objectContaining({ unique: true })])
  expect(User.schema.path('passwordHash').options.select).toBe(false)
})

it('handles racing registrations, hashes, authenticates and exposes only the profile', async () => {
  const { api, store } = setup()
  const results = await Promise.all([input, { ...input, ...login }].map(body =>
    api.post('/api/auth/register').send(body)))
  expect(results.map(r => r.status).sort()).toEqual([201, 409])
  expect(results.find(r => r.status === 201)?.body).toEqual({ user: profile })
  expect(results.find(r => r.status === 409)?.body).toEqual({ error: 'EMAIL_IN_USE' })
  const row = await store.credentials(login.email)
  expect(await bcrypt.compare(password, row!.passwordHash)).toBe(true)
  await api.post('/api/auth/login').send({ ...login, password: password + 'x' }).expect(401, { error: 'UNAUTHORIZED' })
  const { body } = await api.post('/api/auth/login').send(login).expect(200).expect('Cache-Control', 'no-store')
  expect(body).toEqual({ user: profile, accessToken: expect.any(String), expiresAt: expect.any(String) })
  expect(Date.parse(body.expiresAt)).toBeGreaterThan(Date.now())
  const me = () => api.get('/api/auth/me').set('Authorization', 'Bearer ' + body.accessToken)
  await me().expect(200, { user: profile })
  // Logout drops the bearer locally. A retained copy is valid until expiry.
  await api.get('/api/auth/me').expect(401)
  await me().expect(200)
}, 20000)

it('rejects malformed, missing, expired and incorrectly signed tokens', async () => {
  const { api } = setup()
  const claims = { sub: profile.id, aud: 'cloudpulse-web', iss: 'cloudpulse-api' }
  for (const token of ['', 'invalid', jwt.sign(claims, secret, { expiresIn: -1 }),
    jwt.sign(claims, randomBytes(32), { expiresIn: 900 }), jwt.sign(claims, secret)]) {
    const req = api.get('/api/auth/me')
    if (token) req.set('Authorization', 'Bearer ' + token)
    await req.expect(401, { error: 'UNAUTHORIZED' })
  }
  expect(await api.post('/api/auth/register').send(input).then(r => r.status)).toBe(201)
  await api.get('/api/auth/me').set('Authorization', 'Bearer ' +
    jwt.sign(claims, secret, { expiresIn: -1 })).expect(401)
})

it('rejects invalid fields, operator objects, oversized passwords and malformed JSON', async () => {
  const { api } = setup()
  for (const patch of [{ name: ' ' }, { email: 'bad' }, { password: password.slice(0, 5) },
    { password: 'é'.repeat(37) }, { ownerId: 1 }, { email: { $ne: null } }]) {
    await api.post('/api/auth/register').send({ ...input, ...patch }).expect(400, { error: 'INVALID_INPUT' })
  }
  await api.post('/api/auth/register').type('json').send('{').expect(400, { error: 'INVALID_INPUT' })
})

it('limits failed logins by normalized account', async () => {
  const { api } = setup()
  for (let i = 0; i < 5; i++) await api.post('/api/auth/login').send(login).expect(401)
  await api.post('/api/auth/login').send({ ...login, email: input.email }).expect(429, { error: 'RATE_LIMITED' })
}, 15000)

it('returns the running monitoring interval only on the protected profile', async () => {
  const { api } = setup(60000)
  await api.get('/api/auth/me').expect(401)
  await api.post('/api/auth/register').send(input).expect(201)
  const { body } = await api.post('/api/auth/login').send(login).expect(200)
  await api.get('/api/auth/me').set('Authorization', 'Bearer ' + body.accessToken)
    .expect(200, { user: profile, monitorIntervalMs: 60000 })
}, 15000)
