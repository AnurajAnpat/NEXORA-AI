# MYRA NEXUS × IRYS — Deployment Architecture

This guide documents the production cloud deployment architecture, free-tier infrastructure tradeoffs, data flows, secret isolation, and operational runbooks for **MYRA NEXUS × IRYS**.

---

## 1. End-to-End Architecture & Data Flows

```
+-------------------------------------------------------------------------+
| Client Layer (React 19 + TypeScript + Vite SPA / Tauri v2 Desktop Shell)|
|  - Firebase Auth (Google Sign-In -> short-lived ID Token)               |
|  - Cloud Mode (Firestore via backend Bearer token)                      |
|  - Local Mode (Isolated browser vault in localStorage; no auto-sync)    |
+--------------------------+-----------------------+----------------------+
                           | HTTPS / SSE (Bearer ID Token)
                           v
+-------------------------------------------------------------------------+
| Backend Layer (Node.js 22 + Express 4 in server.ts)                     |
|  - Auth Middleware (requireAuthIfFirebaseEnabled: 401 fail-closed prod) |
|  - Multi-Agent Blackboard Orchestrator -> @google/genai (server-only)   |
|  - Safe Assistant Command Interpreter (/api/commands/interpret)         |
|  - Real OS Hardware & Error Telemetry (/api/health/ready, /api/system/*)|
|  - Isolated Irys Adapter (@irys/upload + @irys/upload-ethereum)         |
+----------------+-----------------------------+--------------------------+
                 |                             |
                 v                             v
+----------------------------------+  +-----------------------------------+
| Persistence Layer                |  | External AI & Datachain Services  |
| - Firebase Firestore             |  | - Google Gemini (gemini-4-hydrogen|
|   /users/{uid}/tasks             |  |   via Interactions API)           |
|   /users/{uid}/memories          |  | - Irys Devnet/Mainnet + Gateway   |
|   /users/{uid}/conversations     |  |   (demonstration_mode if unkeyed) |
|   /users/{uid}/irysLogs          |  +-----------------------------------+
+----------------------------------+
```

### Key Architectural Guarantees
- **Server-Only Secrets**: `GEMINI_API_KEY` and `IRYS_PRIVATE_KEY` never leave the Node.js process and are never shipped in Vite frontend bundles or public files.
- **Per-Owner Isolation**: In `NODE_ENV=production`, every `/api/*` endpoint except `GET /api/health` and `GET /api/health/ready` enforces a verified Firebase ID token (`email_verified === true`). Firestore operations run with the caller's token under deployed `firestore.rules`.
- **Single-Orchestrator Reuse**: Both Web and Tauri Desktop runtimes invoke the exact same Express backend and React frontend without duplicating agent or orchestration logic.

---

## 2. Container & Free-Tier Cloud Deployment Options

A multi-stage production **`Dockerfile`** (Node 22 Alpine, non-root `node` user, port `8080`, healthcheck on `/api/health/ready`) and **`.dockerignore`** are included at the repository root.

> **Environment Note**: `docker` is not installed in the AI Studio workspace container, so `docker build` was not executed inside this sandbox. Validate container builds on your workstation or CI runner using the commands below.

### Option A: Google Cloud Run (Recommended for Serverless Scaling)
- **Free Tier Tradeoffs**: Generous monthly request/CPU/memory free quota, scales to zero when idle (`--min-instances=0`).
- **Cold-Start & SSE Caveats**: Scaling from zero incurs a ~1–3s cold start, and Cloud Run HTTP requests default to a 300s timeout (increase `--timeout=900` for long multi-agent runs or SSE streams). In-memory dev-preview sessions do not persist across container restarts—always sign in with Google so tasks, memories, and conversations persist in Firestore.
- **Deploy Example**:
  ```bash
  # Provide your public firebase-applet-config.json when building the image
  docker build -t myra-nexus-irys .

  # Deploy with secrets supplied strictly via runtime env / Secret Manager
  gcloud run deploy myra-nexus-irys \
    --image gcr.io/YOUR_PROJECT/myra-nexus-irys \
    --platform managed \
    --region us-central1 \
    --port 8080 \
    --timeout 900 \
    --set-env-vars NODE_ENV=production \
    --set-secrets GEMINI_API_KEY=secret:latest
  ```

### Option B: Render / Railway / Fly.io (Web Service Container)
- **Free Tier Tradeoffs**: Render free web instances spin down after 15 minutes of inactivity (~30–50s wake latency) and do not provide persistent local disk.
- **Why MYRA Fits Free Tier**: All durable user state (tasks, memories, conversation threads, Irys logs) lives in **Firebase Firestore**, so stateless container sleep/wake never erases saved user intelligence.
- **Configuration**:
  - Build command (if deploying directly from Node without Docker): `npm ci && npm run build`
  - Start command: `npm start`
  - Health Check Path: `/api/health/ready`
  - Required Env Vars: `NODE_ENV=production`, `PORT=8080` (or platform-injected), `GEMINI_API_KEY`
  - Optional Irys Env Vars: `IRYS_NETWORK=devnet`, `IRYS_RPC_URL`, `IRYS_TOKEN=ethereum`, `IRYS_PRIVATE_KEY`

---

## 3. Security, HTTPS, CORS & Secret Hygiene

1. **HTTPS & Proxy Trust**: `server.ts` enables `app.set('trust proxy', 1)` for Cloud Run / Render reverse proxies. Terminate TLS at the cloud load balancer; never expose plaintext HTTP on public networks.
2. **Same-Origin Architecture**: Express serves both the Vite production `dist/` static SPA and `/api/*` from the same origin, avoiding unnecessary wildcard CORS exposure.
3. **Public vs. Secret Files**:
   - `.env` and `firebase-applet-config.json` are excluded from Docker context and public release staging (`scripts/prepare-public-release.mjs`).
   - Run `node scripts/prepare-public-release.mjs` before pushing to confirm `secretFindings: 0`.
4. **Error Redaction**: `errorLogService.ts` strips `AIza...` keys, Bearer tokens, and 64-char hex private keys before recording any runtime diagnostic entry.

---

## 4. Backup, Upgrades & Graceful Shutdown

- **Firestore Backup**: Enable scheduled Firestore exports in Google Cloud (`gcloud firestore export gs://YOUR_BACKUP_BUCKET`) for disaster recovery of `/users/{uid}/*`.
- **Graceful Shutdown**: On `SIGTERM` or `SIGINT`, `server.ts` invokes `orchestratorService.cancelAllActive()`, logs clean shutdown telemetry, and drains open HTTP connections within 5 seconds. Interrupted tasks left `running`/`queued` in storage after an unexpected crash are automatically reconciled to `failed` with a Blackboard recovery note on load (`recoverInterruptedTasks`).
- **Upgrades**: Deploy new container revisions with rolling traffic migration; run `npx eslint firestore.rules` and `npm test` in CI before releasing.

---

## 5. Troubleshooting

| Symptom | Likely Cause | Resolution |
| --- | --- | --- |
| `401 Unauthorized` on API calls in production | Caller is not signed in with Google or token lacks `email_verified: true` | Sign in via Firebase Google Sign-In; verify `firebase-applet-config.json` matches deployed project |
| `503 Service Unavailable` on task submission | `GEMINI_API_KEY` missing on server | Set `GEMINI_API_KEY` in Cloud Run / Render secret configuration and restart |
| Irys remains in `demonstration_mode` | `IRYS_PRIVATE_KEY` unset | Normal safe default; configure `IRYS_PRIVATE_KEY` + `IRYS_RPC_URL` on server only when live uploads are desired |
| SSE status shows `Polling Fallback` | Proxy buffers `text/event-stream` or idle timeout reached | Client automatically falls back to polling with zero data loss; ensure reverse proxy disables response buffering (`X-Accel-Buffering: no`) |
