# CloudPulse architecture diagrams

[Project overview](../README.md) · [Design decisions and indexes](ARCHITECTURE.md) · [REST contracts](API_DOCUMENTATION.md)

## System architecture

Three npm workspaces run independently. The API and scheduler share a Node process. Only that process accesses MongoDB.

```mermaid
flowchart LR
  User[Browser] --> Web[React and TypeScript]
  subgraph API[Node and Express]
    Routes[REST routes] --> Auth[JWT verification]
    Routes --> Accounts[Registration and login]
    Auth --> Services[Service operations]
    Auth --> Reports[Incident and analytics queries]
    Services --> Engine[Monitoring engine]
    Timer[Five-second scan] --> Engine
    Engine --> Probe[Validated HTTP probe]
  end
  Web -->|JSON over HTTP or HTTPS| Routes
  Accounts --> DB[(MongoDB via Mongoose)]
  Services --> DB
  Reports --> DB
  Engine --> DB
  Probe --> Public[Public HTTP and HTTPS endpoints]
  Probe -. Explicit development opt-in .-> Demo[Loopback demo]
  User -. Local control form .-> Demo
```

## Authentication

[Account service](../backend/src/auth.ts) · [Browser session](../frontend/src/features/session.ts)

```mermaid
sequenceDiagram
  actor User
  participant Web as React
  participant API as Express
  participant DB as MongoDB
  User->>Web: Register
  Web->>API: POST /api/auth/register
  API->>API: Validate, normalize email, hash with bcrypt
  API->>DB: Insert with unique normalized email
  API-->>Web: 201 profile or 409 conflict
  User->>Web: Sign in
  Web->>API: POST /api/auth/login
  API->>DB: Look up credentials
  API->>API: Compare password
  alt Valid credentials
    API-->>Web: Access JWT, expiry and profile
    Web->>API: Protected request with bearer token
    API->>API: Verify HS256, issuer, audience, subject and expiry
    alt Valid token
      API->>DB: Scope resource query to subject
      API-->>Web: Owned data or 404
    else Invalid or expired
      API-->>Web: 401
      Web->>Web: Clear session
    end
  else Incorrect credentials
    API-->>Web: 401
  end
  User->>Web: Sign out locally
  Web->>Web: Discard token and profile
```

## Monitoring

[Scheduler](../backend/src/monitor.ts) · [Probe](../backend/src/probe.ts) · [Persistence](../backend/src/checks.ts)

```mermaid
flowchart TD
  A[Startup, timer or service change] --> B{Ready and scan idle?}
  B -->|No| Wait[Wait for another tick]
  B -->|Yes| Due[Find due enabled services]
  Due --> C{Capacity and atomic lease?}
  M[Owner manual request] --> L[Authenticate and rate limit]
  L --> C
  C -->|No| Skip[Skip or reject manual request]
  C -->|Yes| V{Allowed destination?}
  V -->|Public| D[Validate DNS answers or IP literal]
  D -->|Safe| P[Pin address and verify peer]
  D -->|Unsafe| Block[UNSAFE_TARGET]
  V -->|No| Block
  V -->|Exact local demo| Local[Verify loopback peer and port]
  Local --> H[GET through response headers]
  P --> H
  H -->|Allowed public redirect| V
  H -->|Final response or failure| R[Classify within 10 seconds]
  D -->|Resolution failure| R
  Block --> F{Enabled, same revision and valid lease?}
  R --> F
  F -->|No| Drop[Discard stale result]
  F -->|Yes| Commit[Transaction updates service, sample and incident]
```

Public redirects are revalidated for up to three hops. The development exception applies only to the original URL. Manual checks leave the next scheduled time unchanged. Missed checks produce gaps.

## Incident lifecycle

[Transition logic](../backend/src/incidents.ts). The states below describe one incident. A later failure after closure creates a new record.

```mermaid
stateDiagram-v2
  [*] --> NoOpen
  NoOpen --> NoOpen: Success or security block
  NoOpen --> OPEN: First valid OFFLINE result
  OPEN --> OPEN: Repeated failure, pause or security block
  OPEN --> RESOLVED: ONLINE or DEGRADED / RECOVERED
  OPEN --> RESOLVED: URL_CHANGED or DELETED
  RESOLVED --> [*]
```

The unique partial index permits one active incident per service. Administrative closure is counted separately from confirmed recovery.

## Database relationships

Selected fields are shown. References describe application ownership. MongoDB does not enforce relational foreign keys. Deletion hides history, so historical references can outlive their service.

```mermaid
erDiagram
  USERS ||--o{ SERVICES : owns
  USERS ||--o{ HEALTHCHECKS : owns
  USERS ||--o{ INCIDENTS : owns
  SERVICES ||--o{ HEALTHCHECKS : produces
  SERVICES ||--o{ INCIDENTS : experiences
  USERS {
    ObjectId _id PK
    string normalizedEmail UK
    string passwordHash
    int serviceCount
  }
  SERVICES {
    ObjectId _id PK
    ObjectId ownerId FK
    string kind
    string url
    string status
    boolean monitoringEnabled
    int revision
    date nextCheckAt
    string leaseId
    date leaseUntil
  }
  HEALTHCHECKS {
    ObjectId _id PK
    ObjectId ownerId FK
    ObjectId serviceId FK
    string runId
    string trigger
    date checkedAt
    string status
    number latencyMs
    string failureCode
  }
  INCIDENTS {
    ObjectId _id PK
    ObjectId ownerId FK
    ObjectId serviceId FK
    boolean active
    string status
    date openedAt
    date resolvedAt
    string resolution
    number estimatedDurationMs
  }
```

## Deployment topology

The [assessment deployment](DEPLOYMENT.md) uses separate frontend and API origins. The diagram also shows the optional rewrite. The demo stays local.

```mermaid
flowchart LR
  Browser[Browser] -->|HTTPS| Static[Static host serving frontend/dist]
  Static -->|Optional same-origin API rewrite| Server
  Browser -->|Optional configured HTTPS API origin| Server[Render Free Node API and scheduler may sleep]
  Server -->|TLS and restricted network access| Atlas[(MongoDB Atlas)]
  Server -->|Validated outbound GET| Targets[Public targets]
```
