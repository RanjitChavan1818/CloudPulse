import { apiOrigin, expired } from './session.ts'

export const statuses = ['PENDING', 'PAUSED', 'ONLINE', 'DEGRADED', 'OFFLINE'] as const
export type Service = {
  id: string, name: string, url: string, kind: 'WEBSITE' | 'API', description: string,
  blocked: boolean, monitoringEnabled: boolean, status: typeof statuses[number],
  latencyMs: number | null, lastCheckedAt: string | null, createdAt: string, updatedAt: string
}
type Fields = Pick<Service, 'name' | 'url' | 'kind' | 'description'>
const malformed = 'Unexpected service response. Refresh and try again.'

function service(value: unknown): Service {
  const row = value as Partial<Service> | null
  if (!row || typeof row.id !== 'string' || !/^[a-f0-9]{24}$/.test(row.id) ||
    typeof row.name !== 'string' || typeof row.url !== 'string' || typeof row.description !== 'string' ||
    typeof row.blocked !== 'boolean' || !row.status || !statuses.includes(row.status) || !['WEBSITE', 'API'].includes(row.kind ?? '') ||
    (row.latencyMs !== null && typeof row.latencyMs !== 'number') || typeof row.monitoringEnabled !== 'boolean' || typeof row.createdAt !== 'string' ||
    typeof row.updatedAt !== 'string' || (row.lastCheckedAt !== null && typeof row.lastCheckedAt !== 'string'))
    throw Error(malformed)
  return row as Service
}

export type Sample = Pick<Service, 'status' | 'latencyMs' | 'id'> & {
  runId: string, checkedAt: string, trigger: string, failureCode: string | null, httpStatus: number | null
}
export type HistoryPage = { items: Sample[], nextCursor: string | null }

function page(value: unknown): HistoryPage {
  const data = value as Partial<HistoryPage> | null
  if (!data || !Array.isArray(data.items) || data.items.length > 10 ||
    !(data.nextCursor === null || typeof data.nextCursor === 'string') ||
    !data.items.every(item => item && typeof item.id === 'string' && typeof item.checkedAt === 'string'
      && typeof item.runId === 'string' && typeof item.trigger === 'string' && statuses.includes(item.status)
      && (item.httpStatus === null || typeof item.httpStatus === 'number')
      && (item.failureCode === null || typeof item.failureCode === 'string')
      && (item.latencyMs === null || typeof item.latencyMs === 'number'))) throw Error(malformed)
  return { items: data.items, nextCursor: data.nextCursor }
}

export function serviceApi(token: string) {
  async function call(method: string, id?: string, data?: Fields | { paused: boolean }, suffix = ''): Promise<unknown> {
    if (id !== undefined && !/^[a-f0-9]{24}$/i.test(id)) throw Error('Invalid service ID.')
    const response = await fetch(apiOrigin + '/api/services' + (id ? '/' + id : '') + suffix, {
      method, credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + token, ...(data && { 'Content-Type': 'application/json' }) },
      body: JSON.stringify(data),
    })
    if (response.status === 204) return
    if (response.ok) return response.json()
    if (suffix && response.status === 409) {
      const data = await response.json()
      throw Error(data.error === 'PAUSED' ? 'Resume the service first.' : 'A check is already running. Refresh shortly.')
    }
    if (suffix && response.status === 503) throw Error('Monitoring is busy. Please retry shortly.')
    const errors: Record<number, string> = {
      400: 'Check the service name and HTTP or HTTPS URL. Remove any URL fragment.',
      401: expired, 404: 'Service not found. Return to Services to refresh the list.',
      409: 'You have reached the 20-service limit. Delete a service to make room.',
      422: 'Use a public URL without credentials on port 80 or 443.',
      429: 'Too many requests. Please wait a minute and try again.',
    }
    throw Error(errors[response.status] ?? 'Service request failed. Please try again.')
  }
  return {
    async check(id: string) {
      const result = await call('POST', id, undefined, '/checks')
      if (!result || typeof result !== 'object' || !('runId' in result) || typeof result.runId !== 'string')
        throw Error(malformed)
      return result.runId
    },
    async hasResult(id: string, runId: string) {
      const recent = await this.history(id, '')
      return recent.items.some(sample => sample.runId === runId && sample.trigger === 'MANUAL')
    },
    async history(id: string, cursor: string) {
      return page(await call('GET', id, undefined, '/checks?limit=10' +
        (cursor ? '&cursor=' + encodeURIComponent(cursor) : '')))
    },
    async list() {
      const result = await call('GET')
      if (!result || typeof result !== 'object' || !('items' in result) || !Array.isArray(result.items))
        throw Error(malformed)
      return result.items.map(service)
    },
    get: async (id: string) => service(await call('GET', id)),
    save: async (fields: Fields, id?: string) => service(await call(id ? 'PATCH' : 'POST', id, fields)),
    pause: async (id: string, paused: boolean) => service(await call('PATCH', id, { paused })),
    remove: (id: string) => call('DELETE', id),
  }
}
