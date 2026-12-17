# CHANGELOG (AI) — Orqafy-Self-Hosted

Agent-attributed change log (Rule 3/15). Newest on top.

## 2026-12-18 — Mobile login shows the D-41 lock / disabled messages (ORQ-75) [CLAUDE_CODE]
- **[FIX]** `ed2dfe4` apps/mobile: `AuthError` gains `kind` + `retryAfterSec`; a 429 becomes `rate_limited` (Retry-After) or `login_disabled` (body `code`). New pure `loginErrorMessage()` (`src/auth/login-message.ts`, copy mirrors web `login-error.ts`) used by `app/login.tsx`; a 429 no longer reads "Could not reach the server". Server unchanged.
- **[VERIFY]** Checker: mobile 183/183 tests, typecheck + lint exit 0. PM live check: dev `/api/mobile/login` returned 429 `Retry-After: 1058` `{"error":"Too many attempts"}` → maps to "Try again in 18 minutes". Not tested on a phone.

## 2026-12-18 — Mobile trusted-device token, recorded in D-41 (ORQ-74) [CLAUDE_CODE]
- **[FEATURE]** Server `4dec854`: mobile login accepts `X-Orqafy-Device` and returns `deviceToken` (same signed value/keyring as `orq_td`). Mobile `c15cbae`: stored in SecureStore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`), sent on login only, kept across sign-out.
- **[DOCS]** D-41 deviation clause replaced + implementation note; plan `64844f8` with owner answers (Q1 last user only, Q2 separate task ORQ-75); ORQ-75 opened. Branch `feat/orq-74-mobile-device-token`, local only; checker + PM live check pending.

## 2026-12-17 — Lint guard against bucket LIST, NFS LIST cost recorded (ORQ-72) [CLAUDE_CODE]
- **[FEATURE]** `eslint.base.mjs`: `no-restricted-syntax` error on any `.listObjects()` call (new `allowBucketList` option; only
  `packages/storage/eslint.config.mjs` sets it). Message: "Bucket LIST is O(n) and ~57 objects/s on NFS — query the DB index instead (ORQ-72)".
- **[DOCS]** JSDoc on `StorageAdapter.listObjects`; ORQ-72 notes in `R2_NAS_STORAGE.md` and `R8_NEXTCLOUD_SYNC.md`; task moved to Done.
- **[VERIFY]** Temporary probe in `apps/web` reported the ORQ-72 error (then deleted); storage package lints clean. Branch `fix/orq-72-no-bucket-list`, local only.

## 2026-12-17 — versitygw v1.10.0 -> v1.12.0, multipart sidecar leak fixed (ORQ-71) [CLAUDE_CODE]
- **[FIX]** `deploy/compose/dev/docker-compose.infra.yml` `s3` image `versity/versitygw:v1.12.0`. v1.10.0 left sidecar files in
  `meta/<bucket>/.sgwtmp/multipart/<id>/` after complete/abort (upstream #2561, fixed by #2585 in v1.11.0).
- **[VERIFY]** Throwaway containers, 5 completed (6x5 MB) + 1 aborted multipart: v1.10.0 = 75 leftover sidecar files, v1.12.0 = 0;
  5/5 sha256 match on both; `@orqafy/storage` suite 38/38 against v1.12.0. Leaked dirs from older runs are not auto-cleaned.
  Branch `fix/orq-71-versitygw-bump`, local only.

## 2026-11-28 — Login throttling, one module for every password check (ORQ-69, D-41) [CLAUDE_CODE]
- **[FEATURE]** `apps/web/src/server/login-throttle/`: limiters A / B / B2 / C1 / C24 / G enforced atomically BEFORE the single
  bcrypt compare, HMAC-keyed (key id + rotation), trusted-device cookie (skips B/B2 only), never fails open (Valkey outage
  falls back to memory with the same limits + ERROR). Client IP now comes from a custom `server.mjs` peer stamp (closes the
  forgeable `X-Forwarded-For` hole). Wired into web credentials login (Origin check, body cap, 429 + Retry-After),
  mobile login and `auth.changePassword`. Admin `users.unlockLogin` (manage_users, reason, audited); admin password reset
  clears C24 + `User.passwordLoginDisabledAt`. Migration adds `passwordLoginDisabledAt`.
- **[FEATURE]** Disabled accounts (50 fails/day, CORRECT password) get a distinct `login_disabled` code on web and mobile
  (429) with an admin-reset message instead of "try again in 1440 minutes"; unknown / wrong-password stay identical (DoD-6).
- **[REFACTOR]** One engine adapter (`login-throttle/prisma-deps.ts`); removed dead `checkLoginRateLimit`,
  `recordLoginSuccess`, `MOBILE_LOGIN_*` env from `rate-limit.ts`.
- **[CI]** `scripts/check-auth-route-inventory.sh` (wired into `.github/workflows/ci.yml`): any route/router with a
  password/otp/passcode input schema must import `login-throttle` (allowlist: `users.ts`, `setup.ts`).
- **[VERIFY]** web vitest, typecheck, lint, inventory script green; negative fixture fails with exit 1. PM live check (task 10) pending.
  Branch `feat/login-throttling`, local only.

## 2026-11-10 — Self-hosted object store: MinIO -> Versity S3 Gateway (ORQ-68, D-40) [CLAUDE_CODE]
- **[FEATURE]** Replaced MinIO (images no longer pullable) with `versity/versitygw:v1.10.0` (posix, `--sidecar`,
  bucket via entrypoint `mkdir`, no init container). W1 `6f471ce` S3Client `requestChecksumCalculation/
  responseChecksumValidation: 'WHEN_REQUIRED'` + live contract test (Garage presigned PUT InvalidDigest before,
  30/30 after). W2 `41d544e` `s3` service, live contract 30/30. W3 `79285ae` rclone 1.76.0 migration 4/4 objects,
  `rclone check` 0 differences, helper `tools/migrate-minio-to-s3.sh`. W4a `7ed3d77` app+worker -> `http://s3:7070`,
  minio/minio-init removed from dev compose; web 314/314, jobs 25/25, typecheck 10/10, lint 10/10, /login 200,
  dev-freshness FRESH; old `orqafy_dev_minio` volumes kept for rollback.
- **[VERIFY]** W4b real-app browser: pre-migration document download sha256 match; new document upload/download
  (sha256 match)/delete (object gone, 404); photo upload via `/api/photos` + view sha256 match; worker GetObject
  from Versity 200. OCR text extraction NOT proven (ocr profile off). W5 clean-host pull: see PM verification.
- **[DOCS]** D-40, R2_NAS_STORAGE addendum, lessons, TASK_QUEUE. Branch `feat/orq-68-s3-store`, local only.

## 2026-09-09 — Document OCR + doc-matching pipeline (D-13 thin slice) [CLAUDE_CODE]
- **[FEATURE]** Implemented the real `ocr` + `document-matching` BullMQ processors in `@orqafy/jobs`
  (were no-op stubs). `ocr` processor: `storage.getObject` → POST to an offline OCR HTTP sidecar →
  persist `Document.ocrText`/`ocrStatus` → enqueue `document-matching`. Deterministic exact-ID matcher
  (`matching.ts`, `Project.code`/name, keyword category, NO LLM per D-13): single confident code hit
  auto-files (`Document.projectId`/`clientId` + `confirmed` DocumentReview @0.95), else a `pending`
  DocumentReview (match tray). `createProcessors(deps)` DI seam + `runtime-deps.ts`; 15 vitest unit tests.
  Files: `packages/jobs/src/{ocr,deps,matching,runtime-deps}.ts`, `worker.ts`, `main.ts`, `index.ts`
  + 4 `*.test.ts`. Commits `ccf02ee`…`eaeedf1`.
- **[FEATURE]** OCR sidecar (offline, profile-gated, R-5/D-13): `deploy/compose/ocr/` — RapidOCR
  (`rapidocr-onnxruntime`, ONNX, CPU-only) + `pdf2image`/poppler FastAPI service, `POST /ocr` multipart
  → `{text,engine,pages}`. Compose `ocr` service under `profiles:["ocr"]` (default dev stack unaffected);
  `worker` gets `OCR_URL=http://ocr:9003`. Commit `4f02877`.
- **[FIXED]** Dev Docker rebuild (`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`): added repo-root
  `.dockerignore` (excludes `**/node_modules`, `.env*` w/ `!.env.example`, etc.) + `CI=true` on the worker
  install. **Cross-scope:** also fixes `Dockerfile.app`'s identical latent bug. Added `libgl1 libglib2.0-0`
  to the OCR image (opencv `libGL.so.1`). Closed 2 known TASK_QUEUE 🔴. Commit `af0d71d`.
- **[VERIFIED]** Live e2e from the **committed containers** (worker+ocr): real upload→OCR→text extracted
  → positive `PRJ-017` auto-filed (confirmed 0.95, category invoice) + negative no-code (pending 0).
  Evidence `test-artifacts/ocr-e2e-2026-09-09/`. Branch `feat/document-ocr-matching`, HARD HOLD local.

## 2026-09-09 — Self-hosted brand fonts [CLAUDE_CODE]
- **[FEATURE]** Self-host IBM Plex Sans + JetBrains Mono via `next/font/local` (vendored latin-subset OFL
  woff2, weights 400/500/600). No external font request at build/runtime (D-3; AGPL public repo, no Google
  Fonts). Files: `apps/web/src/fonts/*`, `apps/web/src/lib/fonts.ts`, `apps/web/src/app/layout.tsx`,
  `packages/ui/src/theme/globals.css` (shared token var() wiring). Branch `feat/self-hosted-fonts` `0560001`.
  Verified: typecheck/lint/build green + Playwright network (own-origin woff2 only, zero external font host).

