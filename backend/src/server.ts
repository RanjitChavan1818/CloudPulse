import { Incident } from './incidents.ts'
import mongoose from 'mongoose'
import { HealthCheck, retentionDays, checkStore } from './checks.ts'
import { monitor } from './monitor.ts'
import { Service } from './services.ts'
import { User, users } from './users.ts'
import { authService } from './auth.ts'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { createApp } from './app.ts'
import { connect, connected, databaseReason, initializeDatabase } from './database.ts'

async function start() {
  const onRender = process.env.RENDER === 'true'
  // Fail before local configuration can be loaded on a hosted instance.
  if (onRender && process.env.NODE_ENV !== 'production') throw Error('Render requires production mode')
  try {
    if (process.env.NODE_ENV !== 'production') process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const config = z.object({
    ENABLE_LOCAL_DEMO: z.enum(['true','false']).default('false'),
    DEMO_PORT: z.coerce.number().int().min(1024).max(65535).default(5001),
    MONITOR_INTERVAL_MS: z.coerce.number().int().min(5000).max(86400000).default(300000),
    MONITOR_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(8),
    HEALTH_CHECK_RETENTION_DAYS: z.coerce.number().pipe(z.literal(retentionDays)).default(retentionDays),
    REQUEST_TIMEOUT_MS: z.coerce.number().pipe(z.literal(10000)).default(10000),
    SLOW_RESPONSE_THRESHOLD_MS: z.coerce.number().pipe(z.literal(2000)).default(2000),
    JWT_SECRET: z.string().trim().min(32),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\/.+/),
    CLIENT_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  }).parse(process.env)
  if (config.ENABLE_LOCAL_DEMO === 'true' && process.env.NODE_ENV !== 'development') {
    throw Error('Demo requires explicit development mode')
  }
  if (config.NODE_ENV === 'production' && config.CLIENT_ORIGIN) {
    const client = new URL(config.CLIENT_ORIGIN)
    if (client.protocol !== 'https:' || config.CLIENT_ORIGIN !== client.origin)
      throw Error('Production client must be a canonical HTTPS origin')
  }
  if (process.argv.includes('--check-monitoring')) {
    try {
      await connect(config.MONGODB_URI)
      await mongoose.connection.db!.command({ ping: 1 })
      console.info('Database ping succeeded')
      await checkStore.due([], config.MONITOR_CONCURRENCY * 3)
      console.info('Read-only monitoring scan succeeded')
      const indexes = await Service.listIndexes()
      console.info('Scheduler indexes', {
        due: indexes.some(i => i.key.nextCheckAt === 1 && i.partialFilterExpression?.monitoringEnabled === true),
        lease: indexes.some(i => i.key.leaseUntil === 1 && i.sparse),
      })
    } catch (error) {
      console.error('Monitoring diagnostic failed', databaseReason(error))
      process.exitCode = 1
    } finally {
      await mongoose.disconnect()
    }
    return
  }
  const origin = config.CLIENT_ORIGIN
    ? new URL(config.CLIENT_ORIGIN).origin
    : config.NODE_ENV === 'development' && 'http://localhost:5173'
  let indexed = false
  let serviceIndexed = false
  const ready = () => serviceIndexed && connected()
  const engine = monitor(config.MONITOR_CONCURRENCY, config.MONITOR_INTERVAL_MS, ready)
  let cancelInitialization: (() => void) | undefined
  let closing = false
  const server = createApp(connected, origin, authService(users, config.JWT_SECRET),
    () => indexed && connected(), ready, engine)
    .listen({ port: config.PORT, host: onRender ? '0.0.0.0' : undefined })
    .on('listening', () => {
      console.log('CloudPulse API listening')
      if (closing) return
      cancelInitialization = initializeDatabase(async () => {
        if (!connected()) await connect(config.MONGODB_URI)
        await User.createIndexes()
        indexed = true
        await Service.createIndexes()
        await HealthCheck.createIndexes()
        await Incident.createIndexes()
      }, () => {
        serviceIndexed = true
        engine.start()
      })
    })
    .on('error', () => {
      console.error('Unable to bind API port')
      process.exit(1)
    })
  async function shutdown() {
    if (closing) return
    closing = true
    cancelInitialization?.()
    const deadline = setTimeout(() => process.exit(1), 30000)
    deadline.unref()
    const drained = new Promise<void>(resolve => server.close(() => resolve()))
    await Promise.all([drained, engine.stop()])
    await mongoose.disconnect()
  }
  for (const event of ['SIGTERM', 'SIGINT']) process.once(event, () => {
    void shutdown().catch(() => process.exit(1))
  })
}

start().catch(() => {
  console.error('Startup failed. Check server configuration.')
  process.exit(1)
})
