import { BlockList, isIPv4 } from 'node:net'
import { z } from 'zod'

export const statuses = ['PENDING', 'ONLINE', 'OFFLINE', 'DEGRADED', 'PAUSED'] as const
export const kinds = ['WEBSITE', 'API'] as const
export const cap = 20
export const identifier = z.string().regex(/^[0-9a-f]{24}$/i)
const blocked = new BlockList()
for (const range of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24',
  '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24',
  '224.0.0.0/4', '240.0.0.0/4', '168.63.129.16/32',
]) {
  const [network, prefix] = range.split('/')
  blocked.addSubnet(network, Number(prefix))
}

// Accept global unicast IPv6 only. Exclude transition, special-purpose and documentation ranges.
const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')
blocked.addSubnet('2001::', 23, 'ipv6')
blocked.addSubnet('2001:db8::', 32, 'ipv6')
blocked.addSubnet('2002::', 16, 'ipv6')
blocked.addSubnet('3fff::', 20, 'ipv6')
function unsafeV6(host: string) {
  const ip = host.slice(1, -1)
  return !globalV6.check(ip, 'ipv6') || blocked.check(ip, 'ipv6')
}

// Match the original spelling before URL canonicalization. Never use for DNS answers.
export function localDemo(raw: string) {
  if (process.env.RENDER === 'true' || process.env.NODE_ENV !== 'development' || process.env.ENABLE_LOCAL_DEMO !== 'true') return false
  const port = Number(process.env.DEMO_PORT ?? 5001)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return false
  return ['success', 'error', 'unavailable', 'slow', 'timeout', 'health']
    .some(path => raw === 'http://127.0.0.1:' + port + '/' + path)
}

// Apply to stored URLs and again at every hop, including each DNS answer.
function target(raw: string, ctx: z.RefinementCtx) {
  if (localDemo(raw)) return raw
  raw = raw.trim()
  const url = URL.parse(raw)
  if (!url || !/^https?:\/\/[^/?#]/i.test(raw) || /[\s\\#\p{Cc}]/u.test(raw) ||
      url.href.length > 2048) {
    ctx.addIssue({ code: 'custom', message: 'INVALID_INPUT' })
    return z.NEVER
  }
  const host = url.hostname.replace(/\.$/, '')
  const unsafe = url.username || url.password || /^https?:\/\/[^/?#]*@/i.test(raw) ||
    (url.port && !['80', '443'].includes(url.port)) ||
    (isIPv4(host) ? blocked.check(host) : host.startsWith('[')
      ? unsafeV6(host)
      : host.length > 253 || !host.includes('.') ||
        host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
        /(?:^|\.)(localhost|local|internal|lan|home|arpa|invalid|onion|test)$/.test(host))
  if (unsafe) {
    ctx.addIssue({ code: 'custom', message: 'UNSAFE_TARGET' })
    return z.NEVER
  }
  return url.href
}

export const targetUrl = z.string().max(2048).transform(target)
export const createInput = z.strictObject({
  name: z.string().trim().min(1).max(100),
  kind: z.enum(kinds),
  url: targetUrl,
  description: z.string().trim().max(500).optional(),
})
export const patchInput = createInput.partial().extend({ paused: z.boolean().optional() })
  .refine(value => Object.keys(value).length > 0)

export const cursor = z.string().max(128).regex(/^[\w-]+$/).transform(value =>
  Buffer.from(value, 'base64url').toString().split('|')).pipe(z.tuple([z.iso.datetime({ precision: 3 }), identifier]))
export const listInput = z.strictObject({
  status: z.enum(statuses).optional(),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).transform(Number).pipe(z.number().max(100)).default(20),
  cursor: cursor.optional(),
})
export type Create = z.infer<typeof createInput>
export type Patch = z.infer<typeof patchInput>
export type List = z.infer<typeof listInput>

export function changes(row: { url: string, monitoringEnabled: boolean }, patch: Patch) {
  const { paused, ...details } = patch
  const monitoringEnabled = paused === undefined ? row.monitoringEnabled : !paused
  const changed = details.url !== undefined && details.url !== row.url
  if (!changed && monitoringEnabled === row.monitoringEnabled) return details
  return {
    ...details, monitoringEnabled, status: monitoringEnabled ? 'PENDING' as const : 'PAUSED' as const,
    ...(changed || monitoringEnabled ? { lastCheckedAt: null, latencyMs: null } : {}),
  }
}
