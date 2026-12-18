# Technical Architecture — NEXORA AI

NEXORA AI is organized as a modular client-server TypeScript system combining a React 19 multi-module workspace, an Express 4 orchestration backend, server-side **Google Gemini (`gemini-4-hydrogen`)** reasoning, per-user **Firebase Firestore** persistence, optional **Irys** datachain anchoring, and cross-platform packaging (Docker + Tauri v2).

> **Codebase Naming Note**: Internal identifiers and UI copy in existing source files retain earlier project labels (`MYRA NEXUS × IRYS`, `nexus_tasks`) so existing interfaces, persisted Firestore schemas, and tests remain 100% preserved without modifying application logic.

---

## 1. High-Level System Topology

```mermaid
flowchart TB
    subgraph Client["Client Layer (React 19 + TypeScript + Vite 8 / Tauri v2 Shell)"]
        UI["7 Dashboard Modules\n(Overview, Workspace, Agents, Research, Memory, Evaluation, Settings)"]
        Voice["Push-to-Talk Voice + Command Bar\n(Web Speech API + SpeechSynthesis)"]
        Modes["Operating Mode Manager\n(Cloud Mode vs. Isolated Local Mode Vault)"]
        AuthClient["Firebase Auth SDK\n(Google Sign-In -> ID Token)"]
    end

    subgraph Server["Backend Layer (Node.js 22 + Express 4 — server.ts)"]
        Middleware["requireAuthIfFirebaseEnabled\n(Prod: 401 Fail-Closed | Dev Preview: Ephemeral InMemory)"]
        Cmd["Safe Command Interpreter\n(/api/commands/interpret)"]
        Orch["OrchestratorService\n(Blackboard + Optimistic Lock + AbortController)"]
        Bus["TaskEventBus\n(Per-Owner SSE Stream + 20s Heartbeat)"]
        MemRel["Memory Relevance Scorer\n(Pinned + Keywords + Stems + Bigrams)"]
        HW["Host Telemetry & Redacted Error Log\n(/api/health/ready, /api/system/*)"]
        Gemini["GeminiService\n(@google/genai Interactions API: gemini-4-hydrogen)"]
        Irys["IIrysIntegrationService\n(IrysPlaceholderAdapter | IrysLiveAdapter)"]
    end

    subgraph External["Persistence & External Services"]
        Firestore["Firebase Firestore\n/users/{uid}/tasks|memories|agents|conversations|irysLogs"]
        GeminiAPI["Google Gemini API\n(gemini-4-hydrogen)"]
        IrysNet["Irys Datachain & Gateway\n(https://gateway.irys.xyz)"]
    end

    UI --> AuthClient
    UI -->|HTTPS Bearer Token / SSE| Middleware
    Voice --> Cmd
    Modes -->|Local Mode Only| UI
    Middleware --> Cmd
    Middleware --> Orch
    Middleware --> Bus
    Middleware --> HW
    Orch --> MemRel
    Orch --> Bus
    Orch --> Gemini
    Orch --> Irys
    Orch -->|Verified Caller Token| Firestore
    Gemini -->|Server-Side GEMINI_API_KEY| GeminiAPI
    Irys -->|Server-Side IRYS_PRIVATE_KEY| IrysNet
```

---

## 2. Multi-Agent Blackboard Execution Pipeline

1. **Task Intake & Guardrails (`OrchestratorService.startTask`)**
   - Rejects duplicate concurrent active tasks per owner (`DuplicateTaskError` -> HTTP `409`).
   - Invokes `selectRelevantMemories()` (`server/services/memoryRelevance.ts`) to gather up to `memoryContextLimit` records (`0`–`8`), prioritizing pinned `attachedMemoryIds` and scoring remaining records by exact keyword hits, English suffix stemming, and 2-word phrase bigram similarity.
   - Initializes a versioned `BlackboardState` (`v1`) and registers an `AbortController` (`activeControllers`) for cooperative cancellation.

2. **Dynamic Subtask Planning & Parallel Research (`agent_research`)**
   - `geminiService.planResearchSubtasks()` decomposes prompts into 1–3 focused subtasks (`35s` stage timeout).
   - Subtasks execute concurrently via `Promise.allSettled`, tagging claims strictly as `verified`, `unverified`, or `requires_verification`, recording timestamps, surfacing conflicting evidence, and noting live-web absence honestly.

3. **Analysis & Bounded Evaluation Revision Loop (`agent_analysis`, `agent_evaluation`)**
   - Every transition appends an `AgentHandoffEvent` linked to the current `blackboardVersion` and emits a live `ExecutionTraceEvent` to `taskEventBus`.
   - `AnalysisAgent` builds comparative dimension matrices, patterns, opportunities, trends, severity-rated risks with mitigations, quantitative checks, and limitations.
   - `EvaluationAgent` audits completeness, consistency, source quality, unsupported claims, and contradictions. If `passed === false` and `retryCount < maxRetries` (`0`–`2`), an explicit handoff routes revision feedback back to Research or Analysis before generating `finalSynthesis`.

4. **Interrupted Task Recovery & Graceful Shutdown**
   - On `GET /api/nexus/tasks`, `recoverInterruptedTasks()` reconciles any orphaned `running` or `queued` records left behind by a container restart into `failed` with a Blackboard recovery trace.
   - On `SIGTERM`/`SIGINT`, `server.ts` calls `orchestratorService.cancelAllActive()` and drains HTTP connections cleanly within 5 seconds.

---

## 3. Persistence, Operating Modes & Security Boundary

- **Repository Interfaces (`server/storage/repositories.ts`)**: `ITaskRepository`, `IMemoryRepository`, `IAgentRepository`, `IIrysLogRepository`, and `IConversationRepository`.
- **Cloud Mode (Firestore)**: `FirestoreRestClient` forwards the authenticated user's Firebase ID token to Firestore v1 REST APIs scoped under `/users/{uid}/...` (`tasks`, `memories`, `agents`, `conversations`, `irysLogs`), governed by `firestore.rules` and `firebase-blueprint.json`.
- **Development Preview Mode (`NODE_ENV !== 'production'`)**: Headerless local preview requests route to an isolated `InMemoryRepository` bundle without reading or modifying Firestore. Invalid `Bearer` tokens always return `401`.
- **Local Mode (`src/services/modeManager.ts`)**: Stores threads, tasks, and memories strictly inside a local `LocalWorkspaceVault` (`localStorage`) with **zero automatic synchronization** to Firestore.

---

## 4. Assistant Commands, Voice, Telemetry & Biometric Readiness

- **Safe Command Interpreter (`server/services/commandService.ts`)**: Parses workspace actions deterministically (`navigate`, `search_memory`, `run_task`, `summarize_tasks`, `check_agents`, `export_report`, `switch_mode`), requires explicit confirmation dialogs for `delete_memory`, `upload_irys`, and switching to `cloud`, and rejects shell/eval injection tokens (`rm -rf`, `bash`, `sudo`, backticks, `$()`, `eval(`).
- **Voice Interaction (`src/services/voiceService.ts`)**: Implements explicit Push-to-Talk via `ISpeechToTextProvider` / `ITextToSpeechProvider` (`Web Speech API` + `SpeechSynthesis`) with zero background listening and a full text fallback.
- **Real Telemetry (`server/services/hardwareService.ts`, `src/services/deviceTelemetry.ts`)**: Reads genuine Node.js `os`/`process` metrics and browser `navigator.getBattery` / `navigator.storage.estimate` when exposed, returning `null` cleanly for unavailable battery/thermal sensors.
- **Biometric Readiness (`src/services/biometricAuth.ts`)**: Tracks explicit user consent, enforces `rawImagesStored: false`, applies a 3-attempt 5-minute lockout, requires Google Sign-In fallback, and honestly reports `interface_ready_requires_hardware_provider`.
