import { Incident } from './incidents.ts'
import { randomBytes } from 'node:crypto'
import jwt from 'jsonwebtoken'
import mongoose, { type Types } from 'mongoose'
import request from 'supertest'
import { beforeEach, expect, it } from 'vitest'
import { createApp } from './app.ts'
import { authService } from './auth.ts'
import { Service } from './services.ts'
import { changes } from './serviceRules.ts'
import { User, users } from './users.ts'

const secret = randomBytes(32).toString('hex')
const auth = authService(users, secret)
const owner = randomBytes(12).toString('hex')
const other = randomBytes(12).toString('hex')
const bearer = (sub = owner) => 'Bearer ' + jwt.sign({ sub }, secret, {
  issuer: 'cloudpulse-api', audience: 'cloudpulse-web', expiresIn: 900,
})
const path = '/api/services'
const input = { name: ' Homepage ', url: 'https://EXAMPLE.org', kind: 'WEBSITE' }
const api = request(createApp(() => true, false, auth))
const create = (who = owner) => api.post(path).set('Authorization', bearer(who)).send(input)

type Row = { _id: Types.ObjectId, ownerId: Types.ObjectId, status: string, createdAt: Date, revision: number }
type Query = Partial<Row> & { $or?: [{ createdAt: { $lt: Date } }, { _id: { $lt: Types.ObjectId } }] }
type Options = { session?: object, limit: number }
const counts = new Map<string, number>()
const rows = new Map<string, Row>()

// Exercise Mongoose casting, filters, updates and DTOs without a database connection.
// Model the atomic conditional update and serialized commit/rollback at the driver boundary.
beforeEach(() => {
  Object.assign(Incident.collection, { async findOne() { return null } })
  counts.clear()
  rows.clear()
  let tail = Promise.resolve()
  class TestSession { inTransaction() { return true } }

  Object.assign(mongoose.connection, {
    async startSession() {
      return Object.assign(new TestSession(), {
        async endSession() {},
        withTransaction(work: () => Promise<unknown>) {
          const job = tail.then(async () => {
            const before = new Map(counts)
            const saved = new Map(rows)
            try { return await work() }
            catch (error) {
              rows.clear()
              counts.clear()
              before.forEach((v, k) => counts.set(k, v))
              saved.forEach((v, k) => rows.set(k, v))
              throw error
            }
          })
          tail = job.then(() => {}, () => {})
          return job
        },
      })
    },
  })
  Object.assign(User.collection, {
    async updateOne(query: { _id: Types.ObjectId, serviceCount: { $lt?: number, $gt?: number } },
      update: { $inc: { serviceCount: number } }, options: Options) {
      expect(options.session).toBeInstanceOf(TestSession)
      const key = String(query._id)
      const count = counts.get(key) ?? 0
      const condition = query.serviceCount
      if (count >= (condition.$lt ?? Infinity) || count <= (condition.$gt ?? -Infinity))
        return { modifiedCount: 0 }
      counts.set(key, count + update.$inc.serviceCount)
      return { modifiedCount: 1 }
    },
  })
  function matching(query: Query) {
    const row = rows.get(String(query._id))
    return row && row.ownerId.equals(query.ownerId!) ? row : null
  }
  Object.assign(Service.collection, {
    async insertOne(row: Row, options: Options) {
      expect(options.session).toBeInstanceOf(TestSession)
      rows.set(String(row._id), row)
      return { insertedId: row._id }
    },
    async findOne(query: Query) { return matching(query) },
    find(query: Query, options: Options) {
      const cursor = query.$or
      const result = [...rows.values()].filter(row =>
        row.ownerId.equals(query.ownerId!) && (!query.status || row.status === query.status) &&
        (!cursor || row.createdAt < cursor[0].createdAt.$lt ||
          (+row.createdAt === +cursor[0].createdAt.$lt && row._id < cursor[1]._id.$lt)))
      return { toArray: async () => result.reverse().slice(0, options.limit) }
    },
    async findOneAndUpdate(query: Query, update: { $set: Partial<Row>, $inc: { revision: number } }, options: Options) {
      expect(options.session).toBeInstanceOf(TestSession)
      const row = matching(query)
      if (!row) return null
      const changed = { ...row, ...update.$set, revision: row.revision + update.$inc.revision }
      rows.set(String(row._id), changed)
      return changed
    },
    async deleteOne(query: Query, options: Options) {
      expect(options.session).toBeInstanceOf(TestSession)
      return { deletedCount: matching(query) && rows.delete(String(query._id)) ? 1 : 0 }
    },
  })
})

it('requires authentication and rejects forged ownership, operators and invalid identifiers', async () => {
  await api.post(path).send(input).expect(401)
  await api.get(path).expect(401)
  await api.get(path + '/bad').set('Authorization', bearer()).expect(400)
  await api.get(path + '?ownerId=' + other).set('Authorization', bearer()).expect(400)
  await api.get(path + '?cursor=bad').set('Authorization', bearer()).expect(400)
  for (const patch of [{ ownerId: other }, { name: { $gt: '' } }, { kind: 'FTP' },
    { status: 'ONLINE' }, { url: 'ftp://example.org' }, { url: 'not a URL' }, { name: ' ' }])
    await api.post(path).set('Authorization', bearer()).send({ ...input, ...patch }).expect(400)
})

it('screens unsafe targets without network access', async () => {
  for (const host of ['localhost', 'server.local', '127.1', '0x7f000001', '10.2.3.4', '169.254.169.254',
    '[::ffff:127.0.0.1]', '[::1]', '[fc00::1]', 'user@example.org', 'example.org:8080'])
    await api.post(path).set('Authorization', bearer()).send({ ...input, url: 'http://' + host }).expect(422)
})

it('creates, lists, retrieves, edits, pauses, resumes and deletes', async () => {
  const { body } = await create().expect(201)
  expect(body).toMatchObject({ name: 'Homepage', url: 'https://example.org/', status: 'PENDING',
    monitoringEnabled: true, lastCheckedAt: null, latencyMs: null })
  expect(body).not.toHaveProperty('ownerId')
  const url = path + '/' + body.id
  const patch = (data: object) => api.patch(url).set('Authorization', bearer()).send(data)
  await api.get(url).set('Authorization', bearer()).expect(200, body)
  await patch({}).expect(400)
  await patch({ ownerId: other }).expect(400)
  await patch({ url: 'http://localhost' }).expect(422)
  expect((await patch({ paused: true }).expect(200)).body).toMatchObject({ status: 'PAUSED', monitoringEnabled: false })
  const edit = { kind: 'API' as const, name: 'Endpoint', url: 'https://example.org/api', description: 'Public API' }
  expect((await patch(edit).expect(200)).body).toMatchObject({ ...edit, status: 'PAUSED' })
  expect((await api.get(path + '?status=PAUSED').set('Authorization', bearer()).expect(200)).body.items).toHaveLength(1)
  expect((await patch({ paused: false }).expect(200)).body).toMatchObject({ status: 'PENDING', monitoringEnabled: true })
  expect(changes({ url: input.url, monitoringEnabled: true }, edit)).toMatchObject({
    lastCheckedAt: null, latencyMs: null, status: 'PENDING',
  })
  await api.delete(url).set('Authorization', bearer()).expect(204)
  await api.delete(url).set('Authorization', bearer()).expect(404)
  await api.get(url).set('Authorization', bearer()).expect(404)
  expect(counts.get(owner)).toBe(0)
})

it('isolates owners across lists, individual reads and mutations', async () => {
  const { body } = await create().expect(201)
  const url = path + '/' + body.id
  await api.get(path).set('Authorization', bearer(other)).expect(200, { items: [], nextCursor: null })
  await api.get(url).set('Authorization', bearer(other)).expect(404)
  await api.patch(url).set('Authorization', bearer(other)).send({ paused: true }).expect(404)
  await api.delete(url).set('Authorization', bearer(other)).expect(404)
  await api.get(url).set('Authorization', bearer()).expect(200, body)
})

it('includes paused rows at the cap, handles concurrent creates and releases a slot', async () => {
  const { body } = await create().expect(201)
  const url = path + '/' + body.id
  await api.patch(url).set('Authorization', bearer()).send({ paused: true }).expect(200)
  const responses = await Promise.all(Array.from({ length: 22 }, () => create()))
  expect(responses.filter(r => r.status === 201)).toHaveLength(19)
  expect(responses.filter(r => r.status === 409)).toHaveLength(3)
  await create().expect(409, { error: 'SERVICE_LIMIT' })
  await create(other).expect(201)
  const list = await api.get(path).set('Authorization', bearer()).expect(200)
  expect(list.body.items).toHaveLength(20)
  const first = await api.get(path + '?limit=19').set('Authorization', bearer()).expect(200)
  const last = await api.get(path + '?cursor=' + first.body.nextCursor).set('Authorization', bearer()).expect(200)
  expect(last.body.items).toHaveLength(1)
  await api.delete(url).set('Authorization', bearer()).expect(204)
  await create().expect(201)
  expect(counts.get(owner)).toBe(20)
})

it('rolls back a failed insert and sanitizes errors', async () => {
  Object.assign(Service.collection, { async insertOne() { throw Error('private') } })
  await create().expect(500, { error: 'INTERNAL_ERROR' })
  expect(counts.get(owner) ?? 0).toBe(0)
})

it('leaves incidents open on pause or resume and closes administratively on URL change or deletion', async () => {
  const { body } = await create().expect(201)
  const url = path + '/' + body.id
  const reasons: string[] = []
  Object.assign(Incident.collection, {
    async findOne(query: { ownerId: Types.ObjectId, serviceId: Types.ObjectId }) {
      expect(String(query.ownerId)).toBe(owner)
      expect(String(query.serviceId)).toBe(body.id)
      return { _id: randomBytes(12).toString('hex'), openedAt: new Date() }
    },
    async updateOne(_query: unknown, update: { $set: { resolution: string } }, options: Options) {
      expect(options.session).toBeDefined()
      reasons.push(update.$set.resolution)
      return { modifiedCount: 1 }
    },
  })
  for (const paused of [true, false]) await api.patch(url).set('Authorization', bearer()).send({ paused }).expect(200)
  expect(reasons).toEqual([])
  await api.patch(url).set('Authorization', bearer()).send({ url: 'https://example.org/new' }).expect(200)
  await api.delete(url).set('Authorization', bearer()).expect(204)
  expect(reasons).toEqual(['URL_CHANGED', 'DELETED'])
})
