# Lessons Memory — Orqafy Self-Hosted (Spec-Driven Platform V32)
# Entry format: ## YYYY-MM-DD — [ICON] [Title]
# Types: 🔴 gotcha | 🟡 fix | 🟤 decision | ⚖️ trade-off | 🟢 change
# READ ORDER: 🔴 first → 🟤 second → rest by relevance
# ---

## BOOTSTRAP — 🔴 WSL2 + Docker Desktop known pitfalls
- Type:      🔴 gotcha
- Phase:     Phase 0 Bootstrap / Phase 1 dev environment open
- Files:     .env.dev, docker-compose.*.yml, .nvmrc
- Concepts:  wsl2, docker-desktop, pnpm, nvm, permissions
- Narrative: Real failures on WSL2 + Docker Desktop. All fixes baked into Bootstrap template.
  (1) Never use corepack enable — use npm install -g pnpm. corepack symlinks fail in some WSL2 setups.
  (2) pnpm install must run from WSL2 terminal — not Windows PowerShell or CMD.
  (3) Docker Desktop must be running before any docker compose command. Check with: docker ps.
  (4) Port conflicts: dev services use non-standard random ports (Rule 22). If conflict occurs,
      regenerate ports in inputs.yml → run Phase 7 → restart services.
  (5) nvm must be sourced in .bashrc — add: [ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"
  (6) WSL2 file permissions: always develop inside WSL2 filesystem (/home/user/) not /mnt/c/.
      Working in /mnt/c/ causes severe pnpm and docker performance issues.
# ---

## 2026-09-08 — 🔴 AGPL public repo: NEVER commit framework/paid IP
- Type:      🔴 gotcha
- Phase:     Phase 0 Bootstrap (Orqafy-specific, D-2)
- Files:     .gitignore, scripts/check-public-assets.sh
- Concepts:  agpl, public-repo, asset-guard, framework-boundary
- Narrative: Orqafy is built WITH the AIEF framework but ships WITHOUT it (D-2, AGPL-3.0, public).
  The following are seeded LOCALLY and gitignored + guarded — never commit: CLAUDE.md, .ai_prompt/,
  AI/, starter/admincn/, .claude/, .sessions/, .github/skills/, .mcp.json, .vscode/,
  .socraticodecontextartifacts.json, docs/tasks/phase4-part*.md, and the framework scripts in
  scripts/ (design-stop-hook, sync-context, spec-gap-check, build-primer, dev-freshness-check,
  lint-deploy, lint-design, audit-app, audit-scope.mjs, review-scope.mjs, design-fidelity.mjs,
  design-validate.mjs) + root sd.config.mjs / design-fidelity.config.json. The app's OWN scripts
  (check-public-assets.sh, install-git-hooks.sh) STAY tracked. Guard: bash scripts/check-public-assets.sh
  --tracked (CI/pre-push) + --staged (pre-commit). Run --tracked green after any framework sync.
# ---

## 2026-11-10 — 🔴 aws-sdk-js-v3 >=3.729 presigned PUT hoists an empty-body CRC32 -> InvalidDigest on Garage/SeaweedFS
- Type:      🔴 gotcha
- Phase:     ORQ-68 object-store swap
- Files:     packages/storage/src/s3-adapter.ts, packages/storage/src/s3-adapter.contract.test.ts
- Concepts:  s3, aws-sdk, checksum, presigned-url, garage, seaweedfs, r2
- Narrative: Default SDK flexible checksums add `x-amz-checksum-crc32` of an EMPTY body to a presigned PUT; Garage
  and SeaweedFS reject it with `InvalidDigest` (MinIO/Versity tolerate it). Fix: construct S3Client with
  `requestChecksumCalculation: 'WHEN_REQUIRED'` and `responseChecksumValidation: 'WHEN_REQUIRED'` (commit 6f471ce;
  Garage 12/14 -> 14/14 probe, live contract 30/30). Keeps R2 and any other backend working.

## 2026-11-10 — 🔴 minio/minio and minio/mc no longer pullable from Docker Hub (2026)
- Type:      🔴 gotcha
- Phase:     ORQ-68 object-store swap
- Files:     deploy/compose/dev/docker-compose.infra.yml
- Concepts:  minio, docker-hub, supply-chain, customer-bundle
- Narrative: `minio/minio`, `minio/mc` -> "pull access denied"; `quay.io/minio/minio` 401; `bitnami/minio` gone.
  Dev only worked from a stale local cache. Never depend on them in a shipped bundle; probe a candidate with an
  empty `DOCKER_CONFIG` (anonymous pull) before choosing. Replacement: Versity S3 Gateway (D-40).

