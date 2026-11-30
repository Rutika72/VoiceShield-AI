# VoiceShield AI

VoiceShield AI provides a Worker Portal for reporting workplace hazards and a
Manager Portal for reviewing incidents. The Manager Portal is an unauthenticated
demo; authentication and role-based authorization are not implemented. Do not
use it as a production-secure management system.

## Current Prototype Limitations

This is a hackathon prototype, not a production safety system.

- **No authentication.** Manager authentication and role-based authorization
  are not implemented. The Manager Portal is an unauthenticated demo using a
  fixed demo organization and worksite.
- **Not implemented:** recurrence detection, analytics, critical alerts and
  photo upload. `SPEC.md` describes these as planned features only.
- **Docker:** the Docker Compose configuration exists, but the Docker runtime
  has not yet been verified. Local development with `npm` is the tested path.
- **Gemini is optional.** AI analysis through Gemini requires a server-side
  `GEMINI_API_KEY`; the key is never sent to the browser. Without it, a
  deterministic rule-based fallback is used, risk is shown as "Unassessed", and
  the UI states that the suggestions are rule-based. Use of Gemini is subject to
  Google's terms and any applicable data policies, since transcripts are sent
  to the API when it is enabled.
- **Speech recognition varies by browser.** Voice input uses the browser's
  speech recognition, whose support and language coverage differ. Typed
  reporting is always available.
- AI risk suggestions are not manager-approved and require qualified human
  review. This is not an emergency alert system.

## Manual demo walkthrough

1. Start the backend and frontend (see below) and open
   [http://localhost:5173/worker](http://localhost:5173/worker).
2. Worker Portal: choose a language, then speak (microphone) or type a hazard
   description. Click "Review AI understanding" and edit the transcript if
   needed.
3. Optionally pick a department and team, tick the confirmation box and submit.
   The portal shows an incident reference such as `VS-DEMO-MAIN-2026-000001`.
   Departments and teams appear only if demo data has been seeded
   (`npm run db:seed` in `server`, against a database you intend to seed).
4. Open [http://localhost:5173/manager](http://localhost:5173/manager). Find the
   incident in the dashboard and list, then open its detail page.
5. Update the incident status, create a corrective action, update that
   action's status, and review the history timeline.

## Local development (Windows PowerShell)

Use two PowerShell terminals from the project root.

Backend terminal:

```powershell
Set-Location .\server
npm ci
npm run dev
```

Frontend terminal:

```powershell
Set-Location .\client
npm ci
npm run dev
```

Vite serves the frontend at [http://localhost:5173](http://localhost:5173) and
proxies `/api` requests to the backend at `http://127.0.0.1:3000`.

The local development defaults require no environment variables:

- `NODE_ENV` defaults to `development`.
- `HOST` and `PORT` default to `127.0.0.1` and `3000`.
- `DATABASE_PATH` is optional in development and defaults to
  `server/data/voiceshield-dev.sqlite`.
- `CORS_ORIGINS` is optional in development and defaults to the two Vite
  localhost origins.
- `GEMINI_API_KEY` is optional. Leave it unset to use deterministic fallback;
  if supplied, it must be non-empty. For local development, set it only in
  the backend process environment; the server does not load `.env` files.

For production mode, set `NODE_ENV=production`; `DATABASE_PATH` is then
required. The Docker Compose configuration sets both, along with `HOST`,
`PORT`, and the frontend-origin allowlist. `CORS_ORIGINS` must contain exact
HTTP(S) origins; wildcard origins are rejected.

## Portals

- Landing page: `/`
- Worker Portal: `/worker`
- Manager Portal: `/manager`

On the local Vite server, use `http://localhost:5173/worker` and
`http://localhost:5173/manager`. The Manager Portal is a demo without
authentication or role-based authorization.

## Tests, lint, and production build

Run frontend checks from `client`:

```powershell
npm test
npm run lint
npm run build
```

Run the backend tests that use in-memory databases from `server`:

```powershell
$env:NODE_ENV = 'test'
npm test -- tests/database-safety.test.js tests/health.test.js tests/manager-dashboard.test.js tests/manager-worksite-isolation.test.js tests/phase4.test.js tests/phase5a-isolation.test.js tests/phase5a-migrations.test.js tests/phase5b-hazards.test.js tests/phase5c-intelligence.test.js
```

The full backend suite is `npm test`. The corrective-action and incident-search
integration tests require `DATABASE_PATH` to point to a prepared, isolated
E2E database named `voiceshield-e2e.sqlite`. The corrective-action test writes
temporary test records before cleaning them up. Never point these tests at the
protected original database or an E2E database containing data you need to
preserve.

## Run with Docker Compose

Requirements: Docker Engine and Docker Compose v2.24 or newer.

From the project root, run:

```powershell
docker compose up --build
```

Open [http://localhost:8080](http://localhost:8080). The Worker and Manager
routes remain `/worker` and `/manager`.

The API is available through the frontend's same-origin `/api` reverse proxy
and is not published as a host port. Compose waits for the API health check
before starting the frontend.

Press Ctrl+C to stop the foreground services. To stop the Compose project
later, run:

```powershell
docker compose down
```

SQLite is stored in the Compose-managed named volume keyed as
`voiceshield-data` (normally named `<project>_voiceshield-data`), mounted at
`/var/lib/voiceshield`. The backend creates or opens `voiceshield.sqlite`
there and runs the existing migrations on startup. The named volume survives
container restarts and `docker compose down`; do not remove it if you need to
preserve its data.

## Optional Gemini configuration

No Gemini key is needed to start the application or demonstrate incident
understanding. Without `GEMINI_API_KEY`, the server returns its deterministic
transcript-based fallback. That fallback is limited phrase matching, not
comprehensive multilingual understanding.

To configure Gemini in Compose, copy `.env.example` to `.env` and add a
**non-empty** `GEMINI_API_KEY` value to `.env`. Keep the key out of
`.env.example`, source control, and build contexts. Leave the key unset to use
deterministic fallback. Compose loads `.env` only when it exists; an empty key
assignment is invalid.

`CORS_ORIGINS` defaults to the two localhost origins on port 8080. Set it to
the exact browser origin when serving the frontend from another host or port.
Wildcard CORS is not enabled.
