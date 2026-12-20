# CloudPulse test report

## Final assessment evidence

[Live frontend](https://cloudpulse-kohl.vercel.app) · [API health](https://cloudpulse-0rg6.onrender.com/api/health) · [GitHub repository](https://github.com/RanjitChavan1818/CloudPulse)

CodeZero recorded 59/59 passing tests (53 backend, 3 frontend, 3 demo), plus passing typechecking and ESLint. Write restrictions blocked its standard build. The developer independently built all three workspaces in PowerShell and manually verified live authentication and API communication.

In [activity 5](CODE0_LOG.md#independent-codezero-review), CodeZero encountered `EPERM` and `TS5033`. Elevated execution failed during process setup. Backend and demo no-emit compilation passed, as did in-memory Vite production bundling with 2,852 modules.

The developer ran `npm.cmd run build` at `D:\CloudPulse`. Vite transformed 2,852 modules in a 736 ms build. CSS measured 27.50 kB, main JavaScript 340.08 kB and reports JavaScript 445.55 kB.

Render Free can sleep, interrupt scheduled checks and delay the first response. API health alone cannot establish scheduler progress. The developer previously tested database recovery. Sustained monitoring through outages remains unproven. Frontend coverage is limited, no coverage percentage was measured and database doubles leave real transaction conflicts unverified. Add integration tests and CI checks.

## Phase 10 review (historical)

Codex Desktop reviewed the working tree on Windows with Node 24.19.0. Codex Computer Use drove Google Chrome. This review predates deployment and CodeZero review. The recommendation then was to hold production release. Isolated checks passed but only the environment example, contributor guide and ignore file were tracked at that point.

## Scope and evidence

- Rechecked the Phase 9.1 fix first. On an isolated port Chrome selected Unhealthy, Degraded, Unavailable, Timeout and Healthy. Each returned 303 with the correct Host, loopback peer and Origin. The displayed state matched each selection. No Forbidden response. The control page sends same-origin referrer policy. Tests retain rejection of opaque, missing and foreign origins and invalid tokens.
- Used Vitest, Supertest and Node tests with isolated data. No writes to existing monitoring records. MongoDB collection, transaction, aggregation and readiness doubles exercised application logic. They cannot establish durable writes, real query plans or transaction conflict behavior.
- Ran a separate compiled Express workflow with real HTTP probes to the local demo. Advanced scheduled due times in memory. Initial ONLINE, two manual HTTP failures with one incident, scheduled ONLINE recovery after 170 ms of estimated incident time, DEGRADED after 5080 ms, and OFFLINE with TIMEOUT after 10061 ms. Elapsed measurements include polling overhead. No HTTP response was needed for timeout. Six samples produced three successes, three failures, 50% uptime, one recovered and one open incident. Dashboard and service summaries, bucket totals, downtime, incident filters and pagination matched the isolated inputs.
- Chrome exercised the compiled frontend and API on loopback with in-memory storage and probes restricted to the local demo. Registration, sign-in, empty dashboard, add, refresh from PENDING to ONLINE, manual check completion, pause with disabled check, resume to PENDING, rename, no-match search, confirmed deletion, profile and five-minute setting, both themes, logout and protected Back navigation passed. Analytics and the UTC table agreed on 100% and 12.09 ms for this separate successful sample set. Desktop navigation switched to a modal drawer at 400% zoom. Escape closed it. Physical mobile devices were not tested.
- Tests cover expired and malformed tokens, racing registrations and service creation, ownership, invalid identifiers and URLs, network/DNS failures, deadlines, overlapping checks, expired leases, stale edits, pause and deletion during work, startup retries, controlled-clock five-minute scheduling, recovery after readiness returns, missing samples and empty metrics. New profile tests cover 401, 503 and malformed responses. No claim of a live five-minute soak.
- Production smoke used generated process-only settings and an unreachable local database. The compiled API bound the configured port, returned sanitized 503 health with configured CORS, logged selection failure and retried. An in-process SIGTERM event closed the listener during retry. This exercised the handler, not host signal forwarding. The API rejected production demo opt-in and an HTTP client origin. The production demo entry point refused startup. The previous user-reported Atlas ping, due query and indexes are historical evidence only. Sustained Atlas connectivity and live automatic reconnection remain open.

## Findings and changes

No critical or high-severity issue was confirmed in this review. Severity reflects local impact and exposure, with no claim that the review proves absence of vulnerabilities.

| Severity | Finding and disposition |
| --- | --- |
| Medium, configuration | Production accepted an insecure HTTP frontend origin. Require a canonical HTTPS client origin when configured. CORS now emits permission only for matching origins. Preflight and disallowed-origin tests pass. Production selected in the process skips local file loading. |
| Medium, operational | IP quotas may group users behind a reverse proxy. Limits are process-local. Verify forwarding and trusted proxy boundaries before release. Do not trust arbitrary forwarded headers. Use shared enforcement before scaling. |
| Low, accepted contract | Registration conflict discloses a registered email. Registration and login share rate limiting. Stateless sign-out clears local state. A copied bearer remains usable until expiration. Review these tradeoffs before public access. |
| Functional, fixed | A scheduled sample could satisfy a timestamp-only manual poll. The UI now requires matching run ID and MANUAL trigger in recent history. Regression and browser checks passed. |
| Deployment, fixed | The client assumed a same-origin rewrite. All four API clients now also support an optional validated HTTPS origin. Verified the configured origin appeared in a separate build and HTTP configuration failed. |

### Controls reviewed

Authentication uses bcrypt cost 12, a 72-byte ceiling, normalized unique email, hidden hashes and a 900-second HS256 token with issuer, audience and subject validation. Browser session state is in memory. API requests omit credentials and reject redirects. React renders text without raw HTML injection in the reviewed views. Demo HTML uses fixed states and a generated token. Protected operations use authenticated IDs, strict Zod inputs, typed filters and owner-scoped queries. Manual limits cover owner and service. Errors and database logs use sanitized categories.

Outbound checks retain literal and DNS screening, mixed-set rejection, narrow DNS64 handling, numeric connection pinning, peer checks, TLS identity validation, per-hop redirect checks and the ten-second deadline. Only explicit development opt-in permits the exact six loopback URLs. Control paths and redirects remain excluded. Maintain network-level egress filtering. Git ignore checks covered root and nested environment paths. No JWT_SECRET, MONGODB_URI or MongoDB SRV prefix was found in frontend build output. Keep all credentials out of public build settings.

## Verification and performance

| Check | Result |
| --- | --- |
| npm run typecheck, npm run lint | Passed across three workspaces |
| npm test | 58 passed, comprising 52 backend, 3 demo and 3 frontend |
| npm run build | All workspaces passed |
| npm audit | Registry reported zero known vulnerabilities before and after unused node-cron removal. Initial sandbox DNS failed and network-enabled retry succeeded. |
| git diff --check | Passed for tracked changes with existing Windows line-ending warnings. Untracked source requires separate review. |

The main bundle was 340.08 kB (108.67 kB gzip), lazy reports 445.55 kB (125.56 kB gzip), CSS 27.50 kB (7.61 kB gzip). Reports use lazy loading, abortable requests and bounded time buckets. Service filtering runs over at most 20 entries. Manual polling now requests at most four recent history pages of ten rows each plus one service refresh. No load or memory benchmark was performed.

Service owner and date indexes support lists. Partial due and sparse lease indexes support scheduling. The active incident partial unique index and service/run uniqueness protect consistency. History uses stable timestamp and ID cursors with a 30-day TTL. Aggregations scope to owned current services and use eight-second query limits. The five-second scheduler scan avoids overlap, limits candidates and bounds active work by process and owner. Check actual scan plans, aggregation costs, bcrypt throughput and memory on representative staging volumes before tuning.

## Phase 11 clean installation

A temporary copy was populated from the Git-eligible working tree, including untracked application files. No existing dependencies, build artifacts or live environment file were copied. Workspace linking failed with EPERM in the restricted temporary directory. A fresh authorized temporary copy passed npm ci, typecheck, lint, 58 tests and the production build. The install reported zero known vulnerabilities and warnings about ESLint 9 support and bcrypt install scripts. The compiled Express app also returned the expected disconnected 503 with a controlled readiness function.

This validates the application files and lockfile on Windows. Documentation and ignore rules were finalized separately. It does not prove that the current Git commit contains the application. A clean clone check is still required after publication preparation. No new Atlas, browser or hosted deployment test was performed during documentation work.

## Phase 12 deployment preparation

Codex Desktop verified typechecking, lint, 59 tests (53 backend, three demo and three frontend), the production build and tracked diff checks. A new regression rejects local demo URLs when the Render marker is present even with development flags. The standalone demo entry point and hosted API also reject misconfiguration. See the [deployment runbook](DEPLOYMENT.md#local-preparation-evidence) for the scope of the local production tests.

The configured origin preflight returned permission and the foreign origin received no permission. The real listener returned 503 against an intentionally unavailable database and closed after an in-process SIGTERM event. A separate compiled Express check with controlled readiness returned both 200 and 503. No real database, provider or published repository was used. Existing Windows line-ending warnings remain. Staging and release checks below still apply.

## Release checklist

1. Verify a complete clean checkout with Node 24, npm ci and all checks above. Review ignored files and secrets before publishing anything.
2. Set NODE_ENV=production in the server process, ENABLE_LOCAL_DEMO=false, platform PORT, a strong random JWT_SECRET and least-privilege MONGODB_URI for a TLS-enabled transaction-capable MongoDB replica set supporting dateTrunc. Use restricted Atlas network access. Do not start the demo workspace.
3. Use npm run build and npm start for the API. Serve frontend/dist via HTTPS. Leave VITE_API_ORIGIN unset for same-origin /api routing, or set it at build time to an origin such as https://api.example.org and set backend CLIENT_ORIGIN to the exact frontend origin. Use no trailing slash, path or secrets. Vite reads the build process setting. Rebuild after changes.
4. On dedicated staging data check /api/health, index readiness, account isolation, persistence and history after restart. Observe several five-minute intervals, interrupt and restore database access, check lease recovery and verify no duplicate incidents. Test host shutdown with active work.
5. Verify actual hosting redirects, proxy IPs, quotas, egress controls, frontend security headers, cross-origin requests, mobile keyboard and screen-reader navigation, slow networks and populated charts. Run independent review before release.
