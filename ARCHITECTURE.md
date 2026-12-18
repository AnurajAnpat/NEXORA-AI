# MYRA NEXUS × IRYS — System Architecture

## 1. High-Level Topology

```
+-----------------------------------------------------------------------+
| React 19 + TypeScript + Vite Frontend (7 Dashboard Modules)           |
|  - Firebase Auth (Google Sign-In, ID Token via Authorization Header)  |
|  - Streaming SSE Client (fetch + ReadableStream) + Polling Fallback   |
+-----------------------------------+-----------------------------------+
                                    | HTTPS (/api/*)
                                    v
+-----------------------------------------------------------------------+
| Express Server (server.ts, port 3000)                                 |
|                                                                       |
|  [requireAuthIfFirebaseEnabled]                                       |
|   - Production: 401 Fail-Closed without verified Firebase ID Token    |
|   - Dev Preview (no Bearer): Isolated InMemoryRepository session      |
|   - Invalid Bearer Token: Always 401                                  |
|                                                                       |
|  +---------------------------+     +-------------------------------+  |
|  | OrchestratorService       |     | TaskEventBus                  |  |
|  | - Duplicate task guard    |---->| - Per-owner SSE isolation     |  |
|  | - AbortSignal cancel      |     | - task_update frames          |  |
|  +-------------+-------------+     +-------------------------------+  |
|                |                                                      |
|                v                                                      |
|  +-----------------------------------------------------------------+  |
|  | Shared Versioned Blackboard (BlackboardState + Optimistic Lock) |  |
|  +---+--------------------+--------------------+-------------------+  |
|      |                    |                    |                      |
|      v                    v                    v                      |
|  [Research Subtasks]  [Analysis Agent]   [Evaluation Audit Loop]      |
|  (Promise.allSettled) (Risks, Calcs)     (Bounded maxRetries 0..2)    |
|      \____________________|____________________/                      |
|                           v                                           |
|             server/services/geminiService.ts                          |
|        (@google/genai Interactions API: gemini-4-hydrogen)            |
+---------------+-----------------------------------+-------------------+
                |                                   |
                v                                   v
+-------------------------------+   +-----------------------------------+
| Repository Abstraction        |   | IIrysIntegrationService           |
| - FirestoreRestClient (UID)   |   | - IrysLiveAdapter (@irys/upload)  |
| - InMemoryRepository (Dev)    |   | - IrysPlaceholderAdapter (Fallback|
+-------------------------------+   +-----------------------------------+
```

---

## 2. Multi-Agent Blackboard Execution Flow

1. **Task Intake & Guardrails**
   - `OrchestratorService.startTask()` enforces duplicate active task prevention (`DuplicateTaskError` -> HTTP `409`) per owner on identical normalized prompts.
   - `selectRelevantMemories()` retrieves up to `memoryContextLimit` records (`0`–`8`), prioritizing explicit pinned IDs and ranking the rest by exact keyword hits, deterministic stem normalization (`normalizeStem`), and 2-word phrase bigram overlap (`semantic_similarity`).
   - Initializes `BlackboardState` (`v1`) with task context and selected memory attributions, then creates an `AbortController` tracked in `activeControllers`.

2. **Dynamic Planning & Parallel Research**
   - `geminiService.planResearchSubtasks()` decomposes complex prompts into 1–3 focused subtasks (respecting `AbortSignal` and bounded `35s` timeouts).
   - Research subtasks execute concurrently via `Promise.allSettled`, merging and deduplicating verified vs unverified findings, timestamps (`retrievedAt`), conflicting evidence, and explicit notices when live web verification is unavailable.

3. **Sequential Blackboard Synthesis & Bounded Evaluation Loop**
   - Each handoff appends an `AgentHandoffEvent` with the current `blackboardVersion` and logs an `ExecutionTraceEvent` broadcast to `taskEventBus`.
   - `AnalysisAgent` consumes the Blackboard's Research findings and produces comparative matrices, trends, severity-rated risks, logical/quantitative calculation records, and limitations.
   - `EvaluationAgent` inspects completeness, consistency, source quality, unsupported claims, and contradictions. If `passed === false` and `retryCount < maxRetries` (bounded `0`–`2`), an explicit handoff routes revision feedback back to `agent_research` or `agent_analysis` before a final evaluation pass.
   - On completion, `buildFinalSynthesis()` distills verified information, reasoned analysis, unverified assumptions, recommendations, and limitations.

4. **Optimistic Concurrency & Serialized Persistence**
   - `persistTaskLocked()` chains per-task mutations sequentially and passes `expectedUpdateTime` (`BlackboardConflictError` -> HTTP `409`) to Firestore REST PATCH operations when precondition checks are active.

---

## 3. Data Persistence & Security Boundary

- **Repository Interfaces Preserved**: `ITaskRepository`, `IMemoryRepository`, `IAgentRepository`, and `IIrysLogRepository`.
- **Firestore Mode (Signed-In)**: `FirestoreRestClient` forwards the caller's verified Firebase ID token to Firestore v1 REST endpoints under `/users/{uid}/...`, ensuring deployed `firestore.rules` (enforcing `email_verified`, field whitelists via `hasOnly`/`affectedKeys`, immutable `id`/`ownerId`/`createdAt`, and append-only `irysLogs`) act as the authoritative security boundary.
- **Dev Preview Mode (`NODE_ENV !== 'production'`, headerless)**: `createUserRepositories(null, { allowDevEphemeral: true })` returns isolated `InMemoryRepository` stores and never queries or mutates Firestore.

---

## 4. Isolated Irys Integration Layer

- Credentials (`IRYS_PRIVATE_KEY`, `IRYS_RPC_URL`, `IRYS_NETWORK`, `IRYS_TOKEN`) are accessed only inside `server/config/env.ts` and `server/services/irysService.ts`.
- `buildSanitizedTaskEnvelope()` strips any owner identity or runtime secrets before previewing or uploading to `@irys/upload` (`95 KiB` payload cap under Irys's `100 KiB` free tier).
- Public gateway retrieval (`https://gateway.irys.xyz/<txId>`) validates `txId` against `^[a-zA-Z0-9_-]{16,128}$` to prevent SSRF or URL injection.
