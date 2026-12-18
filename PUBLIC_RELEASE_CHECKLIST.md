# Public Release Checklist — MYRA NEXUS × IRYS

Run `node scripts/prepare-public-release.mjs` to assemble a clean, sanitized release bundle under `/release/myra-nexus-irys-public/` without altering any existing private repositories or pushing/deploying automatically.

---

## Pre-Release Verification Checklist

- [ ] **No Environment Secrets**: Zero `.env`, `.env.local`, `.env.production`, or inline `GEMINI_API_KEY` / `IRYS_PRIVATE_KEY` / private key strings exist in tracked or staged files.
- [ ] **Firebase Template Substitution**: Live `firebase-applet-config.json` is excluded from the public staging bundle and replaced with `firebase-applet-config.example.json`.
- [ ] **No Build/Dependency Artifacts**: `node_modules/`, `dist/`, `coverage/`, `release/`, and local audit notes (`walkthrough.md`) are excluded from the release folder.
- [ ] **Documentation Complete**:
  - [ ] `README.md` (architecture, verified capability matrix, setup, API reference)
  - [ ] `ARCHITECTURE.md` (Blackboard DAG, SSE, security boundary, Irys isolation)
  - [ ] `CONTRIBUTING.md`
  - [ ] `SECURITY.md`
  - [ ] `DEMO_SCRIPT.md`
  - [ ] `LICENSE` (MIT)
  - [ ] `.env.example` (empty secret placeholders only)
- [ ] **Automated Verification Passing**:
  - [ ] `npx eslint firestore.rules` exits `0`
  - [ ] `npm run lint` (`tsc --noEmit`) exits `0`
  - [ ] `npm test` passes all automated unit & integration tests
  - [ ] `npm run build` succeeds cleanly
- [ ] **Explicit User Approval Before Publishing**: Pushing to any remote repository or deploying to Firebase/Cloud remains manual until explicitly authorized.
