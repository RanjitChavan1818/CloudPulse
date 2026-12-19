import { useEffect, useState } from 'react'
import { apiOrigin, expired } from './session'
import { statuses, type Service } from './serviceApi'

type SampleStats = {
  completed: number, failed: number, successful: number, blocked: number,
  uptimePct: number | null, averageResponseMs: number | null
}
export type Summary = SampleStats & {
  totalServices: number, countsByStatus: Record<Service['status'], number>, blockedServiceCount: number,
  activeIncidentCount: number, resolvedIncidentCount: number, recoveredCount: number,
  estimatedDowntimeMs: number | null, bucket: 'hour' | 'day',
  buckets: (SampleStats & { start: string })[]
}
export type Incident = {
  id: string, serviceName: string, status: 'OPEN' | 'RESOLVED', openedAt: string,
  resolvedAt: string | null, resolution: 'RECOVERED' | 'URL_CHANGED' | 'DELETED' | null,
  estimatedDurationMs: number, firstFailureCode: string, httpStatus: number | null
}
const numeric = (value: unknown) => value === null || Number.isFinite(value)
const malformed = 'Unexpected reporting response.'
function stats(value: SampleStats) {
  return value && [value.completed, value.failed, value.successful, value.blocked].every(Number.isInteger)
    && numeric(value.uptimePct) && numeric(value.averageResponseMs)
}
export function summary(value: unknown) {
  const data = value as Summary
  if (!stats(data) || !numeric(data.estimatedDowntimeMs) ||
    ![data.totalServices, data.blockedServiceCount, data.activeIncidentCount, data.resolvedIncidentCount,
      data.recoveredCount].every(Number.isInteger) ||
    !statuses.every(key => Number.isInteger(data.countsByStatus?.[key])) ||
    !Array.isArray(data.buckets) || !data.buckets.every(b => stats(b) && typeof b.start === 'string'))
    throw Error(malformed)
  return data
}
export function incident(value: unknown) {
  const row = value as Incident
  if (!row || !/^[a-f0-9]{24}$/.test(row.id) || typeof row.serviceName !== 'string'
    || !['OPEN', 'RESOLVED'].includes(row.status) || typeof row.openedAt !== 'string'
    || typeof row.firstFailureCode !== 'string' || !numeric(row.httpStatus)
    || !Number.isFinite(row.estimatedDurationMs) || !(row.resolvedAt === null || typeof row.resolvedAt === 'string')
    || !(row.resolution === null || ['RECOVERED', 'URL_CHANGED', 'DELETED'].includes(row.resolution)))
    throw Error(malformed)
  return row
}
export function page(value: unknown) {
  const data = value as { items: unknown[], nextCursor: string | null }
  if (!Array.isArray(data?.items) || !(data.nextCursor === null || typeof data.nextCursor === 'string'))
    throw Error(malformed)
  return { items: data.items.map(incident), nextCursor: data.nextCursor }
}

export type Access = { token: string, logout: (reason: string) => void, rows: Service[] }
export function useReport<T>({ token, logout, rows }: Access, path: string, parse: (value: unknown) => T) {
  const [state, setState] = useState<{ data?: T, error?: string }>({})
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setState({})
    async function load() {
      const response = await fetch(apiOrigin + '/api/' + path, {
        credentials: 'omit', redirect: 'error', headers: { Authorization: 'Bearer ' + token },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      })
      if (response.status === 401) return logout(expired)
      if (!response.ok) throw Error()
      const data = parse(await response.json())
      if (!controller.signal.aborted) setState({ data })
    }
    load().catch(() => {
      if (!controller.signal.aborted) setState({ error: 'Unable to load this report.' })
    })
    return () => controller.abort()
  }, [path, token, logout, rows, attempt, parse])
  return { ...state, retry: () => retry(attempt + 1) }
}
