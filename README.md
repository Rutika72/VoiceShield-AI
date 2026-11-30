# VoiceShield AI

**Every workplace voice matters.** A voice-first workplace hazard reporting prototype: workers report hazards by speaking or typing, and managers review, triage and close them with a full audit trail.

> **Prototype status:** hackathon prototype for the Scaler × Wispr Flow Build for Bharat (Round 2). It is **not production-ready** and is **not deployed**. See [Current Prototype Limitations](#current-prototype-limitations).

**Navigate:** [Overview](#overview) · [Screenshots](#screenshots) · [Features](#key-implemented-features) · [Workflows](#workflows) · [Architecture](#technology-stack-and-architecture) · [Setup](#local-setup-windows-powershell) · [Tests](#tests-and-verification-status) · [Docker](#run-with-docker-compose) · [Limitations](#current-prototype-limitations) · [Roadmap](#roadmap) · [Pitch deck](#pitch-deck) · [Folder structure](#folder-structure)

## Overview

**Problem.** On a factory floor, workers notice hazards first, but reporting often means a paper form, a register or a verbal message. Details get lost, typing and language barriers discourage reports, and managers have no consistent record of what was done. (This is a qualitative description; we have not run a field study.)

**Approach.** VoiceShield AI lets a worker describe a hazard in their own words, by microphone or keyboard, review and edit the transcript, get an AI-assisted (or rule-based) structured summary, and submit it. Managers see incidents in a dashboard, update status, assign corrective actions and keep an audit history. AI only suggests; people decide.

Theme: **Everyday access for all.**

## Screenshots

These are **local prototype screenshots** captured from the running application on a temporary, isolated database with demo data typed during capture. They are **not a hosted live application**, and no deployment exists. The Gemini key was **not** configured for these captures, so the AI panel shows the rule-based fallback.

| Worker Portal: voice report | Worker Portal: AI understanding (rule-based fallback) |
|---|---|
| ![Worker Portal voice reporting screen](submission/screenshots/01-worker-voice-report.png) | ![Incident understanding result with rule-based fallback notice](submission/screenshots/02-worker-ai-understanding.png) |

| Manager Portal: dashboard | Manager Portal: incident detail and corrective action |
|---|---|
| ![Manager dashboard with one incident](submission/screenshots/03-manager-dashboard.png) | ![Incident detail, corrective action and audit history](submission/screenshots/04-incident-detail-corrective-action.png) |

## Key implemented features

- **Voice or typed reporting** with an editable transcript; the worker's original text is preserved. Speech uses the browser's speech recognition (support varies by browser); typed input is always available.
- **10 display and speech locale options** (including English, Hindi and Marathi). Per-language recognition quality and end-to-end accuracy have not been validated.
- **AI-assisted incident understanding** through an optional server-side Gemini call, with a **rule-based fallback** when no key is configured or the provider fails. The fallback is clearly labelled in the UI, and risk then shows as "Unassessed".
- **Human-in-the-loop risk handling:** AI risk is a suggestion only. It never approves or closes an incident.
- **Incident submission** with a generated reference such as `VS-DEMO-MAIN-2026-000001`.
- **Manager Portal:** overview dashboard (total, open, critical suggested risk, open corrective actions), incident list with search, filters and pagination, and incident detail.
- **Incident status updates** through controlled transitions.
- **Corrective actions:** create with instructions, team and due date, then update status.
- **Audit history** timeline for incident and corrective-action changes.
- **SQLite storage** with forward-only migrations applied at startup.
- **Docker Compose configuration** (runtime not yet verified; see below).

## Workflows

**Worker** ([`/worker`](http://localhost:5173/worker)):
1. Choose a language, then speak with the microphone or type the hazard.
2. Click **Review AI understanding** and edit the transcript if needed.
3. Optionally add department, team, hazard category, location and equipment; choose anonymous or named.
4. Tick the confirmation box and **Submit incident**; note the incident reference.

**Manager** ([`/manager`](http://localhost:5173/manager)):
1. Open the dashboard and find the incident in Recent incidents or the Incidents list.
2. Open the incident to read the transcript, advisory risk and history.
3. Update the status, create a corrective action, and update that action's status.
4. Review the history timeline.

## Technology stack and architecture

| Layer | Technology |
|---|---|
| Client | React 19, Vite 8, React Router, lucide-react icons, browser Web Speech API |
| Server | Node.js (Express 5, CommonJS), Zod validation, Helmet, CORS allow-list |
| Data | SQLite via Node's built-in `node:sqlite`, forward-only migrations |
| AI (optional) | Google Gemini, called only from the server; rule-based fallback otherwise |
| Packaging | Docker Compose (api + nginx web), configuration only; unverified |

Flow: browser → Vite dev proxy (or nginx in Docker) at `/api` → Express API → SQLite, with an optional server-side call to Gemini. The server follows a layered routes → controllers → services → repositories structure.

## Local setup (Windows PowerShell)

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

Vite serves the frontend at [http://localhost:5173](http://localhost:5173) and proxies `/api` requests to the backend at `http://127.0.0.1:3000`. Routes: landing page `/`, Worker Portal `/worker`, Manager Portal `/manager`.

The local development defaults require no environment variables:

- `NODE_ENV` defaults to `development`.
- `HOST` and `PORT` default to `127.0.0.1` and `3000`.
- `DATABASE_PATH` is optional in development and defaults to `server/data/voiceshield-dev.sqlite`.
- `CORS_ORIGINS` is optional in development and defaults to the two Vite localhost origins.
- `GEMINI_API_KEY` is optional. Leave it unset to use the rule-based fallback; if supplied, it must be non-empty. For local development, set it only in the backend process environment; the server does not load `.env` files.

For production mode, set `NODE_ENV=production`; `DATABASE_PATH` is then required. The Docker Compose configuration sets both, along with `HOST`, `PORT`, and the frontend-origin allowlist. `CORS_ORIGINS` must contain exact HTTP(S) origins; wildcard origins are rejected.

**Demo data.** Startup runs migrations but does **not** seed. Departments and teams appear in the Worker Portal only after `npm run db:seed` (from `server`). Seed only a database you intend to seed, and set `DATABASE_PATH` explicitly.

### Optional Gemini configuration

No Gemini key is needed to start the application or demonstrate incident understanding. Without `GEMINI_API_KEY`, the server returns its rule-based fallback. That fallback is limited phrase matching, not comprehensive multilingual understanding.

To configure Gemini in Compose, copy `.env.example` to `.env` and add a **non-empty** `GEMINI_API_KEY` value to `.env`. Keep the key out of `.env.example`, source control, and build contexts. Compose loads `.env` only when it exists; an empty key assignment is invalid. Gemini use is subject to Google's terms and applicable data policies, since transcripts are sent to the API when it is enabled.

## Tests and verification status

Run frontend checks from `client`:

```powershell
npm test
npm run lint
npm run build
```

Run the backend tests that use in-memory databases from `server`:

```powershell
$env:NODE_ENV = 'test'
npm test -- tests/database-safety.test.js tests/health.test.js tests/manager-dashboard.test.js tests/manager-worksite-isolation.test.js tests/phase4.test.js tests/phase5a-isolation.test.js tests/phase5a-migrations.test.js tests/phase5b-hazards.test.js tests/phase5c-intelligence.test.js tests/phase1b-identity-migrations.test.js tests/phase1c-provider-foundation.test.js tests/incident-workflow-memory.test.js
```

The full backend suite is `npm test`. The corrective-action and incident-search integration tests require `DATABASE_PATH` to point to a prepared, isolated E2E database named `voiceshield-e2e.sqlite`. The corrective-action test writes temporary test records before cleaning them up. Never point these tests at the protected original database or an E2E database containing data you need to preserve.

**Verification status** (as of the last run before this documentation commit; rerun to confirm on your machine):

| Check | Status |
|---|---|
| Backend in-memory suites above | 86 of 86 passing |
| Client tests, lint and production build | 22 of 22 passing; lint clean; build succeeds |
| Worker-to-manager flow (voice input, transcript, AI understanding, submit, manager view, status, corrective action, history) | Manually verified by the team in a browser |
| Startup without `GEMINI_API_KEY` | Verified locally: health endpoint OK, both portals load, fallback labelled |
| DB-backed E2E suites (corrective actions, incident search) | Not part of the safe run above |
| Docker Compose runtime | **Not verified** (Docker was unavailable on the build machine) |
| Accuracy of AI risk suggestions, per-language speech quality, load, security audit | **Not evaluated** |

## Run with Docker Compose

> **Status: the Compose configuration exists, but the Docker runtime has not yet been verified.** Local development with `npm` is the tested path.

Requirements: Docker Engine and Docker Compose v2.24 or newer.

```powershell
docker compose up --build
```

Open [http://localhost:8080](http://localhost:8080). The Worker and Manager routes remain `/worker` and `/manager`. The API is available through the frontend's same-origin `/api` reverse proxy and is not published as a host port. Compose waits for the API health check before starting the frontend.

Stop with Ctrl+C, or later run `docker compose down`. SQLite is stored in the Compose-managed named volume `voiceshield-data` (normally `<project>_voiceshield-data`), mounted at `/var/lib/voiceshield`. The volume survives restarts and `docker compose down`; do not remove it if you need to preserve its data. `CORS_ORIGINS` defaults to the two localhost origins on port 8080; set it to the exact browser origin when serving the frontend from another host or port. Wildcard CORS is not enabled.

## Current Prototype Limitations

This is a hackathon prototype, not a production safety system.

- **No authentication.** Manager authentication and role-based authorization are **not implemented**. The Manager Portal is an unauthenticated demo using a fixed demo organization and worksite. Do not expose it publicly with real data.
- **Not implemented:** recurrence detection, analytics, critical alerts and photo upload. [`SPEC.md`](SPEC.md) describes these as planned features only.
- **Not deployed.** No hosted or live version exists. Docker Compose configuration exists but its runtime has not been verified.
- **Gemini is optional** and needs a server-side `GEMINI_API_KEY` (never sent to the browser). Without it, the rule-based fallback is used and risk is shown as "Unassessed".
- **Speech recognition varies by browser.** Support and language coverage differ; typed reporting is always available.
- AI risk suggestions are **not manager-approved** and require qualified human review. This is **not** an emergency alert system.
- SQLite on a single server suits a prototype, not large-scale concurrent use.

## Roadmap

Not committed; ordered roughly by priority.

- OpenID Connect sign-in and role-based access (identity and OIDC database groundwork exists in migrations 011–014; there is no login flow yet)
- Recurrence detection and trend analytics
- Critical-risk alerts and notifications
- Photo evidence upload
- Validated multilingual quality, tested with real workers
- Verified container deployment and a supervised pilot at a real site

## Pitch deck

- [Pitch deck (PDF)](submission/VoiceShield_AI_Pitch_Deck.pdf) · [source HTML](submission/VoiceShield_AI_Pitch_Deck.html)

## Folder structure

```text
.
├── client/                 React + Vite frontend
│   ├── src/
│   │   ├── worker/         Worker Portal (voice reporting flow)
│   │   ├── manager/        Manager Portal (dashboard, incidents, actions)
│   │   ├── components/     Shared UI, incl. incident understanding card
│   │   ├── pages/          Landing and routing pages
│   │   └── services/       API client (/api)
│   ├── Dockerfile
│   └── nginx.conf
├── server/                 Express API (CommonJS)
│   ├── src/
│   │   ├── routes/ controllers/ services/ repositories/
│   │   ├── intelligence/   Gemini provider and rule-based fallback
│   │   ├── db/             Schema, migrations 001–014, seed
│   │   ├── config/ middleware/ validation/ languages/ speech/ utils/
│   ├── tests/              Node test runner suites
│   ├── IDENTITY_FOUNDATION.md
│   └── Dockerfile
├── submission/             Pitch deck and screenshots
├── compose.yaml            Docker Compose (unverified runtime)
├── .env.example            Placeholder environment names only
├── SPEC.md                 Planned product specification (not all implemented)
└── LICENSE                 MIT
```

## License

MIT. See [LICENSE](LICENSE). Third-party packages remain under their own licenses.
