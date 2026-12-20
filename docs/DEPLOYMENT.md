# CloudPulse deployment runbook

[Live frontend](https://cloudpulse-kohl.vercel.app) · [API health](https://cloudpulse-0rg6.onrender.com/api/health) · [GitHub repository](https://github.com/RanjitChavan1818/CloudPulse)

The developer restricted Atlas network access, configured a regenerated JWT secret and set the production frontend origin. CodeZero recorded 59/59 passing tests (53 backend, 3 frontend, 3 demo), plus passing typechecking and ESLint. Write restrictions blocked its standard build. The developer independently built all three workspaces in PowerShell and manually verified live authentication and API communication. See the [five activities](CODE0_LOG.md#independent-codezero-review) and [test report](TEST_REPORT.md).

Render Free can sleep, interrupt scheduled checks and delay the first response. API health alone cannot establish scheduler progress. Verify proxy attribution and infrastructure-level outbound restrictions before wider use.

The following steps cover reproducing the personal, non-commercial assessment deployment. Keep the budget at zero. Stop if a provider requires a purchase, paid upgrade, automatic overage billing or payment authorization. Use free provider hostnames. Do not add a paid worker, disk, static IP, custom domain or scheduled ping.

[Release checklist](TEST_REPORT.md#release-checklist) · [Architecture](DIAGRAMS.md#deployment-topology) · [API contracts](API_DOCUMENTATION.md)

## 1. Publish the reviewed repository to GitHub

For the existing repository, skip initial publication. Verify tracked files and the remote before deployment. Review [Vercel Git restrictions](https://vercel.com/docs/git) before importing another repository.

After explicit authorization, create an empty repository with no generated README or additional files. Review the existing edits to AGENTS.md and the example configuration. From the repository root run these commands in PowerShell, stopping to review each stage.

```powershell
git status --short
git branch --show-current
git remote -v
git check-ignore --no-index .env backend/.env.production frontend/.env.local
git add --dry-run -- .gitignore .env.example AGENTS.md README.md backend frontend demo-server docs eslint.config.mjs package.json package-lock.json
```

Inspect the file list. Exclude secrets, personal details, local configuration, generated assets and dependency directories. After approval to stage, commit and publish, use the actual empty repository URL when prompted. Never embed a token in that URL.

```powershell
git add -- .gitignore .env.example AGENTS.md README.md backend frontend demo-server docs eslint.config.mjs package.json package-lock.json
git diff --cached --stat
git diff --cached --check
git diff --cached
```

Review the staged patch privately before proceeding. If the branch or remote has changed, adjust the next commands. Do not force-push.

```powershell
git commit -m "Prepare CloudPulse monitoring application and deployment documentation"
$repo = Read-Host 'Empty GitHub repository HTTPS URL'
git remote add origin $repo
git push -u origin master
```

Set the same production branch on both platforms. In a fresh clone of the published revision use Node 24 and run `npm ci --include=dev`, `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. Verify all three workspaces and the root lockfile exist. Record the release commit ID.

## 2. Prepare Atlas on the existing M0 cluster

**Use a separate empty database on the existing cluster.** The API starts scanning all enabled services in its selected database after index setup. Pointing a second process at an existing monitoring database can create new samples and change incidents without a user login. Do not reuse that database for the assessment. Do not import local demo records.

1. Confirm the M0 cluster is active. Check available space, current connections and whether project-wide network changes are acceptable. Keep existing users, records, indexes and authorized addresses intact.
2. Under Database Access create a dedicated application database user with a unique random password. Restrict it to the intended cluster and database. Use database-scoped `readWrite` or equivalent scoped privileges including collection creation, index creation and listing, reads, writes, transactions and aggregation. Avoid project administrator or all-database roles. The runtime provisions indexes on users, services, health checks and incidents. See [Atlas database users](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/).
3. From Connect → Drivers select Node.js. Keep the Atlas `mongodb+srv` connection format, include the dedicated database name before the query string, preserve the driver options and encode reserved characters in the username and password individually. Store the completed URI only in Render's secret environment. Never display it in screenshots, browser settings, Git or logs.
4. Keep [Atlas TLS and certificate checks](https://www.mongodb.com/docs/atlas/reference/faq/security/) enabled. Never allow invalid certificates, skip hostname checks or disable encryption. Use a separate, persistent random JWT signing secret generated from at least 32 random bytes. Generate it once using a secure secret generator and store it privately. Regenerating it on every boot invalidates sessions.
5. Complete the network step in section 3 when Render identifies the service's outbound ranges. The Vercel static site and browsers do not connect to MongoDB.

## 3. Configure one Render web service

In Render choose **New → Web Service**, connect only the approved GitHub repository and use the following settings. Use the dashboard rather than a Blueprint. A separate worker would duplicate the scheduler.

| Setting | Value |
| --- | --- |
| Runtime and instance | Node, Free, one instance |
| Branch | `master` if published as above |
| Region | A free region near Atlas with listed outbound ranges |
| Root Directory | Leave blank, meaning the repository root |
| Build Command | `npm ci --include=dev && npm run build --workspace backend` |
| Start Command | `node backend/dist/server.js` |
| Node version | `NODE_VERSION=24.x` |
| Health Check Path | `/api/health` |
| Port | Leave `PORT` provider-managed, normally 10000 |
| Auto-deploy | Off for initial verification and controlled releases |
| Persistent disk, pre-deploy command | None |

The root owns the lockfile and TypeScript tooling. Explicit dev dependencies keep the compiler available under production settings. Starting Node directly makes it the signal recipient. The root `npm start` wrapper points to the same compiled API. The Render process listens on `0.0.0.0` using the supplied port. See [Render web services](https://render.com/docs/web-services), [Node version selection](https://render.com/docs/node-version) and [platform variables](https://render.com/docs/environment-variables).

### Runtime environment

| Render key | Configuration |
| --- | --- |
| `NODE_VERSION` | `24.x` for the build and runtime. Verify the resolved patch in the build log |
| `NODE_ENV` | `production` explicitly. The hosted API refuses any other mode |
| `MONGODB_URI` | Private, database-specific Atlas driver URI |
| `JWT_SECRET` | Private, stable, high-entropy signing value, at least 32 characters |
| `ENABLE_LOCAL_DEMO` | `false`. Omit `DEMO_PORT` |
| `CLIENT_ORIGIN` | Initially omit if the frontend hostname is unknown. Set the exact production frontend origin in section 5 |
| `PORT`, `RENDER` | Supplied by Render. Do not override or copy local port settings |

Omit optional tuning keys for the defaults. `MONITOR_INTERVAL_MS` is 300000 and `MONITOR_CONCURRENCY` is 8. `REQUEST_TIMEOUT_MS`, `SLOW_RESPONSE_THRESHOLD_MS` and `HEALTH_CHECK_RETENTION_DAYS` accept only 10000, 2000 and 30 respectively. No environment setting changes the 20-service cap or the one-failure incident rule. The local assessment interval is inappropriate here.

### Allow only Render egress in Atlas

1. After the authorized service creation, open its dashboard **Connect → Outbound** and copy every listed CIDR for that service. An initial deploy may return 503 or fail health checks until this step is complete. Do not open the database globally to avoid this ordering issue.
2. In the correct Atlas project, under Network Access → IP Access List, add only those ranges with descriptive labels. Wait until active. Do not add `0.0.0.0/0`, a resolved inbound hostname, a home address as a substitute for Render, or a single observed egress IP.
3. [Render egress ranges](https://render.com/docs/outbound-ip-addresses) are shared by region. Any address within them can be selected. [Atlas IP access](https://www.mongodb.com/docs/atlas/security/ip-access-list/) applies at project scope. Review exposure to other databases first. Strong credentials, narrow permissions and TLS remain essential. If shared ranges are unacceptable or no usable ranges are published, stop and keep the project local.
4. Recheck ranges after a region change or provider notice. Add replacement ranges first, verify access, then remove only obsolete entries approved for removal. Never disturb another client's access. A single static outbound IP is not assumed.
5. Allow automatic connection retries or retry the approved deploy if it failed. Check `/api/health` on the real HTTPS API hostname. Expect 200 with `{"backend":"ok","database":"connected"}`. It checks Mongoose state, not index completion. Verify login and an owned read after setup. Render expects a timely successful HTTP health response. A database outage can therefore prevent a rollout or trigger restarts. See [health checks](https://render.com/docs/health-checks).

## 4. Configure the Vercel frontend

Import the same repository as a **Hobby** project. Confirm eligibility under [Vercel's Hobby terms](https://vercel.com/legal/terms). Stop if the purpose is ineligible. This guide uses direct browser-to-Render requests.

| Setting | Value |
| --- | --- |
| Framework Preset | Vite |
| Production Branch | Same approved branch as Render |
| Root Directory | Repository root (`./`). Override any detected subdirectory |
| Node.js Version | 24.x |
| Install Command | `npm ci --include=dev` |
| Build Command | `npm run build --workspace frontend` |
| Output Directory | `frontend/dist` |
| Production build variable | `VITE_API_ORIGIN` set to the actual Render HTTPS origin |

Use [build overrides](https://vercel.com/docs/builds/configure-a-build) and [Node 24.x](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions). In the Vercel Production environment enter only the public API origin, without a trailing slash, credentials, path, `/api`, query or fragment. Copy the canonical origin exactly. The client appends its own API paths. Vite reads the build process environment directly. Rebuild after any origin change. Do not supply `JWT_SECRET`, `MONGODB_URI` or any other application secrets to Vercel.

The app uses HashRouter. Open the site root or `/#/login`. Fragments stay in the browser. No SPA fallback, API rewrite, serverless function, demo process or `vercel.json` is required for this layout. The local Vite proxy is absent from a static build. Leaving the API origin blank without an equivalent same-origin rewrite sends requests to the static site. Keep preview deployments disconnected from production data.

## 5. Pair origins and verify the proxy boundary

Copy the stable **production** Vercel HTTPS origin into Render's `CLIENT_ORIGIN`. Use the canonical origin alone, with no path, trailing slash or wildcard. Save and deploy the updated API environment only with authorization. A changed frontend origin requires an API configuration update. A changed backend origin requires rebuilding the frontend. Omitted `CLIENT_ORIGIN` leaves cross-origin browser permission disabled. CORS alone does not restrict non-browser clients or public registration.

The API sends bearer auth without cookies. The allowed preflight must include authorization and content-type. No credentialed CORS is needed. Do not add preview or arbitrary reflected origins.

**Proxy setting for this checkout** — Express `trust proxy` remains `false` (zero trusted hops). There is no proxy environment switch. [Render routes traffic through proxies](https://render.com/articles/how-render-handles-ddos-attacks). IP-based quotas can group unrelated clients, and express-rate-limit can log a forwarded-header warning. Do not set blanket trust, read the first forwarded value or guess a hop count. Before wider release verify every ingress path, whether the proxy replaces untrusted headers and whether the API is directly reachable. Only then review a narrowly scoped trust configuration following [Express guidance](https://expressjs.com/en/guide/behind-proxies.html). Treat correct per-client attribution as a pending live requirement.

Global limits are 120 requests per minute per IP, with 20 combined registration and login attempts per IP per 15 minutes and five failed logins per normalized account over that period. Manual checks have separate quotas of ten per owner and two per owner/service each minute. These are in-process counters. They reset on restart and do not coordinate across instances. Check health traffic and representative browsers for accidental shared 429s.

## 6. Budget and operating limits

- [Render Free](https://render.com/docs/free) can spin down after 15 minutes without inbound traffic. Waking can take about a minute. Background work and outbound checks do not guarantee availability. The host can also restart the service. The browser's 10–15 second API deadlines can expire during a cold start. After a deliberate visit, let the API wake and retry a read. Check state before repeating a write.
- The scheduler lives inside that process. While asleep, no scans, samples or transitions occur. Once indexes are ready, overdue services can be checked again. Missed intervals stay missing. An incident may span an unobserved gap. This is a demonstration configuration, **not guaranteed continuous monitoring**. Never add artificial traffic, cron pings or self-requests to prevent sleep.
- Render's 750 free instance hours are shared per workspace per calendar month. Build minutes and bandwidth also have limits. Excess outbound traffic can cause suspension. The free filesystem is ephemeral and the dashboard shell is unavailable. Keep one service, review usage, disable optional paid add-ons and avoid chargeable overages. Stop if a zero-cost setup cannot be maintained. Do not rely on an interactive production shell.
- [Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) include 0.5 GB for data and indexes, 500 connections and transfer/throughput limits. An idle cluster can pause after 30 days. Monitor usage across the entire existing cluster. At the default interval, 20 continuously active services could produce 172,800 scheduled samples in 30 days before manual checks. Raw samples expire after 30 days, cleanup may lag and incidents have no sample TTL. The per-user limit does not bound total registrations.
- Vercel Hobby is subject to eligibility and usage restrictions. Keep builds and previews controlled. Do not enable paid concurrency, additional infrastructure or billing to work around limits. Review current plan terms again before publishing. Restrict monitoring to endpoints you have permission to check. An open signup service can consume the assessment budget. Review outbound network isolation and abuse exposure before a wider launch.

## 7. Verify after a future authorized release

Run these PowerShell 7 commands once against the real origins. Do not paste credentials. A successful preflight alone cannot prove database readiness.

```powershell
$api = Read-Host 'Actual HTTPS Render API origin without trailing slash'
$web = Read-Host 'Actual HTTPS Vercel production origin without trailing slash'
Invoke-RestMethod "$api/api/health"
$headers = @{
  Origin = $web
  'Access-Control-Request-Method' = 'POST'
  'Access-Control-Request-Headers' = 'authorization,content-type'
}
$reply = Invoke-WebRequest "$api/api/services" -Method Options -Headers $headers
$reply.StatusCode
$reply.Headers['Access-Control-Allow-Origin']
$headers.Origin = 'https://untrusted.invalid'
$other = Invoke-WebRequest "$api/api/services" -Method Options -Headers $headers -SkipHttpErrorCheck
$other.Headers.ContainsKey('Access-Control-Allow-Origin')
```

Expect a connected health response, HTTP 204 and the exact frontend origin for the allowed preflight, and no permission header for the foreign origin. If results differ, pause the release.

- Use a new test account in the isolated database. Confirm registration, sign-in, profile, protected routes and sign-out. Inspect only the browser request destination and status. Never share authorization headers or tokens.
- Add one approved public HTTPS endpoint. Confirm initial history and a matching manual result. Verify private and demo URLs remain unavailable. Do not run a public demo server.
- During normal active use observe several five-minute intervals. Compare UTC history and analytics, check persistence after restart and confirm no fabricated samples after a normal sleep. Do not intentionally disrupt the shared Atlas cluster for testing.
- Verify browser refresh on hash routes, cold-start recovery, security headers, per-client quota behavior and provider usage. Record real results before claiming a live deployment.

## 8. Troubleshooting and rollback

| Symptom | Check or action |
| --- | --- |
| Workspace missing, compiler unavailable | Restore root directory and root lockfile. Install dev dependencies for the build. Confirm Node 24 and correct commit. |
| Startup fails before binding | Check process mode, demo flag, canonical HTTPS client origin, required secrets and port. Never dump the environment. |
| Health 503 or server selection failed | Check M0 state, URI database name, active Render ranges, DNS and TLS. Initialization retries after 5 seconds, increasing to 60 seconds. Check index permissions if health is connected but protected routes remain unavailable. |
| Login returns HTML or CORS fails | Inspect the built API origin, remove any duplicate /api, check production versus preview origin, rebuild Vercel after changes and update Render's exact client origin. |
| Unexpected 429 or forwarded-header warning | Check shared proxy attribution and quotas. Keep rate limiting enabled. Hold wider use until the actual proxy chain is verified. |
| Gaps or slow first visit | Check sleep and provider quotas. Allow a cold start. Missing checks are not downtime evidence. |

For a bad release, stop further automatic releases. If the wrong database was selected or monitoring threatens records, suspend the API immediately. Preserve sanitized evidence. Restore the last compatible frontend build and API revision using provider rollback controls where available, or rebuild the known-good commit after authorization. Render Free has limited [rollback history](https://render.com/docs/free). Check [Render rollback behavior](https://render.com/docs/rollbacks) and verify both environments separately. On first deployment with no previous good release, keep the service suspended and remove public access until fixed.

Recheck the origin pair, secret references, network entries and indexes. Rotate credentials if exposed. Do not assume rolling back code restores database contents. Never drop collections, remove shared access entries or delete existing records as a rollback step. Repeat section 7 before resuming.

## Local preparation evidence

These checks predate the hosted assessment.

Node 24.19.0 on Windows. The root install with dev dependencies and the two workspace builds were checked in a temporary copy. A test HTTPS origin was embedded in the frontend and an HTTP origin failed validation. No signing or database configuration markers were found in the checked assets. The compiled backend was exercised locally with simulated Render flags, generated settings and a deliberately unreachable loopback database. Allowed and foreign origin checks, rejection paths, disconnected health, retries and shutdown were exercised. No live Atlas, Render, Vercel or GitHub actions were taken. Provider routing, real credentials, host signal forwarding, actual TLS and database continuity remain unverified.
