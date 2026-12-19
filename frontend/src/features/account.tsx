import { Brand, Button, Card, Loading, type Theme } from '@/components/ui/controls'
import { Landing, PublicHeader } from './landing'
import { Shell } from './shell'
import { NetworkArt } from './networkArt'
import { Services } from './services'
import { useReducer, useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff, LogOut, Moon, Sun, CircleUserRound, SlidersHorizontal } from 'lucide-react'
import { accountState, expired, getProfile, submitAccount, type Session } from './session'
import { Health } from './health'

function message(error: unknown) {
  return error instanceof Error && error.name === 'Error' ? error.message : 'Connection failed. Please try again.'
}

function AccountForm({ register, onSuccess, notice }: {
  register: boolean, onSuccess: (value: Session | null) => void, notice: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [validation, validate] = useState('')
  const [visible, show] = useState(false)
  const [controller] = useState(() => new AbortController())
  useEffect(() => () => controller.abort(), [controller])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const password = String(data.get('password'))
    const name = String(data.get('name')).trim()
    if (register && !name) return setError('Enter your name.')
    if (new TextEncoder().encode(password).length > 72) return setError('Password exceeds 72 bytes.')
    setBusy(true)
    setError('')
    try {
      const result = await submitAccount(String(data.get('email')).trim(), password, register ? name : undefined)
      if (!controller.signal.aborted) onSuccess(result)
    } catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit} onInvalid={e => validate((e.target as HTMLInputElement).validationMessage)}
    onInput={() => { validate(''); setError('') }}>
    <Brand/>
    <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
    <p className="muted mb-7">{register ? 'Get started with CloudPulse.' : 'Sign in to your CloudPulse account.'}</p>
    {!register && notice && <p role="status" className="mb-4">{notice}</p>}
    {register && <label>Full name<input name="name" autoComplete="name" required maxLength={80}/></label>}
    <label>Email address<input type="email" name="email" placeholder="you@example.com" required maxLength={254} autoComplete="email"/></label>
    <label htmlFor="password">Password</label>
    <div className="relative">
      <input id="password" type={visible ? 'text' : 'password'} name="password" required minLength={12}
        className="pr-12" autoComplete={register ? 'new-password' : 'current-password'}/>
      <button type="button" className="absolute right-1 top-1 p-2" aria-label={visible ? 'Hide password' : 'Show password'}
        onClick={() => show(!visible)}>{visible ? <EyeOff size={19}/> : <Eye size={19}/>}</button>
    </div>
    {register && <small className="muted">At least 12 characters, up to 72 bytes.</small>}
    {(validation || error) && <p role="alert" className="error mt-4">{validation || error}</p>}
    <Button size="lg" className="w-full mt-6" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'} <ArrowRight size={18}/></Button>
    <p className="muted text-center mt-6">{register ? 'Already registered? ' : 'New to CloudPulse? '}
      <Link to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create an account'}</Link></p>
  </form>
}

function Settings({ session, logout, theme }: { theme: Theme, session: Session, logout: (reason?: string) => void }) {
  const [user, setUser] = useState<Awaited<ReturnType<typeof getProfile>>>()
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    getProfile(session.accessToken).then(value => {
      if (active) setUser(value)
    }).catch(e => {
      if (!active) return
      if (message(e) === expired) logout(expired)
      else setError(message(e))
    })
    return () => { active = false }
  }, [session, attempt, logout])
  const interval = user?.monitorIntervalMs
  return <div className="settings">
    <h1>Settings</h1><p className="muted">Your account and monitoring preferences</p>
    <Card><h2><CircleUserRound/>Profile</h2>
      {user ? <div className="my-5 wrap-anywhere"><strong>{user.name}</strong><p className="muted">{user.email}</p></div>
        : error ? <p role="alert">{error} <button className="underline" onClick={() => { setError(''); retry(attempt + 1) }}>Retry</button></p>
        : <Loading label="Loading profile"/>}
      <Button variant="outline" onClick={() => logout()}><LogOut/>Sign out</Button>
    </Card>
    <Card><h2>Appearance</h2>
      <div className="flex gap-3 mt-4">{[false, true].map(dark =>
        <Button key={String(dark)} variant={theme.dark === dark ? 'default' : 'outline'} aria-pressed={dark === theme.dark}
          onClick={() => { if (theme.dark !== dark) theme.toggle() }}>{dark ? <Moon/> : <Sun/>}{dark ? 'Dark' : 'Light'}</Button>)}</div>
    </Card>
    <Card><h2><SlidersHorizontal/>Monitoring limits</h2><p className="muted">Read-only platform configuration</p>
      <dl>{[
        ['Monitoring interval', interval ? interval % 60000 === 0 ? interval / 60000 + ' min' : interval / 1000 + ' sec' : 'Unavailable'],
        ['Request timeout', '10 sec'], ['Degraded response', 'Over 2,000 ms'], ['Service limit', '20 per account'], ['Check retention', '30 days'],
      ].map(([name,value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    </Card>
  </div>
}

export function App() {
  const [dark, setDark] = useState(() => {
    try {
      const mode = localStorage.getItem('cloudpulse.theme')
      if (mode) return mode === 'dark'
    } catch { /* Storage can be disabled. */ }
    return matchMedia('(prefers-color-scheme: dark)').matches
  })
  const [{ session, notice }, dispatch] = useReducer(accountState, { session: null, notice: '' })
  const navigate = useNavigate()
  const logout = useCallback((reason = '') => {
    dispatch({ type: reason === expired ? 'expired' : 'logout' })
  }, [])
  useEffect(() => {
    if (!session) return
    const delay = Date.parse(session.expiresAt) - Date.now()
    const timer = setTimeout(() => logout(expired), delay)
    return () => clearTimeout(timer)
  }, [session, logout])
  function success(value: Session | null) {
    dispatch(value ? { type: 'login', session: value } : { type: 'registered' })
    navigate(value ? '/dashboard' : '/login', { replace: true })
  }
  const { pathname } = useLocation()
  const theme = { dark, toggle: () => {
    setDark(!dark)
    try { localStorage.setItem('cloudpulse.theme', dark ? 'light' : 'dark') } catch { /* Session-only theme */ }
  } }
  useEffect(() => {
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  }, [dark])
  useEffect(() => {
    window.scrollTo(0, 0)
    const title = document.querySelector('h1')
    if (title) {
      title.tabIndex = -1
      title.focus({ preventScroll: true })
    }
    document.title = pathname === '/' ? 'CloudPulse | Website & API Monitoring' : (title?.textContent || 'Workspace') + ' | CloudPulse'
  }, [pathname])
  const home = pathname === '/'
  return <div className="shell" data-theme={dark ? 'dark' : 'light'} style={{ colorScheme: dark ? 'dark' : 'light' }}>
    {(home || pathname === '/health') && <PublicHeader theme={theme} home={home} signedIn={!!session}/>}
    <Routes>
      <Route path="/" element={<Landing signedIn={!!session}/>}/>
      <Route path="/health" element={<Health/>}/>
      {['login', 'register'].map(path => <Route key={path} path={'/' + path} element={session ? <Navigate to="/dashboard" replace/> :
        <main className="auth-page">
          <section><div className="overline">Website &amp; API monitoring</div><h2>Keep a pulse on<br/>every endpoint.</h2><NetworkArt/></section>
          <div className="auth-content">
            <div className="auth-nav"><Link to="/">← Home</Link><Button variant="ghost" size="icon" aria-label="Switch theme" onClick={theme.toggle}>{dark ? <Sun/> : <Moon/>}</Button></div>
            <AccountForm key={path} register={path === 'register'} onSuccess={success} notice={notice}/>
          </div>
        </main>}/>)}
      <Route path="/profile" element={<Navigate to="/settings" replace/>}/>
      {['/dashboard', '/services', '/services/:id', '/analytics', '/incidents', '/settings'].map(path =>
        <Route key={path} path={path} element={session ? <Shell session={session} logout={logout} theme={theme}>
          {path === '/settings' ? <Settings session={session} logout={logout} theme={theme}/> :
            <Services key={path} token={session.accessToken} logout={logout}/>}
        </Shell> : <Navigate to="/login" replace/>}/>)}
      <Route path="*" element={<Navigate replace to={session ? '/dashboard' : '/'}/>}/>
    </Routes>
  </div>
}
