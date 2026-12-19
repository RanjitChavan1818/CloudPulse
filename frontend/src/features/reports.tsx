import { Link, useLocation } from 'react-router-dom'
import { Activity, Clock3, CircleAlert, Timer, ChartNoAxesCombined, Server, Search, ShieldCheck } from 'lucide-react'
import { Badge, Card, Empty, Loading, date } from '@/components/ui/controls'
import { duration } from './checkHistory'
import { useEffect, useRef, useState } from 'react'
import { Pie, PieChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { statuses } from './serviceApi'
import { useReport, incident, page, summary, type Access, type Incident, type Summary } from './reportApi'

function number(value: number | null, unit: string) {
  return value === null ? 'No data' : value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + unit
}
function elapsed(value: number | null) {
  if (value === null) return 'No data'
  if (value < 60000) return number(value / 1000, ' sec')
  return Math.floor(value / 3600000) + 'h ' + Math.floor(value / 60000) % 60 + 'm'
}
function reason(row: Incident) {
  return row.firstFailureCode.replaceAll('_', ' ') + (row.httpStatus ? ' ' + row.httpStatus : '')
}
function result(row: Incident) {
  if (row.status === 'OPEN') return 'Open'
  if (row.resolution === 'RECOVERED') return 'Recovered'
  return row.resolution === 'URL_CHANGED' ? 'Closed after URL change' : 'Closed after deletion'
}
function Feedback({ error, retry }: { error?: string, retry: () => void }) {
  return error ? <p role="alert" className="error py-4">{error} <button className="underline" onClick={retry}>Retry</button></p>
    : <Loading label="Loading report"/>
}

function Trend({ data, metric }: { data: Summary, metric: 'uptimePct' | 'averageResponseMs' }) {
  const uptime = metric === 'uptimePct'
  const format = (start: string) => data.bucket === 'day' ? start.slice(5, 10) : start.slice(11, 16)
  return <figure className="panel p-4 min-w-0">
    <figcaption className="font-semibold mb-3">{uptime ? 'Sampled uptime (%)' : 'Mean successful response (ms)'}</figcaption>
    {!data.buckets.some(b => b[metric] !== null) ? <Empty icon={ChartNoAxesCombined}>Insufficient data</Empty> :
      <ResponsiveContainer width="100%" height={200} minWidth={0}>
        <LineChart data={data.buckets} margin={{ top: 8, right: 14, left: -6, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--edge)"/>
          <XAxis dataKey="start" tickFormatter={format} minTickGap={26} fontSize={11} stroke="var(--muted)"/>
          <YAxis width={54} domain={uptime ? [0, 100] : [0, 'auto']} fontSize={11} stroke="var(--muted)"/>
          <Tooltip labelFormatter={label => String(label).slice(0, 16).replace('T', ' ') + ' UTC'}
            contentStyle={{ background: 'var(--surface)', borderColor: 'var(--edge)' }}
            formatter={v => number(Number(v), uptime ? '%' : ' ms')}/>
          <Line dataKey={metric} name={uptime ? 'Uptime' : 'Response'} stroke={uptime ? 'var(--accent)' : 'light-dark(#4355bf,#a7b4ff)'}
            dot={{ r: 2 }} strokeWidth={2} connectNulls={false} isAnimationActive={false}/>
        </LineChart>
      </ResponsiveContainer>}
  </figure>
}

function Distribution({ data }: { data: Summary }) {
  const values = statuses.map(name => ({ name, value: data.countsByStatus[name], fill: 'var(--' + name + ')' }))
  return <Card className="distribution">
    <h3>Service health</h3>
    <div className="flex items-center gap-5 flex-wrap">
      <div className="ring-chart">
        {data.totalServices > 0 && <PieChart width={144} height={144}>
          <Pie data={values.filter(v => v.value)} dataKey="value" innerRadius={52} outerRadius={69}
            stroke="var(--surface)" startAngle={90} endAngle={-270} isAnimationActive={false}/>
          <Tooltip contentStyle={{ background: 'var(--surface)', color: 'var(--text)' }} itemStyle={{ color: 'var(--text)' }}/>
        </PieChart>}
        <div><strong>{data.totalServices}</strong><small>Services</small></div>
      </div>
      <dl className="legend">{values.map(v => <div key={v.name}><dt><i style={{ background: v.fill }}/>{v.name.toLowerCase()}</dt><dd>{v.value}</dd></div>)}</dl>
    </div>
    {!!data.blockedServiceCount && <small>Offline includes {data.blockedServiceCount} security-blocked.</small>}
  </Card>
}
function SummaryView({ data, detail }: { data: Summary, detail: boolean }) {
  const cards = [
    { label: 'Sampled uptime', value: number(data.uptimePct, '%'), icon: Activity },
    { label: 'Avg. response', value: number(data.averageResponseMs, ' ms'), icon: Timer },
    { label: 'Open incidents', value: data.activeIncidentCount, icon: CircleAlert },
    { label: 'Est. downtime', value: elapsed(data.estimatedDowntimeMs), icon: Clock3 },
  ]
  return <>
    <dl className="metrics">
      {cards.map(({label, value, icon: Icon}) => <div key={label} className="panel">
        <dt><Icon/>{label}</dt><dd>{value}</dd>
      </div>)}
    </dl>
    <div className="report-grid">
      {!detail && <Distribution data={data}/>}
      <Card><h3>Check results</h3>
        <dl className="facts">
          <div><dt>Valid checks</dt><dd>{data.completed}</dd></div>
          <div><dt>Successful</dt><dd>{data.successful}</dd></div>
          <div><dt>Failed</dt><dd>{data.failed}</dd></div>
          <div><dt>Security blocked (excluded)</dt><dd>{data.blocked}</dd></div>
        </dl>
      </Card>
      <Card><h3>Incident activity</h3><dl className="facts">
        <div><dt>Open now</dt><dd>{data.activeIncidentCount}</dd></div>
        <div><dt>Resolved in range</dt><dd>{data.resolvedIncidentCount}</dd></div>
        <div><dt>Confirmed recoveries</dt><dd>{data.recoveredCount}</dd></div>
        <div><dt>Administrative closures</dt><dd>{data.resolvedIncidentCount - data.recoveredCount}</dd></div>
      </dl></Card>
    </div>
    {data.completed === 0 ? <Card><Empty icon={ChartNoAxesCombined}>No valid checks in this period.</Empty></Card> : <>
      <div className="grid md:grid-cols-2 gap-3">
        <Trend data={data} metric="uptimePct"/><Trend data={data} metric="averageResponseMs"/>
      </div>
      <details className="text-sm mt-3 overflow-auto">
        <summary className="cursor-pointer">Trend data by UTC {data.bucket}</summary>
        <table className="w-full text-left"><thead><tr><th>Start (UTC)</th><th>Checks</th><th>Uptime</th><th>Mean</th></tr></thead>
          <tbody>{data.buckets.map(b => <tr key={b.start}><td>{b.start.slice(0, 16).replace('T', ' ')}</td>
            <td>{b.completed}</td><td>{number(b.uptimePct, '%')}</td><td>{number(b.averageResponseMs, ' ms')}</td></tr>)}</tbody>
        </table>
      </details>
    </>}
    <p className="muted text-xs my-3">UTC samples include manual checks. Mean latency uses successful responses only.
      Gaps are unknown. Downtime sums incident spans across services and may include pauses or gaps. Earlier checks have no backfilled incidents.</p>
  </>
}

function Detail({ access, id, close }: { access: Access, id: string, close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const state = useReport(access, 'incidents/' + id, incident)
  const row = state.data
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog className="panel p-7 wrap-anywhere" aria-labelledby="incident-heading" ref={dialog} onClose={close}>
    <h2 className="text-xl font-semibold" id="incident-heading">Incident details</h2>
    {row ? <dl className="grid gap-3 my-5">
      <div><dt>Service</dt><dd>{row.serviceName}</dd></div>
      <div><dt>Status</dt><dd>{row.status} · {result(row)}</dd></div>
      <div><dt>First failure</dt><dd>{reason(row)}</dd></div>
      <div><dt>Opened</dt><dd>{date(row.openedAt)}</dd></div>
      <div><dt>Closed</dt><dd>{row.resolvedAt ? date(row.resolvedAt) : 'Still open'}</dd></div>
      <div><dt>Estimated duration</dt><dd>{elapsed(row.estimatedDurationMs)}</dd></div>
    </dl> : <Feedback {...state}/>}
    <button className="primary" onClick={() => dialog.current?.close()}>Close</button>
  </dialog>
}

function IncidentList({ access, serviceId, recent }: { access: Access, serviceId?: string, recent: boolean }) {
  const [search, type] = useState('')
  const [term, apply] = useState('')
  useEffect(() => {
    const timeout = setTimeout(() => { apply(search.trim()); move('') }, 300)
    return () => clearTimeout(timeout)
  }, [search])
  const [filter, select] = useState(serviceId ?? '')
  const [status, change] = useState('')
  const [cursor, move] = useState('')
  const [selected, view] = useState('')
  const query = new URLSearchParams({ limit: '5' })
  if (term) query.set('search', term)
  if (filter) query.set('serviceId', filter)
  if (status) query.set('status', status)
  if (cursor) query.set('cursor', cursor)
  const state = useReport(access, 'incidents?' + query, page)
  const data = state.data
  return <section id="incidents" tabIndex={-1} className="panel p-4 mt-4">
    <div className="flex gap-3 items-center flex-wrap">
      <h2 className="font-semibold mr-auto">{recent ? 'Recent incidents' : 'Incident history · All dates'}</h2>
      {recent ? <Link to="/incidents">View all</Link> : <>
      {!serviceId && <div className="incident-search"><Search size={16}/><input type="search" aria-label="Search incidents by service name" placeholder="Search by service" maxLength={100} value={search} onChange={e => type(e.target.value)}/></div>}
      {!serviceId && <select className="max-w-full" aria-label="Filter incidents by service" value={filter}
        onChange={e => { select(e.target.value); move('') }}>
        <option value="">All services</option>{access.rows.map(row => <option value={row.id} key={row.id}>{row.name}</option>)}
      </select>}
      <select aria-label="Filter incidents by status" value={status} onChange={e => { change(e.target.value); move('') }}>
        <option value="">All incidents</option><option value="OPEN">Open</option><option value="RESOLVED">Resolved</option>
      </select></>}
    </div>
    {!data ? <Feedback {...state}/> : <>
      {!data.items.length && <Empty icon={ShieldCheck}>No incidents in this view.</Empty>}
      {data.items.map(row => <button key={row.id} onClick={() => view(row.id)}
        className="incident-item">
        <span><strong>{row.serviceName}</strong><small>{reason(row)}</small></span>
        <span><Badge status={row.status}/>{row.resolution && <small>{result(row)}</small>}</span>
        <span><small>Opened</small>{date(row.openedAt)}</span>
        <span><small>Resolved</small>{row.resolvedAt ? date(row.resolvedAt) : 'Still open'}</span>
        <span><small>Est. duration</small>{elapsed(row.estimatedDurationMs)}</span>
      </button>)}
      <div className="actions flex gap-2">
        {cursor && <button onClick={() => move('')}>Latest</button>}
        {!recent && data.nextCursor && <button onClick={() => move(data.nextCursor!)}>Older incidents</button>}
      </div>
    </>}
    {selected && <Detail access={access} id={selected} close={() => view('')}/>}
  </section>
}

export default function Reports(props: Access & { serviceId?: string, range: string, setRange: (value: string) => void }) {
  const { range, setRange } = props
  const { pathname } = useLocation()
  const overview = pathname === '/dashboard'
  const incidents = pathname === '/incidents'
  const path = props.serviceId ? 'services/' + props.serviceId + '/analytics' : 'dashboard'
  const state = useReport(props, path + '?range=' + range, summary)
  const data = state.data
  const recent = props.rows.filter(r => r.lastCheckedAt)
    .sort((a,b) => Date.parse(b.lastCheckedAt!) - Date.parse(a.lastCheckedAt!)).slice(0,5)
  return <section className="reports">
    <div className="report-title">
      <h2>{props.serviceId ? 'Service analytics' : incidents ? 'Incident summary' : 'Monitoring summary'}</h2>
      <select aria-label="Analytics range" value={range} onChange={e => setRange(e.target.value)}>
        <option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
      </select>
    </div>
    {!data ? <Feedback {...state}/> : incidents ? <dl className="metrics">
      <div className="panel"><dt>Open now</dt><dd>{data.activeIncidentCount}</dd></div>
      <div className="panel"><dt>Resolved in range</dt><dd>{data.resolvedIncidentCount}</dd></div>
      <div className="panel"><dt>Recovered</dt><dd>{data.recoveredCount}</dd></div>
      <div className="panel"><dt>Administrative</dt><dd>{data.resolvedIncidentCount - data.recoveredCount}</dd></div>
    </dl> : !data.totalServices ? <Card><Empty icon={Server}><h3>No services yet</h3>
      <Link to="/services">Add your first service to start monitoring</Link></Empty></Card>
      : <SummaryView detail={!!props.serviceId} data={data}/>}
    {pathname !== '/analytics' && <IncidentList key={props.rows.map(row => row.id).join(',')} access={props} serviceId={props.serviceId} recent={overview}/>}
    {overview && <Card className="recent">
      <div className="report-title"><h2>Recently checked</h2><Link to="/services">All services</Link></div>
      {recent.length ? recent.map(row => <Link key={row.id} to={'/services/' + row.id}>
        <strong>{row.name}</strong><Badge status={row.blocked ? 'BLOCKED' : row.status}/>
        <span>{duration(row.latencyMs)}</span><span>{date(row.lastCheckedAt!)}</span>
      </Link>) : <Empty>No checks recorded yet.</Empty>}
    </Card>}
  </section>
}
