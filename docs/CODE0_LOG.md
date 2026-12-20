# Engineering and AI activity log

Phase entries preserve the tools and evidence recorded at the time. Codex Desktop and Codex Computer Use activities are distinct from the mandatory independent CodeZero review. Historical test counts describe earlier versions. See the [test report](TEST_REPORT.md) for the latest results.

## Independent CodeZero review

These five records come from the developer’s assessment notes. Original prompt text was unavailable. The phase entries below preserve earlier status and standalone Codex work.

### Activity 1 — Architecture review

- **Objective.** Assess the design’s fit for the assessment.
- **Prompt (reconstructed summary).** Review component boundaries, persistence, scheduling and scaling options without editing files.
- **AI findings.** The MERN modular monolith separates React, Express, monitoring and MongoDB clearly. Transactional persistence supports consistent results. The scheduler shares the API process. Fairness, operational visibility and duplicated frontend API handling warrant attention.
- **Accepted.** Keep the architecture and prioritize scheduler visibility and fairness in future work.
- **Deferred.** Separate workers, Redis and distributed queues need workload evidence to justify the operational cost.
- **Independent verification.** No separate architecture validation or load study was recorded.
- **Code changes.** None. Read-only review.
- **Outcome and limits.** The design fits the assessment. Larger-scale capacity remains unmeasured.

### Activity 2 — Security review

- **Objective.** Evaluate authentication, owner isolation and outbound safety.
- **Prompt (reconstructed summary).** Inspect access controls, public URL checks, browser origins and rate limits. Identify deployment risks.
- **AI findings.** The API uses 15-minute HS256 JWTs, bcrypt cost 12, owner-scoped queries, restrictive CORS and process-local rate limits. SSRF controls validate DNS answers, pin addresses and recheck redirects. Logout leaves issued tokens valid until expiry. Registration can disclose an existing email.
- **Accepted.** Retain these controls. Verify reverse-proxy client attribution and enforce infrastructure-level outbound restrictions before wider use.
- **Deferred.** Distributed limits address multi-instance operation. Server-side revocation and email verification would expand the assessment’s session and account workflows.
- **Independent verification.** The developer configured a regenerated JWT secret, restricted Atlas network access, set the production frontend origin and manually verified live authentication and API communication.
- **Code changes.** None. The developer handled configuration separately.
- **Outcome and limits.** Hardening work remains. CodeZero performed no penetration testing or secret inspection.

### Activity 3 — Monitoring engine review

- **Objective.** Assess scheduling, result integrity and recovery.
- **Prompt (reconstructed summary).** Trace initial, manual and five-minute automatic checks through classification, concurrency controls, persistence, database recovery and graceful shutdown.
- **AI findings.** Checks share a ten-second deadline. A 2xx within 2,000 ms is ONLINE and a slower 2xx is DEGRADED. HTTP failures and timeouts are OFFLINE. Default process capacity is eight checks, with two per owner and one per service. Atomic MongoDB leases, duplicate-write prevention and revision checks protect results. Candidate selection can briefly leave slots idle.
- **Accepted.** Keep the monitoring and transaction logic. Track scheduler fairness, a monitoring heartbeat and database operation deadlines as improvements.
- **Deferred.** These changes need separate scheduling and failure testing. Always-running hosting falls outside the free assessment setup.
- **Independent verification.** The developer previously tested ONLINE, OFFLINE, DEGRADED, timeouts, manual and automatic checks, and database connection recovery.
- **Code changes.** None. Read-only review.
- **Outcome and limits.** Concurrency limits are process-local. Persistence safeguards cannot guarantee exactly-once external HTTP execution. Database outages and Render sleep can leave gaps. API health alone cannot show scheduler progress.

### Activity 4 — Incident and analytics review

- **Objective.** Check incident transitions and sampled metrics.
- **Prompt (reconstructed summary).** Review incident creation, duplicate prevention, automatic recovery, reporting windows and aggregations. Check formulas with examples.
- **AI findings.** Repeated failures keep one incident open until a successful observation. The lifecycle and formulas match requirements. Missing and security-blocked observations are excluded from sampled uptime.
- **Accepted.** Keep the formulas and incident behavior.
- **Deferred.** Coverage statistics, clearer separate blocked counts and endpoint revision history require additional reporting work. Real MongoDB tests need an isolated transaction-capable database.
- **Independent verification.** The recorded examples can be checked by hand. No separate developer database validation was reported for this activity.
  - 80 ONLINE, 10 DEGRADED and 10 valid OFFLINE give (80 + 10) / 100 × 100 = **90%** sampled uptime.
  - Successful responses average (200 + 400 + 2,400) / 3 = **1,000 ms**.
  - Opening at 10:05 and resolving at 10:20 gives **15 minutes** estimated duration.
- **Code changes.** None. CodeZero ran no queries or automated tests during this review.
- **Outcome and limits.** Duration can include pauses and monitoring gaps. A reporting window can combine observations from different endpoint revisions.

### Activity 5 — Testing and code quality review

- **Objective.** Check the existing suite, static checks and production build.
- **Prompt (reconstructed summary).** Run workspace quality checks, investigate build failures and identify gaps in test evidence.
- **AI findings.** CodeZero passed 53/53 backend, 3/3 frontend and 3/3 demo tests (**59/59**), TypeScript typechecking and ESLint. Filesystem restrictions blocked the standard build with `EPERM` and `TS5033`. Elevated execution encountered a process setup error.
- **Accepted.** Use backend and demo compilation without emission and an in-memory Vite production bundle as partial checks. All passed, with 2,852 modules transformed. Verify disk output separately.
- **Deferred.** Broader frontend tests, real MongoDB integration tests, coverage measurement and CI checks require work beyond running the existing suite.
- **Independent verification.** The developer ran `npm.cmd run build` in normal PowerShell at `D:\CloudPulse`. All three workspaces built successfully. Vite transformed 2,852 modules and finished in 736 ms. CSS was 27.50 kB, main JavaScript 340.08 kB and reports JavaScript 445.55 kB.
- **Code changes.** None. CodeZero ran existing checks only.
- **Outcome and limits.** Frontend coverage is limited, no coverage percentage was measured and database doubles cannot establish real transaction or concurrency correctness.

## Assessment documentation update — Codex

Recorded the supplied reviews and developer verification. During README finalization, Codex inspected and embedded all 11 supplied screenshots and verified HTTP 200 from the frontend and API health endpoint. The API reported a connected database. No application tests were rerun.

## Phase 2 implementation record — Codex, 2026-12-19

- Checked ff223a7 and preserved the existing contributor guide edit. Created requirements, architecture and contract documents, npm workspaces, a React connectivity view, Express middleware, runtime configuration, Mongoose startup and public health tests. No product routes, database models, seeds or commits.
- Used Node 24.19.0 and npm 11.17.0. npm cache access initially failed inside the sandbox. Installed dependencies with approved cache access. npm reported zero vulnerabilities and a bcrypt script warning. A direct bcrypt import succeeded.
- Ran npm run typecheck, npm run lint, npm test and npm run build successfully. Restricted Vitest to source after the first run counted emitted tests twice. Final result was three distinct passing tests for connected, disconnected and sanitized failure paths. Repeated backend compilation, type checking, lint and tests after diagnostic changes.
- git check-ignore and git ls-files confirmed the real environment file is ignored and untracked. git diff --check passed with a Windows line-ending warning.
- Initial startup probe timed out waiting for database initialization. Moved connection initiation after HTTP bind. Compiled runtime probes on temporary ports returned HTTP 503 with backend ok and database disconnected for one minute both inside and outside the sandbox. No live 200 confirmed in those runs.
- A longer runtime probe reported DNS or network failure. Live database connectivity remains unverified.
- Browser interaction, deployment, independent review and future product workflows were not tested. Stop at Phase 2.

## Phase 3 implementation record — Codex CLI

- The user resolved the Atlas connectivity issue by adding the current IP to the Atlas IP Access List and independently verified GET /api/health returned {"backend":"ok","database":"connected"}. This supersedes the earlier connectivity result.
- Added the User model and unique index readiness gate, strict validation, bcrypt, JWT middleware, authentication routes and limits. Added React account pages, session state, protected profile/dashboard, theme switching and local logout. Updated requirements, architecture and API contracts. No new dependencies, commits or later-phase features.
- npm run typecheck, npm run lint, npm test (eight Vitest tests and one Node frontend state test) and npm run build passed. git diff --check passed for tracked edits with a line-ending warning for AGENTS.md.
- Exercised the compiled Express app with Supertest, real Mongoose model and isolated collection doubles. Simulated connected health returned 200, registration 201, duplicate 409, login 200, authorized profile 200 and missing token 401. Concurrent registrations were simulated in the test store. No live Atlas writes, browser interaction or deployment tests. Real index creation and concurrency, production bcrypt timing and independent review remain pending.
- Manual check with an isolated database and runtime JWT_SECRET: run both dev scripts, register at /#/register, sign in, verify profile and theme, sign out and revisit /#/dashboard. Check expiry after 15 minutes and public /#/health. Stop at Phase 3.

## Phase 4 implementation record — Codex CLI

- The user independently verified successful Phase 3 registration and confirmed that the registered user data was stored in MongoDB Atlas. This verifies registration persistence only.
- Added the Service model, stable owner/date/ID index, strict input schemas, static URL screening, transactional service count and mutations, protected routes, account navigation and responsive service management views. Updated contracts, requirements and architecture. No dependencies added, no commits and no monitoring requests.
- Initial service tests exposed an incorrectly cloned session double and a widened TypeScript fixture. Replaced the plain object with a test session class and narrowed the fixture. All six service tests passed on rerun. The isolated concurrency test began with one paused service and issued 22 concurrent requests. Nineteen succeeded and three returned 409. The double serialized transactions. This does not verify live database conflict retries.
- Final npm run typecheck, npm run lint, npm test (14 Vitest tests and one Node test) and npm run build passed. git diff --check passed for tracked edits with a Windows line-ending warning on AGENTS.md.
- Separately exercised compiled Express routes with Supertest, signed JWTs, Mongoose and isolated transaction/collection doubles. Anonymous 401, create 201, list/detail 200, foreign read 404, update/pause/resume 200, delete 204, deleted read 404. No real user data accessed. Browser interaction, live replica-set transactions/index creation, deployment and independent review remain unverified.
- Manual check on a dedicated test replica set: sign in, add a service, search/filter, open details, edit, pause, change URL, resume and confirm deletion. Check another account cannot see it before deletion. Confirm the 21st create conflicts even with paused services. Stop at Phase 4.

## Phase 5 implementation record — Codex CLI

- Implemented the shared monitoring engine, direct pinned Axios transport, expiring leases, atomic history/latest writes, TTL and history indexes, owner-scoped manual checks and history, startup/shutdown, frontend controls, and documentation. Added MONITOR_CONCURRENCY to the example configuration. No new dependencies, real environment file access, demo exception, incident processing, analytics or commit.
- Selected a five-second Node interval for due-work discovery, with default five-minute service cadence, eight global slots and two per owner. Creation and enabled URL/reset transitions wake the scanner. Recovery uses persisted due dates and lease expiry. Manual checks do not postpone scheduled checks.
- An initial TypeScript check rejected Promise.withResolvers in tests under the existing ES2023 target. Replaced it with a typed deferred promise. The first Axios transport test failed because the fake request lacked setTimeout. Added the method to the double and reran it successfully.
- Final npm run typecheck, npm run lint, npm test (28 Vitest and one Node test) and npm run build passed. git diff --check passed for tracked changes with Windows line-ending warnings on AGENTS.md and .env.example.
- Exercised compiled Express, JWT verification, monitoring dispatch, classification and history with Supertest and controlled DNS, HTTP and storage doubles. Confirmed 401 without authentication, 202 manual acceptance, 200 history, matching run ID, ONLINE for a simulated 204 and refusal of a loopback target. No external targets or real users were used.
- Live Atlas index creation, conflict recovery, TTL cleanup, DNS/TLS routing, wall-clock scheduling on a deployed host, browser interaction and independent review remain unverified. Use a dedicated replica set and a controlled public endpoint to verify initial, scheduled and manual samples, pause/resume and URL edits. Deploy network egress restrictions. Stop at Phase 5.

## Phase 5.1 investigation — Codex CLI

- Independent browser results reported by the user: Google initially HTTP 200 at 1130.39 ms, then UNSAFE_TARGET for manual and scheduled runs. GitHub API returned UNSAFE_TARGET for all three triggers. HTTP Success was ONLINE, HTTP Failure OFFLINE, Slow API DEGRADED and Timeout OFFLINE at approximately 1193 ms. No historical records were changed.
- Sandbox DNS refused requests. Approved live Node 24 probes reproduced the GitHub rejection with A 20.207.73.85 and AAAA 64:ff9b::14cf:4955. Google alternated between native IPv6 and translated answers including 64:ff9b::8efb:9c77 paired with 142.251.156.119. Replaying the translated set against the pre-fix compiled code reproduced UNSAFE_TARGET. The IPv6 2000::/3 test rejected the DNS64 alias and the all-address check stopped before transport. Historical DNS answers were unavailable.
- Normalized only exact public A duplicates, never dialing the alias. The first corrected GitHub request returned 403. Adding a generic User-Agent produced 200. Both sites reached HTTP 200 with translated answers (Google 6441.63 ms and GitHub 7842.54 ms, both DEGRADED). One compiled run failed with DNS ECONNREFUSED. Retrying the compiled probe returned Google 200 at 442.45 ms and GitHub 200 at 341.57 ms, both ONLINE.
- npm run typecheck, npm run lint, npm test (31 Vitest plus one Node test) and npm run build passed. Regression coverage includes alias ordering, canonicalization, redirects, mixed/private answers, mapped addresses and early HTTP 504. An isolated stalled HTTP double returned TIMEOUT with null latency and null HTTP code after 10008.93 ms wall time. A 1193 ms recorded latency indicates final HTTP headers arrived. The exact original endpoint and code remain unverified.
- Direct probe runs only. No application server, database, real configuration file, browser session or historical data was accessed. No commits or Phase 6 work.

## Phase 6 incident management and analytics — Codex CLI

- The user independently verified live monitoring in the browser after the DNS64 fix. Google was ONLINE at 871.58 ms, GitHub API ONLINE at 233.91 ms, HTTP Success ONLINE at 993.73 ms, Slow API DEGRADED at 5940.94 ms, HTTP Failure OFFLINE at 908.36 ms and Timeout API OFFLINE at 1056.85 ms. The exact Timeout API failure remains unverified. These observations predate Phase 6 reporting.
- Added incident storage, partial unique index, transactional transitions after the lease/revision guard, administrative closures, protected incident and analytics APIs, UTC aggregation, dashboard and individual service reports, charts, accessible tables and incident detail dialogs. No health-check backfill or modification of historical results. No new dependency, authentication or outbound policy change, email delivery, Git commit or Phase 7 work.
- Chose to exclude blocked checks from uptime and incident transitions. Response means include measured successful HTTP responses only. Incident estimates use clipped wall time and can include sampling gaps or pauses. Current service status and open incident counts are separate from period metrics.
- Initial type checks flagged an Express route parameter and MongoDB update types in test doubles. Narrowed both. The first build warned about a 705.50 kB bundle. Loading reports separately brought the entry bundle to 288.02 kB and the reports bundle to 419.09 kB. Final npm run typecheck, npm run lint, npm test (41 Vitest and one Node test) and npm run build passed. git diff --check passed for tracked edits with line-ending warnings on .env.example and AGENTS.md.
- Compiled Express verification with Supertest, signed JWTs and isolated collection and aggregation doubles returned 200 on all four report routes, 401 anonymously, 404 for another owner's incident and 400 for an invalid range. Controlled aggregate inputs yielded 75% sampled uptime, 400 ms average and one excluded block. No actual environment file or user data accessed.
- No local mongod or Docker was available. Live index creation, MongoDB execution of aggregation pipelines, replica-set conflicts, browser rendering and independent review remain unverified. For manual verification on an isolated replica set, toggle a controlled public endpoint between 503 and 200 without changing its URL. Verify repeated failures retain one incident, pause leaves it open and recovery closes it. Check the three report ranges, service filters, UTC tables, dark/light modes and isolation with a second account.

## Phase 7 frontend redesign — Codex CLI

- Added an original inline SVG network illustration, landing page, auth layout, shared controls, desktop sidebar, mobile drawer, profile menu, overview, dedicated reporting routes, responsive service management and read-only settings. Kept the profile redirect and in-memory authentication. Added the optional monitoring interval to the protected profile and literal service-name search to incident filtering, with regression coverage. No new dependencies, dummy monitoring records, real configuration file access, commits or Phase 8 work.
- Browser verification used Codex Computer Use in the in-app browser. The sandbox dev server was unreachable and a second dev process hit Vite's project lock. Switched to compiled loopback previews. The first compiled theme toggle changed the icon but retained light colors, so replaced build-transformed light-dark declarations with explicit palette tokens. The profile menu passed an event as the sign-out reason, causing an expiry notice. Corrected and retested both issues. A temporary test process expired during a tool interruption and was restarted.
- Browser checks covered the landing page, section focus, sign-in and registration, required-field validation, password visibility, protected redirects, sidebar collapse, mobile drawer, five workspace routes, Add Service dialog focus and Escape, empty states, 7-day range retention on refresh, 30-day selection, light/dark switching, profile interval and voluntary logout. Inspected desktop, 768px tablet and 375/390px phone layouts. Used the compiled Express app with an ephemeral in-memory registration, real authentication code, empty collection doubles and no scheduled work. No live Atlas account or external monitoring traffic. Stopped all three preview servers after testing.
- Final npm run typecheck, npm run lint, npm test (42 Vitest and one Node test) and npm run build passed. git diff --check passed for tracked changes with existing Windows line-ending warnings. Populated service details, chart tooltips, incident details, service mutations and live Atlas workflows were not exercised in a browser. Independent review remains pending.

## Phase 8 integration and reliability — Codex CLI

- User independently verified the redesigned browser dashboard against live monitoring data. Six services comprised three online, one degraded and two offline. Of 80 valid checks, 52 succeeded and 28 failed. The 12 security blocks were separate. 52 / 80 = 65% sampled uptime. Two incidents were open. Charts and incident history rendered correctly. These are user observations, not a new Atlas recount. The reported httpbin delay response was HTTP 400. The ten-second deadline remains unchanged. Controlled demo testing stays deferred.
- The user found the current Atlas IP entry inactive, stopped the backend and reactivated the entry. This is a plausible cause of lost connectivity. The original monitor.ts scan catch discarded the exception. Claims and completions have separate handlers, so the due query is the main suspect. An initial connection failure alone could not have produced that warning because the timer starts after indexes. No evidence established the precise historical exception.
- Fixed a separate startup gap where a failed initial connection or index operation ended initialization permanently. Added cancellation, capped retry delay, one scheduler timer even if readiness changes during startup, fixed logging categories and a read-only diagnostic. Preserved owner filters, transaction boundaries, leases, the five-minute default, deadlines, SSRF checks and rate limits. See ARCHITECTURE.md for recovery steps.
- Live checks used normal application runtime configuration only. Sandbox DNS failed. With network access, the source diagnostic initially passed Atlas ping, the actual due query and both service index checks. A separate real HTTPS probe to api.github.com returned 200 ONLINE in approximately 203 ms. No checks were written. After one approval timeout, four compiled diagnostic attempts failed at server selection before the query. The final source diagnostic classified server selection as a network failure. Sustained Atlas recovery and scheduled persistence remain unverified.
- The portable MongoDB download repeatedly timed out or reset. Removed temporary files without executing the unverified binary. No live outage was induced. No live Atlas writes or end-to-end transaction verification. The live backend was left stopped.
- Codex Computer Use verified registration, login, loading and empty states, mobile navigation at 390px, light and dark text colors, desktop Services, logout and protected redirect against the compiled app on loopback with temporary in-memory account storage and empty collections. Stopped the preview.
- Separate compiled Express integration runs used Supertest, Mongoose collection and transaction doubles, simulated readiness loss and controlled probe results. Verified authentication, service CRUD, pause/resume, initial/manual/scheduled results, manual limits, duplicate prevention, filtered cursor pagination, status and history, recovery, deletion with TTL fallback and successful scoped cleanup. Dashboard and service checks with simulated aggregation output matched five valid samples, two successful, three failed, one excluded block, 40% uptime, 1300 ms successful mean, bucket sums and estimated incident duration. This checks API handling and arithmetic, not MongoDB pipeline execution. Automated coverage includes expiry, stale writes, five-minute timing with a controlled clock, lease expiry, retries, overlapping scans, sanitized diagnostics and tied incident cursors.
- Final npm run typecheck, npm run lint, npm test (47 Vitest and one Node test) and npm run build passed. git diff --check passed for tracked files with existing Windows line-ending warnings. Project source and docs were already untracked. No commits. Independent review pending.

## Phase 9 controlled assessment — Codex CLI

- User independently verified Atlas after correcting the IP Access List. Database ping succeeded, read-only monitoring scan succeeded and scheduler indexes showed due and lease both true. Database disconnected normally after the diagnostic. Sustained connectivity remains unconfirmed.
- The demo-server directory was absent in this checkout. Created an independent TypeScript workspace with loopback-only HTTP controls, exact development-only monitoring policy, regression tests and [assessment instructions](DEMO.md). No runtime secret files accessed or changed. No live account or monitoring records used.
- The first compiled local workflow failed with NETWORK. The existing HTTP socket callback observed an empty peer and rejected it. A separate TCP connection exposed the correct peer. The demo now checks the connected TCP address and port before handing the socket to HTTP. Public connections are unchanged.
- A compiled in-process integration harness used real loopback HTTP and the actual probe, service API, scheduler and incident code with isolated collection, transaction and aggregation doubles. The first check was initial, the next two manual and the last three scheduled with due times advanced. One unchanged /health URL produced ONLINE, two HTTP 500 OFFLINE checks with one incident, ONLINE recovery (138 ms estimated duration), DEGRADED (5063 ms elapsed) and OFFLINE TIMEOUT (10054 ms elapsed, no HTTP status). The timeout opened a second incident. Six in-memory history records matched three successes, three failures, 50% uptime, one recovered and one open incident. Checked dashboard and service totals, successful response mean, buckets and downtime. No durable MongoDB write or real aggregation verification.
- The standalone npm run dev:demo started. A separate sandbox client timed out. A separate network-enabled local request returned Healthy. Stopped the demo. Control form transitions were exercised over HTTP without a browser walkthrough.
- npm run typecheck, npm run lint, npm test (51 backend, two demo, one frontend), npm run build and git diff --check passed. Existing line-ending warnings remain for tracked files. Independent review pending. No commits or Phase 10 work.

## Phase 9 control form fix — Codex CLI

Codex Computer Use reproduced Healthy returning 403 in Chrome on an isolated copy at 127.0.0.1:15191 because 5001 was occupied. Loopback and Host matched. The no-referrer page policy caused Origin to be null. Changed only GET /control to same-origin referrer policy. Chrome then sent the expected Origin and all six submissions returned 303 with the selected state visible (Unhealthy, Healthy, Degraded, Unavailable, Timeout, Healthy). Stopped the isolated copy. Added regression coverage for the response policy, missing and null origins with valid tokens, and valid submission. Typecheck, lint, 55 tests, build and tracked diff check passed with existing line-ending warnings.

## Phase 10 final review — Codex Desktop

- Inspected the repository and reconfirmed the Phase 9.1 fix in Chrome through Codex Computer Use. All five button POSTs returned 303 with the correct Origin and visible state. Also exercised the compiled browser workflow with temporary accounts, real loopback checks and memory-only persistence.
- Added optional validated HTTPS frontend API origin support, stricter production client origin handling, explicit CORS matching and process-only production startup when NODE_ENV is supplied as production. Matched manual results by run ID and trigger. Removed unused node-cron. Added CORS, manual result and failed profile regression coverage.
- Typecheck, lint, 58 tests and build passed. npm audit initially could not resolve the registry in the sandbox. Network-enabled checks returned zero vulnerabilities. Tracked diff check passed with existing line-ending warnings. Production demo opt-in correctly caused npm start to exit 1. Tested disconnected health and simulated SIGTERM with isolated process configuration. No deployment, Git commit, live database writes or independent CodeZero review.
- See [TEST_REPORT.md](TEST_REPORT.md) for the evidence, limitations and release checklist. Most source files remain untracked. Durable database and production topology verification are pending.

## Phase 11 repository preparation — Codex Desktop

- Authored the [README](../README.md), [six Mermaid diagrams](DIAGRAMS.md), [assessment guide](ASSESSMENT_DEMO.md) and [screenshot checklist](screenshots/README.md). Updated contracts, runtime settings, test evidence and the pending independent review template. Labeled fixed limits in the example and expanded ignore rules. No application logic changed.
- Checked Git inventory, ignore behavior, the tracked versions and reachable history with a local pattern scan that reports only matches by file and rule. No credential values were printed. A heuristic scan cannot certify absence of secrets. The actual environment file was excluded.
- The sandbox blocked workspace links during the first temporary install. A separate authorized copy passed npm ci, typecheck, lint, 58 tests, production build and compiled disconnected health. See the [clean installation record](TEST_REPORT.md#phase-11-clean-installation). Original dependencies were preserved.
- Author identity, screenshots, recording, independent CodeZero activities, actual hosted verification and clean-clone verification remain pending. No new browser evidence, commits, pushes or deployments.
- Final working-tree typecheck, lint, 58 tests, build and tracked diff checks passed. Windows line-ending warnings remain. Checked relative Markdown links locally. Mermaid rendering on GitHub remains pending.

## Phase 12 deployment preparation — Codex Desktop

- Reviewed workspace scripts, source, provider documentation and Git state. Added [deployment instructions](DEPLOYMENT.md) for a zero-budget assessment, including shared Atlas network exposure, proxy limitations, browser origin pairing, cold starts and rollback. No provider accounts, deployments, Git commits, pushes, keep-alive mechanisms or database changes.
- Required production mode on Render before optional local configuration loading, made the hosted bind address explicit and blocked the local demo on Render even under development flags. Added a regression. Corrected a TypeScript overload error in the first listener change by using the options overload.
- Checked a clean temporary install and backend and frontend workspace builds, HTTPS build settings, preflight responses, production failures, retry and shutdown paths. Root typecheck, lint, 59 tests, build and tracked diff check passed. See [test evidence](TEST_REPORT.md). Live verification and independent CodeZero work remain pending.
