# CloudPulse in four minutes

**Opening line** — “CloudPulse checks websites and APIs, records the evidence behind each status, and tracks an outage until the same endpoint recovers. I’ll change the server response without changing its URL.”

## Prepare before the clock starts

Use Node 24 and PowerShell 7. From the repository root install once with `npm ci`. Use a **new, dedicated Atlas database** with an authorized outbound IP and index permissions. Stop other local CloudPulse processes using these ports. The scheduler reads all enabled services in its database.

**Terminal A — controlled endpoint**

```powershell
$env:NODE_ENV = 'development'
$env:DEMO_PORT = '5001'
npm run dev:demo
```

Open [controls](http://127.0.0.1:5001/control) and select **Healthy**. The panel should show the selected state. Keep this tab open.

**Terminal B — isolated API**

```powershell
$env:NODE_ENV = 'development'
$env:ENABLE_LOCAL_DEMO = 'true'
$env:DEMO_PORT = '5001'
$env:PORT = '5000'
$env:CLIENT_ORIGIN = 'http://localhost:5173'
$env:MONITOR_INTERVAL_MS = '15000'
$env:MONGODB_URI = Read-Host 'Isolated assessment database URI' -MaskInput
if (!$env:MONGODB_URI) { throw 'An isolated database is required' }
$env:JWT_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"
npm run dev:api
```

The short 15-second interval is a process-only rehearsal setting. The normal default is five minutes. This lets the scheduler demonstrate repeated failures without exhausting the two manual attempts per service per minute.

**Terminal C — frontend**

```powershell
npm run dev:web
```

Open [API health](http://localhost:5000/api/health) and confirm `{"backend":"ok","database":"connected"}`. Open [the frontend](http://localhost:5173) and prepare a disposable account. Keep passwords, tokens and terminal configuration off-screen. Use a fresh service for the walkthrough.

## Live sequence

| Time | Action | Evidence to show |
| --- | --- | --- |
| 0:00–0:30 | Introduce the problem. Sign in and open Overview. | The account sees its own dashboard. An empty account has no invented uptime. |
| 0:30–1:00 | Open **Services → Add service**. Name it **Assessment API**, select **API**, enter `http://127.0.0.1:5001/health` and save. Refresh when the observation arrives. | PENDING becomes ONLINE. Open the service and show the initial HTTP 200 in check history. |
| 1:00–1:45 | Select **Unhealthy** in the control tab. Allow two scheduled checks. Refresh history and Incidents. | Two HTTP 500 results share one open incident. Note its ID and opening time. |
| 1:45–2:15 | Select **Healthy**. Wait for the next completed check and refresh. | The same incident is RESOLVED with RECOVERED. Its duration covers first failure to observed recovery. No URL edit or manual incident closure was needed. |
| 2:15–2:55 | Select **Degraded**. Use **Check now** if idle. Once the slow success appears, select **Timeout** and request a check or wait for the scheduler. | HTTP 200 after about five seconds is DEGRADED. After ten seconds without headers expect OFFLINE and TIMEOUT. This opens another incident. |
| 2:55–3:30 | Restore **Healthy**. Open Analytics, select 24 hours and expand the UTC table. Compare with history. | Slow successes count toward uptime and mean successful latency. Failures lower uptime. The exact counts depend on how many scheduled checks finished. |
| 3:30–4:00 | Show Settings, the monitoring interval and sign-out. Summarize architecture and verification. | Protected navigation returns to login. A new visit requires authentication. |

If work is already in progress, let it finish. Each request keeps the state it started with. Refresh after completion. If rate limited, wait for the scheduler. The optional **Unavailable** state returns HTTP 503 immediately. The [longer demo guide](DEMO.md) explains fixed paths and expected totals for exactly six samples.

## Closing notes

- **Architecture** — React calls Express. MongoDB stores leases, samples and incidents. A transaction consumes the current lease and writes the outcome. A partial unique index prevents a second active incident.
- **Security** — Owner-scoped queries, bcrypt, short-lived bearer tokens and validated outbound connections protect users. Only six exact local URLs qualify in explicit development mode. The form requires the expected Origin and a CSRF token. Production rejects the exception.
- **Evidence** — Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` before presenting. The recorded suite passed 58 tests. Real HTTP timing was verified with isolated storage doubles. A successful Atlas ping does not prove sustained monitoring. Describe a live database demonstration as successful only after observing it.
- **AI assistance** — Codex Desktop assisted with code, documentation and verification. Codex Computer Use checked Chrome interactions, including the control form fix. Independent CodeZero work remains pending.

Stop the three processes with Ctrl+C and close the temporary terminals. Do not reuse the short interval or demo opt-in for production.
