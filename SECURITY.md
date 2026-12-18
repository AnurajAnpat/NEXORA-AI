# Security Policy — NEXORA AI

## 1. Security Architecture Summary

**NEXORA AI** separates browser presentation from privileged AI, database, and datachain signing credentials:

- **Server-Side AI & IRYS Secrets**: `GEMINI_API_KEY`, `IRYS_PRIVATE_KEY`, and `IRYS_RPC_URL` are read exclusively on the Node.js server (`server/config/env.ts`) and never bundled into Vite client assets (`dist/`) or returned in API error payloads.
- **Zero Source Maps in Production Builds**: `vite build` outputs compiled client bundles without `.map` source-map artifacts (`dist/assets/`).
- **Fail-Closed Production Authentication**: When `NODE_ENV=production`, `requireAuthIfFirebaseEnabled` rejects every workspace `/api/*` request (except `/api/health` and `/api/health/ready`) without a verified Firebase ID token (`Authorization: Bearer <token>`, validated via `firebase-admin/auth` with `email_verified === true`) using HTTP `401`.
- **Isolated Development Preview**: Only when `NODE_ENV !== 'production'` AND no `Authorization` header is provided may a caller use the ephemeral `InMemoryRepository` session. Sending an invalid `Bearer` token **always** returns `401`, even in development, and dev-preview requests never read or mutate Firestore.
- **Per-UID Firestore Security Rules (`firestore.rules`)**: Default-deny root rule with `request.auth.uid == userId`, `email_verified == true`, strict ID regex (`^[a-zA-Z0-9_-]{1,128}$`), field whitelists (`hasOnly` / `affectedKeys`), immutable ownership/timestamps, terminal task protections, and append-only `irysLogs`.
- **Safe Command & Error Handling**: `server/services/commandService.ts` rejects shell/eval injection tokens and enforces explicit user confirmation before destructive or on-chain proposals; `server/services/errorLogService.ts` strips Google API keys, Bearer tokens, and hex private keys from runtime error buffers.
- **SSE, SSRF & Payload Protections**: Real-time SSE (`GET /api/nexus/events`) authenticates via `fetch` `Authorization` headers (never tokens in query strings) and isolates streams by `ownerKey`. IRYS gateway lookups validate `txId` against `^[a-zA-Z0-9_-]{16,128}$` on `https://gateway.irys.xyz/`; task creation (`10 req/min`) and IRYS checks/uploads (`15 req/min`) are rate-limited, and IRYS payloads are sanitized and capped at `95 KiB`.
- **Local Mode & Biometric Boundaries**: `Local Mode` persists strictly inside `localStorage` (`LocalWorkspaceVault`) with zero automatic cloud sync; `biometricAuth.ts` enforces explicit consent, `rawImagesStored: false`, a 3-failure lockout, and mandatory Google Sign-In fallback.

---

## 2. Transitive Dependency Posture

Prior dependency audit checks noted transitive advisories inside upstream SDK trees (`@google/genai` and `@irys/upload`), including `ws`, `csv-parse`, and `elliptic`. NEXORA AI does not expose a custom untrusted WebSocket upgrade parser or run `csv-parse` on user uploads. Maintainers should monitor upstream SDK releases and run `npm audit` periodically before production deployments.

---

## 3. Reporting a Vulnerability

If you discover a security vulnerability in **NEXORA AI**:

1. **Do not** open a public GitHub issue containing exploit details, tokens, or private keys.
2. Email the repository maintainer directly at **`anuraj.anpat9@gmail.com`** with reproduction steps, affected endpoints/files, and potential impact.
3. Rotate any potentially exposed `GEMINI_API_KEY`, `IRYS_PRIVATE_KEY`, or OAuth credentials immediately.
