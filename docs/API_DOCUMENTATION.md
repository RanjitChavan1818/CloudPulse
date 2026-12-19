# REST API

## System health

GET /api/health is public, takes no body and returns uncached JSON. HTTP 200 returns `{"backend":"ok","database":"connected"}`. HTTP 503 returns `{"backend":"ok","database":"disconnected"}`. This measures API reachability and Mongoose state only. A stopped process cannot respond. Unknown routes return 404 NOT_FOUND. Excess traffic returns 429 RATE_LIMITED. Unexpected handler failures return 500 INTERNAL_ERROR. Error shape is `{"error":"CODE"}`.

## Authentication

Public POST /api/auth/register and /api/auth/login require application/json (4 KiB limit). Registration accepts name, email and password and returns 201 {user}. Login accepts email and password and returns 200 {accessToken,expiresAt,user}. GET /api/auth/me requires `Authorization: Bearer <accessToken>` and returns 200 {user,monitorIntervalMs}. Phase 7 adds the running interval in milliseconds when the engine is configured. Clients display unavailable if omitted. User contains only id, name and email. expiresAt is UTC ISO 8601. Auth responses are uncached. Logout is local, with no API endpoint.

Trim names to 1-80 characters. Trim and lowercase email (maximum 254). Passwords require at least 12 UTF-16 code units and at most 72 UTF-8 bytes, without trimming. Reject unknown body fields. Errors use the health error envelope. Expect 400 INVALID_INPUT, 401 UNAUTHORIZED, 409 EMAIL_IN_USE (reveals account existence), 429 RATE_LIMITED or 503 UNAVAILABLE while the database or index is unavailable.

## Services

All paths below are relative to /api. Use JSON and Authorization Bearer JWT except for register and login. Never send ownerId. IDs are strings, timestamps ISO 8601 UTC, durations milliseconds. Reject unknown fields. List responses use {items,nextCursor} with opaque cursor, default limit 20, maximum 100 and descending timestamp plus ID ordering. Time ranges are [from,to), default last 24 hours, within retained history for sample queries.

| Method and path | Input | Success |
| --- | --- | --- |
| POST /services | name, url, kind WEBSITE or API, optional description | 201 Service PENDING |
| GET /services | optional status, cursor, limit | 200 Service list |
| GET /services/:id | none | 200 Service |
| PATCH /services/:id | one or more of name, url, kind, description, paused boolean | 200 Service, resume resets to PENDING |
| DELETE /services/:id | none | 204 empty |

All five service routes require a bearer token. Service responses contain id, name, kind, url, description (empty string if omitted), monitoringEnabled, status, blocked, lastCheckedAt, latencyMs, createdAt and updatedAt. Times use UTC ISO strings. Last check and latency are null until checks exist. Creation, resume and a URL change on an enabled service make it due immediately. Responses do not wait for the probe.

POST and PATCH use JSON bodies up to 16 KiB. Names are trimmed to 1-100 characters, descriptions to at most 500. Send an empty description to clear it. URLs are canonical HTTP(S), at most 2048 characters, with no credentials or fragment. Use ports 80 or 443 except for the [explicit development demo](DEMO.md). Malformed fields, unknown keys, invalid IDs or malformed pagination return 400 INVALID_INPUT. Blocked destinations return 422 UNSAFE_TARGET. The 21st service returns 409 SERVICE_LIMIT, including when existing services are paused. Missing and foreign records both return 404 NOT_FOUND.

PATCH with {"paused":true} disables monitoring and sets PAUSED. Send {"paused":false} to resume into PENDING. Editing the URL clears the last observation and preserves pause state. DELETE permanently removes the owned service and releases its slot. Follow nextCursor until null, keeping the same status filter. Search runs locally over the full bounded list.

## Monitoring checks

| Method and path | Input | Success |
| --- | --- | --- |
| POST /services/:id/checks | empty | 202 {runId} |
| GET /services/:id/checks | from, to, cursor, limit | 200 Sample list |

Both check routes require the owner bearer token and a valid service ID. POST takes no body, reserves capacity and returns a run ID before completion. It allows up to 10 attempts per owner and 2 per owner/service per minute per process. Expect 401 UNAUTHORIZED, 404 NOT_FOUND for a foreign or missing parent, 409 PAUSED or CHECK_IN_PROGRESS, 429 RATE_LIMITED, or 503 UNAVAILABLE for unavailable capacity. A stale or interrupted run can end without a sample.

GET returns {items,nextCursor}. Each item has id, serviceId, runId, trigger (INITIAL, SCHEDULED or MANUAL), checkedAt, status, latencyMs, httpStatus and failureCode. Failure codes are HTTP, DNS, NETWORK, TIMEOUT, REDIRECT or UNSAFE_TARGET. Success has null failureCode. The last available HTTP code can be null. Latency is measured through final response headers and is null when unavailable. No raw errors, resolved addresses or response contents are returned.

Use ISO timestamps with offsets for the inclusive from and exclusive to. The default is the preceding 24 hours. Supply a nonempty range within the previous 30 days. Invalid ranges and cursors return 400 INVALID_INPUT. Pages sort by descending checkedAt then ID. Reuse the same range with the returned cursor. The details view shows 10 samples per page and offers refresh. Check Now polls recent history at most four times for a MANUAL sample matching the returned runId, then refreshes the service.

## Incidents and analytics

| Method and path | Input | Success |
| --- | --- | --- |
| GET /incidents | optional serviceId, search, status or active, from, to, cursor, limit | 200 Incident list |
| GET /incidents/:id | none | 200 Incident |
| GET /dashboard | range or from/to, optional bucket | 200 Analytics |
| GET /services/:id/analytics | range or from/to, optional bucket | 200 Analytics |

All four routes require a bearer token. Use /api as the prefix. Foreign resources and missing parents return 404. Invalid input and unsupported query keys return 400. Responses are uncached.

Incident list returns {items,nextCursor} in descending openedAt and ID order. Default limit 20, maximum 100. Phase 7 adds search, a literal case-insensitive substring of the current owned service name (up to 100 characters). Filtering occurs before pagination. Pass status=OPEN or RESOLVED, or active=true or false. Optional ISO timestamps with offsets restrict openedAt to [from,to). By default list all retained incidents of live services. Keep filters unchanged when passing a cursor. Details take no query parameters. Each incident exposes id, serviceId, serviceName (current name), status, active, openedAt, firstFailureCode, nullable httpStatus, nullable resolvedAt and resolution, estimatedDurationMs, createdAt and updatedAt. Open durations are evaluated when read. RECOVERED indicates a successful sample. URL_CHANGED and DELETED are administrative. Deleted parents are hidden.

Analytics defaults to range=24h. Supported presets are 24h, 7d and 30d. Alternatively specify ISO from and to within the last 30 days, inclusive start and exclusive end. Default to is now, default from is one day earlier. Use bucket=hour or day. Hour is the default up to 24 hours, day for longer periods. UTC buckets align to the clock and the first and last can be partial.

Analytics includes from, to, bucket, totalServices, countsByStatus, blockedServiceCount, activeIncidentCount, resolvedIncidentCount, recoveredCount, estimatedDowntimeMs, completed, successful, failed, blocked, uptimePct, averageResponseMs and buckets. Current counts are snapshots. Resolved counts use closure time and include administrative closures. recoveredCount is the confirmed subset. Each bucket has start and the same check counts, percentage and response mean. Empty buckets have zero counts and null metrics. Service responses also include blocked, identifying an enabled service whose latest result was blocked under Phase 6. These services are included in OFFLINE status counts and identified separately.

See [analytics definitions](ARCHITECTURE.md#phase-6-incidents-and-analytics) for exclusions and estimate limits.

Use 400 INVALID_INPUT for invalid fields or ranges, 401 UNAUTHORIZED for invalid credentials or tokens, 404 NOT_FOUND for missing or foreign resources, 409 SERVICE_LIMIT, PAUSED or CHECK_IN_PROGRESS for conflicts, 422 UNSAFE_TARGET for rejected destinations and 503 UNAVAILABLE for temporary infrastructure failures. Never return stack traces or target response bodies.

## Local demo HTTP contract

See [demo endpoints and control form](DEMO.md#http-contract). These routes belong to the independent loopback server on port 5001. The CloudPulse API and its system health route remain separate.
