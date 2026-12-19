import { date, Badge, Loading } from '@/components/ui/controls'
import { useEffect, useState } from 'react'
import { serviceApi, type HistoryPage } from './serviceApi'

export function duration(ms: number | null) {
  return ms === null ? 'No response time' : ms.toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' ms'
}

export function CheckHistory({ api, id, handle }: {
  api: ReturnType<typeof serviceApi>, id: string, handle: (error: unknown) => void
}) {
  const [cursor, move] = useState('')
  const [page, show] = useState<HistoryPage>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    let active = true
    api.history(id, cursor).then(value => { if (active) show(value) }).catch(error => {
      if (active) { fail(true); handle(error) }
    })
    return () => { active = false }
  }, [api, id, cursor, handle])
  function load(value: string) {
    show(undefined)
    move(value)
  }
  return <section className="mt-7">
    <h2 className="text-lg font-semibold">Check history</h2>
    <p className="muted text-sm mb-3">Last 24 hours · Local time</p>
    {failed ? <p role="alert">History unavailable. Refresh to retry.</p>
      : !page ? <Loading label="Loading history"/> : <>
        {!page.items.length && <p>No checks in this period.</p>}
        <ol>{page.items.map(item => <li key={item.id} className="sample">
          <time dateTime={item.checkedAt}>{date(item.checkedAt)}</time>
          <Badge status={item.failureCode === 'UNSAFE_TARGET' ? 'BLOCKED' : item.status}/>
          <span>{item.trigger}</span><span>{duration(item.latencyMs)}</span>
          <span>{[item.httpStatus && 'HTTP ' + item.httpStatus, item.failureCode !== 'HTTP' && item.failureCode?.replaceAll('_', ' ')].filter(Boolean).join(' · ')}</span>
        </li>)}</ol>
        <div className="actions flex gap-2 mt-4">
          {cursor && <button onClick={() => load('')}>Latest</button>}
          {page.nextCursor && <button onClick={() => load(page.nextCursor!)}>Older checks</button>}
        </div>
      </>}
  </section>
}
