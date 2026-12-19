# CloudPulse

**Monitor public websites and APIs. Trace a failed check from the first error to recovery.**

![Node.js 24](https://img.shields.io/badge/Node.js-24-387D39) ![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6) ![Phase 12 tests](https://img.shields.io/badge/Phase_12_tests-59_passed-087F72)

[Run locally](#run-locally) · [Four-minute walkthrough](docs/ASSESSMENT_DEMO.md) · [Architecture diagrams](docs/DIAGRAMS.md) · [API](docs/API_DOCUMENTATION.md) · [Test evidence](docs/TEST_REPORT.md)

## Overview

A single failed request tells you little about an outage. Did the endpoint stay down? Was it slow when it recovered? Did the monitor lose access to the destination?

CloudPulse is a MERN application for individual operators. It checks public endpoints, records HTTP status and time to response headers, and groups repeated failures into one incident. A successful check closes the incident automatically. The dashboard distinguishes current status from historical observations so a missing sample never becomes invented downtime.

### What you can do

- Register, sign in and manage up to 20 personal website or API monitors, including paused services.
- Run a check immediately or let the scheduler check every five minutes by default. Review HTTP status, latency, failure category and trigger.
- Search services, pause and resume monitoring, and inspect incident opening evidence and estimated duration.
- Compare sampled uptime and mean successful response time over 24 hours, 7 days or 30 days. Read the same UTC trend data in a table.
- Reproduce failures, slow responses and actual timeouts with a local demo server. Keep the monitored URL unchanged throughout recovery.
- Use a responsive workspace with keyboard navigation, light and dark themes, and a system health page.

## How it works

1. React sends a bearer token to Express. The API scopes protected operations to the verified owner.
2. Creating a service returns `PENDING`. The scheduler looks for due work every five seconds. A service lease prevents overlapping claims.
3. A bounded HTTP probe validates the destination before connecting. A 2xx response within 2,000 ms is `ONLINE`. A slower 2xx is `DEGRADED`. Failed checks are `OFFLINE`. A paused service is `PAUSED`.
4. A transaction updates the service, appends a sample and opens or resolves an incident. A stale result cannot overwrite an edited or paused service.
5. Reports aggregate valid observations. **Sampled uptime = 100 × (ONLINE + DEGRADED) / valid completed checks.** Manual checks count. Security blocks are labelled separately and excluded from uptime and incident transitions. An empty window has no percentage.

**Example.** Two failures followed by a slow success produce one resolved incident and 33.33% sampled uptime for those three checks. The response-time mean uses only the slow success.

### Technology and architecture

| Layer | Implementation |
| --- | --- |
| Browser | React, TypeScript, Vite, React Router, Tailwind CSS, shadcn/ui controls, Lucide and Recharts |
| API | Node.js 24, Express 5, Zod, bcrypt, JWT, Helmet and request limits |
| Monitoring | In-process scheduler, Node DNS, HTTP and TLS, Axios with custom transport for public targets |
| Storage | MongoDB replica set or Atlas, Mongoose transactions and indexes |
| Verification | Vitest, Supertest, Node test runner, ESLint and TypeScript |

The API and scheduler share one Node process. MongoDB stores the schedule and leases. The optional demo is a separate loopback process. Explore the [six diagrams](docs/DIAGRAMS.md) and [design decisions](docs/ARCHITECTURE.md).

```text
CloudPulse/
├── backend/src/            Express routes, Mongoose models, probes and tests
├── frontend/src/           React features, shared controls and styles
├── frontend/session.test.mjs
├── demo-server/src/        Local target, control form and tests
├── docs/                   Contracts, assessment guide and verification
├── .env.example            Safe configuration reference
├── package.json            Root workspace commands
└── package-lock.json       Dependency versions for all three workspaces
```

### Database design

| Collection | Purpose | Consistency rule |
| --- | --- | --- |
| `users` | Account and service counter | Unique normalized email |
| `services` | Ownership, URL, health and schedule | Counter and service mutations use transactions |
| `healthchecks` | One observation per completed run | Unique service/run pair and 30-day sample TTL |
| `incidents` | Opening evidence, resolution and duration | At most one active incident per service |

Deleting a service removes it from reports and schedules sample cleanup. Incident records have no sample TTL. Changing a URL closes an open incident administratively. Pausing does not resolve it.

### API overview

Paths below include the `/api` prefix. Protected requests use `Authorization: Bearer <accessToken>`. See [request fields, pagination, errors and response shapes](docs/API_DOCUMENTATION.md).

| Method | Route | Access |
| --- | --- | --- |
| GET | `/api/health` | Public API and database state |
| POST | `/api/auth/register`, `/api/auth/login` | Public, rate limited |
| GET | `/api/auth/me` | Signed-in profile and monitoring interval |
| GET, POST | `/api/services` | List or create owned services |
| GET, PATCH, DELETE | `/api/services/:id` | Details, edit, pause, resume or remove |
| GET, POST | `/api/services/:id/checks` | History or manual request |
| GET | `/api/incidents`, `/api/incidents/:id` | Owned incident list and detail |
| GET | `/api/dashboard`, `/api/services/:id/analytics` | Account and service reports |

### Security

Passwords use bcrypt at cost 12. The browser holds a 15-minute JWT in memory. Sign-out and reload clear the session. The backend validates the issuer, audience, expiry and subject. Strict input schemas reject unknown fields. API, login and manual-check limits are enforced per process.

Public probes screen IP literals and DNS answers, reject unsafe destinations, pin the connection, verify the peer and TLS identity, and revalidate redirects under a ten-second deadline. Response bodies and raw network errors are not stored. Do not put secrets in monitored URLs. The [development exception](docs/DEMO.md#security-boundary) allows six exact loopback URLs only.

## Run locally

### Prerequisites and MongoDB Atlas

Use Node.js 24 and npm. The commands below use PowerShell 7 from the repository root. A standalone MongoDB server cannot perform the required transactions.

1. Provision a dedicated Atlas cluster or transaction-capable replica set with MongoDB 5.0 or newer for `$dateTrunc`.
2. Create a database user with read/write and index creation access limited to the intended database. In Atlas Network Access, authorize the current outbound IP. Check that the entry is active.
3. Obtain the driver connection string, include the database name, encode reserved characters in credentials and keep TLS enabled. Use a separate database for assessments. The scheduler processes all enabled services in the configured database.

### Install and start

1. From the checked-out repository, install the locked dependencies.

```powershell
node --version
npm ci
```

2. In the API terminal set temporary process variables. The following prompts hide the URI and generate a fresh signing secret. Closing the terminal discards these overrides. For persistent development configuration, use the root [example](.env.example) as a reference and keep real values out of Git.

```powershell
$env:NODE_ENV = 'development'
$env:ENABLE_LOCAL_DEMO = 'false'
$env:MONGODB_URI = Read-Host 'MongoDB connection URI' -MaskInput
if (!$env:MONGODB_URI) { throw 'A database URI is required' }
$env:JWT_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"
npm run dev:api
```

3. In another terminal run `npm run dev:web`. Open [CloudPulse](http://localhost:5173) and [API health](http://localhost:5000/api/health). Expect HTTP 200 with `{"backend":"ok","database":"connected"}` once connected. HTTP 503 indicates database unavailability. The listening message alone does not establish readiness.
4. Create an account, sign in and add a public HTTP or HTTPS URL you are authorized to monitor. Wait for the initial check, then refresh the service view.

### Environment reference

| Setting | Default or requirement | Scope |
| --- | --- | --- |
| `MONGODB_URI` | Required, secret | API runtime |
| `JWT_SECRET` | Required, minimum 32 characters. Generate at least 32 random bytes | API runtime |
| `NODE_ENV` | API defaults to `development`. Set explicitly for demo or production | Process |
| `PORT` | `5000` | API listener. Vite proxies to 5000 locally |
| `CLIENT_ORIGIN` | `http://localhost:5173` in development, otherwise CORS disabled if omitted | API, one exact browser origin |
| `VITE_API_ORIGIN` | Unset for relative `/api` calls | Public frontend build variable, canonical HTTPS origin without trailing slash |
| `MONITOR_INTERVAL_MS` | `300000`, range 5000–86400000 | API |
| `MONITOR_CONCURRENCY` | `8`, range 1–32 | API, at most two active checks per owner |
| `REQUEST_TIMEOUT_MS` | Fixed at `10000` | Validated API setting |
| `SLOW_RESPONSE_THRESHOLD_MS` | Fixed at `2000` | Validated API setting |
| `HEALTH_CHECK_RETENTION_DAYS` | Fixed at `30` | Validated API setting |
| `ENABLE_LOCAL_DEMO` | `false` | Explicit development opt-in on API |
| `DEMO_PORT` | `5001`, range 1024–65535 | Set identically on API and demo processes |

The 20-service cap and one-failure incident threshold are fixed in code. Only the backend entry point loads optional local root configuration. Process values take priority. Vite and the demo read process settings directly.

### Controlled demo

Start `npm run dev:demo` in a third terminal. Before starting the API, use the [isolated demo setup](docs/DEMO.md) with `ENABLE_LOCAL_DEMO=true` and explicit development mode. Open [controls](http://127.0.0.1:5001/control) and monitor `http://127.0.0.1:5001/health`. Select Unhealthy, run a check, switch back to Healthy and check again. The incident closes automatically. Allow at most two manual attempts per service per minute.

## Verification

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm audit
git diff --check
```

Phase 12 passed 59 tests, including a Render-specific demo rejection regression. [Phase 10 results](docs/TEST_REPORT.md) recorded **58 passing tests** across the backend (52), demo (3) and frontend (3). Typecheck, lint and build passed. The npm registry reported zero known vulnerabilities at review time. These are recorded results, not a live CI feed.

Chrome verified all five demo states. A real loopback probe timed out at about 10 seconds. The incident workflow used real HTTP and isolated database doubles. Durable writes and sustained Atlas reconnection still need staging verification.

## Screenshots

**Pending capture.** Follow the [screenshot checklist](docs/screenshots/README.md) for actual images and redaction guidance.

## Demo video

**Pending recording and link.** The [four-minute assessment script](docs/ASSESSMENT_DEMO.md) covers the full incident lifecycle.

## Deployment guide

**Deployment pending.** Follow the [zero-budget deployment runbook](docs/DEPLOYMENT.md) for Vercel Hobby, Render Free and the existing Atlas M0 cluster. Render Free can sleep, interrupting checks. Continuous scheduling requires an always-running process.

1. Use a complete checkout, Node 24 and `npm ci` including build dependencies. Configure Atlas network access for the API host and use least-privilege secrets.
2. Use a same-origin `/api` rewrite or set `VITE_API_ORIGIN` in the frontend build environment and `CLIENT_ORIGIN` to the exact HTTPS frontend origin in the API environment. Never expose database or signing secrets through frontend settings.
3. Run `npm run build` from the root. Publish `frontend/dist`. Set `NODE_ENV=production` in the API process, supply `PORT`, `MONGODB_URI` and `JWT_SECRET`, leave the demo disabled and start with `npm start`. Do not launch the demo workspace.
4. Validate TLS, host security headers, egress rules, proxy IP handling and database indexes. Check health and observe several real scheduled intervals in staging before release. See the [release checklist](docs/TEST_REPORT.md#release-checklist).

## Known limitations and future work

A sleeping host misses checks. Incident duration estimates may include monitoring gaps or pauses. Limits are process-local. Sign-out cannot revoke an already copied JWT. Independent review and sustained database failure testing remain pending.

Potential future work includes shared rate limiting, session revocation and optional alerts. These are outside the current implementation.

## AI-assisted development

Codex Desktop assisted with implementation, debugging, tests and documentation. Codex Computer Use exercised browser workflows. One example was reproducing a rejected control form in Chrome, correcting its referrer policy and checking all five states while keeping Origin and CSRF validation intact. See the [engineering log](docs/CODE0_LOG.md).

## CodeZero activities

**Independent CodeZero activities are pending.** Use the [review record](docs/CODE0_LOG.md#independent-codezero-review) for genuine prompts, recommendations, decisions and verification.

## Author

**Pending author confirmation** — name, role and public profile link.
