import axios from 'axios'
import http from 'node:http'
import https from 'node:https'
import { once } from 'node:events'
import { Resolver } from 'node:dns/promises'
import { connect, isIP, BlockList } from 'node:net'
import { checkServerIdentity } from 'node:tls'
import { localDemo, targetUrl } from './serviceRules.ts'

export const failures = ['TIMEOUT', 'NETWORK', 'DNS', 'UNSAFE_TARGET', 'REDIRECT', 'HTTP'] as const
type Failure = typeof failures[number]
export type Outcome = {
  status: 'ONLINE' | 'DEGRADED' | 'OFFLINE', latencyMs: number | null,
  httpStatus: number | null, failureCode: Failure | null
}
export function classify(httpStatus: number, latencyMs: number): Outcome {
  const ok = httpStatus >= 200 && httpStatus < 300
  return { httpStatus, latencyMs, status: !ok ? 'OFFLINE' : latencyMs <= 2000 ? 'ONLINE' : 'DEGRADED',
    failureCode: ok ? null : 'HTTP' }
}

async function resolve(host: string, signal: AbortSignal) {
  const resolver = new Resolver()
  const cancel = () => resolver.cancel()
  signal.addEventListener('abort', cancel)
  function absent(error: NodeJS.ErrnoException) {
    if (error.code === 'ENODATA') return []
    throw error
  }
  try {
    return (await Promise.all([resolver.resolve4(host).catch(absent), resolver.resolve6(host).catch(absent)])).flat()
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
  }
}

export function publicAddress(ip: string) {
  const family = isIP(ip)
  if (!family || ip.includes('%')) return false
  // Canonicalize even expanded IPv6 and mapped literals before the range screen.
  return targetUrl.safeParse('http://' + (family === 6 ? '[' + ip + ']' : ip)).success
}

// Recognize only exact DNS64 duplicates of independently approved A records.
// Never dial a translation address, even if the AAAA answer arrived first.
function pinAnswer(addresses: string[]) {
  const direct: string[] = []
  const translated: string[] = []
  for (const ip of addresses) {
    if (publicAddress(ip)) direct.push(ip)
    else if (isIP(ip) === 6 && !ip.includes('%')) translated.push(ip)
    else return null
  }
  if (translated.length) {
    const duplicates = new Set(direct.filter(ip => isIP(ip) === 4)
      .map(ip => new URL('http://[64:ff9b::' + ip + ']/').hostname))
    for (const ip of translated) {
      if (!duplicates.has(new URL('http://[' + ip + ']/').hostname)) return null
    }
  }
  return direct[0]
}

export function pinnedOptions(url: URL, address: string) {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  return {
    protocol: url.protocol, hostname: address, port: url.port || (url.protocol === 'https:' ? 443 : 80),
    method: 'GET', path: url.pathname + url.search, agent: false as const,
    headers: { Host: url.host, 'User-Agent': 'CloudPulse/1.0', Connection: 'close', 'Accept-Encoding': 'identity' },
    maxHeaderSize: 16384, rejectUnauthorized: true, servername: isIP(host) ? '' : host,
    checkServerIdentity: (_name: string, cert: Parameters<typeof checkServerIdentity>[1]) =>
      checkServerIdentity(host, cert),
  }
}

async function headers(url: URL, address: string, signal: AbortSignal) {
  const options = pinnedOptions(url, address)
  if (address === '127.0.0.1' && localDemo(url.href)) {
    // Verify the connected TCP peer before HTTP can queue any request bytes.
    const socket = connect({ host: address, port: Number(url.port), signal })
    try {
      await once(socket, 'connect', { signal })
      if (socket.remoteAddress !== address || socket.remotePort !== Number(url.port)) throw Error('Peer mismatch')
      return await new Promise<{ status: number, location: string | undefined }>((resolve, reject) => {
        const req = http.request({ ...options, agent: undefined, createConnection: () => socket, signal }, res => {
          resolve({ status: res.statusCode ?? 0, location: res.headers.location })
          res.destroy()
        })
        req.on('error', reject)
        req.on('upgrade', () => reject(Error('Upgrade refused')))
        req.end()
      })
    } finally { socket.destroy() }
  }
  const client = url.protocol === 'https:' ? https : http
  const transport = {
    request(_options: unknown, receive: (res: http.IncomingMessage) => void) {
      const req = client.request({ ...options, signal }, receive)
      req.on('socket', socket => {
        socket.prependOnceListener('connect', () => {
          const allowed = new BlockList()
          allowed.addAddress(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')
          const peer = socket.remoteAddress
          if (!peer || !allowed.check(peer, isIP(peer) === 6 ? 'ipv6' : 'ipv4')) req.destroy(Error('Peer mismatch'))
        })
      })
      req.on('upgrade', (_response, socket) => { socket.destroy(); req.destroy(Error('Upgrade refused')) })
      return req
    },
  }
  const result = await axios.get<http.IncomingMessage>(url.href, {
    adapter: 'http', transport, proxy: false, maxRedirects: 0, decompress: false,
    signal, responseType: 'stream', validateStatus: () => true,
  })
  result.data.destroy()
  return { status: result.status, location: result.data.headers.location }
}

type IO = { resolve: typeof resolve, headers: typeof headers, now: () => number }
const network = { resolve, headers, now: () => performance.now() }
export async function probe(raw: string, io: IO = network): Promise<Outcome> {
  const start = io.now()
  const controller = new AbortController()
  const signal = controller.signal
  const timer = setTimeout(() => controller.abort(), 10000)
  const timeout = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(Error())))
  let lastStatus: number | null = null
  const failed = (failureCode: Failure, httpStatus: number | null = lastStatus): Outcome =>
    ({ status: 'OFFLINE', latencyMs: null, httpStatus, failureCode })
  const late = () => signal.aborted || io.now() - start >= 10000
  let stage: Failure = 'DNS'
  try {
    for (let hop = 0; ; hop++) {
      const demo = localDemo(raw)
      if (demo && hop !== 0) return failed('UNSAFE_TARGET')
      const parsed = targetUrl.safeParse(raw)
      if (!parsed.success) return failed('UNSAFE_TARGET')
      const url = new URL(parsed.data)
      const host = url.hostname.replace(/^\[|\]$/g, '')
      stage = 'DNS'
      const addresses = isIP(host) ? [host] : await Promise.race([io.resolve(host, signal), timeout])
      if (late()) return failed('TIMEOUT')
      if (!addresses.length) return failed('DNS')
      const address = demo ? '127.0.0.1' : pinAnswer(addresses)
      if (!address) return failed('UNSAFE_TARGET')
      if (late()) return failed('TIMEOUT')
      stage = 'NETWORK'
      const { status, location } = await Promise.race([io.headers(url, address, signal), timeout])
      lastStatus = status
      const elapsed = io.now() - start
      if (signal.aborted || elapsed >= 10000) return failed('TIMEOUT')
      if (status < 300 || status >= 400) return classify(status, elapsed)
      if (demo) return failed('REDIRECT', status)
      const next = location && URL.parse(location, url)
      if (hop === 3 || ![301, 302, 303, 307, 308].includes(status) || !next ||
          /[\s\\#\p{Cc}]/u.test(location!) || /^(?:https?:)?\/\/[^/?#]*@/i.test(location!))
        return failed('REDIRECT', status)
      raw = next.href
    }
  } catch {
    return failed(late() ? 'TIMEOUT' : stage)
  } finally { clearTimeout(timer) }
}
