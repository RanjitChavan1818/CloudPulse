import mongoose from 'mongoose'

mongoose.set('autoIndex', false)
mongoose.set('autoCreate', false)

export function connected() {
  return mongoose.connection.readyState === 1
}


export function databaseReason(error: unknown) {
  const code = (error as NodeJS.ErrnoException | null)?.code
  if (['ENOTFOUND', 'EAI_AGAIN', 'ESERVFAIL', 'ETIMEOUT', 'ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET'].includes(code ?? '')) return 'DNS or network failure'
  if (Number.isInteger(code)) {
    switch (Number(code)) {
      case 18: return 'authentication failed'
      case 13: return 'permission denied'
      case 50: return 'query deadline exceeded'
      case 11000: return 'duplicate key'
    }
  }
  switch (error instanceof Error ? error.name : '') {
    case 'MongoServerSelectionError':
    case 'MongooseServerSelectionError': {
      const reason = (error as { reason?: { servers?: Map<string, { error?: unknown }> } }).reason
      const failures = new Set<string>()
      if (reason?.servers instanceof Map) {
        for (const server of reason.servers.values()) {
          const failure = server?.error
          if (!(failure instanceof Error)) continue
          if (failure.name === 'MongoNetworkTimeoutError') failures.add('network timeout')
          else if (failure.name === 'MongoNetworkError') failures.add('network failure')
          else if (failure.name === 'MongoServerError') failures.add('server error')
        }
      }
      return failures.size ? 'server selection failed (' + [...failures].join(', ') + ')' : 'server selection failed'
    }
    case 'MongoNetworkTimeoutError': return 'network timeout'
    case 'MongoNetworkError': return 'network failure'
    case 'MongoNotConnectedError': return 'disconnected'
    case 'MongoServerError': return 'server error'
    default: return 'unclassified failure'
  }
}

mongoose.connection.on('error', error => console.error('Database connection error', databaseReason(error)))
mongoose.connection.on('disconnected', () => console.warn('Database disconnected'))
mongoose.connection.on('reconnected', () => console.info('Database reconnected'))

export async function connect(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000, connectTimeoutMS: 8000 })
}

export function initializeDatabase(initialize: () => Promise<void>, onReady: () => void) {
  let stopped = false
  let retry: NodeJS.Timeout | undefined
  let delay = 5000
  async function attempt() {
    try {
      await initialize()
    } catch (error) {
      if (stopped) return
      console.error('Database initialization failed', databaseReason(error), 'retry in ms', delay)
      retry = setTimeout(attempt, delay)
      delay = Math.min(delay * 2, 60000)
      return
    }
    if (!stopped) onReady()
  }
  void attempt()
  return () => {
    stopped = true
    clearTimeout(retry)
  }
}
