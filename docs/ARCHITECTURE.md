# System design

[Six architecture diagrams](DIAGRAMS.md) · [Assessment walkthrough](ASSESSMENT_DEMO.md)

## Runtime and configuration

See the [deployment runbook](DEPLOYMENT.md). A Render-hosted process requires production mode before configuration loading, binds the assigned port on all IPv4 interfaces and refuses the local demo. Express proxy trust remains disabled until the production ingress path can be verified.

Use Node 24. From the root run `npm ci`, then `npm run dev:api` and `npm run dev:web` in separate terminals. Vite serves localhost:5173 and proxies /api to localhost:5000. Adjust the proxy if changing the default API port. React uses hash routes and a shared application shell. See the Phase 7 route map below. Tailwind and shadcn aliases are configured. Recharts displays UTC trends with accessible data tables.

Only backend/src/server.ts loads the optional root environment file. Setting NODE_ENV=production in the process skips that load. Process values take precedence. See ../.env.example for names. Supply MONGODB_URI at runtime. CLIENT_ORIGIN selects one browser origin, defaulting to local Vite in development and disabled elsewhere. Set JWT_SECRET to a server-only random value generated from at least 32 random bytes, encoded as hex. Startup requires at least 32 characters. See the monitoring settings below. Never put credentials in frontend variables.

Express 5 uses Helmet, CORS, a process-local 120 requests/minute/IP limit and generic errors. Mongoose connects after binding. Invalid configuration stops startup. Health returns 503 during selection and during initial retry backoff. After connection, driver recovery updates the reported state. Health reads driver state without issuing a query per request. It can lag a network failure. After connecting, provision the unique users.normalizedEmail index before enabling authentication. Initialization retries automatically. Correct persistent permissions or duplicate data issues separately. Health only reports connectivity.

Run `npm run build` then `npm start` for the compiled API. Publish frontend/dist with an /api rewrite or set VITE_API_ORIGIN to a canonical HTTPS API origin in the build environment. See [Phase 10 checks](TEST_REPORT.md). Configure trusted proxy hops only after verifying topology, shared rate limits before scaling, and Atlas TLS, restricted network access and least-privilege credentials. Keep Atlas credentials in server configuration. See [operating limits](REQUIREMENTS.md).

## Phase 3 authentication

Only the backend signs HS256 tokens. Pin issuer cloudpulse-api and audience cloudpulse-web, validate the ObjectId subject and require expiry after 15 minutes. Profile lookup uses the verified subject. No refresh token or revocation list. Logout, reload and expiry drop the in-memory session. A copied token can still be replayed until expiry. Rotating the signing secret invalidates all existing sessions.

Send the bearer explicitly to the configured API profile URL over HTTPS in deployment. Omit cookies and reject redirects. No ambient authentication means cross-site form submissions cannot act as the signed-in user. CORS permits only the configured frontend origin. Prefer the Vercel rewrite and set CLIENT_ORIGIN to the exact HTTPS frontend origin. Memory storage limits persistence but active XSS can still steal tokens. React escapes profile text. Apply a restrictive frontend CSP at the static host before release and avoid untrusted scripts.

Use bcrypt cost 12 and a fallback comparison for absent accounts. Benchmark on Render before launch. In addition to global limits, allow 20 combined registration/login attempts per IP and five failed logins per normalized account per 15 minutes per process. Shared proxy IPs may exhaust the limit until trusted hops are configured. Registration conflicts disclose existing accounts.

## Phase 4 services

Use Atlas or a transaction-capable MongoDB replica set. A standalone mongod cannot support these writes. After the user index succeeds, build the services compound index before enabling service requests. A service index failure leaves authentication available. Initialization retries after index errors. The dashboard fetches all services in the default page because the owner cap equals the page size.

Use the verified JWT subject for all owner predicates. The conditional counter update and insert share a transaction. Delete by owner and ID and decrement only on a matched deletion in the same transaction. Abort on counter inconsistency. Paused services retain their slot. Patch reads and writes share a transaction to avoid conflicting URL and pause state changes. Increment revision on every edit. New services default to monitoringEnabled true and PENDING. A URL change clears observation fields. While disabled the service remains PAUSED. Resuming clears observations and returns it to PENDING.

Deletion removes the parent transactionally. History requires a live owned parent. After commit, asynchronous cleanup targets that owner and service. The TTL index handles remaining rows if cleanup fails.

Storage screening is repeated by the outbound policy for every check and redirect.

## Modular monolith and Phase 5 monitoring

React feature views call a typed HTTP client. Express routers validate strict Zod DTOs, authenticate JWTs and delegate to application services. Repositories enforce owner predicates and transactions. Use bcrypt with a measured cost and reject passwords above its byte limit. Pin JWT algorithm, issuer, audience and expiry. Use short-lived bearer tokens in memory. Rate-limit login by account and IP and manual checks by owner and service. Never accept arbitrary query objects.

After the user, service, incident and health check indexes are ready, start one in-process Node interval. Scan immediately and every five seconds, skip overlapping scans, and wake on committed creation, resume and enabled URL changes. Earlier services without nextCheckAt are due automatically. Each scan selects at most three times the configured pool size. The internal scan projects only service and owner IDs across owners. Claims and all subsequent operations match both IDs. No in-memory backlog accumulates.

MONITOR_INTERVAL_MS defaults to 300000 (5000 to 86400000). MONITOR_CONCURRENCY defaults to 8 (1 to 32). Limit each owner to two and each service to one in flight. Initial and scheduled runs set the next due date from the actual start, skipping missed slots. Manual requests share capacity and leave the automated schedule intact. Due work waits in MongoDB under saturation. Checks before a first observation, including after a reset, use INITIAL. Lease acquisition is atomic, with a random run ID and a 60-second expiry. HTTP runs outside transactions. The completion transaction matches the active owner, service, revision, enabled state and unexpired lease. It updates current health, inserts one sample and applies the incident transition together. Stale completions release only their own lease. Database failures leave missing observations and allow lease recovery.

One scheduler instance is intended. Pool and rate limits are local. A lease fences writes across restarts but does not coordinate global capacity. A suspended host can miss intervals. Never backfill these gaps. On SIGINT or SIGTERM, stop accepting requests and scans, drain accepted work, then disconnect MongoDB. Force exit after 30 seconds.

REQUEST_TIMEOUT_MS, SLOW_RESPONSE_THRESHOLD_MS and HEALTH_CHECK_RETENTION_DAYS are validated against the approved 10000, 2000 and 30. Retention changes need an explicit index migration. History reads enforce the window independently of delayed TTL cleanup. Only final HTTP headers produce a latency. Other failures use null. Persist no raw network errors or payloads.

## MongoDB documents (users, services, healthchecks and incidents implemented)

All documents have ObjectId _id and UTC Date createdAt. Mutable records also have updatedAt. References are ObjectIds. Required unless marked optional. Index order ascending unless marked descending.

| Collection | Fields | Indexes |
| --- | --- | --- |
| users | name, normalizedEmail, passwordHash, serviceCount integer 0–20 | unique normalizedEmail |
| services | ownerId → users, name, url, kind WEBSITE or API, description, monitoringEnabled, status per requirements, revision integer, nextCheckAt, optional leaseId and leaseUntil, nullable lastCheckedAt, lastFailureCode and latencyMs | (ownerId, createdAt descending, _id descending) for stable paging, partial nextCheckAt for enabled services, sparse leaseUntil and default _id |
| healthchecks | ownerId, serviceId → services, runId, trigger INITIAL/MANUAL/SCHEDULED, checkedAt Date, status ONLINE/DEGRADED/OFFLINE, latencyMs, optional httpStatus and safe failureCode | unique (serviceId, runId), (ownerId, serviceId, checkedAt descending, _id descending), single-field TTL checkedAt with expireAfterSeconds 2592000 |
| incidents | ownerId, serviceId, openedAt, active, status, firstFailureCode, nullable httpStatus, resolvedAt, resolution and estimatedDurationMs | unique serviceId where active=true, ownerId with optional active or serviceId then descending openedAt and _id, (ownerId, serviceId, resolvedAt) |

Incident history has no sample TTL.

## Phase 5 outbound network policy

Parse canonical HTTP(S) URLs, reject credentials, fragments, unsupported ports (80/443 only), malformed hosts and local names. Resolve all A and AAAA answers at connection time. Reject mixed or empty sets and any non-global address including mapped IPv4, loopback, private, link-local, metadata, multicast and reserved ranges. Normalize IP literals before checking. Pin a validated address in the connector while retaining original Host, TLS SNI and certificate verification. Verify the peer, disable proxy inheritance and socket reuse across checks. Enforce network egress restrictions too.

Use Axios with automatic redirects disabled. Resolve each Location against the current URL and repeat all validation and pinning for every hop, with a three-hop cap. Send no credentials or cookies. Abort DNS, connect, TLS and response handling under one monotonic ten-second budget. Measure through final headers, cap header size and immediately dispose of the body without decompression. Store only sanitized outcome codes. Never log raw URLs, tokens or upstream errors. Test rebinding, redirect escapes, concurrent claims and timing boundaries with doubles.

The per-hop Node resolver requests both A and AAAA and cancels outstanding DNS on abort. Reject any unsafe member, including mapped IPv6. The sole DNS64 normalization is described below. The Axios HTTP adapter uses a direct Node transport with a numeric hostname, explicit Host and TLS identity checks, no proxy, no pooled agent, a peer check and a 16 KiB header cap. Only the first directly approved answer is attempted. An abort signal and monotonic elapsed checks bound the whole chain. Network-level egress rules remain a deployment requirement for unusual routing, NAT and provider-specific internal destinations. Review special-purpose ranges during maintenance.

Phase 9 implements the [local assessment target](DEMO.md) as an independent Express workspace. The opt-in development connector permits only six exact initial URLs on one configured IPv4 loopback socket. It verifies the connected peer before HTTP, rejects redirects in both directions and excludes the control plane. The public address classifier never treats loopback as public.

## Phase 5.1 DNS64 handling

At each hop recognize a [well-known translation prefix](https://www.rfc-editor.org/rfc/rfc6052.html) address under 64:ff9b::/96 only when it exactly duplicates an independently approved public IPv4 answer from the same resolution. Compare canonical IPv6 forms. Remove these duplicates from connection candidates. Reject the entire set for any other blocked member. Direct translation literals, translation-only responses, unmatched aliases, IPv4-mapped IPv6 and private addresses remain blocked. IPv6-only NAT64 environments without direct IPv4 connectivity may fail. This policy never connects through NAT64.

Use a numeric socket destination, with no second lookup callback. Retain the URL host for Host, SNI and certificate checks. The direct transport supplies a generic CloudPulse/1.0 User-Agent. Preserve the peer check, per-hop screening and one total deadline. The [GitHub API](https://docs.github.com/en/rest/using-the-rest-api/getting-started-with-the-rest-api#user-agent) requires a User-Agent.

## Phase 6 incidents and analytics

Run on a transaction-capable MongoDB deployment supporting $dateTrunc (5.0 or newer). Provision the partial unique index before accepting monitoring work. Each completion first matches owner, live service, enabled state, revision and unexpired lease. The transaction consumes the lease, writes the unique sample and then transitions the incident. Retries that cannot consume the lease do nothing. The shared service write serializes competing completions and administrative updates. OPEN is stored with active=true. An insert-only upsert preserves the first failure code, HTTP status and opening time. ONLINE and DEGRADED resolve an open row once with RECOVERED. RESOLVED has active=false.

Pause alone leaves incidents open. Resume awaits a real observation. Editing the URL or deleting a service closes any current incident transactionally with URL_CHANGED or DELETED. Neither indicates recovery. Incident records are retained, but reads require a live owned parent and exclude deleted services. Sample cleanup on deletion follows the existing policy. The service ID links analytics across URL edits. Names reflect the current service name.

No backfill or rewrite of existing checks. Historical samples still contribute to analytics. Incident tracking starts with the next accepted result after rollout. UNSAFE_TARGET indicates an unobserved endpoint. Exclude it from incident transitions and valid check totals, even in historical data. Preserve the probe's OFFLINE classification for compatibility and show blocked counts separately. The current blocked flag becomes available on the first new result per service.

Only the owner's current services (at most 20) enter either aggregation. Both pipelines filter by owner and service IDs, run with an eight-second database limit and return grouped data. The check window never exceeds 30 days, with at most 721 UTC hour buckets. TTL cleanup can lag. The explicit window excludes expired records. Missing, paused and pending observations contribute no checks. Sum successful ONLINE and DEGRADED samples across all triggers, divide by valid completed samples and multiply by 100. Average only numeric successful latency values, including slow successes. Failed HTTP responses and null durations are excluded. Metrics without a denominator are null. Charts show gaps and include a text table.

Incident duration is elapsed wall time from opening to closure or read time. Estimated downtime sums nonnegative incident spans clipped to the requested interval, in service-milliseconds. Concurrent incidents on distinct services add together. A span can include pauses, blocked checks and sampling gaps. It measures how long an incident remained unresolved and cannot establish continuous failure. Without overlapping incidents or valid checks, return null. Before incident tracking began, absence of recorded incidents cannot establish availability.

## Phase 7 frontend

The public routes are #/ (landing), #/login, #/register and #/health. Authentication redirects to #/dashboard (overview). Protected pages include #/services, #/services/:id, #/incidents, #/analytics and #/settings. The existing #/profile link redirects to Settings. Reloading still drops the in-memory session. The stored cloudpulse.theme value is only the light or dark preference. System appearance is the initial fallback.

The shared shell provides desktop navigation with an icon-only mode, a native mobile navigation dialog, breadcrumbs, theme control and an account menu. The local shadcn/ui controls use the existing New York aliases, Tailwind utilities, class-variance-authority and cn. Lucide icons and a local SVG illustrate capabilities without simulated telemetry. Recharts loads with the reports module. Distribution counts and expandable UTC tables give text alternatives. Detail pages display check evidence and incident history for the selected service.

Manual checks poll recent history up to four times for the matching MANUAL run ID before fetching the service again. The overview sorts the bounded service list by last check and shows the latest five checked services and five recent incidents. Refresh reloads data while retaining the selected analytics range. Updated time describes when the service list or detail loaded. The incident range selector scopes the summary. Incident history searches all dates with service and status filters. Settings reads the profile and server interval. Other read-only limits reflect fixed backend constraints. No editing API is implied.

## Phase 8 monitoring recovery

The listening message confirms an HTTP port binding. Database access and required indexes must also be ready. Initial connection or index failure retries serially after 5, 10, 20, 40 and then 60 seconds between attempts. Shutdown cancels pending retries. A persistent permissions or index conflict still needs operator attention.

After initialization, a single five-second timer checks readiness. Mongoose handles reconnects. A disconnected tick skips work and a failed query releases the scan guard. The next ready tick scans overdue work once, without generating samples for missed intervals. The normal service interval remains five minutes by default. Per-process guards, atomic claims, 60-second leases and revision checks still fence stale results. Completion writes the current state, sample and incident changes in one transaction.

### Troubleshooting a scan warning

1. Confirm the current outbound IP is active in the Atlas project IP Access List. Restore just the authorized entry if inactive. Check DNS and cluster availability if connectivity still fails.
2. From the repository root run **npm run build** and **node backend/dist/server.js --check-monitoring**. This uses normal runtime configuration. It pings MongoDB, executes the due query and inspects service indexes without listening, provisioning indexes, claiming work or recording checks. Expect ping and scan success and both index flags true. Disconnection at diagnostic exit is intentional.
3. Start the stopped backend with **npm run dev:api**. If already running on this version, allow retries to complete. Check **GET /api/health** and verify a fresh scheduled timestamp on an enabled service after its due time. A connected health response alone does not prove a completed check.
4. Distinguish initialization, scan, claim and completion errors. Only fixed reason categories are logged. Scan recovery indicates a successful query. Inspect history separately for persistence. Keep raw errors, URIs, user data and tokens out of logs.
