import { z } from 'zod'
import { createDemo } from './app.ts'

if (process.env.RENDER === 'true' || process.env.NODE_ENV === 'production') throw Error('Local demo unavailable in production')
const port = z.coerce.number().int().min(1024).max(65535).default(5001).parse(process.env.DEMO_PORT)
createDemo(port).listen(port, '127.0.0.1', () => {
  console.info('CloudPulse demo controls at http://127.0.0.1:' + port + '/control')
})
