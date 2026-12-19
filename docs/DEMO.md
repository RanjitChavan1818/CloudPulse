# Local monitoring assessment

Use Node 24 and PowerShell from the repository root. Run `npm ci` on a fresh checkout. Stop any previous API instance. Use a **dedicated empty MongoDB replica-set database** and test account. The scheduler scans the entire configured database, so an isolated account alone cannot protect existing history. Keep the demo on a trusted local machine and avoid forwarding the port.

For a timed presentation, use the [four-minute assessment sequence](ASSESSMENT_DEMO.md). This guide uses the normal five-minute default.

## Start three terminals

1. Start the independent assessment target. The demo reads process variables only and defaults to port 5001.

```powershell
$env:NODE_ENV = 'development'
$env:DEMO_PORT = '5001'
npm run dev:demo
```

2. In a new terminal, set session-only overrides. Enter the isolated connection URI when prompted. The application loader preserves existing process variables. Do not reuse a live URI. The generated signing secret lasts for this session.

```powershell
$env:NODE_ENV = 'development'
$env:ENABLE_LOCAL_DEMO = 'true'
$env:DEMO_PORT = '5001'
$env:PORT = '5000'
$env:CLIENT_ORIGIN = 'http://localhost:5173'
$env:JWT_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"
$env:MONGODB_URI = Read-Host 'Dedicated demo MongoDB URI' -MaskInput
if (!$env:MONGODB_URI) { throw 'Missing isolated database URI' }
npm run dev:api
```

3. Run `npm run dev:web`. Open [CloudPulse](http://localhost:5173) and [Demo controls](http://127.0.0.1:5001/control). Use the numeric IPv4 address exactly. Check [API readiness](http://localhost:5000/api/health) before registering. If the port changes, use the same port (1024–65535) in both processes and URLs.

## HTTP contract

| GET path | Result |
| --- | --- |
| /success | Healthy, 200 |
| /error | Unhealthy, 500 |
| /unavailable | Unavailable, 503 |
| /slow | Degraded, 200 after five seconds |
| /timeout | Timeout, 200 headers delayed fifteen seconds |
| /health | Current selection using the same status and delay as above |
| /control | Local form, excluded from monitoring |

The independent Express process has no database connection. It starts Healthy. Each request captures the selected state at arrival. Restarting resets the state and rotates the form token. POST /control accepts a same-origin form containing the token and one of the five state names, then redirects the browser to the form.

## Demonstrate one incident and recovery

Create one API service with URL **http://127.0.0.1:5001/health**. Keep that URL throughout. Wait for each history row before changing state. Use the manual check action after each change or wait for the next scheduled check. Allow at most two manual checks per service per minute and ten per owner. Wait for the next rate-limit window when needed.

1. Healthy gives ONLINE on the initial check.
2. Select Unhealthy. A 500 gives OFFLINE and opens an incident. Record its ID and opening time.
3. Check again while Unhealthy. Verify the same incident remains open.
4. Select Healthy. A 200 resolves that incident. Estimated duration is the recovery timestamp minus the first failure timestamp.
5. Select Degraded. Expect a successful check over two seconds and DEGRADED.
6. Select Timeout. The ten-second deadline expires before any response headers. Expect OFFLINE, TIMEOUT, no HTTP status and a new open incident.

For exactly these six samples expect three successes, three failures, 50% sampled uptime, no blocked checks, one recovered incident and one active incident. Compare history and dashboard over the same window. Additional scheduled samples change these counts. Select Healthy again to close the second incident if desired.

Stop all processes with Ctrl+C and close the temporary terminals to discard overrides. The regular start command launches only the API. Building all workspaces does not enable the exception or launch the demo.

## Control form troubleshooting

If a submission returns Forbidden, open a fresh GET of the numeric /control URL after a restart. The token rotates at startup. The form page uses a same-origin referrer policy so browser POSTs send the exact Origin. Null, missing and foreign origins still fail. All five states passed the Chrome retest.

## Security boundary

Only explicit NODE_ENV=development plus ENABLE_LOCAL_DEMO=true enables the exception. Production startup rejects an enabled flag. The independent demo also refuses production mode. Service writes and probes check exact original HTTP URLs with the configured port and the six monitoring paths. No localhost aliases, alternate numeric forms, userinfo, query, fragment, extra slash or administration path qualify. No redirect into or out of the demo is allowed. The connector uses a fresh literal IPv4 socket, verifies its address and port before sending HTTP and shares the normal deadline. Public DNS checks, pinning and TLS remain unchanged.

Controls require loopback transport, the exact Host, same Origin on POST and a random process-local form token. Cross-origin reads and framing are restricted. This protects against remote web pages, not other local processes with access to the form. Use only on a trusted workstation. No token is embedded in the monitored URL.
