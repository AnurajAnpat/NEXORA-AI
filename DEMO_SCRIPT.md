# MYRA NEXUS × IRYS — Hackathon Demo Script (2m 45s)

## 30-Second Elevator Pitch

> "AI research agents usually forget context between sessions, blur unverified guesses with facts, and fail silently without audit trails. **MYRA NEXUS × IRYS** fixes that. It coordinates four specialized Gemini 4 Hydrogen agents over a shared, versioned Blackboard with parallel research subtasks, bounded self-critique retries, per-user Firebase Firestore memory, real-time SSE streaming, and an isolated `@irys/upload` adapter for verifiable datachain anchoring."

---

## Timed Walkthrough (`0:00 – 2:45`)

### `0:00 – 0:30` | System Overview & Dev-Preview / Firestore Boundary
1. Open the **Overview** dashboard.
2. Point out the clean enterprise telemetry strip:
   - Sidebar shows **Gemini Server: Configured (`gemini-4-hydrogen`)**, **Live Stream: SSE Active**, **Database: Dev Session / Firestore**, and **Irys SDK: Demonstration Mode** (honestly indicating `IRYS_PRIVATE_KEY` is unset).
   - Explain the **non-blocking Dev Preview banner** with one-click **Sign in with Google** (switching cleanly from isolated in-memory storage to per-UID Firebase Firestore protected by ESLint-verified `firestore.rules`, while production `NODE_ENV=production` stays strictly fail-closed with `401`).

### `0:30 – 1:05` | Memory Engine & Relevance Selection
1. Navigate to **Memory Centre**.
2. Create a memory record (or inspect existing records) with category, tags, and provenance metadata.
3. Explain how `selectRelevantMemories()` ranks pinned records alongside keyword, English stem, and phrase bigram similarity without fabricating a fake vector store, injecting only up to `memoryContextLimit` records.

### `1:05 – 2:00` | Live Blackboard Orchestration (AI Workspace & Agents)
1. Open **AI Workspace** and click the **"Verifiable AI Provenance"** sample brief.
2. Set **Evaluation Revision Loop** to `1` and click **Execute Orchestration**.
3. Switch briefly to **Agents** to show live `currentTaskId`, `currentStep`, run counters, and duration/retry telemetry streaming via **SSE (`/api/nexus/events`)**.
4. Return to **AI Workspace** as stages complete:
   - Inspect **Shared Blackboard Activity (`v1 -> vN`)**, **Agent Handoff History**, and **Live Execution Trace**.
   - Show **Parallel Research Subtasks** (`Promise.allSettled`), verified vs. unverified claim tags, **Risks & Logical Checks**, **Evaluation Audit**, and **Final Structured Synthesis**.
   - Demonstrate **Cancel / Retry** controls and click **Export MD** / **Export JSON** to download the full audit report.

### `2:00 – 2:45` | Irys Integration & Evaluation Audit
1. Open **Evaluation & History** to show filterable runs, stage durations, unsupported claims/contradictions checks, and handoff chains.
2. Open **Settings & Integrations**:
   - Point out `@irys/upload` SDK version, `100 KiB` free-tier / `95 KiB` payload cap, loaded balance status, and upload/retrieval metrics.
   - Click **Prepare Irys Preview** to inspect the sanitized JSON envelope (`buildSanitizedTaskEnvelope`, zero private secrets).
   - Point out honest `503` rejection without `IRYS_PRIVATE_KEY` (zero fake receipts) and demonstrate **Gateway Retrieval (`https://gateway.irys.xyz/<txId>`)** by transaction ID.
3. Close with summary: verified multi-agent coordination, fail-closed security rules, and production-ready open-source release hygiene.
