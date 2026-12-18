# Contributing to NEXORA AI

Thank you for contributing to **NEXORA AI** (`https://github.com/AnurajAnpat/NEXORA-AI`). Please follow these engineering, security, and transparency standards when submitting changes.

---

## 1. Core Engineering & Security Principles

1. **Truthful System Reporting**: Never fabricate AI responses, fake web citations, fake IRYS transaction IDs, or simulated hardware/biometric statuses. Fallback adapters must state their operational mode explicitly.
2. **Credential Isolation**: Keep `GEMINI_API_KEY`, `IRYS_PRIVATE_KEY`, and `IRYS_RPC_URL` strictly server-side (`server/config/env.ts`). Never expose secrets in `VITE_*` variables, client bundles, error logs, or Firestore documents.
3. **Authentication & Firestore Rule Integrity**: Never weaken fail-closed production authentication (`NODE_ENV=production` -> `401`) or bypass `firestore.rules`. Always lint rules edits with `npx eslint firestore.rules`.
4. **Preserve Interfaces & Contracts**: Maintain `ITaskRepository`, `IMemoryRepository`, `IAgentRepository`, `IIrysLogRepository`, `IConversationRepository`, `IIrysIntegrationService`, and server-side `gemini-4-hydrogen` integration unless an approved change explicitly updates them.

---

## 2. Local Development Workflow

1. Fork [`https://github.com/AnurajAnpat/NEXORA-AI`](https://github.com/AnurajAnpat/NEXORA-AI) or create a feature branch from `main`.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and `firebase-applet-config.example.json` to `firebase-applet-config.json`, then configure your own local credentials.
4. Make focused, strongly typed TypeScript edits (`src/` for React 19 frontend, `server/` for Express backend).
5. Run the complete verification suite before opening a pull request:
   ```bash
   npx eslint firestore.rules
   npm run lint
   npm test
   npm run build
   node scripts/prepare-public-release.mjs
   ```

---

## 3. Pull Request Checklist

- [ ] No `.env*`, private Firebase configs, API keys, wallet keys, or personal data included in diffs
- [ ] `npm run lint` (`tsc --noEmit`) passes with zero errors
- [ ] `npm test` passes all unit and integration tests
- [ ] `npx eslint firestore.rules` passes cleanly if `firestore.rules` was touched
- [ ] `node scripts/prepare-public-release.mjs` reports `secretFindings: 0`
- [ ] Relevant documentation (`README.md`, `docs/`, `.env.example`) updated when APIs or environment variables change
