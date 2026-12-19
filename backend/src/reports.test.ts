import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import jwt from 'jsonwebtoken'
import mongoose, { Types, type ClientSession } from 'mongoose'
import request from 'supertest'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp } from './app.ts'
import { authService } from './auth.ts'
import { users } from './users.ts'
import { Service } from './services.ts'
import { checkStore, HealthCheck } from './checks.ts'
import { Incident, recordOutcome, elapsedMs } from './incidents.ts'
import { classify, probe } from './probe.ts'
import { metrics, trends, windowFor } from './analytics.ts'

const ownerId = new Types.ObjectId()
const serviceId = new Types.ObjectId()
const parent = { ownerId: String(ownerId), serviceId: String(serviceId) }
const openedAt = new Date('2026-01-01T00:00:00Z')
const later = new Date(+openedAt + 60000)
const secret = randomBytes(32).toString('hex')
const api = request(createApp(() => true, false, authService(users, secret)))
function header(sub = parent.ownerId) {
  return { Authorization: 'Bearer ' + jwt.sign({ sub }, secret, {
    issuer: 'cloudpulse-api', audience: 'cloudpulse-web', expiresIn: 900,
  }) }
}
class Session { inTransaction() { return true } }
const session = new Session() as unknown as ClientSession
afterEach(() => vi.restoreAllMocks())

it('opens once for concurrent attempts and retries, preserving first evidence', async () => {
  const inserts: object[] = []
  const writes = vi.spyOn(Incident.collection, 'updateOne').mockImplementation(async (filter, update, options) => {
    expect(filter.active).toBe(true)
    expect(String(filter.ownerId)).toBe(parent.ownerId)
    expect(String(filter.serviceId)).toBe(parent.serviceId)
    expect(options).toMatchObject({ session, upsert: true })
    if (Array.isArray(update) || !update.$setOnInsert) throw Error('Expected insert-only update')
    expect(update.$set).toBeUndefined()
    if (!inserts.length) inserts.push(update.$setOnInsert)
    return {} as never
  })
  await recordOutcome(parent, classify(503, 300), openedAt, session)
  await Promise.all(Array.from({ length: 6 }, () => recordOutcome(parent, classify(404, 7), later, session)))
  expect(writes).toHaveBeenCalledTimes(7)
  expect(inserts).toEqual([expect.objectContaining({ openedAt, status: 'OPEN', firstFailureCode: 'HTTP', httpStatus: 503 })])
  expect(Incident.schema.indexes()).toContainEqual([{ serviceId: 1 },
    expect.objectContaining({ unique: true, partialFilterExpression: { active: true } })])
})

it.each([2000, 2001])('resolves once on a valid successful check at %i ms', async latency => {
  const _id = new Types.ObjectId()
  vi.spyOn(Incident.collection, 'findOne').mockResolvedValueOnce({ _id, openedAt }).mockResolvedValue(null)
  const writes = vi.spyOn(Incident.collection, 'updateOne').mockResolvedValue({} as never)
  for (let i = 0; i < 2; i++) await recordOutcome(parent, classify(200, latency), later, session)
  expect(writes).toHaveBeenCalledOnce()
  const [filter, update, options] = writes.mock.calls[0]
  expect(filter).toMatchObject({ active: true, _id, ownerId, serviceId })
  expect(options?.session).toBe(session)
  if (Array.isArray(update)) throw Error('Expected recovery update')
  expect(update.$set).toMatchObject({ active: false, resolvedAt: later, status: 'RESOLVED',
    estimatedDurationMs: 60000, resolution: 'RECOVERED' })
  expect(elapsedMs(later, openedAt)).toBe(0)
})

it('does not open or resolve an incident for a security block', async () => {
  const read = vi.spyOn(Incident.collection, 'findOne')
  const write = vi.spyOn(Incident.collection, 'updateOne')
  await recordOutcome(parent, { status: 'OFFLINE', failureCode: 'UNSAFE_TARGET', httpStatus: null, latencyMs: null }, later, session)
  expect(read).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
})

it('gates sample and incident writes on one lease and shares the transaction session', async () => {
  vi.spyOn(mongoose.connection, 'transaction').mockImplementation(async fn => fn(session))
  let lease = 'run'
  vi.spyOn(Service.collection, 'updateOne').mockImplementation(async (filter, _update, options) => {
    expect(options?.session).toBe(session)
    if (filter.leaseId !== lease || filter.revision !== 1) return { modifiedCount: 0 } as never
    lease = ''
    return { modifiedCount: 1 } as never
  })
  const samples = vi.spyOn(HealthCheck.collection, 'insertOne').mockResolvedValue({} as never)
  const transitions = vi.spyOn(Incident.collection, 'updateOne').mockResolvedValue({} as never)
  const job = { ...parent, startedAt: openedAt, trigger: 'MANUAL' as const, url: 'https://example.org/',
    runId: 'run', revision: 1 }
  const finish = (revision: number) => checkStore.complete({ ...job, revision }, classify(500, 72), 300000)
  expect(await finish(0)).toBe(false)
  expect(transitions).not.toHaveBeenCalled()
  const results = await Promise.all([finish(1), finish(1), finish(1)])
  expect(results.filter(Boolean)).toHaveLength(1)
  expect(samples).toHaveBeenCalledOnce()
  expect(samples.mock.calls[0][1]?.session).toBe(session)
  expect(transitions).toHaveBeenCalledOnce()
  expect(transitions.mock.calls[0][2]?.session).toBe(session)
})

it('uses weighted counts, excludes blocked samples and null latency, and fills missing buckets', () => {
  const from = openedAt
  const to = new Date(+from + 3 * 3600000)
  const data = trends({ from, to, bucket: 'hour' }, [
    { _id: from, completed: 1, successful: 0, blocked: 3, latencySum: 0, measured: 0 },
    { _id: new Date(+to - 3600000), completed: 3, successful: 3, blocked: 0, latencySum: 600, measured: 2 },
  ])
  expect(data).toMatchObject({ uptimePct: 75, averageResponseMs: 300, failed: 1, completed: 4, blocked: 3 })
  expect(data.buckets[0]).toMatchObject({ uptimePct: 0, averageResponseMs: null })
  expect(data.buckets[1]).toMatchObject({ completed: 0, uptimePct: null, averageResponseMs: null })
  expect(metrics({ completed: 0, successful: 0, blocked: 2, latencySum: 0, measured: 0 }))
    .toMatchObject({ uptimePct: null, averageResponseMs: null })
})

it('bounds report windows by retention and preserves exact UTC boundaries', () => {
  const now = +later
  for (const range of ['24h', '7d', '30d'] as const) {
    const days = range === '24h' ? 1 : range === '7d' ? 7 : 30
    expect(windowFor({ range }, now)).toEqual({
      from: new Date(now - days * 86400000), to: later, bucket: days === 1 ? 'hour' : 'day',
    })
  }
  expect(windowFor({ from: later, to: openedAt }, now)).toBeNull()
  expect(windowFor({ from: new Date(0) }, now)).toBeNull()
  expect(windowFor({ range: '7d', to: later }, now)).toBeNull()
})

function collections() {
  const row = { ownerId, serviceId, openedAt, active: true, status: 'OPEN', _id: new Types.ObjectId(),
    firstFailureCode: 'NETWORK', httpStatus: null }
  vi.spyOn(Service.collection, 'find').mockImplementation(query => ({
    toArray: async () => String(query?.ownerId) === parent.ownerId && (!query?._id || String(query._id) === parent.serviceId)
      ? [{ _id: serviceId, name: 'Example', status: 'OFFLINE' }] : [],
  }) as never)
  const find = vi.spyOn(Incident.collection, 'find').mockImplementation(query => ({
    toArray: async () => String(query?.ownerId) === parent.ownerId && query?.serviceId.$in.length &&
      (!query._id || String(query._id) === String(row._id)) && query.active !== false &&
      (!query.openedAt?.$lt || openedAt < query.openedAt.$lt) ? [row] : [],
  }) as never)
  return { row, find }
}

it('rejects foreign incident access and unauthorized queries, filters dates and hides owner IDs', async () => {
  const { row, find } = collections()
  const path = '/api/incidents'
  const detail = path + '/' + row._id
  const foreign = header(String(new Types.ObjectId()))
  await api.get(path).expect(401)
  await api.get(detail).set(foreign).expect(404)
  await api.get(path).set(foreign).expect(200, { items: [], nextCursor: null })
  await api.get('/api/services/' + serviceId + '/analytics').set(foreign).expect(404)
  await api.get(path + '?search=absent').set(header()).expect(200, { items: [], nextCursor: null })
  const match = await api.get(path + '?search=EXAM').set(header()).expect(200)
  expect(match.body.items).toHaveLength(1)
  await api.get(path + '?ownerId=' + ownerId).set(header()).expect(400)
  await api.get(path + '?status=OPEN&active=false').set(header()).expect(400)
  await api.get(path + '/invalid').set(header()).expect(400)
  await api.get(path + '?status=RESOLVED').set(header()).expect(200, { items: [], nextCursor: null })
  await api.get(path + '?to=' + openedAt.toISOString()).set(header()).expect(200, { items: [], nextCursor: null })
  const response = await api.get(path).query({ from: openedAt.toISOString(), to: later.toISOString(),
    status: 'OPEN', serviceId: String(serviceId) }).set(header()).expect(200)
  expect(response.body.items).toHaveLength(1)
  expect(find.mock.calls.at(-1)?.[0]).toMatchObject({ active: true, openedAt: { $gte: openedAt, $lt: later } })
  const result = await api.get(detail).set(header()).expect(200)
  expect(result.body.serviceName).toBe('Example')
  expect(result.body).not.toHaveProperty('ownerId')
})

it('scopes aggregation to live owned services and returns null metrics for empty windows', async () => {
  collections()
  const samples = vi.spyOn(HealthCheck.collection, 'aggregate').mockReturnValue({ toArray: async () => [] } as never)
  const incidents = vi.spyOn(Incident.collection, 'aggregate').mockReturnValue({ toArray: async () => [] } as never)
  await api.get('/api/dashboard').expect(401)
  await api.get('/api/dashboard?range=60d').set(header()).expect(400)
  for (const path of ['/api/dashboard', '/api/services/' + serviceId + '/analytics']) {
    const response = await api.get(path + '?range=7d').set(header()).expect(200).expect('Cache-Control', 'no-store')
    expect(response.body).toMatchObject({ totalServices: 1, completed: 0, uptimePct: null,
      averageResponseMs: null, estimatedDowntimeMs: null, countsByStatus: { OFFLINE: 1 } })
  }
  for (const aggregate of [samples, incidents]) {
    const pipeline = aggregate.mock.calls[0][0]!
    expect(pipeline[0].$match).toMatchObject({ ownerId, serviceId: { $in: [serviceId] } })
  }
})

it('continues filtered incidents at the exact timestamp and object ID boundary', async () => {
  const { row, find } = collections()
  const older = { ...row, _id: new Types.ObjectId('000000000000000000000001'), active: false, status: 'RESOLVED' }
  const newer = { ...older, _id: new Types.ObjectId('000000000000000000000002') }
  find.mockReturnValueOnce({ toArray: async () => [newer, older] } as never)
    .mockReturnValueOnce({ toArray: async () => [older] } as never)
  const page = () => api.get('/api/incidents').set(header()).query({ limit: 1, status: 'RESOLVED' })
  const first = await page().expect(200)
  expect(first.body.items.map((item: { id: string }) => item.id)).toEqual([String(newer._id)])
  const next = await page().query({ cursor: first.body.nextCursor }).expect(200)
  expect(next.body.items[0].id).toBe(String(older._id))
  expect(next.body.nextCursor).toBeNull()
  expect(find.mock.calls[1][0]).toMatchObject({
    ownerId, active: false, serviceId: { $in: [serviceId] },
    $or: [{ openedAt: { $lt: openedAt } }, { openedAt, _id: { $lt: newer._id } }],
  })
})

it('pins a real loopback socket and opens once then resolves on the same demo URL', async () => {
  let code = 200
  const server = createServer((req, res) => {
    if (req.url !== '/health') return res.writeHead(404).end()
    res.writeHead(code).end()
  }).listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Expected TCP address')
    vi.stubEnv('NODE_ENV', 'development').stubEnv('ENABLE_LOCAL_DEMO', 'true').stubEnv('DEMO_PORT', String(address.port))
    const url = 'http://127.0.0.1:' + address.port + '/health'
    let open: { _id: Types.ObjectId, openedAt: Date } | null = null
    const durations: number[] = []
    let created = 0
    vi.spyOn(Incident.collection, 'findOne').mockImplementation(async () => open)
    vi.spyOn(Incident.collection, 'updateOne').mockImplementation(async (_, update) => {
      if (Array.isArray(update)) throw Error()
      if (update.$setOnInsert && !open) {
        created++
        open = { _id: new Types.ObjectId(), openedAt: update.$setOnInsert.openedAt }
      } else if (update.$set) {
        durations.push(update.$set.estimatedDurationMs)
        open = null
      }
      return {} as never
    })
    for (const [index, status] of [200,500,500,200].entries()) {
      code = status
      const result = await probe(url)
      expect(result.httpStatus).toBe(status)
      await recordOutcome(parent, result, new Date(+openedAt + index * 1000), session)
      expect(Boolean(open)).toBe(status === 500)
    }
    expect(created).toBe(1)
    expect(durations).toEqual([2000])
  } finally {
    vi.unstubAllEnvs()
    server.close()
  }
})
