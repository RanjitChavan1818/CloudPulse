import { Badge, Button, Loading, date } from '@/components/ui/controls'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom'
import { Braces, Globe, Plus, Search, Layers, RefreshCw, Play, Pause, Pencil, Trash2, ScanLine } from 'lucide-react'
import { serviceApi, statuses, type Service } from './serviceApi'
import { CheckHistory, duration } from './checkHistory'
import { expired } from './session'

const Reports = lazy(() => import('./reports'))

type DialogState = { mode: 'add' } | { mode: 'edit' | 'delete', row: Service }
type Props = { token: string, logout: (reason?: string) => void }

export function Services(props: Props) {
  const { id } = useParams()
  return <Workspace key={id ?? 'list'} {...props} id={id}/>
}

function Workspace({ token, logout, id }: Props & { id?: string }) {
  const api = useMemo(() => serviceApi(token), [token])
  const navigate = useNavigate()
  const [rows, setRows] = useState<Service[]>()
  const [updated, setUpdated] = useState('')
  const [attempt, retry] = useState(0)
  const [range, setRange] = useState('24h')
  const [query, search] = useState('')
  const [status, filter] = useState('')
  const location = useLocation()
  const [notice, notify] = useState(location.state?.deleted ? 'Service deleted.' : '')
  useEffect(() => {
    if (location.state?.deleted) navigate(location.pathname, { replace: true, state: null })
  }, [location, navigate])
  const [error, fail] = useState('')
  const [checking, setChecking] = useState('')
  const [busy, lock] = useState(false)
  const [modal, setModal] = useState<DialogState>()
  const dialog = useRef<HTMLDialogElement>(null)
  const active = useRef(true)
  const handle = useCallback((reason: unknown) => {
    if (reason instanceof Error && reason.message === expired) logout(expired)
    else fail(reason instanceof Error && reason.name === 'Error' ? reason.message : 'Request failed. Refresh to check for changes.')
  }, [logout])
  useEffect(() => {
    let current = true
    active.current = true
    const request = id ? api.get(id).then(row => [row]) : api.list()
    request.then(data => { if (current) { setRows(data); setUpdated(new Date().toISOString()) } })
      .catch(reason => { if (current) handle(reason) })
    return () => { current = false; active.current = false }
  }, [api, id, attempt, handle])
  useEffect(() => {
    if (modal) dialog.current?.showModal()
  }, [modal])

  async function check(row: Service) {
    lock(true)
    setChecking(row.id)
    fail('')
    notify('')
    try {
      const runId = await api.check(row.id)
      for (const wait of [1500, 2500, 4000, 5000]) {
        await new Promise(resolve => setTimeout(resolve, wait))
        if (!active.current) return
        // A newer scheduled sample may already exist when the manual run starts.
        const completed = await api.hasResult(row.id, runId)
        if (!active.current) return
        if (!completed) continue
        const latest = await api.get(row.id)
        if (!active.current) return
        setRows(list => list?.map(item => item.id === latest.id ? latest : item))
        notify('Manual check completed.')
        return
      }
      notify('Check requested. Refresh for the latest result.')
    } catch (reason) { if (active.current) handle(reason) }
    finally { setChecking(''); lock(false) }
  }
  function open(value?: DialogState) {
    fail('')
    notify('')
    if (!value) dialog.current?.close()
    setModal(value)
  }
  async function change(request: () => Promise<Service | undefined>, message: string, removed?: string) {
    if (busy) return
    lock(true)
    fail('')
    notify('')
    try {
      const updated = await request()
      if (!active.current) return
      if (updated) {
        setRows(list => list?.some(row => row.id === updated.id)
          ? list.map(row => row.id === updated.id ? updated : row) : [updated, ...(list ?? [])])
        if (modal?.mode === 'add') { search(''); filter('') }
      } else if (removed) {
        setRows(list => list?.filter(row => row.id !== removed))
        if (id) navigate('/services', { replace: true, state: { deleted: true } })
      }
      dialog.current?.close()
      setModal(undefined)
      notify(message)
    } catch (reason) { if (active.current) handle(reason) }
    finally { lock(false) }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!modal) return
    if (modal.mode === 'delete') {
      return change(async () => { await api.remove(modal.row.id); return undefined }, 'Service deleted.', modal.row.id)
    }
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name')).trim()
    if (!name) return fail('Enter a service name.')
    const fields = { name, url: String(data.get('url')), description: String(data.get('description')),
      kind: data.get('kind') as Service['kind'] }
    const editing = modal.mode === 'edit'
    return change(() => api.save(fields, editing ? modal.row.id : undefined), editing ? 'Changes saved.' : 'Service added.')
  }

  const visible = rows?.filter(row => (!status || row.status === status) &&
    [row.name, row.url, row.description].some(value => value.toLowerCase().includes(query.trim().toLowerCase())))
  const draft = modal && modal.mode !== 'add' ? modal.row : undefined
  const listing = location.pathname === '/services'
  const titles: Record<string, string> = { '/dashboard': 'Overview', '/incidents': 'Incidents', '/analytics': 'Analytics', '/services': 'Services' }
  const reporting = !listing && !id
  return <div className="services">
    <div className="page-heading">
      <div><h1>{id ? rows?.[0]?.name ?? 'Service details' : titles[location.pathname]}</h1>
        <p className="muted text-sm">{listing && rows && rows.length + ' / 20 services · '}{rows && updated && 'Updated ' + date(updated)}</p>
      </div>
      <div className="flex gap-2 flex-wrap">
        <Button variant="outline" disabled={busy || !rows && !error} onClick={() => {
          fail(''); notify(''); setRows(undefined); retry(attempt + 1)
        }}><RefreshCw/> Refresh</Button>
        {listing && rows && <Button disabled={busy || rows.length >= 20} onClick={() => open({ mode: 'add' })}>
          <Plus/> Add service</Button>}
        {location.pathname === '/dashboard' && <Link className="primary" to="/services">Manage services</Link>}
      </div>
    </div>
    {reporting && rows && <Suspense fallback={<Loading/>}><Reports range={range} setRange={setRange} token={token} rows={rows} logout={logout}/></Suspense>}
    {listing && rows && rows.length > 0 && <div className="tools flex gap-3 mb-5">
      <label className="flex-1 relative"><Search size={17} className="absolute top-3.5 left-3 muted"/>
        <input aria-label="Search services" type="search" placeholder="Search services" value={query} onChange={e => search(e.target.value)}/></label>
      <select aria-label="Filter by status" value={status} onChange={e => filter(e.target.value)}>
        <option value="">All statuses</option>{statuses.map(s => <option key={s}>{s}</option>)}</select>
    </div>}
    {listing && rows?.length === 20 && <p className="mb-4">Limit reached. Paused services count toward the limit.</p>}
    {notice && <p role="status" className="feedback mb-4">{notice}</p>}
    {!modal && error && <p role="alert" className="error mb-4">{error} <button className="underline" onClick={() => {
      fail(''); setRows(undefined); retry(attempt + 1)
    }}>Refresh</button></p>}
    {!rows && !error && <Loading label="Loading services"/>}
    {!reporting && visible?.length === 0 && <section className="panel text-center py-14 px-5">
      <Layers className="mx-auto mb-4 muted" size={32}/>
      <h2 className="text-xl font-semibold">{rows?.length ? 'No matches' : 'Add your first service'}</h2>
      <p className="muted mt-2">{rows?.length ? 'Try another search or status.' : 'Save a public website or API endpoint here.'}</p>
    </section>}
    <div className="grid gap-3">
      {!reporting && visible?.map(row => <article key={row.id} className="panel service-row p-5">
        <div className="flex gap-4 items-start">
          <span className="type-icon">{row.kind === 'API' ? <Braces/> : <Globe/>}</span>
          <div className="min-w-0 flex-1 wrap-anywhere">
            <div className="flex flex-wrap items-center gap-2">
              <span className="muted text-xs font-semibold tracking-wider">{row.kind}</span>
              <Badge status={row.blocked ? 'BLOCKED' : row.status}/>
            </div>
            {!id && <h2 className="text-lg font-semibold mt-1"><Link to={'/services/' + row.id}>{row.name}</Link></h2>}
            <p className="muted">{row.url}</p>
            <p className="muted text-sm mt-2">{duration(row.latencyMs)} · {row.lastCheckedAt
              ? 'Last checked ' + date(row.lastCheckedAt) : 'No checks yet'}</p>
          </div>
          <div className="actions flex gap-2 flex-wrap">
            <button disabled={busy || !row.monitoringEnabled} onClick={() => check(row)}>
              <ScanLine/>{checking === row.id ? 'Checking…' : 'Check now'}</button>
            <button disabled={busy} onClick={() => change(() => api.pause(row.id, row.monitoringEnabled),
              row.monitoringEnabled ? 'Service paused.' : 'Service resumed.')}>{row.monitoringEnabled ? <Pause/> : <Play/>}{row.monitoringEnabled ? 'Pause' : 'Resume'}</button>
            <button disabled={busy} onClick={() => open({ mode: 'edit', row })}><Pencil/>Edit</button>
            <button disabled={busy} className="error" onClick={() => open({ mode: 'delete', row })}><Trash2/>Delete</button>
          </div>
        </div>
        {id && <dl className="grid gap-3 mt-6 wrap-anywhere">
          <div><dt>Description</dt><dd className="whitespace-pre-wrap">{row.description || 'No description'}</dd></div>
          <div><dt>Created</dt><dd>{date(row.createdAt)}</dd></div>
          <div><dt>Updated</dt><dd>{date(row.updatedAt)}</dd></div>
        </dl>}
        {id && rows && <Suspense fallback={<Loading/>}><Reports range={range} setRange={setRange} token={token} rows={rows} serviceId={row.id} logout={logout}/></Suspense>}
        {id && <CheckHistory key={row.lastCheckedAt ?? 'empty'} api={api} id={row.id} handle={handle}/>}
      </article>)}
    </div>
    {checking && <p role="status">Checking service…</p>}
    {busy && !checking && !modal && <p role="status">Saving…</p>}
    {modal && <dialog ref={dialog} aria-labelledby="dialog-title" className="panel" onCancel={e => { e.preventDefault(); if (!busy) open() }}>
      <form onSubmit={submit}>
        <h2 id="dialog-title" className="text-2xl font-semibold">{modal.mode === 'add' ? 'Add service' : modal.mode === 'edit' ? 'Edit service' : 'Delete service?'}</h2>
        {modal.mode === 'delete' ? <p className="my-5 wrap-anywhere">Permanently delete <strong>{draft?.name}</strong>? This cannot be undone.</p> : <>
          <label>Service name<input name="name" required maxLength={100} defaultValue={draft?.name}/></label>
          <label>Type<select name="kind" defaultValue={draft?.kind}><option value="WEBSITE">Website</option><option>API</option></select></label>
          <label>Public URL<input type="url" name="url" required maxLength={2048} placeholder="https://" defaultValue={draft?.url}/></label>
          <small className="muted">Use HTTP or HTTPS. Keep credentials and secrets out of URLs.</small>
          <label>Description (optional)<textarea name="description" maxLength={500} rows={3} defaultValue={draft?.description}/></label>
        </>}
        {error && <p role="alert" className="error">{error}</p>}
        <div className="flex justify-end gap-5 mt-6">
          <button type="button" disabled={busy} onClick={() => open()}>Cancel</button>
          <button className={'primary ' + modal.mode} disabled={busy}>{busy ? 'Saving…' : modal.mode === 'delete' ? 'Delete service' : 'Save service'}</button>
        </div>
      </form>
    </dialog>}
  </div>
}
