import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { ChartSpline, ChevronDown, ChevronRight, CircleAlert, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Settings, X, Server, Activity } from 'lucide-react'
import { Brand, Button, ThemeButton, type Theme } from '@/components/ui/controls'
import type { Session } from './session'

const links = [
  { to: '/dashboard', title: 'Overview', icon: LayoutDashboard },
  { to: '/services', title: 'Services', icon: Server },
  { to: '/incidents', title: 'Incidents', icon: CircleAlert },
  { to: '/analytics', title: 'Analytics', icon: ChartSpline },
  { to: '/settings', title: 'Settings', icon: Settings },
]
type Props = { session: Session, logout: () => void, theme: Theme, children: ReactNode }
export function Shell({ session, logout, theme, children }: Props) {
  const [compact, collapse] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const profile = useRef<HTMLDetailsElement>(null)
  const { pathname } = useLocation()
  const detail = pathname.startsWith('/services/')
  const label = links.find(l => pathname.startsWith(l.to))?.title ?? 'Settings'
  useEffect(() => {
    drawer.current?.close()
    if (profile.current) profile.current.open = false
    const mq = matchMedia('(min-width: 901px)')
    const resize = () => { if (mq.matches) drawer.current?.close() }
    mq.addEventListener('change', resize)
    return () => mq.removeEventListener('change', resize)
  }, [pathname])
  const nav = <nav aria-label="Workspace">
    {links.map(({ to, title, icon: Icon }) => <NavLink key={to} to={to} title={title} aria-label={title}
      onClick={() => drawer.current?.close()}><Icon/><span>{title}</span></NavLink>)}
    <Link title="System health" aria-label="System health" to="/health"><Activity/><span>System health</span></Link>
  </nav>
  return <div className={'workspace' + (compact ? ' compact' : '')}>
    <a className="skip" href="#content" onClick={e => { e.preventDefault(); document.getElementById('content')?.focus() }}>Skip to content</a>
    <aside className="rail"><Brand to="/dashboard"/>{nav}
      <Button variant="ghost" onClick={() => collapse(!compact)} aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}>
        {compact ? <PanelLeftOpen/> : <PanelLeftClose/>}<span>Collapse sidebar</span>
      </Button>
    </aside>
    <dialog aria-label="Main navigation" ref={drawer} className="drawer">
      <div className="flex items-center justify-between"><Brand to="/dashboard"/>
        <Button variant="ghost" size="icon" aria-label="Close navigation" onClick={() => drawer.current?.close()}><X/></Button>
      </div>{nav}
    </dialog>
    <div className="min-w-0">
      <header className="topbar">
        <Button variant="ghost" size="icon" className="menu-btn" aria-label="Open navigation" onClick={() => drawer.current?.showModal()}><Menu/></Button>
        <div className="crumb">{detail ? <><Link to="/services">Services</Link><ChevronRight size={14}/>Details</> : label}</div>
        <ThemeButton {...theme}/>
        <details className="profile-menu" ref={profile} onBlur={e => {
          if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false
        }} onKeyDown={e => {
          if (e.key === 'Escape') {
            e.currentTarget.open = false
            e.currentTarget.querySelector('summary')?.focus()
          }
        }}>
          <summary aria-label="Account menu"><span className="avatar">{session.user.name.slice(0,1).toUpperCase()}</span>
            <span className="truncate max-w-36">{session.user.name}</span><ChevronDown size={15}/></summary>
          <div className="panel">
            <p className="muted wrap-anywhere">{session.user.email}</p>
            <Link to="/settings" onClick={() => { if (profile.current) profile.current.open = false }}><Settings/>Account settings</Link>
            <button onClick={() => logout()}><LogOut/>Sign out</button>
          </div>
        </details>
      </header>
      <main id="content" tabIndex={-1} className="content">{children}</main>
    </div>
  </div>
}
