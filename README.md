##NEXORA AI

Multi-Agent Intelligence. Persistent Context. Connected AI.

«Created using Google AI Studio Build Mode with the assistance of Gemini 4 Hydrogen.

NEXORA AI is an AI-assisted software development project built through Google AI Studio, with Gemini 4 Hydrogen helping transform the project vision into its application architecture, frontend, backend, multi-agent workflows, integrations, and documentation.

Project Creator: Anuraj Anpat
Development Platform: Google AI Studio
AI Development Assistant: Gemini 4 Hydrogen
Development Approach: Human-directed, AI-assisted development.»

""License: MIT" (https://img.shields.io/badge/License-MIT-crimson.svg)" (./LICENSE)
""React 19" (https://img.shields.io/badge/Frontend-React_19_+_TypeScript-18181b.svg)" (./package.json)
""Express 4" (https://img.shields.io/badge/Backend-Node.js_22_+_Express_4-18181b.svg)" (./server.ts)
""Gemini 4 Hydrogen" (https://img.shields.io/badge/AI-Gemini_4_Hydrogen-red.svg)" (./server/services/geminiService.ts)

Repository: https://github.com/AnurajAnpat/NEXORA-AI

---

About the Development

NEXORA AI was created in Google AI Studio Build Mode with the help of Gemini 4 Hydrogen.

Gemini 4 Hydrogen assisted throughout the development process, including:

- Planning and designing the application architecture.
- Generating and implementing frontend and backend code.
- Building multi-agent orchestration workflows.
- Developing research, analysis, and evaluation capabilities.
- Integrating Firebase, Firestore, and experimental IRYS functionality.
- Debugging, testing, refining, and documenting the application.

The project vision, requirements, feature direction, development decisions, and review were guided by the project creator, Anuraj Anpat.

This project openly acknowledges its AI-assisted development process and does not claim that every line of code was manually written.

Google AI Studio, Gemini, and Google are trademarks of Google LLC. NEXORA AI is an independent project and is not officially affiliated with or endorsed by Google.

## Table of Contents

1. [Project Title and Tagline](#1-project-title-and-tagline)
2. [Project Overview](#2-project-overview)
3. [Problem Statement](#3-problem-statement)
4. [Project Objectives](#4-project-objectives)
5. [Key Features](#5-key-features)
6. [Multi-Agent Architecture](#6-multi-agent-architecture)
7. [Technical Architecture Diagram](#7-technical-architecture-diagram)
8. [Agent Descriptions](#8-agent-descriptions)
9. [Complete Workflow Explanation](#9-complete-workflow-explanation)
10. [Technology Stack](#10-technology-stack)
11. [Repository Directory Structure](#11-repository-directory-structure)
12. [Installation and Setup](#12-installation-and-setup)
13. [Environment Variables](#13-environment-variables)
14. [Firebase Configuration](#14-firebase-configuration)
15. [Gemini API Configuration](#15-gemini-api-configuration)
16. [IRYS Integration and Current Limitations](#16-irys-integration-and-current-limitations)
17. [Security and Privacy](#17-security-and-privacy)
18. [Testing and Verification](#18-testing-and-verification)
19. [Screenshots](#19-screenshots)
20. [Development Roadmap](#20-development-roadmap)
21. [Contribution Guidelines](#21-contribution-guidelines)
22. [AI Development Acknowledgement](#22-ai-development-acknowledgement)
23. [Licence Information](#23-licence-information)
24. [Contact and Repository Information](#24-contact-and-repository-information)

---

## 1. Project Title and Tagline

- **Project Name**: NEXORA AI
- **Repository Name**: `NEXORA-AI`
- **Tagline**: *Multi-Agent Intelligence. Persistent Context. Connected AI.*

---

## 2. Project Overview

**NEXORA AI** is an independent AI-powered multi-agent intelligence platform developed in Google AI Studio Build mode with assistance from Gemini 4 Hydrogen. The project follows a human-directed, AI-assisted engineering approach, combining structured product development and multi-agent architecture with AI-assisted implementation, testing, and refinement.
---

## 3. Problem Statement

Modern AI workflows often suffer from four structural failures:

1. **Context Amnesia**: Insights from prior research runs are discarded between sessions instead of being indexed, attributed, and selectively injected into future prompts.
2. **Unverified Hallucinations**: Monolithic LLM completions blur verified context, unverified inferences, and missing evidence into a single un-audited block of text.
3. **Opaque Execution**: Long-running multi-step reasoning lacks live stage telemetry, cancellation controls, revision feedback loops, and structured audit trails.
4. **Insecure Credential Exposure**: Prototype AI apps frequently leak API keys in client bundles or skip per-user authorization boundaries.

---

## 4. Project Objectives

- Coordinate specialized AI agents across a shared versioned Blackboard with optimistic concurrency and bounded evaluation revision loops.
- Separate **verified information** from **unverified assumptions** and **knowledge gaps** in every synthesized output.
- Persist user tasks, memories, agent telemetry, conversation threads, and Irys logs strictly under per-UID Firebase Firestore boundaries (`firestore.rules`) while supporting an isolated **Local Mode** browser vault and non-blocking **Dev Preview** mode.
- Enforce strict server-side secret isolation (`GEMINI_API_KEY`, `IRYS_PRIVATE_KEY`) and fail-closed `401` production authentication.
- Integrate the official `@irys/upload` SDK behind an honest adapter boundary that never fakes blockchain transactions when signing credentials are absent.

---

## 5. Key Features

### Implemented & Verified Across Phases 1–8

- **Seven-Module Workspace Interface**:
  1. `Overview` — System Intelligence Dashboard (host/browser telemetry, active SSE/task counters, recovered interrupted runs, error log & failed-task history).
  2. `AI Workspace` — Task Composer, Assistant Command & Voice Bar, Persistent Conversation Threads linked to tasks, Live Pipeline Stages, Shared Blackboard activity, Handoff History, Execution Trace, and JSON/Markdown report export.
  3. `Agents` — Live status, active steps, completion/failure/retry telemetry for all 4 registered agents.
  4. `Research & Analysis` — Claim verification filters (`All`, `Verified`, `Needs Check`, `Unverified`), parallel subtasks, comparative tables, severity-rated risks, quantitative checks, and conflicting evidence.
  5. `Memory Centre` — Full CRUD with duplicate prevention (`409 Conflict`), search/category/tag filtering, provenance tracking, and relevance scoring.
  6. `Evaluation & History` — Completeness, consistency, source quality, unsupported claims, contradictions, revision loops, and audit logs.
  7. `Settings & Integrations` — Operating Mode switcher (`Cloud Mode` vs. `Local Mode`), Gemini/Database readiness, Desktop Shell & Hardware Telemetry panel, Face Authentication Readiness interface, and IRYS diagnostics/preview/retrieval controls.
- **Persistent Workspace Threads & Global Search**: Multi-turn `ConversationThread` records (`max 40` messages, `max 20` linked task IDs) persisted in Firestore under `/users/{uid}/conversations/{id}` or local vault, paired with header global search across tasks, memories, and threads.
- **Push-to-Talk Voice Interaction**: Explicit Push-to-Talk speech recognition (`Web Speech API`) and `SpeechSynthesis` playback via `ISpeechToTextProvider` / `ITextToSpeechProvider` with zero background listening and a full text-command fallback.
- **Deterministic Safe Command Interpreter (`POST /api/commands/interpret`)**: Executes safe navigation/search/summarization commands, requires explicit confirmation dialogs for `delete_memory`, `upload_irys`, and switching to `cloud`, and rejects shell/eval injection patterns.
- **Local Mode vs. Cloud Mode**: `Local Mode` stores sessions in an isolated `LocalWorkspaceVault` (`localStorage`) that never auto-syncs to Firestore; offline detection shows a clear banner pausing remote calls.
- **Real Hardware Telemetry & Diagnostic Redaction**: Host OS CPU, memory, and uptime via `os`/`process` (`null` for unsupported battery/thermal sensors—never fabricated) and a bounded 50-entry error buffer that redacts API keys, Bearer tokens, and hex keys.
- **Cloud & Desktop Packaging Artifacts**: Multi-stage `Dockerfile`, `.dockerignore`, and Tauri v2 desktop wrapper (`desktop/tauri/`).

---

## 6. Multi-Agent Architecture

NEXORA AI uses a **Blackboard-mediated multi-agent pattern** implemented inside `server/services/orchestratorService.ts`:

- **Shared Versioned Blackboard (`BlackboardState`)**: Stores ordered `BlackboardEntry` snapshots (`version`, `ownerAgentId`, `kind`, `title`, `summary`, `activeStage`), synchronized via serialized per-task write queues (`persistTaskLocked`) and optimistic concurrency (`expectedUpdateTime` / HTTP `409`).
- **Explicit Handoffs (`AgentHandoffEvent`)**: Every stage transition records `fromAgentId -> toAgentId`, handoff reason, and the Blackboard version at handoff time.
- **Real-Time Telemetry (`TaskEventBus`)**: Emits per-owner Server-Sent Events (`GET /api/nexus/events`) using `fetch` + `Authorization: Bearer` headers (no tokens in URLs) with 20s heartbeats and automatic client polling fallback.
- **Concurrency & Lifecycle Controls**: Prevents duplicate active runs per owner (`409 Conflict`), supports cooperative cancellation via `AbortController` (`POST /api/nexus/tasks/:id/cancel`), supports task retries (`POST /api/nexus/tasks/:id/retry`), and recovers orphaned `running`/`queued` tasks after server restarts (`recoverInterruptedTasks`).

---

## 7. Technical Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Frontend (React 19 + TypeScript + Vite 8 / Tauri v2 Shell)"]
        Dashboard["7 Dashboard Sections\n(Overview, Workspace, Agents, Research, Memory, Evaluation, Settings)"]
        VoiceCmd["Push-to-Talk Voice & Command Bar\n(Web Speech API + SpeechSynthesis)"]
        ModeVault["Operating Mode Manager\n(Cloud Mode | Local Mode Vault)"]
        FBAuth["Firebase Auth (Google Sign-In)"]
    end

    subgraph Backend["Backend (Node.js 22 + Express 4 — server.ts)"]
        AuthGate["requireAuthIfFirebaseEnabled\n(Prod: 401 Fail-Closed | Dev: Isolated InMemory)"]
        CmdParser["Safe Command Interpreter\n(/api/commands/interpret)"]
        Orchestrator["OrchestratorService\n(Blackboard + Revision Loop + AbortSignal)"]
        EventBus["TaskEventBus (Per-Owner SSE)"]
        MemoryScorer["Memory Relevance Engine\n(Pinned + Keywords + Stems + Bigrams)"]
        Telemetry["Host Telemetry & Redacted Errors\n(/api/health/ready, /api/system/*)"]
        GeminiSvc["GeminiService\n(@google/genai: gemini-4-hydrogen)"]
        IrysSvc["IIrysIntegrationService\n(PlaceholderAdapter | LiveAdapter)"]
    end

    subgraph Data["Persistence & External Providers"]
        Firestore[("Firebase Firestore\n/users/{uid}/*")]
        GeminiCloud["Google Gemini API\n(gemini-4-hydrogen)"]
        IrysChain["Irys Datachain & Gateway\n(https://gateway.irys.xyz)"]
    end

    Dashboard --> FBAuth
    Dashboard -->|HTTPS + Bearer Token / SSE| AuthGate
    VoiceCmd --> CmdParser
    ModeVault -.->|Offline / Local Isolation| Dashboard
    AuthGate --> CmdParser
    AuthGate --> Orchestrator
    AuthGate --> EventBus
    AuthGate --> Telemetry
    Orchestrator --> MemoryScorer
    Orchestrator --> EventBus
    Orchestrator --> GeminiSvc
    Orchestrator --> IrysSvc
    Orchestrator -->|Caller ID Token| Firestore
    GeminiSvc -->|Server GEMINI_API_KEY| GeminiCloud
    IrysSvc -->|Server IRYS_PRIVATE_KEY| IrysChain
```

---

## 8. Agent Descriptions

| Agent ID | Display Name | Primary Responsibility |
| --- | --- | --- |
| `agent_orchestrator` | **NEXUS Orchestrator** | Coordinates task intake, memory relevance retrieval, dynamic planning of 1–3 research subtasks, Blackboard versioning, handoffs, cancellation, retry loops, and `FinalSynthesis` assembly. |
| `agent_research` | **Research Agent** | Executes parallel research subtasks (`Promise.allSettled`), tags claims (`verified`, `unverified`, `requires_verification`), records timestamps, flags conflicting evidence, and notes live-web absence honestly. |
| `agent_analysis` | **Analysis Agent** | Synthesizes Research Blackboard findings into executive summaries, comparative matrices, patterns, opportunities, trends, severity-rated risks with mitigations, quantitative checks, and limitations. |
| `agent_evaluation` | **Evaluation Agent** | Audits completeness, consistency, source quality, unsupported claims, contradictions, and missing data; triggers bounded revision retries (`maxRetries` 0–2) back to Research or Analysis when quality checks fail. |

---

## 9. Complete Workflow Explanation

1. **Prompt / Command Entry**: The user enters a research brief in **AI Workspace**, triggers Push-to-Talk voice input, or runs an assistant command (e.g., `run research <topic>`).
2. **Memory Retrieval**: `selectRelevantMemories()` gathers pinned records (`attachedMemoryIds`) and ranks saved memories by keyword, stem, and bigram overlap up to `memoryContextLimit` (`0`–`8`).
3. **Orchestration Dispatch (`POST /api/nexus/tasks`)**: The server creates a `NexusTask`, initializes `BlackboardState` `v1`, and begins streaming state events to the caller's SSE connection (`GET /api/nexus/events`).
4. **Parallel Research (`agent_research`)**: Gemini decomposes the prompt into subtasks, runs them concurrently, and publishes verification-tagged findings to the Blackboard (`v2`).
5. **Deep Analysis (`agent_analysis`)**: Consumes the Blackboard context and writes structured comparisons, risk matrices, and calculations (`v3`).
6. **Evaluation & Bounded Revision (`agent_evaluation`)**: Audits the Analysis and Research outputs. If `passed === false` and revisions remain (`retryCount < maxRetries`), the Orchestrator performs a logged handoff back to Research or Analysis; otherwise it compiles `FinalSynthesis`.
7. **Persistence, Thread Sync & Optional IRYS Preview/Upload**: In Cloud Mode (authenticated), the task, auto-saved insights, and linked `ConversationThread` turn persist to `/users/{uid}/` in Firestore; completed artifacts can be exported as JSON/Markdown, previewed locally for IRYS, or uploaded when server IRYS credentials are configured.

---

## 10. Technology Stack

All technologies listed below are verified directly from [`package.json`](./package.json) and source files:

- **Frontend**: `react` (`^19.0.1`), `react-dom` (`^19.0.1`), `typescript` (`^7.0.2`), `vite` (`^8.3.0`), `@vitejs/plugin-react` (`^6.1.1`), `@tailwindcss/vite` (`^4.3.3`), `tailwindcss` (`^4.3.3`), `lucide-react` (`^0.546.0`), `firebase` (`^13.5.1`).
- **Backend**: Node.js `>= 22`, `express` (`^4.21.2`), `tsx` (`^4.21.0`), `dotenv` (`^17.2.3`), `firebase-admin` (`^14.7.0`).
- **AI SDK & Model**: `@google/genai` (`^2.4.0` Interactions API) configured for **`gemini-4-hydrogen`**.
- **IRYS SDK**: `@irys/upload` (`^0.0.15`), `@irys/upload-ethereum` (`^0.0.16`).
- **Security & Testing**: `@firebase/eslint-plugin-security-rules` (`^0.0.2`), `eslint` (`^10.17.0`), `node:test`, `node:assert/strict`.
- **Desktop & Container Configs**: Tauri v2 (`desktop/tauri/`), multi-stage Node 22 Alpine `Dockerfile`.

---

## 11. Repository Directory Structure

```text
NEXORA-AI/
├── .dockerignore                     # Excludes secrets, node_modules, dist, and Rust targets from Docker builds
├── .env.example                      # Sanitized environment template (placeholders only)
├── .gitignore                        # Excludes .env*, firebase-applet-config.json, build outputs, logs
├── Dockerfile                        # Multi-stage Node 22 Alpine production container
├── LICENSE                           # MIT License (Copyright (c) 2026 Anuraj Anpat)
├── README.md                         # Main repository documentation
├── CONTRIBUTING.md                   # Engineering standards and PR checklist
├── SECURITY.md                       # Security architecture, audit posture, and disclosure policy
├── DEPLOYMENT_ARCHITECTURE.md        # Cloud Run / Render / Docker architecture and tradeoffs
├── DESKTOP_INSTALLATION.md           # Linux / Windows / macOS Tauri v2 desktop guide
├── firebase-applet-config.example.json # Public Firebase Web config template
├── firebase-blueprint.json           # Firestore schema blueprint
├── firestore.rules                   # Hardened per-UID Firestore security rules
├── package.json                      # Dependencies and npm scripts
├── server.ts                         # Express entry point, Vite dev middleware, graceful shutdown
├── docs/
│   ├── AI-ACKNOWLEDGEMENT.md         # Transparent human-directed AI development statement
│   ├── ARCHITECTURE.md               # Detailed Mermaid topology and Blackboard execution flow
│   ├── INSTALLATION.md               # Local setup, configuration, and verification guide
│   └── IRYS-INTEGRATION.md           # Honest IRYS operational status and limitations
├── desktop/
│   └── tauri/                        # Tauri v2 native desktop shell configuration
├── scripts/
│   └── prepare-public-release.mjs    # Automated sanitized release packager and secret scanner
├── server/
│   ├── config/                       # env.ts, firebaseConfig.ts, authMiddleware.ts
│   ├── routes/                       # api.ts (REST + SSE endpoints)
│   ├── services/                     # orchestratorService, geminiService, irysService, commandService, etc.
│   └── storage/                      # firestoreRestClient.ts, repositories.ts
├── src/
│   ├── components/                   # 7 dashboard views + LayoutShell, StatusText, ErrorBoundary
│   ├── services/                     # apiClient, modeManager, voiceService, biometricAuth, desktopBridge, deviceTelemetry
│   ├── shared/                       # Shared TypeScript interfaces (types.ts)
│   ├── utils/                        # JSON/Markdown report exporters
│   ├── App.tsx                       # Root state, Auth, SSE/polling, Local/Cloud mode switching
│   └── firebase.ts                   # Client Firebase Auth & Firestore initialization
└── tests/
    ├── phase2-phase3.test.ts         # Memory CRUD, relevance, Irys placeholder tests
    ├── phase4-phase6.test.ts         # Blackboard 409 lock, SSE isolation, auth 401, retry/cancel, IrysLiveAdapter tests
    └── phase7-phase8.test.ts         # Conversations, safe commands, hardware telemetry, biometric lockout, recovery tests
```

---

## 12. Installation and Setup

Quick start commands (full guide in [`docs/INSTALLATION.md`](./docs/INSTALLATION.md)):

```bash
git clone https://github.com/AnurajAnpat/NEXORA-AI.git
cd NEXORA-AI
npm install
cp .env.example .env
cp firebase-applet-config.example.json firebase-applet-config.json
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## 13. Environment Variables

| Variable | Required | Scope | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for AI tasks) | Server only | Google Gemini API key used exclusively by `server/services/geminiService.ts` |
| `PORT` | Optional (`3000`) | Server only | HTTP server listening port |
| `APP_URL` | Optional | Server only | Hosted application URL |
| `NODE_ENV` | Recommended (`production`) | Server only | Enables fail-closed `401` Firebase ID token enforcement when `production` |
| `IRYS_NETWORK` | Optional (`devnet`) | Server only | `devnet` or `mainnet` |
| `IRYS_RPC_URL` | Required for Irys `devnet` | Server only | EVM JSON-RPC endpoint for `@irys/upload` |
| `IRYS_TOKEN` | Optional (`ethereum`) | Server only | Payment token adapter (`@irys/upload-ethereum`) |
| `IRYS_PRIVATE_KEY` | Optional | Server only | Server-side signing key; when omitted, Irys remains in safe Demonstration Mode |

---

## 14. Firebase Configuration

- **Authentication**: Uses Google Sign-In (`firebase/auth`) on the client and `firebase-admin/auth` (`verifyIdToken`) on the server requiring `email_verified === true`.
- **Database Persistence**: Data is stored under `/users/{userId}/` subcollections (`tasks`, `memories`, `agents`, `conversations`, `irysLogs`) via `FirestoreRestClient` forwarding the caller's Firebase ID token.
- **Security Rules (`firestore.rules`)**: Default-deny global rule, per-UID path matching, regex ID validation (`^[a-zA-Z0-9_-]{1,128}$`), field whitelists, immutable ID/owner/timestamp checks, terminal task protections, and append-only `irysLogs`.
- **Template**: Never commit live project configuration files if keeping your deployment private; copy `firebase-applet-config.example.json` to `firebase-applet-config.json`.

---

## 15. Gemini API Configuration

- **Model**: `gemini-4-hydrogen` via `@google/genai` Interactions API (`server/services/geminiService.ts`).
- **Server-Side Isolation**: `GEMINI_API_KEY` is read strictly on the Node.js server via `server/config/env.ts` and never sent to `src/` or compiled into `dist/`.
- **Graceful Unconfigured Handling**: If `GEMINI_API_KEY` is missing or still set to the `MY_GEMINI_API_KEY` placeholder, `/api/health` reports `gemini.configured: false` and task dispatches return HTTP `503` without crashing.

---

## 16. IRYS Integration and Current Limitations

Full technical transparency is documented in [`docs/IRYS-INTEGRATION.md`](./docs/IRYS-INTEGRATION.md).

- **Implemented**: Dual-adapter interface (`IIrysIntegrationService`), `IrysPlaceholderAdapter`, `IrysLiveAdapter` (`@irys/upload` `0.0.15` + `@irys/upload-ethereum` `0.0.16`), sanitized task/memory bundle preview (`POST /api/irys/prepare-preview`), `95 KiB` payload safety cap (<100 KiB free tier), explicit user consent requirement, and strict `txId` regex gateway lookup (`https://gateway.irys.xyz/<txId>`).
- **Current Operational Status**: Because `IRYS_PRIVATE_KEY` is **not configured** in the default environment, the system operates in **`demonstration_placeholder`** (`demonstration_mode`, `connected: false`, `supportsUpload: false`).
- **Limitations & Honest Guarantees**:
  - Live authenticated uploads are **not operational** without server-side `IRYS_PRIVATE_KEY` (and `IRYS_RPC_URL` for `devnet`); upload requests return HTTP `503`.
  - No live blockchain transaction has been executed in the sandbox; NEXORA AI never fabricates transaction hashes or simulated upload receipts.
  - Gateway retrieval validation (`400` on invalid `txId`) and `IrysLiveAdapter` unit guards are tested; live mainnet/devnet round-trip uploads require funded wallet credentials.

---

## 17. Security and Privacy

- **Zero Client Secrets**: Audited production bundle (`dist/assets/*.js`) contains zero `GEMINI_API_KEY` values, zero `IRYS_PRIVATE_KEY` values, and zero `.map` source maps (the single `AIza...` string inside the client bundle is exclusively the public Firebase Web SDK `apiKey`).
- **Fail-Closed Production Auth**: In `NODE_ENV=production`, unauthenticated requests to workspace APIs receive `401 Unauthorized`; in non-production Dev Preview, only headerless requests use an isolated `InMemoryRepository`.
- **Safe Command & Error Handling**: `commandService.ts` rejects shell/eval injection tokens; `errorLogService.ts` redacts API keys, Bearer tokens, and hex keys; `biometricAuth.ts` stores `rawImagesStored: false` and marks itself `interface_ready_requires_hardware_provider`.
- See [`SECURITY.md`](./SECURITY.md) for the complete security posture and vulnerability reporting process.

---

## 18. Testing and Verification

Verified against the repository codebase prior to documentation release:

| Check Command | Scope | Verified Result |
| --- | --- | --- |
| `npx eslint firestore.rules` | Firebase security rules linting | **Passed** (`0` errors) |
| `npm run lint` (`tsc --noEmit`) | Frontend, shared contracts, backend TypeScript | **Passed** (`0` errors) |
| `npm test` (`node --test tests/*.test.ts`) | Phase 2–3, Phase 4–6, and Phase 7–8 suites | **18 / 18 Passed** |
| `npm run build` (`vite build`) | Production SPA compilation (`dist/`) | **Passed** (no `.map` files) |
| `node scripts/prepare-public-release.mjs` | Sanitized release staging & secret scan | **Passed** (`0` secret findings across 68 staged files) |

> **Environment Note**: `docker`, `rustc`, and `cargo` are absent in the cloud sandbox, so container image builds (`Dockerfile`) and native desktop binaries (`desktop/tauri/`) were not compiled in this environment.

---

## 19. Screenshots

Visual captures of the running interface can be placed under `docs/screenshots/` once captured from a live session:

- `[Screenshot Placeholder — Overview Dashboard & System Intelligence Telemetry]`
- `[Screenshot Placeholder — AI Workspace with Persistent Threads, Command Bar & Blackboard Trace]`
- `[Screenshot Placeholder — Research & Analysis Claim Verification & Risk Matrix]`
- `[Screenshot Placeholder — Memory Centre & Relevance Provenance]`
- `[Screenshot Placeholder — Settings & Integrations: Operating Mode, Biometrics & IRYS Status]`

---

## 20. Development Roadmap

- [x] **Phase 1**: Modular React + Express foundation and 7-section interface
- [x] **Phase 2–3**: Server-side Gemini 4 Hydrogen, Firestore persistence, `firestore.rules`, and `@irys/upload` adapter architecture
- [x] **Phase 4–6**: Shared versioned Blackboard, parallel research subtasks, bounded evaluation revision loop, per-owner SSE, stem/bigram memory relevance, and JSON/Markdown exports
- [x] **Phase 7–8**: Persistent conversation threads, Push-to-Talk voice, safe command interpreter, Local vs. Cloud Mode isolation, real OS/browser hardware telemetry, biometric readiness interface, Docker & Tauri v2 packaging
- [ ] **Upcoming**: Live funded IRYS devnet/mainnet integration verification with user-supplied credentials, native OS biometric provider binding (WebAuthn / Windows Hello / Touch ID) inside desktop shell, and full codebase rebranding cleanup from legacy identifiers (`MYRA NEXUS`) to `NEXORA AI` (pending explicit approval)

---

## 21. Contribution Guidelines

Contributions are welcome! Please review [`CONTRIBUTING.md`](./CONTRIBUTING.md) before opening a pull request and ensure all TypeScript checks, tests, Firestore rule lints, and secret scans pass cleanly.

---

## 22. AI-Assisted Development & Project Acknowledgement

Built with Google AI Studio and Gemini 4 Hydrogen

NEXORA AI was developed using Google AI Studio Build mode, with Gemini 4 Hydrogen serving as the primary AI development assistant throughout the development process.

The development process involved human-directed planning and AI-assisted engineering, with Gemini 4 Hydrogen supporting:

- System architecture planning and technical design.
- Frontend and backend implementation.
- Multi-agent orchestration and workflow development.
- Research, analysis, and evaluation pipeline implementation.
- Firebase and Firestore integration.
- IRYS integration architecture and implementation.
- Debugging, testing, security improvements, and documentation.
- Iterative development and refinement across eight implementation phases.

Project Creator & Development Direction

The project concept, product vision, requirements, feature planning, development direction, integration decisions, and final review were guided by the project creator, Anuraj Anpat.

Google AI Studio and Gemini 4 Hydrogen were used as development tools to help transform the project vision into a working software implementation.

Development Philosophy

NEXORA AI demonstrates a human-directed, AI-assisted engineering approach: combining human product thinking, architectural decisions, and iterative evaluation with the capabilities of modern AI development tools.

Transparency Statement: AI assistance is explicitly acknowledged. This project does not claim that every line of code was manually written by the project creator.

Google AI Studio, Gemini, and Google are trademarks of Google LLC. NEXORA AI is an independent project and is not officially affiliated with, sponsored by, or endorsed by Google.
See [`docs/AI-ACKNOWLEDGEMENT.md`](./docs/AI-ACKNOWLEDGEMENT.md) for full attribution details.

---

## 23. Licence Information

Distributed under the **MIT License**. See [`LICENSE`](./LICENSE) (`Copyright (c) 2026 Anuraj Anpat`). All runtime and development dependencies in `package.json` use permissive open-source licenses (`MIT`, `Apache-2.0`, `ISC`, `BSD-2-Clause`) compatible with MIT distribution.

---

## 24. Contact and Repository Information

- **Author / Maintainer**: Anuraj Anpat (`anuraj.anpat9@gmail.com`)
- **GitHub Repository**: [`https://github.com/AnurajAnpat/NEXORA-AI`](https://github.com/AnurajAnpat/NEXORA-AI)
- **Additional Docs**: [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) · [`docs/INSTALLATION.md`](./docs/INSTALLATION.md) · [`docs/IRYS-INTEGRATION.md`](./docs/IRYS-INTEGRATION.md) · [`DEPLOYMENT_ARCHITECTURE.md`](./DEPLOYMENT_ARCHITECTURE.md) · [`DESKTOP_INSTALLATION.md`](./DESKTOP_INSTALLATION.md)
