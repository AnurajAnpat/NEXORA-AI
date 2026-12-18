# Installation, Configuration & Deployment Guide — NEXORA AI

This guide covers local development, environment configuration, Firebase & Gemini setup, optional IRYS credentials, Docker container builds, and Tauri v2 desktop packaging.

---

## 1. Prerequisites

- **Node.js** `>= 22.0.0` and **npm**
- **Google Gemini API Key** (`GEMINI_API_KEY`) for server-side `gemini-4-hydrogen` orchestration
- **Firebase Project** (Auth with Google provider enabled + Firestore database) for persistent Cloud Mode
- **Optional**:
  - `IRYS_PRIVATE_KEY` + `IRYS_RPC_URL` (Ethereum-compatible wallet key for live `@irys/upload` transfers)
  - **Docker** (for containerized Cloud Run / Render deployment)
  - **Rust (`rustc`, `cargo`) & OS WebView prerequisites** (for native Tauri v2 desktop builds; see [`DESKTOP_INSTALLATION.md`](../DESKTOP_INSTALLATION.md))

---

## 2. Local Development Setup

```bash
# 1. Clone the repository
git clone https://github.com/AnurajAnpat/NEXORA-AI.git
cd NEXORA-AI

# 2. Install dependencies
npm install

# 3. Configure environment variables (server-side only)
cp .env.example .env
# Edit .env and set GEMINI_API_KEY (keep secrets out of Git)

# 4. Configure Firebase Web SDK settings (for Firestore persistence & Google Sign-In)
cp firebase-applet-config.example.json firebase-applet-config.json
# Populate projectId, appId, apiKey, authDomain, firestoreDatabaseId, storageBucket, messagingSenderId

# 5. Start the Express + Vite development server on http://localhost:3000
npm run dev
```

---

## 3. Environment Variables Reference

All sensitive variables are loaded exclusively on the Node.js server via `server/config/env.ts` (`dotenv`):

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for AI tasks) | `MY_GEMINI_API_KEY` placeholder | Server-side `@google/genai` key for `gemini-4-hydrogen` |
| `PORT` | Optional | `3000` (`8080` in Docker) | Express HTTP listening port |
| `APP_URL` | Optional | — | Hosted URL of the application |
| `NODE_ENV` | Recommended | `development` | Set `production` to enforce strict `401` Firebase Bearer authentication |
| `IRYS_NETWORK` | Optional | `devnet` | Target Irys network (`devnet` or `mainnet`) |
| `IRYS_RPC_URL` | Required for Irys `devnet` | — | EVM JSON-RPC endpoint for `@irys/upload` |
| `IRYS_TOKEN` | Optional | `ethereum` | Token adapter (`@irys/upload-ethereum`) |
| `IRYS_PRIVATE_KEY` | Optional | Unset | Server-side signing key; when omitted, Irys operates in safe Demonstration Mode |

---

## 4. Verification & Test Commands

Run the full quality and security verification suite before committing or deploying:

```bash
# Lint Firestore security rules
npx eslint firestore.rules

# Type-check React frontend, shared contracts, and backend TypeScript
npm run lint

# Run automated unit and integration test suites (Phase 2-8)
npm test

# Build production Vite client bundle (dist/)
npm run build

# Stage sanitized release bundle and scan for leaked keys/secrets
node scripts/prepare-public-release.mjs
```

---

## 5. Production Web & Docker Deployment

To run in production mode locally or on a VM:

```bash
npm run build
NODE_ENV=production npm start
```

A multi-stage `Dockerfile` (Node 22 Alpine, non-root `node` user, port `8080`, healthcheck at `/api/health/ready`) and `.dockerignore` are included at the repository root. See [`DEPLOYMENT_ARCHITECTURE.md`](../DEPLOYMENT_ARCHITECTURE.md) for Cloud Run and Render free-tier deployment guidance, tradeoffs, and troubleshooting.

---

## 6. Desktop Wrapper (Tauri v2)

Native desktop packaging configuration lives under `desktop/tauri/` (`tauri.conf.json`, `Cargo.toml`, `src/main.rs`, `capabilities/default.json`). Because `rustc` and `cargo` are not bundled in cloud sandboxes, compile native installers (`.AppImage`, `.deb`, `.msi`, `.dmg`) on a workstation with Rust installed. Full per-OS instructions are documented in [`DESKTOP_INSTALLATION.md`](../DESKTOP_INSTALLATION.md).
