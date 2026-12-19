import { apiOrigin } from './session'
import { useEffect, useState } from 'react'
import { Activity, RefreshCw } from 'lucide-react'

async function status() {
  const response = await fetch(apiOrigin + '/api/health', { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(10000) })
  const body: unknown = await response.json()
  if (body && typeof body === 'object' && 'backend' in body && body.backend === 'ok' && 'database' in body) {
    if (response.status === 200 && body.database === 'connected') return 'API online · Database connected'
    if (response.status === 503 && body.database === 'disconnected') return 'API online · Database disconnected'
  }
  throw Error()
}

export function Health() {
  const [message, setMessage] = useState('')
  function refresh() {
    setMessage('')
    status().then(setMessage).catch(() => setMessage('Health check unavailable'))
  }
  useEffect(refresh, [])
  return <main className="mx-auto max-w-xl px-6 pt-[18vh]">
    <h1 className="flex items-center gap-3 text-3xl font-bold tracking-tight">
      <Activity aria-hidden className="text-teal-600" size={36}/> CloudPulse
    </h1>
    <section className="mt-8 rounded-2xl border border-slate-500/30 bg-white/5 p-7">
      <h2 className="text-sm font-semibold uppercase tracking-widest">System health</h2>
      <p role="status" className="my-5 text-xl">{message || 'Checking connectivity…'}</p>
      <button onClick={refresh} disabled={!message}
        className="flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-500">
        <RefreshCw size={16} aria-hidden/> Check again
      </button>
    </section>
  </main>
}
