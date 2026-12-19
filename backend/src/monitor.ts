import { databaseReason } from './database.ts'
import { randomUUID } from 'node:crypto'
import { checkStore, type Target, type Job } from './checks.ts'
import { probe, type Outcome } from './probe.ts'

export function monitor(limit: number, intervalMs: number, ready: () => boolean,
  store = checkStore, measure: (url: string) => Promise<Outcome> = probe) {
  const active = new Map<string, string>()
  const tasks = new Set<Promise<unknown>>()
  let stopped = false
  let scanFailed = false
  let scanning = false
  let timer: NodeJS.Timeout | undefined
  const ownerCount = (owner: string) => [...active.values()].filter(id => id === owner).length
  function track<T>(task: Promise<T>) {
    tasks.add(task)
    void task.then(() => tasks.delete(task), () => tasks.delete(task))
    return task
  }
  async function execute(job: Job) {
    try {
      const result = await measure(job.url)
      if (!await store.complete(job, result, intervalMs)) await store.release(job)
    } catch (error) {
      // Keep the lease until expiry on database errors to avoid a tight retry loop.
      console.error('Monitoring completion unavailable', databaseReason(error))
    } finally { active.delete(job.serviceId) }
  }
  async function reserve(target: Target, manual: boolean) {
    const { ownerId, serviceId } = target
    if (active.has(serviceId)) return 'CHECK_IN_PROGRESS' as const
    if (stopped || !ready() || active.size >= limit || ownerCount(ownerId) >= 2) return 'UNAVAILABLE' as const
    active.set(serviceId, ownerId)
    try {
      const runId = randomUUID()
      const job = await store.claim(target, runId, manual)
      if (job) {
        track(execute(job))
        return { runId }
      }
      active.delete(serviceId)
      return 'CHECK_IN_PROGRESS' as const
    } catch (error) {
      console.error('Monitoring claim unavailable', databaseReason(error))
      active.delete(serviceId)
      return 'UNAVAILABLE' as const
    }
  }
  async function scan() {
    if (scanning || stopped || !ready() || active.size >= limit) return
    scanning = true
    try {
      const full = [...new Set(active.values())].filter(owner => ownerCount(owner) >= 2)
      const rows = await store.due(full, limit * 3)
      if (scanFailed) console.info('Monitoring scan recovered')
      scanFailed = false
      await Promise.all(rows.map(row => reserve(row, false)))
    } catch (error) {
      scanFailed = true
      console.error('Monitoring scan unavailable', databaseReason(error))
    } finally { scanning = false }
  }
  const tick = () => track(scan())
  return {
    intervalMs,
    tick,
    manual: (target: Target) => track(reserve(target, true)),
    start() {
      if (timer || stopped) return
      timer = setInterval(tick, 5000)
      void tick()
    },
    async stop() {
      stopped = true
      clearInterval(timer)
      while (tasks.size) await Promise.allSettled([...tasks])
    },
  }
}
export type Monitor = ReturnType<typeof monitor>
