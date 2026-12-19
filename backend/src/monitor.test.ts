import { databaseReason, initializeDatabase } from './database.ts'
import { Incident } from './incidents.ts'
import { randomBytes, randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import mongoose from 'mongoose'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import { monitor } from './monitor.ts'
import { checkStore, HealthCheck, history, type Job, type Target } from './checks.ts'
import { Service, services } from './services.ts'
import { classify, type Outcome } from './probe.ts'
import { authService } from './auth.ts'
import { users } from './users.ts'
import { createApp } from './app.ts'

const id = () => randomBytes(12).toString('hex')
const target = { ownerId: id(), serviceId: id() }
const job: Job = { ...target, startedAt: new Date(), revision: 1, runId: randomUUID(), url: 'https://example.org/', trigger: 'INITIAL' }
const outcome = classify(200, 42)
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
function fixture() {
  return {
    due: vi.fn(async (): Promise<Target[]> => []),
    claim: vi.fn(async (row: Target, runId: string): Promise<Job | null> => ({ ...job, ...row, runId })),
    complete: vi.fn(async () => true), release: vi.fn(async () => {}),
  }
}
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

it('bounds all triggers, rejects duplicate checks and drains work on stop', async () => {
  const store = fixture()
  const pending = deferred<Outcome>()
  const engine = monitor(3, 300000, () => true, store, () => pending.promise)
  store.due.mockResolvedValue([target, target])
  await engine.tick()
  expect(await engine.manual(target)).toBe('CHECK_IN_PROGRESS')
  const second = { ...target, serviceId: id() }
  expect(await engine.manual(second)).toHaveProperty('runId')
  expect(await engine.manual({ ...second, serviceId: id() })).toBe('UNAVAILABLE')
  expect(await engine.manual({ ownerId: id(), serviceId: id() })).toHaveProperty('runId')
  expect(await engine.manual({ ownerId: id(), serviceId: id() })).toBe('UNAVAILABLE')
  expect(store.claim).toHaveBeenCalledTimes(3)
  const done = engine.stop()
  pending.resolve(outcome)
  await done
  expect(store.complete).toHaveBeenCalledTimes(3)
  expect(await engine.manual(target)).toBe('UNAVAILABLE')
})

it('skips overlapping scheduler scans, unavailable DB and unclaimable rows', async () => {
  vi.useFakeTimers()
  let ready = false
  const store = fixture()
  const wait = deferred<Target[]>()
  store.due.mockReturnValueOnce(wait.promise)
  store.claim.mockResolvedValue(null)
  const probe = vi.fn(async () => outcome)
  const engine = monitor(1, 300000, () => ready, store, probe)
  engine.start()
  expect(store.due).not.toHaveBeenCalled()
  ready = true
  engine.start()
  await vi.advanceTimersByTimeAsync(15000)
  expect(store.due).toHaveBeenCalledTimes(1)
  wait.resolve([target])
  await vi.advanceTimersByTimeAsync(5000)
  expect(store.due).toHaveBeenCalledTimes(2)
  expect(probe).not.toHaveBeenCalled()
  await engine.stop()
  await vi.advanceTimersByTimeAsync(5000)
  expect(store.due).toHaveBeenCalledTimes(2)
})

it('recovers capacity after database failure and discards a stale job', async () => {
  const store = fixture()
  store.claim.mockRejectedValueOnce(Error())
  store.complete.mockResolvedValue(false)
  const engine = monitor(1, 300000, () => true, store, async () => outcome)
  expect(await engine.manual(target)).toBe('UNAVAILABLE')
  expect(await engine.manual(target)).toHaveProperty('runId')
  await engine.stop()
  expect(store.release).toHaveBeenCalledOnce()
})

it('requires an enabled owner match and assigns initial, manual and scheduled triggers', async () => {
  const query = vi.spyOn(Service.collection, 'findOneAndUpdate')
  for (const [trigger, lastCheckedAt] of [['INITIAL', null], ['SCHEDULED', new Date()], ['MANUAL', null]] as const) {
    query.mockResolvedValueOnce({ revision: 1, url: job.url, lastCheckedAt } as never)
    expect((await checkStore.claim(target, job.runId, trigger === 'MANUAL'))?.trigger).toBe(trigger)
    const filter = query.mock.calls.at(-1)![0]
    expect(filter.monitoringEnabled).toBe(true)
    expect(String(filter.ownerId)).toBe(target.ownerId)
    expect(String(filter._id)).toBe(target.serviceId)
    expect(filter.$and).toHaveLength(trigger === 'MANUAL' ? 1 : 2)
  }
})

it('fences edits, pause, deletion and lost leases before inserting history', async () => {
  vi.spyOn(mongoose.connection, 'transaction').mockImplementation(async fn => fn(null as never))
  const recovery = vi.spyOn(Incident.collection, 'findOne').mockResolvedValue(null)
  const update = vi.spyOn(Service.collection, 'updateOne')
  const save = vi.spyOn(HealthCheck.collection, 'insertOne').mockResolvedValue({} as never)
  for (const state of [{ revision: 2 }, { monitoringEnabled: false }, null, { leaseId: randomUUID() }]) {
    update.mockImplementationOnce(async query => {
      const matches = state && Object.entries(state).every(([key, value]) => query[key] === value)
      return { modifiedCount: matches ? 1 : 0 } as never
    })
    expect(await checkStore.complete(job, outcome, 300000)).toBe(false)
  }
  expect(save).not.toHaveBeenCalled()
  expect(recovery).not.toHaveBeenCalled()
  update.mockResolvedValueOnce({ modifiedCount: 1 } as never)
  expect(await checkStore.complete(job, outcome, 300000)).toBe(true)
  expect(recovery).toHaveBeenCalledOnce()
  const [filter, changes] = update.mock.calls.at(-1)!
  expect(filter).toMatchObject({ leaseId: job.runId, revision: 1, monitoringEnabled: true })
  expect(String(filter.ownerId)).toBe(target.ownerId)
  expect(changes).toMatchObject({ $set: { status: 'ONLINE', latencyMs: 42, lastCheckedAt: expect.any(Date) } })
  expect(save.mock.calls[0][0]).toMatchObject({ ...outcome, runId: job.runId, trigger: 'INITIAL' })
  expect(HealthCheck.schema.indexes()).toContainEqual([{ checkedAt: 1 }, expect.objectContaining({ expireAfterSeconds: 2592000 })])
})

it('paginates retained samples and omits owner details', async () => {
  vi.spyOn(Service.collection, 'findOne').mockResolvedValue({ _id: target.serviceId })
  const records = [1, 2].map(i => ({ ...job, ...outcome, _id: id(), checkedAt: new Date(Date.now() - i * 1000) }))
  const list = vi.spyOn(HealthCheck.collection, 'find').mockReturnValue({ toArray: async () => records } as never)
  const result = await history(target.ownerId, target.serviceId, { limit: 1 })
  expect(result).toMatchObject({ items: [{ id: records[0]._id }], nextCursor: expect.any(String) })
  expect(JSON.stringify(result)).not.toContain(target.ownerId)
  expect(String(list.mock.calls[0][0]?.ownerId)).toBe(target.ownerId)
  expect(await history(target.ownerId, target.serviceId, { limit: 1, from: new Date(0) })).toBe('INVALID_INPUT')
})

it('protects manual and history routes, rejects paused checks and rate limits per service', async () => {
  const secret = randomBytes(32).toString('hex')
  const token = (sub: string) => 'Bearer ' + jwt.sign({ sub }, secret, {
    issuer: 'cloudpulse-api', audience: 'cloudpulse-web', expiresIn: 900,
  })
  const store = fixture()
  const pending = deferred<Outcome>()
  const engine = monitor(2, 300000, () => true, store, () => pending.promise)
  const api = request(createApp(() => true, false, authService(users, secret), () => true, () => true, engine))
  const paused = id()
  vi.spyOn(services, 'get').mockImplementation(async (owner, serviceId) =>
    owner === target.ownerId ? { id: serviceId, monitoringEnabled: serviceId !== paused } as never : null)
  vi.spyOn(Service.collection, 'findOne').mockResolvedValue(null)
  const path = '/api/services/' + target.serviceId + '/checks'
  const header = { Authorization: token(target.ownerId) }
  await api.post(path).expect(401)
  await api.get(path).expect(401)
  await api.get(path).set('Authorization', token(id())).expect(404)
  await api.get(path + '?limit=101').set(header).expect(400)
  await api.post(path).set('Authorization', token(id())).expect(404)
  await api.post('/api/services/' + paused + '/checks').set(header).expect(409, { error: 'PAUSED' })
  await api.post(path).set(header).expect(202)
  await api.post(path).set(header).expect(409, { error: 'CHECK_IN_PROGRESS' })
  await api.post(path).set(header).expect(429, { error: 'RATE_LIMITED' })
  pending.resolve(outcome)
  await engine.stop()
})

it('retries failed startup serially, starts once and cancels outstanding retries', async () => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const init = vi.fn(async () => {}).mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error())
  const start = vi.fn()
  const cancel = initializeDatabase(init, start)
  await vi.advanceTimersByTimeAsync(14999)
  expect(init).toHaveBeenCalledTimes(2)
  expect(start).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(60000)
  expect(start).toHaveBeenCalledTimes(1)
  cancel()
  init.mockRejectedValueOnce(Error())
  const stop = initializeDatabase(init, start)
  await vi.advanceTimersByTimeAsync(1)
  stop()
  await vi.advanceTimersByTimeAsync(60000)
  expect(start).toHaveBeenCalledTimes(1)
})

it('redacts scan errors and resumes on one timer after a disconnect', async () => {
  vi.useFakeTimers()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  let ready = true
  const store = fixture()
  store.due.mockRejectedValueOnce(Object.assign(Error('sensitive'), { name: 'MongoServerSelectionError' }))
    .mockResolvedValueOnce([target, target])
  const engine = monitor(2, 300000, () => ready, store, async () => outcome)
  engine.start()
  engine.start()
  await vi.advanceTimersByTimeAsync(0)
  expect(log.mock.calls).toEqual([['Monitoring scan unavailable', 'server selection failed']])
  ready = false
  await vi.advanceTimersByTimeAsync(15000)
  expect(store.due).toHaveBeenCalledTimes(1)
  ready = true
  await vi.advanceTimersByTimeAsync(10000)
  expect(store.due).toHaveBeenCalledTimes(3)
  expect(store.complete).toHaveBeenCalledTimes(1)
  expect(info.mock.calls).toEqual([['Monitoring scan recovered']])
  await engine.stop()
})

it('persists five-minute scheduling across an expired lease and database outage', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const start = Date.now()
  const row = { _id: target.serviceId, ownerId: target.ownerId, url: job.url, revision: 0,
    lastCheckedAt: null, nextCheckAt: new Date(), leaseUntil: new Date(start + 60000) }
  const eligible = (query: { $and?: unknown }) => {
    const rules = query.$and as { $or: Record<string, { $lte: Date }>[] }[]
    return rules.every(({ $or }) => Object.entries($or[1]).every(([key, condition]) =>
      +(key === 'leaseUntil' ? row.leaseUntil : row.nextCheckAt) <= +condition.$lte))
  }
  vi.spyOn(Service.collection, 'find').mockImplementation(query =>
    ({ toArray: async () => eligible(query) ? [row] : [] }) as never)
  vi.spyOn(Service.collection, 'findOneAndUpdate').mockImplementation(async (query, update) => {
    if (!eligible(query)) return null
    return Object.assign(row, Array.isArray(update) ? {} : update.$set) as never
  })
  vi.spyOn(mongoose.connection, 'transaction').mockImplementation(async fn => fn(null as never))
  vi.spyOn(Incident.collection, 'findOne').mockResolvedValue(null)
  vi.spyOn(Service.collection, 'updateOne').mockImplementation(async (_, update) => {
    Object.assign(row, Array.isArray(update) ? {} : update.$set, { leaseUntil: new Date(0) })
    return { modifiedCount: 1 } as never
  })
  const insert = vi.spyOn(HealthCheck.collection, 'insertOne').mockResolvedValue({} as never)
  let ready = true
  const engine = monitor(2, 300000, () => ready, checkStore, async () => outcome)
  await engine.tick()
  expect(insert).not.toHaveBeenCalled()
  vi.setSystemTime(start + 60000)
  await engine.tick()
  await new Promise<void>(resolve => setImmediate(resolve))
  expect(+row.nextCheckAt).toBe(start + 360000)
  vi.setSystemTime(start + 359999)
  await engine.tick()
  ready = false
  vi.setSystemTime(start + 360000)
  await engine.tick()
  expect(insert).toHaveBeenCalledTimes(1)
  ready = true
  await engine.tick()
  await engine.stop()
  expect(insert.mock.calls.map(([doc]) => doc.trigger)).toEqual(['INITIAL', 'SCHEDULED'])
})

it('logs only known topology failure categories', () => {
  const error = Object.assign(Error('private'), {
    name: 'MongooseServerSelectionError',
    reason: { servers: new Map([
      ['private-host', { error: Object.assign(Error('private'), { name: 'MongoNetworkTimeoutError' }) }],
      ['another-host', { error: Object.assign(Error('private'), { name: 'private-name' }) }],
    ]) },
  })
  expect(databaseReason(error)).toBe('server selection failed (network timeout)')
})
