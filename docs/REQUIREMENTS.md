# CloudPulse requirements

CloudPulse helps a registered user detect failures of public websites and APIs and investigate sampled response times. The implemented scope includes authentication, owner-scoped service management, scheduled and manual monitoring, incidents, analytics, responsive views and a local assessment server. See [verified results and outstanding checks](TEST_REPORT.md).

## Acceptance criteria

- One user role. Only the owner may list, read, edit, delete or check a service or access its history, aggregates and incidents. Reject creation beyond 20 services including paused ones.
- Accept public HTTP(S) GET targets. Run an initial check on creation, schedule every five minutes by default and support manual checks. Apply the same safety rules to every trigger. Recheck after resume or a URL change. Reject concurrent checks on one service and discard results from earlier revisions. Never infer downtime from missing samples.
- Start PENDING. A paused service displays PAUSED and produces no samples. Resume into PENDING until a fresh result. Pausing alone cannot resolve an incident.
- Within a ten-second total deadline classify a final 2xx in at most 2000 ms as ONLINE and a slower 2xx as DEGRADED. Other final responses, timeouts, DNS and network failures are OFFLINE. Validate every redirect before following it.
- Open one incident on the first valid OFFLINE result for a monitored service. A security block is inconclusive and cannot open or resolve an incident. Repeated failures keep it open. The next ONLINE or DEGRADED result resolves it. Retain history across recovery. A URL change or deletion administratively closes any open incident. Pausing leaves it open.
- Sampled uptime equals 100 times (ONLINE + DEGRADED) divided by completed samples. Include initial, scheduled and manual results. Exclude UNSAFE_TARGET from both numerator and denominator and count it separately. Exclude pauses and missing checks. Display no data for a zero denominator. Retain samples for 30 days. Support rolling 24-hour, 7-day and 30-day views. Average only successful measured responses. Show current service counts separately from time-window metrics.
- Support dark and light appearances, keyboard navigation, visible focus, responsive dialogs, readable chart equivalents, loading and empty states. Keep settings read-only except for theme preference and sign-out. Show last check time and missing coverage. Never imply continuous availability from intermittent observations.
- Protect private networks and user data. Enforce deadlines, request limits, safe DNS handling and bounded parallel work as detailed in [architecture](ARCHITECTURE.md).
- Use the isolated [Phase 9 demo target](DEMO.md) for controlled assessments. Email alerts are outside the implemented scope. No generated production records.

## Operating limits

The proposed deployment uses Vercel for frontend assets, Render for the API and scheduler, and Atlas for data. Deployment is pending. Free services may sleep, cold start, throttle or suspend work. A sleeping process cannot schedule checks. Gaps can hide outages and delay detection or recovery. Never backfill invented samples. Continuous monitoring requires an always-running worker and adequate quotas.
