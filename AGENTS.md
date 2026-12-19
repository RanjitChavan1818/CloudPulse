# CloudPulse contributor guide

CloudPulse – Automated Website and API Health Monitoring Platform helps individual users monitor public endpoints, investigate incidents and understand sampled performance. The target is a secure, testable demonstration suitable for cloud deployment.

## Working agreement

1. Read [requirements](docs/REQUIREMENTS.md) for behavior and [architecture](docs/ARCHITECTURE.md) for boundaries and proposals. Check the working tree before editing. Preserve existing work.
2. Phase 2 covers design, application setup, database connectivity and GET /api/health. Wait for explicit approval of each subsequent phase. A proposed directory, endpoint or test is never authorization to build it.
   See [API contracts](docs/API_DOCUMENTATION.md) for delivery status. Record actual work and verification in [the log](docs/CODE0_LOG.md).
3. Stay within the approved scope. Record assumptions and technical decisions. Ask before changing requirements, adding dependencies outside the stack or taking destructive actions. Keep Git and GitHub changes focused. Never commit secrets.
4. Report what changed, checks actually run, failures, skipped checks and outstanding decisions. Stop at the phase boundary.

## Engineering standards for approved implementation phases

- Use strict TypeScript on both sides. Narrow unknown input with Zod, name units explicitly and store timestamps in UTC. Keep classification and uptime calculations pure and independently testable.
- Keep the Express backend a modular monolith. Separate HTTP parsing, business rules, outbound networking and Mongoose persistence. Route all check triggers through one monitoring module. Keep scheduling out of request handlers.
- Organize React by feature. Share accessible shadcn/ui controls, theme tokens and typed API handling. Provide keyboard access, visible focus and text equivalents for colors and charts.
- Follow the stack in the architecture. Prefer existing modules over new dependencies. Keep fixtures in tests or the isolated demo server. Never seed dummy production data.
- Use Vitest for domain boundaries and Supertest for Express integration. Test isolation between owners, concurrent requests, failures and recovery. Use controlled clocks, DNS and HTTP doubles. Never point tests at production.

## Security invariants

- Agents must never access or modify real environment or secret files. Use only `.env.example` for configuration names. Keep secrets server-side and out of Git, logs, errors, browser builds and examples.
- Authenticate protected operations and scope every resource query to the verified owner. Reject unknown input fields and unsafe database operators. Rate-limit authentication, API traffic and manual checks.
- Apply the outbound policy in the architecture before every connection and redirect. Never globally disable SSRF controls. Maintain deadlines, resource limits and sanitized centralized errors.

## Local workflow

- Use Node 24 and npm workspaces from the repository root. Restore with `npm ci`. Run `npm run dev:api` and `npm run dev:web` separately. Only the backend entry point loads root configuration at runtime.
- Before handoff run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. Exercise the built API separately from tests. Keep independent review pending until someone performs it.
- Treat the 20-service cap, incident uniqueness and owner isolation as database consistency requirements. Keep raw samples for 30 days. Report missing data separately from downtime.
- Keep Phase 2 limited to the system health surface. The demo server and optional email delivery need separate approval. Never commit automatically.
