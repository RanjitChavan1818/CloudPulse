import { Link } from 'react-router-dom'
import { Activity, ArrowRight, ChartNoAxesCombined, ChevronRight, CircleAlert, Globe2, LockKeyhole, Server, ShieldCheck, Timer } from 'lucide-react'
import { Brand, ThemeButton, buttonVariants, type Theme } from '@/components/ui/controls'
import { NetworkArt } from './networkArt'

const sections = [['features', 'Features'], ['workflow', 'How it works'], ['security', 'Security']]
const features = [
  { icon: Globe2, title: 'Website & API checks', copy: 'Monitor public HTTP and HTTPS endpoints on a schedule or run a check on demand.' },
  { icon: CircleAlert, title: 'Incident tracking', copy: 'See when failures began, what went wrong and when a successful check confirmed recovery.' },
  { icon: ChartNoAxesCombined, title: 'Performance analytics', copy: 'Explore sampled uptime and response times over the last 24 hours, 7 days or 30 days.' },
]
export function PublicHeader({ theme, home, signedIn }: { theme: Theme, home?: boolean, signedIn: boolean }) {
  return <header className="public-bar"><div className="wrap">
    <Brand/>
    {home && <nav aria-label="On this page">{sections.map(([id,label]) =>
      <button key={id} onClick={() => document.getElementById(id)?.focus()}>{label}</button>)}</nav>}
    <div className="public-actions">
      <ThemeButton {...theme}/>
      {!signedIn && <Link className="sign-link" to="/login">Sign in</Link>}
      <Link className={buttonVariants()} to={signedIn ? '/dashboard' : '/register'}>{signedIn ? 'Overview' : 'Get started'}<ArrowRight/></Link>
    </div>
  </div></header>
}

export function Landing({ signedIn }: { signedIn: boolean }) {
  const action = <Link className={buttonVariants({ size: 'lg' })} to={signedIn ? '/dashboard' : '/register'}>
    {signedIn ? 'Open overview' : 'Get started'}<ArrowRight/></Link>
  return <>
    <main>
      <section className="hero"><div className="wrap">
        <div className="hero-copy">
          <div className="eyebrow"><Activity size={17}/> Website &amp; API monitoring</div>
          <h1>Keep a pulse on<br/><span>every endpoint.</span></h1>
          <p>Monitor uptime, track response times and investigate incidents across your websites and APIs in one place.</p>
          <div className="flex gap-3 flex-wrap mt-8">
            {action}
            {!signedIn && <Link className={buttonVariants({ variant: 'outline', size: 'lg' })} to="/login">Sign in<ChevronRight/></Link>}
          </div>
        </div>
        <NetworkArt/>
      </div></section>
      <section id="features" tabIndex={-1} className="wrap public-section">
        <div className="overline">Features</div>
        <h2>From first check to recovery</h2>
        <div className="feature-grid">
          {features.map(({icon: Icon, title, copy}) => <article key={title} className="panel">
            <span className="tile"><Icon/></span><h3>{title}</h3><p>{copy}</p></article>)}
        </div>
      </section>
      <section id="workflow" tabIndex={-1} className="process"><div className="wrap public-section">
        <div><div className="overline">How it works</div><h2>Start with a URL.</h2>{action}</div>
        <ol>{[
          ['Add a service', 'Give your website or API a name and enter its public URL. You can track up to 20 services.'],
          ['Review the first check', 'CloudPulse sends a GET request. A successful response over two seconds is marked degraded.'],
          ['Follow changes', 'Compare scheduled samples with manual checks. Open an incident to inspect its first failure and estimated duration.'],
        ].map(([title, copy],i) => <li key={title}><span>0{i+1}</span><div><h3>{title}</h3><p>{copy}</p></div></li>)}</ol>
      </div></section>
      <section className="wrap public-section" tabIndex={-1} id="security">
        <div className="overline">Technology &amp; security</div><h2>How CloudPulse protects your workspace</h2>
        <div className="feature-grid">{[
          { icon: LockKeyhole, title: 'Account isolation', copy: 'Private requests are scoped to your account. Short-lived access tokens stay in browser memory.' },
          { icon: ShieldCheck, title: 'Destination checks', copy: 'The monitoring engine screens DNS answers and validates redirects before connecting to public addresses.' },
          { icon: Server, title: 'Consistent records', copy: 'The Node.js engine uses MongoDB transactions to record health checks and incident changes together.' },
        ].map(({ icon: Icon, title, copy }) => <article key={title}><Icon className="accent"/><h3>{title}</h3><p>{copy}</p></article>)}</div>
        <p className="note flex items-start gap-2"><Timer size={18}/>Checks are samples. Gaps in monitoring can hide changes between checks.</p>
      </section>
    </main>
    <footer><div className="wrap flex items-center gap-6 flex-wrap"><Brand/><Link className="ml-auto" to="/health">System health</Link>
      <Link to={signedIn ? '/dashboard' : '/login'}>{signedIn ? 'Overview' : 'Sign in'}</Link></div></footer>
  </>
}
