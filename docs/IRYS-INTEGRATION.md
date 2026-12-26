# IRYS Integration Architecture & Operational Transparency — NEXORA AI

This document provides a transparent engineering record of what is implemented, what is tested, and what requires server-side credentials in NEXORA AI's IRYS datachain integration (`server/services/irysService.ts`).

---

## 1. Current Operational Status Summary

| Capability | Current Status | Evidence / Technical Notes |
| --- | --- | --- |
| Adapter Interface (`IIrysIntegrationService`) | **Implemented** | Isolates IRYS configuration and signing logic strictly inside `server/services/irysService.ts` and `server/config/env.ts` |
| Demonstration Fallback (`IrysPlaceholderAdapter`) | **Active by Default** | Automatically active when `IRYS_PRIVATE_KEY` is unset; reports `mode: "demonstration_placeholder"`, `connectionState: "demonstration_mode"`, `connected: false` |
| Local Sanitized Envelope Preview (`POST /api/irys/prepare-preview`) | **Implemented & Tested** | Builds a sanitized JSON bundle using the legacy `schemaVersion: "myra-nexus-irys-v1"` wire identifier for compatibility; strips user credentials/secrets without uploading |
| Gateway Retrieval (`POST /api/irys/retrieve`) | **Interface Implemented & Validated** | Enforces strict `txId` allowlist (`^[a-zA-Z0-9_-]{16,128}$`) against fixed origin `https://gateway.irys.xyz/` (`15s` timeout); HTTP `400` tested on invalid IDs |
| Live Upload (`IrysLiveAdapter` via `@irys/upload` `0.0.15` + `@irys/upload-ethereum` `0.0.16`) | **Implemented — Inactive Without Credentials** | Requires server-side `IRYS_PRIVATE_KEY` (and `IRYS_RPC_URL` on `devnet`). Without credentials, upload requests are rejected cleanly with HTTP `503` |
| Payload Size & Consent Guardrails | **Implemented & Tested** | Enforces `consentConfirmed: true` and a `95 KiB` (`97,280` bytes) payload cap (`HTTP 413`) under Irys's `100 KiB` free upload tier |
| Live Blockchain Transaction Execution | **Not Executed in Sandbox** | No `IRYS_PRIVATE_KEY` is configured in this environment; zero fabricated transaction IDs or simulated on-chain receipts are ever emitted |

---

## 2. Architecture: Dual-Adapter Isolation

```
POST /api/irys/check | /prepare-preview | /upload | /retrieve
                           |
                           v
               getIrysService() Factory
             (checks server/config/env.ts)
              /                         \
IRYS_PRIVATE_KEY unset             IRYS_PRIVATE_KEY present
            /                             \
           v                               v
IrysPlaceholderAdapter               IrysLiveAdapter
- connected: false                   - @irys/upload (0.0.15)
- demonstration_mode                 - @irys/upload-ethereum (0.0.16)
- Allows preview & txId lookup       - Devnet requires IRYS_RPC_URL
- Rejects uploads with HTTP 503      - 95 KiB cap & 15s timeout
                                     - Records real txId & gatewayUrl
```

### Why This Separation Matters
1. **Credential Separation**: `IRYS_PRIVATE_KEY` and `IRYS_RPC_URL` are strictly decoupled from `GEMINI_API_KEY` and Firebase client configuration. They never enter Vite frontend bundles (`src/`) or Firestore documents.
2. **Honest Error & Status Reporting**: `IrysPlaceholderAdapter` never returns fake transaction hashes or green "Connected" badges. When `IRYS_PRIVATE_KEY` is absent, `GET /api/irys/status` returns `connected: false` and `supportsUpload: false`, and `POST /api/irys/upload` returns `503 Service Unavailable`.
3. **SSRF & Payload Sanitization**:
   - `buildSanitizedTaskEnvelope()` and `buildSanitizedMemoryEnvelope()` strip `ownerId`, internal session tokens, and environment fields before preview or upload.
   - `retrieveFromIrysGateway()` validates `txId` against `^[a-zA-Z0-9_-]{16,128}$` before issuing a `GET` request solely to `https://gateway.irys.xyz/<txId>`.

---

## 3. Automated Test Coverage (`tests/*.test.ts`)

- `tests/phase2-phase3.test.ts`: Verifies `IrysPlaceholderAdapter` reports `demonstration_mode` (`connected: false`), rejects upload requests with `503`, and rejects malformed `txId` inputs with `400`.
- `tests/phase4-phase6.test.ts`: Verifies `IrysLiveAdapter` enforces `IRYS_RPC_URL` on `devnet`, enforces the `95 KiB` payload limit (`413`), and computes upload/retrieval metrics from `IIrysLogRepository`.
- **What Has Not Been Tested Against Live Mainnet/Devnet**: End-to-end signed uploads and live gateway round-trips with a funded Ethereum wallet key have not been executed in the sandbox because no signing key is present.

---

## 4. Enabling Live IRYS Uploads on Your Own Server

Set the following **server-only** environment variables in `.env` (local) or your cloud secret manager:

```bash
IRYS_NETWORK="devnet"          # "devnet" or "mainnet"
IRYS_RPC_URL="https://..."     # Required when IRYS_NETWORK="devnet"
IRYS_TOKEN="ethereum"          # Supported adapter: @irys/upload-ethereum
IRYS_PRIVATE_KEY="0x..."       # Server-side signing key (never commit or expose to client)
```

Once configured and restarted:
1. Open **Settings & Integrations** and click **Verify Irys Connection** (`POST /api/irys/check`) to confirm wallet address and balance telemetry.
2. Run **Prepare Irys Preview** (`POST /api/irys/prepare-preview`) on a completed task to inspect the exact sanitized JSON payload and byte size before confirming upload.
3. Confirm explicit consent (`consentConfirmed: true`) to anchor the artifact and inspect the returned `txId` and `https://gateway.irys.xyz/<txId>` link.
