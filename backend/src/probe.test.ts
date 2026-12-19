import http from 'node:http'
import { PassThrough, Writable } from 'node:stream'
import { targetUrl, createInput, patchInput } from './serviceRules.ts'
import { afterEach, expect, it, vi } from 'vitest'
import { classify, pinnedOptions, probe, publicAddress } from './probe.ts'

const url = 'https://example.org/path'
const ip = '93.184.216.34'
const io = () => ({
  now: vi.fn(() => 0),
  resolve: vi.fn(async () => [ip]),
  headers: vi.fn(async () => ({ status: 200, location: undefined as string | undefined })),
})

it('uses full precision and includes the 2000ms boundary', () => {
  expect(classify(200, 2000).status).toBe('ONLINE')
  expect(classify(299, 2001).status).toBe('DEGRADED')
  expect(classify(204, 2000.01).status).toBe('DEGRADED')
  for (const code of [400, 404, 500, 503])
    expect(classify(code, 1)).toMatchObject({ status: 'OFFLINE', failureCode: 'HTTP', httpStatus: code })
})

it('fails closed on every nonpublic answer and normalizes literals', async () => {
  const net = io()
  for (const host of ['127.1', '2130706433', '0x7f000001', '169.254.169.254', '[::1]',
    '[::ffff:7f00:1]', '[fc00::1]', '192.168.1.1', 'localhost', 'user@example.org'])
    expect((await probe('https://' + host, net)).failureCode).toBe('UNSAFE_TARGET')
  for (const address of ['10.1.1.1', '100.64.0.2', '::ffff:10.0.0.1', 'fe80::1', '::',
    '2001:db8::1', '2002::1', '224.0.0.1', 'ff02::1', '240.0.0.2', '192.0.2.1', 'not-an-ip']) {
    net.resolve.mockResolvedValueOnce([ip, address])
    expect((await probe(url, net)).failureCode).toBe('UNSAFE_TARGET')
  }
  expect(publicAddress('2606:4700:4700::1111')).toBe(true)
  expect(net.headers).not.toHaveBeenCalled()
})

it('pins the vetted address while preserving TLS and Host, and revalidates each hop', async () => {
  const net = io()
  net.resolve.mockResolvedValueOnce([ip]).mockResolvedValueOnce(['127.0.0.1'])
  net.headers.mockResolvedValueOnce({ status: 302, location: '/next' })
  expect((await probe(url, net)).failureCode).toBe('UNSAFE_TARGET')
  expect(net.headers).toHaveBeenCalledExactlyOnceWith(new URL(url), ip, expect.any(AbortSignal))
  expect(pinnedOptions(new URL(url), ip)).toMatchObject({
    hostname: ip, headers: { Host: 'example.org', 'User-Agent': 'CloudPulse/1.0' }, servername: 'example.org',
    rejectUnauthorized: true, path: '/path', agent: false,
  })
})

it('measures redirects under one deadline and bounds redirect loops', async () => {
  const net = io()
  net.headers.mockResolvedValueOnce({ status: 301, location: '/new' })
  net.now.mockReturnValueOnce(0).mockReturnValue(2001)
  expect(await probe(url, net)).toMatchObject({ status: 'DEGRADED', latencyMs: 2001 })
  net.headers.mockClear().mockResolvedValue({ status: 307, location: '/loop' })
  expect((await probe(url, net)).failureCode).toBe('REDIRECT')
  expect(net.headers).toHaveBeenCalledTimes(4)
  net.headers.mockResolvedValueOnce({ status: 302, location: 'http://localhost/' })
  expect((await probe(url, net)).failureCode).toBe('UNSAFE_TARGET')
})

it('sanitizes DNS and network errors, including an empty answer set', async () => {
  const net = io()
  net.resolve.mockRejectedValueOnce(Error('private')).mockResolvedValueOnce([])
  for (let i = 0; i < 2; i++) expect(await probe(url, net)).toEqual({
    status: 'OFFLINE', latencyMs: null, httpStatus: null, failureCode: 'DNS',
  })
  net.headers.mockRejectedValueOnce(Error('private'))
  expect((await probe(url, net)).failureCode).toBe('NETWORK')
})

it('aborts a stalled DNS or HTTP operation at ten seconds', async () => {
  vi.useFakeTimers()
  try {
    for (const stage of ['resolve', 'headers'] as const) {
      const net = io()
      net[stage].mockImplementationOnce(() => new Promise<never>(() => {}))
      const result = probe(url, net)
      await vi.advanceTimersByTimeAsync(10000)
      expect(await result).toMatchObject({ status: 'OFFLINE', latencyMs: null, failureCode: 'TIMEOUT' })
    }
  } finally { vi.useRealTimers() }
})

it('runs Axios through the pinned transport and closes a streaming body at headers', async () => {
  const response = Object.assign(new PassThrough(), {
    statusCode: 200, headers: { 'content-length': '1000000000' },
  })
  const request = vi.spyOn(http, 'request').mockImplementation(((options: http.RequestOptions,
    callback: (res: typeof response) => void) => {
    const stream = new Writable({ autoDestroy: false, write(_data, _encoding, done) { done() } })
    Object.assign(stream, { setTimeout: vi.fn() })
    stream.once('finish', () => callback(response))
    return stream
  }) as unknown as typeof http.request)
  try {
    const result = await probe('http://' + ip + '/test')
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'GET', hostname: ip, path: '/test', maxHeaderSize: 16384,
    }), expect.any(Function))
    expect(result.status).toBe('ONLINE')
    expect(response.destroyed).toBe(true)
  } finally { request.mockRestore() }
})

it('recognizes exact DNS64 duplicates in either order and pins only the public A record', async () => {
  for (const [address, alias] of [
    ['20.207.73.85', '64:ff9b::14cf:4955'],
    ['142.251.156.119', '0064:FF9B:0000:0000:0000:0000:8EFB:9C77'],
    [ip, '64:ff9b::' + ip],
  ]) {
    for (const answers of [[address, alias], [alias, address]]) {
      const net = io()
      net.resolve.mockResolvedValue(answers)
      expect(publicAddress(alias)).toBe(false)
      expect((await probe(url, net)).status).toBe('ONLINE')
      expect(net.headers).toHaveBeenCalledExactlyOnceWith(new URL(url), address, expect.any(AbortSignal))
    }
  }
})

it('rejects unmatched translation, mapped, private and mixed records including after redirects', async () => {
  const alias = '64:ff9b::' + ip
  for (const answers of [[alias], [ip, '64:ff9b::8.8.8.8'], [ip, '64:ff9b:1::' + ip],
    [ip, '::ffff:' + ip], [ip, alias, '10.0.0.1'], [ip, alias, 'fd00::1'],
    [ip, '64:ff9b::127.0.0.1'], [ip, '169.254.169.254', '64:ff9b::169.254.169.254']]) {
    const net = io()
    net.resolve.mockResolvedValueOnce([ip, alias]).mockResolvedValueOnce(answers)
    net.headers.mockResolvedValueOnce({ status: 302, location: '/next' })
    expect((await probe(url, net)).failureCode).toBe('UNSAFE_TARGET')
    expect(net.headers).toHaveBeenCalledTimes(1)
  }
  expect((await probe('https://[' + alias + ']/', io())).failureCode).toBe('UNSAFE_TARGET')
})

it('records an early gateway timeout response as HTTP, distinct from the local deadline', async () => {
  const net = io()
  net.headers.mockResolvedValueOnce({ status: 504, location: undefined })
  net.now.mockReturnValueOnce(0).mockReturnValue(1193)
  expect(await probe(url, net)).toEqual({
    httpStatus: 504, latencyMs: 1193, status: 'OFFLINE', failureCode: 'HTTP',
  })
})

afterEach(() => { vi.unstubAllEnvs() })
const local = 'http://127.0.0.1:5001/health'

it('requires both explicit development mode and opt-in for stored and new targets', async () => {
  for (const [mode, flag] of [['production','true'], ['test','true'], [undefined,'true'], ['development',undefined], ['development','false']]) {
    vi.stubEnv('NODE_ENV', mode).stubEnv('ENABLE_LOCAL_DEMO', flag)
    expect(targetUrl.safeParse(local).success).toBe(false)
    expect((await probe(local, io())).failureCode).toBe('UNSAFE_TARGET')
  }
})

it('refuses the demo on Render even if development flags are supplied', async () => {
  vi.stubEnv('RENDER', 'true').stubEnv('NODE_ENV', 'development')
    .stubEnv('ENABLE_LOCAL_DEMO', 'true').stubEnv('DEMO_PORT', '5001')
  const net = io()
  expect(targetUrl.safeParse(local).success).toBe(false)
  expect((await probe(local, net)).failureCode).toBe('UNSAFE_TARGET')
  expect(net.headers).not.toHaveBeenCalled()
})

it('only permits exact demo paths on the configured IPv4 socket', async () => {
  vi.stubEnv('NODE_ENV','development').stubEnv('ENABLE_LOCAL_DEMO','true').stubEnv('DEMO_PORT','5501')
  const base = 'http://127.0.0.1:5501/'
  const net = io()
  for (const path of ['success','error','unavailable','slow','timeout','health']) {
    expect(createInput.safeParse({ url: base + path, name: 'Demo', kind: 'API' }).success).toBe(true)
    expect((await probe(base + path, net)).status).toBe('ONLINE')
  }
  expect(net.resolve).not.toHaveBeenCalled()
  expect(net.headers).toHaveBeenCalledWith(new URL(base+'health'), '127.0.0.1', expect.any(AbortSignal))
  for (const raw of [local, ...['control','health?x','health#','health/','../health','%68ealth','health '].map(p => base+p),
    ...['localhost','127.1','127.0.0.2','2130706433','[::1]','192.168.1.1','x@127.0.0.1'].map(h => 'http://'+h+':5501/health'),
    'https://127.0.0.1:5501/health']) {
    expect(patchInput.safeParse({url:raw}).success).toBe(false)
    expect((await probe(raw,net)).failureCode).toBe('UNSAFE_TARGET')
  }
  expect(net.headers).toHaveBeenCalledTimes(6)
  expect(publicAddress('127.0.0.1')).toBe(false)
})

it('blocks redirects both ways and mixed DNS even in demo mode', async () => {
  vi.stubEnv('NODE_ENV','development').stubEnv('ENABLE_LOCAL_DEMO','true').stubEnv('DEMO_PORT','5001')
  const net = io()
  net.headers.mockResolvedValueOnce({status:302,location:url}).mockResolvedValueOnce({status:302,location:local})
  expect((await probe(local,net)).failureCode).toBe('REDIRECT')
  expect((await probe(url,net)).failureCode).toBe('UNSAFE_TARGET')
  net.resolve.mockResolvedValue([ip,'127.0.0.1'])
  expect((await probe(url,net)).failureCode).toBe('UNSAFE_TARGET')
  expect(net.headers).toHaveBeenCalledTimes(2)
})
