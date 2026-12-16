# STATE — Orqafy-Self-Hosted

**Last updated:** 2026-12-15

<!-- Structured fields read by scripts/sync-context.sh (first match wins) — keep current. -->
- **PHASE:** 7/8 — web v1 feature-complete; Phase 5 ✅ · Phase 6 ✅; v0.4.0 released
- **LAST_DONE:** v0.4.0 released 2026-12-17 (eabf668): ORQ-69 login throttling, ORQ-70 storage health probe (D-42), effect + ORQ-73 audit fixes (0 critical)
- **NEXT:** ORQ-71 versitygw multipart sidecar leak → ORQ-72 slow LIST on NFS → mobile trusted-device token
- **BLOCKERS:** device/tunnel/NAS tests need hardware/live tunnel; Tauri + cloud add-on owner-gated

## ⭐ NEWEST — 2026-12-17
- ✅ v0.4.0 released: merges 0bc727a (effect + ORQ-73) + b99d0d1 (ORQ-70), PRODUCT.md D-42 b4a4cb0, release eabf668 pushed with tag. Merged-main gate: typecheck/lint/test green (web 475, mobile 157, storage 31+7 skip), uncached build green, gitleaks clean. Branches + worktrees removed.
- Audit: 0 critical / 21 high — all remaining high are Expo @expo/cli tar-7 (mobile dev tooling only).

## 2026-12-16 (quick save)
- 🔨 In flight, UNVERIFIED: ORQ-70 worker on `feat/orq-70-storage-health` (`../orq-wt-orq70`); effect ReDoS override on `fix/effect-redos-override` (`../orq-wt-effect`). Handoff: `.sessions/slot-42/next-session`.
- ⏳ Asked owner: release v0.4.0 now or after these merge (rec: after); PRODUCT.md deny-default wording proposal pending.

## 2026-12-15 (save for laptop restart)
- Full handoff: `.sessions/slot-42/next-session`. Tree clean, nothing built, no WIP.
- ORQ-70 scoped: no `health()` exists on StorageAdapter; STORAGE_FALLBACK (R2 §5) unimplemented. Plan in handoff. Possible PRODUCT.md wording conflict (L218 "local-disk fallback" vs R2 deny default).
- ⏳ HARD HOLD: v0.4.0 release still needs the owner's word.

## ⭐ NEWEST — 2026-12-01 (emergency save, loop stopped by owner)
- Full handoff: `.sessions/slot-42/next-session`. Tree clean, nothing mid-flight.
- ✅ ORQ-69 login throttling merged to local main (8d03c98); tests 460 pass / 1 skip; live checks verified.
- ✅ ORQ-68 Versity-on-NFS test done on prodesk-media (31a89fd); follow-ups ORQ-70/71/72 in TASK_QUEUE.
- ⏳ HARD HOLD: 25+ commits unpushed — v0.4.0 release needs the owner's word.
- ⚠ Cross-scope: prodesk-media has an NFS test export (/srv/orqafy-nfs-test, insecure) — undo when no longer needed.

## ⭐ NEWEST — 2026-11-28 (quick save, attended)
- ✅ `e884dd7` pushed to origin/main (owner said "do all").
- 🔨 Dev stack rebuild: images built, 8 `orqafy_dev` containers Created, start BLOCKED by winnat (s3 port 56481 in reserved 56440–56539). Owner runs `net stop winnat; net start winnat` (elevated), then: `bash deploy/compose/start.sh dev up -d` → `prisma migrate deploy` → seed → verify :56483 → `[watch]` EAI_AGAIN check. Unverified.
- 🔨 ORQ-68 NFS test: WOL sent (WSL, Windows, directed 192.168.70.255 via Wi-Fi 192.168.70.96). prodesk-media = 192.168.70.120 / Tailscale 100.96.76.28, user `minda`. WSL is NAT, so no LAN route; go via Windows or Tailscale. Not yet reachable.
- 🔨 ORQ-69 login throttling: owner answered 3 [WHAT]s (2026-11-28): no Turnstile → 1h account lock at 10/h, password login off at 50/day until admin reset; Valkey down → in-memory fallback, same limits, ERROR log; trusted-device cookie bypasses IP lock only. Architect writing `docs/plans/ORQ-69-login-throttling.md` on `feat/login-throttling`. Next: owner OKs the proposed PRODUCT.md line → record D-41 → workers (TDD).

## 2026-11-22
- **v0.3.0 released:** release commit `fadab16` (tag v0.3.0) pushed to origin/main; GitHub CI run 44990553238 "Verify (lint · typecheck · test · build)" = success. Local gates 28/28 green uncached after version sync.
- Contents: ORQ-68 Versity S3 replaces MinIO (D-40), worker job-failure logging fix, rate-limit Valkey offline-queue fix.
- Repo has no deploy pipeline; push = release + CI only.
- Open: ORQ-68 NFS-on-NAS test (owner hardware) · `[watch]` worker `EAI_AGAIN valkey` on next dev-stack start · everything else gated.

## 2026-11-21 (later) — supersedes the block below
- Verified against git: `fix/worker-job-failure-logging` (697d2ef), `fix/rate-limit-valkey-offline-queue` (89a6fa6) and `feat/orq-68-s3-store` (8855bf2) are all merged into local main. ORQ-68 owner [WHAT]s were answered (53a8392). OCR e2e on Versity, W4b residue cleanup and dev OCR secret rotation are ✅ in TASK_QUEUE.
- Leftover worktrees for the merged branches removed (branches kept).
- Open: ORQ-68 NFS-on-NAS test (owner hardware) · `[watch]` worker `EAI_AGAIN valkey` on next restart · everything else gated.
- Git: main 29 ahead of origin, nothing pushed (HARD HOLD). Dev stack DOWN.

## 2026-11-21 (earlier — stale, kept for history)
- ORQ-66 + ORQ-67 already closed 2026-11-09 (D-39); the 11-08 handoff was stale.
- 🔨 In flight (unverified): worker dispatched to fix worker job-failure logging (`fix/worker-job-failure-logging`) and rate-limit Valkey offline-queue fallback (`fix/rate-limit-valkey-offline-queue`), both off `main`, in worktrees `../orq-wt-*`. Check results before trusting.
- ⏳ Needs dev stack (currently DOWN; asked owner whether to start it): OCR e2e on Versity, delete W4b residue rows, rotate dev `OCR_SHARED_SECRET`, re-pull valkey/postgres images (W5).
- 💬 Owner [WHAT]s (ORQ-68): PRODUCT.md MinIO wording; customer object console (rec: no); Versity NOTICE attribution (rec: NOTICE only).
- Git: on `feat/orq-68-s3-store`, nothing pushed (HARD HOLD).

## ⭐ NEWEST — 2026-11-08
- **ORQ-61 applied:** D-36/37/38 back-ported into `docs/PRODUCT.md` (688906a).
- **Nextcloud sync cost measured:** ORQ-9 single client (f9d3725) and ORQ-65 concurrent clients, both in `docs/planning/R8_NEXTCLOUD_SYNC.md`. 4 cores ≈ 3 concurrent clients, 6 for 5+; RAM is not the constraint; no delta sync.
- **New owner items:** ORQ-66 Windows reserved ports 56440–56539 block the dev stack (`net stop winnat; net start winnat`); Document.size Int→BigInt [WHAT] in PENDING_DECISIONS.
- **Git:** local main is ahead of origin by docs commits only. HARD HOLD, not pushed.

## ⭐ NEWEST — 2026-11-01 (Full Auto, continued) — supersedes the 2026-10-31 block's "remaining" list
- **Security releases after v0.2.0:** a fresh `pnpm audit` found a CRITICAL **next ≤15.5.27 unauthenticated
  RCE (Image Optimization)**. **v0.2.1** (`771fc44`) = next 15.5.28 + overrides node-forge 1.4.2 /
  undici 6.29.1 / decode-uri-component 0.5.1 (ORQ-62). **v0.2.2** (`e81a326`) = zod 3→4.6.7 for a HIGH
  memory-exhaustion advisory + @hookform/resolvers 5 (ORQ-63). Both pushed, CI success.
- **Audit now:** 0 critical / 0 high (1 low, 5 moderate).
- **Live-verified on dev** with a temporary verifier user (cleaned up): zod 4 tRPC validation, partial
  retention settings, Privacy + group form resolvers, and AuditLog.ip populated (ORQ-59). Evidence:
  `test-artifacts/zod4-verify-2026-11-01/` (gitignored).
- **New owner items:** ORQ-64 the dev admin password isn't vaulted (agents can't log in). ORQ-61 still open
  (PRODUCT.md paste).
- Dev stack UP + FRESH off `e81a326`, `:56483`.

## ⭐ NEWEST — 2026-10-31 (Full Auto, owner "do it all") — supersedes everything below
- **v0.2.0 RELEASED + PUSHED.** Tag `v0.2.0` on `a0dffb9`; `origin/main == main`; CI Verify SUCCESS.
  SemVer minor, not the earlier-suggested v0.1.2, because the wave adds features. Consolidated CHANGELOG +
  package versions synced to 0.2.0. No image-publish workflow in this repo, so nothing auto-deployed;
  prod/demo untouched.
- **ORQ-59 audit request IP** (merge `bd884be`): tRPC ctx `ip` via `clientIp`, `auditIp()` maps
  `unknown`→null, 6 router + 2 route-handler call sites. Unit/route-tested; a live AuditLog.ip row has NOT
  been eyeballed yet.
- **ORQ-60 worker image bundle** (merge `0b1e651`): scoped install (4/11 projects) + esbuild
  `dist/main.mjs`; runtime externals copied lockfile-exact from the store (supply-chain guards preserved).
  881MB→401MB. Dev worker boots against real PG/Valkey, all 7 queues.
- **Gates on merged main:** turbo typecheck 10/10, lint 10/10, test 8/8. Dev stack UP, app + worker
  FRESH off `a0dffb9`, `:56483` login 200.
- **Found:** the D-36/37/38 PRODUCT.md back-port was never pasted (DECISIONS_LOG wrongly said it was —
  corrected). Paste-ready draft: `docs/planning/PRODUCT_BACKPORT_D36-38.md` → owner action (ORQ-61,
  PENDING_DECISIONS).
- **Remaining backlog = all gated:** device/tunnel tests (hardware), sync-engine cost check (needs
  Nextcloud + Tauri wave), Tauri (owner), cloud-storage add-on (post-v1, owner), Document.size BigInt
  (owner), watch items (uuid@14, Expo CVEs, jose warning).
- **Board:** decision cards ORQ-52/54/55/56/58 commented with their answers; the Done lane is the
  owner's to move.

## ⭐ NEWEST — 2026-10-11 (interactive resume) — supersedes the block below
- **Owner resolved all 4 open `[WHAT]`s** (D-36 ORQ-54 L-3 accept-as-designed · D-37 ORQ-55 password reset incl.
  "also force web re-login" · D-38 ORQ-56 DPA defaults confirmed · ORQ-37 logo = generate orca mark, Concept A).
  Back-ported to DECISIONS_LOG (D-36/37/38) + PENDING_DECISIONS (all 🔴 cleared) + TASK_QUEUE. **0 open `[WHAT]`.**
- **ORQ-55 password change/reset BUILT + merged to `main` (`dbfa0f6`).** Self-service change (rate-limited) + admin
  reset; `passwordChangedAt` invalidates old mobile bearer tokens AND web cookie sessions (immutable `authTime`,
  not rotatable `iat`) → **audit L-2 CLOSED** on both surfaces. 7-worker wave + 2 in-wave security-review fixes
  (brute-force rate-limit, `iat`→`authTime`) + 1 cross-package typecheck fix (Session augmentation visible to
  `@orqafy/api-client`). Full gate green (typecheck 10/10, lint 10/10, test 309 web/157 mobile/+rest); **live e2e
  verified** `test-artifacts/orq55-verify-2026-10-11/` (mobile 200/200/401, web pre-change→401, both UIs).
- **ORQ-37 orca logo wired + merged to `main` (`b003e06`).** Concept A (three orcas moving forward, amber leader)
  → `OrcaMark` in sidebar + login + `app/icon.svg` favicon; Powerbyte footer text-only (D-29). Login live-verified
  `screenshots/orca-login-2026-10-11.png`. Logo asset-source sub-gate closed.
- **main tip `b003e06`** — still ahead of `origin/main` (v0.1.1 `2c86999`) by the 2026-10-10 evening wave + today;
  **NOT pushed (HARD HOLD — owner's word needed; candidate v0.1.2).** Dev stack rebuilt off main (Rule-39 fresh),
  running on `:56483`. Tree clean.
- **NEXT un-gated:** none blocking. Optional: push accumulated work as **v0.1.2** (needs owner word). Low backlog
  items remain in TASK_QUEUE (worker-image bundling, request-IP into writeAudit, uuid@14 native watch).
- Lesson to log (global ledger): a type-only re-export (`export type {AppRouter}`) makes a downstream package's
  tsc compile the upstream server graph, but ambient module augmentations in the upstream's `src/types/*.d.ts` are
  NOT loaded by that program → a single-package typecheck passes while a consumer breaks. Gate = whole-workspace
  `turbo typecheck`, never one package, for any change to a shared/exported type or augmentation.

- **CURRENT:** local `main` @ `c7972d7`+docs — **ahead of `origin/main` (v0.1.1 `2c86999`) by the whole 2026-10-10
  evening wave, NOT pushed (HARD HOLD — interactive session, owner's word needed).** Combined `main`: turbo
  typecheck/lint/test 27/27, web build green, `pnpm audit` 0 CRIT / 2 HIGH (no-fix Expo tooling, D-34). Dev stack
  rebuilt off `c7972d7` (app + worker + ocr, `--profile ocr`), dev-freshness FRESH, 7 migrations applied, running.
- **Done this wave (see SESSION_LOG + TASK_QUEUE Done):** ORQ-53 OCR hardening · ORQ-19 atomic Valkey rate limiter ·
  ORQ-51 vite/vitest major · audit L-1/L-4…L-10 · Phase 5 (F-1 D-34, F-2 DPA, F-3 SEO D-35) · Phase 6 + re-run (2
  blockers + Organization singleton + setup role reuse fixed) · ORQ-57 v1 DPA W1–W10 + export-authz review fixes.
- **Phase status:** web v1 feature-complete vs PRODUCT.md incl. DPA; Phase 5 ✅ (residual framework-tooling items:
  design-fidelity gate needs Playwright to render, visual baseline `tests/visual/` empty — advisory); Phase 6 ✅.
  Mobile: build complete, on-device verification hardware-blocked. Desktop (Tauri): deferred, Q4–Q7 parked (D-30).
- **Open [WHAT] (PENDING_DECISIONS.md):** L-3 doc downloads (ORQ-54) · password change/reset (ORQ-55, unblocks L-2) ·
  DPA defaults (ORQ-56) · logo asset source (ORQ-37 sub-gate).
- **NEXT un-gated:** none blocking. Optional: release the wave as v0.1.2 (push needs owner word); low items in
  TASK_QUEUE (worker image bundling, request IP into writeAudit, uuid@14 native-build watch).

- ✅ **v0.1.1 SHIPPED (2026-10-10).** Owner approved option (b) — keep repo dev-only, scope out M-4b (D-33) — then
  "merge and push v0.1.1". All 10 fix branches merged to `main` (`--no-ff`, verified SHAs preserved; order
  h1..h5,m1..m5). Two merge conflicts/integration issues caught + fixed by the COMBINED gate BEFORE push:
  (1) `docker-compose.app.yml` ocr-service conflict — H-4's no-host-port supersedes M-4a's 127.0.0.1 bind (resolved);
  (2) M-5 media route tests mocked the pre-H-2 `@/auth` while H-2 switched the routes to `resolveRequestUserId` —
  tests re-mocked `@/server/request-auth` (production code unchanged). Combined main FULLY green: typecheck 10/10,
  lint 10/10, test 7/7 workspaces (web 185, mobile 157, +jobs/storage/geofence/shared), web build. Then
  `gen-release-notes` v0.1.0→v0.1.1 + CHANGELOG + annotated tag; version synced to 0.1.1 across all 11 workspaces.
  **Pushed `main` `9ba2472..2c86999` + tag `v0.1.1`** (git-guard `# HARDHOLD-OK`, D-32 pre-auth, repo on auto-push
  allowlist, STAGING ceiling — prod/demo stay MANUAL). **CI run 38006139059 = SUCCESS** (typecheck/test/build green).
  `main` == `origin/main`.
- **Post-push security review (2026-10-10) — 2 LOW defense-in-depth findings, acknowledged + queued, NOT release blockers:**
  (1) login rate-limiter non-atomic check-then-increment (TOCTOU) — KNOWN/accepted v1 limitation, Valkey atomic store is
  the POST-V1 seam; (2) OCR `app.py` has no independent input byte/page cap — internal + secret-gated + bounded upstream
  by the 50 MiB web cap, so not externally exploitable. Both in `docs/TASK_QUEUE.md` Other open.
- Follow-up now un-gated (H-4 on main): OCR service hardening (hmac constant-time compare + input cap). Post-v1 owner-gated: vite/vitest MAJOR upgrade (ORQ-51).

- 🌙 **FULL AUTO MODE** (owner-set 2026-10-10, owner asleep) — run EVERY reboot, NO approval questions; serial
  one-task-at-a-time; `[HOW]`=self, `[WHAT]`=defer to PENDING_DECISIONS.md. Preset `library/full-auto-mode-preset.md`.
- **CURRENT:** `main` @ `9ba2472`..(+docs, tip `31934fa`+this save) — PUBLIC repo `bonitobonita24/Orqafy-Self-Hosted`,
  release **v0.1.0**. Dev stack on http://localhost:56483 (restart=no). **v0.1.1 audit wave: ALL 9 un-gated fixes
  DONE+PM-verified, each on its own branch (NOT merged, NOT pushed), LOCAL/HARD HOLD:**
  H-1 `fix/audit-h1-spi-gate-bypass` `e60d753` · H-2 `fix/audit-h2-deactivated-session` `a567c50` ·
  H-3 `fix/audit-h3-web-login-ratelimit` `b378137` · H-4 `fix/audit-h4-ocr-hardening` `47da244` ·
  H-5 `fix/audit-h5-stale-base-layers` `e026d82` (stacked on h4) · **M-1 `fix/audit-m1-setup-token` `3729b95`**
  (SETUP_TOKEN constant-time gate + `pg_advisory_xact_lock` race-safe single owner, 5 tests) ·
  **M-2 `fix/audit-m2-xff-trust` `b47ee31`** (clientIp = Nth-from-right XFF, `TRUSTED_PROXY_HOPS`, 5 tests) ·
  **M-3 `fix/audit-m3-security-headers` `087dac8`** (CSP/HSTS/nosniff/Referrer-Policy, app-correct CSP, build-verified) ·
  **M-4a `fix/audit-m4-compose-bind` `2e6593c`** (all 10 dev ports → 127.0.0.1, `docker compose config`-verified) ·
  **M-5 `fix/audit-m5-media-content-type` `1f02f74`** (download nosniff+sandbox+octet-stream override, upload allowlist, 16 tests).
  Each PM-verified in isolation against ground truth (commit + re-run gates). Merge order: h1,h2,h3,h4,h5,m1,m2,m3,m4,m5.
- **⛔ RELEASE GATE — 1 open [WHAT] (M-4b):** author a production compose, or keep repo dev-only? Conflicts with the
  D-3/`start.sh` dev-only lock + EC2-Komodo/Hostinger topology. Deferred to `PENDING_DECISIONS.md` 🔴 Open. **This is the
  ONLY thing blocking "all done → merge+push v0.1.1."** Recommendation (b): keep repo dev-only, prod stack owned server-side.
- **NEXT:** owner restarts winnat → finish dev stack + EAI_AGAIN check; ORQ-68 NFS test once prodesk-media is up; ORQ-69 login throttling plan → owner OK on PRODUCT.md line
  to `main` in order → `gen-release-notes` v0.1.1 → push+tag (D-32 pre-auth; repo on auto-push allowlist, STAGING ceiling,
  prod/demo manual). Then Squirlnote pipelineStage reconcile. ⚠ Concurrency: other `orqafy-*` sessions seen on this repo at
  slot-24 start — verify git/branch ground truth before any merge.
- **BLOCKED / backlog (un-gated-but-not-on-main):** OCR hmac constant-time compare — target `!=` only exists on the unmerged
  H-4 branch, apply as a follow-up after the wave merges. **Owner-gated post-v1:** vite/vitest toolchain MAJOR upgrade
  (34 residual app/worker image CRIT/HIGH, ORQ-51, does NOT gate v0.1.1).
- **BLOCKED (hardware/stack):** on-device verification · geofence-over-tunnel · Pangolin throughput · sync-engine resource-cost.
- **POST-V1:** desktop track (D-30) · R2 cloud-storage add-on (D-27) · Valkey-backed rate-limit store.

_Earlier note (superseded):_ **Last updated:** 2026-09-27 (merge to main) · **CURRENT: `main` now carries the full V1 wave — fast-forwarded (clean FF, zero conflicts, full history preserved) from `docs/tauri-wave-plan` (tip `811d60d`) 2026-09-27. This is the owner-actioned "merge the `cf35d88` chain → main"; checked out on `main`, tree clean. `main` has NO upstream — HARD HOLD, nothing pushed. Linear chain contains ORQ-27 (canonical `@orqafy/shared/roles` grants + parity test, `d7e1e95`) · ORQ-32 (scoped photo byte-download route + task-view thumbnails, `ec76903`) · ORQ-28 (mobile outbox hygiene + post-crash idempotent recovery via `photos.existsByClientId`, `d375fdf`,`a66a055`) · ORQ-33 (Files-form friendly CONFLICT + retry, `07d53f5`) · ORQ-34 (ESLint 8→9 flat-config across all 10 workspaces, Rule-13 guard re-proven, `136d146`) · ORQ-35 (offline non-photo mutations stay pending/retryable, `ad8849c`) · Tauri desktop wave plan R7a (`cf35d88`). Tree clean. The full un-gated Full-Auto lineup is DONE + PM-verified this session (static+unit bar; gates re-run, Rule-13 probe re-run). NO un-gated build work remains. 0 open [WHAT]. HARD HOLD — nothing pushed.**
**NEXT (owner-gated — do NOT auto-do):** ~~merge the `cf35d88` chain → main~~ ✅ **DONE 2026-09-27 (clean FF, LOCAL / HARD HOLD — unpushed)** · back-port D-28 into `docs/PRODUCT.md` Roles & Permissions (human-only file) · greenlight the desktop track + resolve R7a's open [WHAT]s · any push of `main` (still owner's explicit word only — `main` has no upstream). **BLOCKED (need hardware/stack/tunnel):** on-device verification (chunk-5 screens + photo capture, RN multipart Content-Length ⇒ 411 risk) · geofence-over-tunnel · Pangolin throughput · sync-engine resource-cost. **POST-V1:** R2 cloud-storage add-on + billing (D-27) · Valkey-backed rate-limit store. _Conditional:_ `Document.size` Int→BigInt only if >2GB files surface. · _Earlier note (superseded):_ **tip `fix/documents-spi-recommit` @ docs commit on `618a3c3` (stacked on `feat/mobile-photo-capture` `47cf2ca`). Photo capture (ORQ-23) + F1–F5 hardening + ORQ-29 live re-test 14/14 + ORQ-31 (`47cf2ca`) + ORQ-26 (`4a4f04c`) all DONE & LIVE-verified (17/17).** · _Earlier note (superseded):_ **Tip `feat/mobile-photo-capture` @ docs commit on top of `5b02b29` (linear chain: ALL web + mobile chunks 1–5 + rate-limit + photo capture). WEB CORE v1 COMPLETE + verified. MOBILE WAVE BUILD COMPLETE incl. site-photo capture (ORQ-23 / D-28) — static+unit bar only, NO device.** Photo capture: server (`upload_photo` perm · `Photo.clientId` unique · `POST /api/photos` bearer-or-cookie · `photos.create`) hardened F1–F5 (merge `c494f98`) + mobile (camera screen · My Tasks "Photo" · durable local copy · best-effort GPS · outbox `photo/create` drain, retryable-vs-permanent) + CSPRNG clientId via expo-crypto, no Math.random fallback (`5b02b29`). Verified: tsc ×6 pkgs 0 · eslint 0 · vitest web 80 / storage 23 / mobile 125 · web build 0 · `expo config` 0 · asset guard clean. Server live-tested PRE-hardening only. **0 open [WHAT].** **NEXT (un-gated):** (1) once owner restarts Docker Desktop (port publish `/forwards/expose … 500`), re-run live photo-upload tests post-hardening → `test-artifacts/photo-upload-2026-09-26/`; else (2) 🔴 SPI re-commit via `documents.create`; then seed/roles grant drift · outbox hygiene · scoped photo download route · Tauri desktop wave. BLOCKED: on-device verification (hardware). Owner-side: back-port D-28 into PRODUCT.md; merge to main is owner's call. **HARD HOLD — nothing pushed.** Older history below and in session notes.

**Phase 4 Part 7 ✅ (branch `feat/phase4-part7`, local, HARD HOLD).** Dev Compose bundle `deploy/compose/dev/` (postgres+pgbouncer, valkey, minio+console+bucket-init, mailhog, pgadmin pre-wired, app, worker) + `start.sh` + `tools/dev-smoke.sh`; Rule-22 ports, named volumes `orqafy_dev_*`, NO `docker-publish.yml` (D-3/D-27). `docker compose config` valid. **Live-verified end-to-end**: migration applied (16 tables), web app booted, Playwright drove first-run→login→dashboard→Client/Project/Task CRUD, all persisted (UI reload + DB). Added worker entrypoint `packages/jobs/src/main.ts`. **Fixed a blocking Part-5 middleware bug** (`/api/trpc` was 307→/login for unauth'd requests, killing first-run) — see SESSION_LOG + lesson `nextjs.middleware.matcher-gates-api-trpc`. Agent-found open item: `/` on fresh install redirects to `/login` not `/setup` (TASK_QUEUE). Part 6 (Expo mobile) is a later wave (web-first, D-25/W-1).

## ⏳ COLD-START CHECKLIST (read first)

1. **Read `docs/SEED_BRIEF.md` in full.** It is the founding authority — the owner's complete brief
   plus 4 confirmed decisions. Do not re-ask what it already settles.
2. **WEB CORE v1 ✅ COMPLETE + verified + documented** — Phase 4 Parts 1–5, 7, 8 + Client/Project/Task
   create-edit forms + `/setup` fix + dashboard/pgbouncer bugfix. 8 `@orqafy/*` packages + `apps/web` + dev
   Compose + LICENSE/README/CI. Live-verified (first-run→login→dashboard→form-CRUD, Playwright+DB). Current
   tip `feat/phase4-part8-docs`. Framework brain LOCAL-ONLY (gitignored + guard-verified). **NEXT = remaining
   web scope** (§Next un-gated work), then Expo mobile + Tauri desktop (later waves).
3. **`docs/PRODUCT.md` APPROVED; mockup APPROVED (2026-09-08)** — design gate cleared. `docs/DESIGN.md`
   (+ §8 offline-first, §9 desktop packaging) + `docs/MOCKUP.jsx`.
4. **Open `[WHAT]`s** in `PENDING_DECISIONS.md`: **0**. **27 decisions locked (D-1…D-27).** FULL AUTO MODE
   engaged 2026-09-08 (no approval questions; defer `[WHAT]`; HARD HOLD stays hard).
5. **Backlog:** `docs/TASK_QUEUE.md` — open items are build/verify tasks (public-repo asset guard +
   the queued verification tasks: geofence-over-tunnel, headless-sync, Pangolin throughput,
   offline-first mobile, sync resource-cost, Expo background-geofence). Interview + R-1…R-5 are ✅.

## Where things stand

- **Phase 0 scaffold + Phase 4 Parts 1–4 complete + verified.** Monorepo with 8 `@orqafy/*` packages
  (shared · api-client · db · ui · storage · jobs · sync · geofence): root config, Prisma schema +
  migration + seed (no tenant_id, R-4 seed override), runtime packages — all typecheck/lint/test green.
  Plus **`apps/web` (Part 5) built + `dev Compose` (Part 7) live runtime-verified** end-to-end.
- **No remote — local only, HARD HOLD** (nothing pushed/deployed). **`main` now carries the full V1 wave**
  (clean FF from `docs/tauri-wave-plan`, tip `811d60d`, 2026-09-27 — whole history preserved); `main` has no
  upstream, so a push remains owner's explicit word only.
- Framework files (`.ai_prompt/`, `AI/`, AdminCN slice) seeded **LOCAL-ONLY**, gitignored +
  asset-guard-enforced — this AGPL-public repo carries NO framework IP / paid slice (independently
  verified after every Part).

## Decisions already locked (do not reopen without the owner)

D-1 AIEF locked stack, Kaneo as reference only · D-2 AGPL-3.0 public · D-3 Docker Compose first,
native installer later · D-4 phased v1 (PM + files + geofence + mobile), v2 (invoicing/PO/inventory/
expenses) · **D-5 single-company install — no tenant model, no `tenant_id`** · **D-6 mobile is
sideload/self-build only — no store listing**. D-1…D-4 rationale: `docs/SEED_BRIEF.md` §2.
D-5 + D-6 rationale and full consequences: `docs/DECISIONS_LOG.md`.

## Hard constraints carried forward

- **Geofencing is native-only** — Expo app required; iOS PWAs have no background location.
- **Public repo ⇒ no framework files, no AdminCN slice, ever.**
- **No Powerbyte credentials, ever** (D-5) — third parties install this; first-run setup creates the
  operator's own admin account. The fleet universal-login credentials do **not** apply here.
- **iOS mobile has no free sideload path** (D-6) — TestFlight or the user's own Apple dev account.
  State it plainly in the README rather than implying Android/iOS parity.
- **HARD HOLD** — local only; no staging/prod/deploy without the owner's explicit word.

## Next un-gated work

1. ~~Mockup~~ ~~Phase 0~~ ~~Parts 1–5,7,8~~ ~~web create/edit forms~~ ~~/setup fix~~ ~~dashboard+pgbouncer bugfix~~ ~~LICENSE/README/CI~~ ✅ **DONE 2026-09-08 (full-auto).**
2. **NEXT → remaining web scope** (finish web-first before mobile). Leave/Milestones/Users forms ✅
   (`feat/web-mgmt-forms` 583efad). **Permission-builder editor UI (D-17) ✅** (`feat/web-permission-builder`
   701d6b4). **Document upload/management ✅** (`feat/web-document-management` 206c66d). **Leaflet map picker ✅**
   (`feat/web-map-picker` 93008dc, runtime-verified). **Live kanban drag-drop ✅** (`feat/web-kanban-dnd`
   c43ed89, runtime-verified). Remaining: **websocket transport** for realtime (D-22) · **self-hosted woff2
   fonts**. Then **Document OCR/matching processors** (`@orqafy/jobs` stubs). Each its own chunk; runtime-verify
   after each.
3. **Part 6 (Expo mobile) + desktop (Tauri)** are later waves (web-first, D-25/W-1) — big enough for their own
   sessions. Stubs still open in web: WS transport, self-hosted woff2 fonts, document OCR/matching processors.
4. **Deferred `[HOW]` follow-ups (TASK_QUEUE):** `Document.size` Int→BigInt if >2GB · ESLint 8→9 flat config.
   Plus the 3 BLOCKED (hardware/stack/tunnel) + POST-V1 cloud-storage.

## Session note — 2026-09-27 (merge verified V1 wave → main)

- Resume session; owner chose to action an owner-gated item — **merge the `cf35d88` chain → main**.
- **Clean fast-forward** of `docs/tauri-wave-plan` (tip `811d60d`) into `main`: zero conflicts, full commit
  history preserved (Phase 0 → scaffold → web core → mobile wave → OCR → all Full-Auto fixes now on `main` for
  the first time — `main` was previously the init commit `98b696d` only). Checked out on `main`, tree clean.
- FF chosen over squash (would flatten 100+ commits) and over `--no-ff` (the line was already linear, no merge
  commit needed). **HARD HOLD holds** — `main` has NO upstream, nothing pushed; any push is still the owner's
  explicit word only.
- Docs-only reconciliation this session (no code touched); committed directly on `main` under the
  docs/governance-only branch-commit exemption.

## Session note — 2026-09-26 (photo capture ORQ-23/D-28)

- Resumed from an empty handoff; owner answered the only open [WHAT] (ORQ-23) → **D-28** option (a): narrow task-scoped `photos.create` + `upload_photo` permission.
- Server: `upload_photo` permission · `Photo.clientId` unique · `POST /api/photos` (bearer-or-cookie auth) · `photos.create` · `documents.create` key restriction.
- Independent adversarial review → F1 photo-overwrite (MED-HIGH) · F2 GPS/photo rows exposed via `tasks.byId`/dashboard (MED) · F3 memory DoS (LOW-MED) · F5 P2002 race → all fixed on `fix/photo-upload-hardening` (`a5317c0`), merged `c494f98`.
- Mobile: camera screen · My Tasks "Photo" action · persistent local copy · best-effort GPS · `photo/create` drain (multipart upload → mutate → delete local file); outbox now distinguishes retryable vs permanent (fixed real bug: every send failure was terminal).
- CSPRNG clientId (`5b02b29`): expo-crypto `randomUUID` injected into pure `createUuidGenerator`; throws with no source; Math.random removed.
- Verification: typecheck ×6 · eslint · vitest web 80 / storage 23 / mobile 125 · web build · expo config · asset guard — all green. Live curl tests passed PRE-hardening only (ad-hoc containers); NOT re-run post-hardening (Docker Desktop port publishing broken on host). No device.
- Open: live re-test post-hardening (403/409/411/413/429, cookie path) · on-device (BLOCKED-hardware; RN multipart Content-Length ⇒ 411 risk) · 🔴 SPI re-commit via `documents.create` · seed.ts vs roles.ts grant drift · outbox hygiene · scoped photo download route · Tauri desktop · owner back-ports D-28 to PRODUCT.md.
- Standing owner instruction: every task runs in an Opus subagent (`model: "opus"`).

## Session note — 2026-09-10 (Expo mobile wave chunk 3 — auth + tRPC transport — `feat/mobile-scaffold`)

Built chunk 3 (auth) end-to-end — the security-critical chunk, so I scouted the exact `apps/web` auth wiring
first, dispatched with the `secure-code-guardian` loadout, and applied the lessons ledger (Node runtime for the
Prisma/secret route; per-request isActive re-check for a non-revocable stateless token). **Chunk 3a (server +
api-client, `3d2d78e`):** `apps/web/src/lib/mobile-token.ts` (jose HS256 **alg-pinned**, identity-only claim,
fail-closed `AUTH_SECRET`), `POST /api/mobile/login` (Node runtime, mirrors Auth.js `authorize()`, uniform 401),
`createTRPCContext(req)` bearer pre-branch (header-only, isActive re-check, synthesized session; **cookie path
byte-for-byte preserved**; permissions always DB-resolved, never from token), `middleware.ts` `/api/mobile` in
`PUBLIC_PREFIXES`, `createOrqafyClient` + superjson + subscription splitLink. **Chunk 3b (mobile, `66ded68`):**
SecureStore token store, `createAuthedClient`/`getAuthedClient`, `login()`/`logout()`, `useAuth()` context
(hydrates via `auth.me`, clears expired token), outbox `SendFn` seam (typed registry; concrete mappings = chunk
5), and a **Rule-13 `no-restricted-imports` eslint guard** (bans `@orqafy/ui` barrel + server pkgs, allows
`/theme` — probe-confirmed). **PM verification (strongest of the wave):** static (web+api-client+mobile
tsc/lint), web **build** exit 0, **7 + 31 unit tests**, and **5 LIVE integration tests** on the running dev
stack — positive login→200+token, bad-pw→401 (route reachable, not 307), valid bearer→`auth.me` 200 + 10
permissions, no/garbage bearer→401 (creds captured from CREDENTIALS.md into vars, never printed). Follow-up
logged: **rate-limit `/api/mobile/login`** before non-localhost. Commits `3d2d78e`, `66ded68` (+ doc commits);
HARD HOLD local. **NEXT = chunk 4 (geofence integration).**

## Session note — 2026-09-09 (Expo mobile wave chunk 2 — offline data layer — `feat/mobile-scaffold`)

Owner said continue → built chunk 2 (offline-first data layer, DESIGN §8) via one TDD Opus worker; PM-verified
against ground truth. **Pure, device-independent domain logic** (29 vitest green) split from a typecheck-only
`expo-sqlite` adapter: `outbox.ts` (append-only ordered queue, idempotent enqueue by client-supplied UUID =
server dedupe key, status/attempts transitions) · `reconcile.ts` (record-level LWW by `updatedAt` + soft-conflict
flag when server wins over a pending local edit + tombstone resurrection-suppression + fullSync server-delete) ·
`sync-engine.ts` (deterministic `drainOutbox` with an **injected `send` seam** — real tRPC client deferred to
chunk 3, keeping this chunk independent of the auth gap) · `sqlite/` stores over SDK-54 async API. **Verified
green independently:** vitest 29/29, tsc exit 0, eslint exit 0, pure files have zero native imports, no forbidden
server imports. **Design note:** DESIGN §8 says LWW "per field" but shared records carry one `updatedAt` — no
per-field timestamps — so implemented record-level LWW (logged as a traceable simplification). One commit
`1abc877` (amended once to fix a zsh backtick-in-`-m` message mangle — lesson logged). HARD HOLD local.
**NEXT = chunk 3 (auth + tRPC transport).**

## Session note — 2026-09-09 (Expo mobile wave STARTED, chunk 1 scaffold — `feat/mobile-scaffold`)

Owner promoted the mobile wave ("start the Expo mobile wave"). PM flow: scout-mapped the settled mobile
spec + integration contract, verified Expo config-plugin/permission wiring + monorepo Metro via context7,
wrote the durable wave plan (`docs/tasks/mobile-wave-plan.md` — 5 chunks, static+unit done-bar since there's
NO device here), then dispatched one Opus worker to hand-author `apps/mobile`. **Chunk 1 ✅ done + PM-verified
against ground truth** (not the worker's self-report): `apps/mobile` Expo SDK 54 (`expo install`-pinned:
expo ~54.0.37 / expo-location ~19.0.8 / expo-task-manager ~14.0.9 / react-native 0.81.5), `app.json` config
plugins wiring background-geofence permissions (iOS Always + UIBackgroundModes; Android ACCESS_BACKGROUND +
FOREGROUND_SERVICE_LOCATION), monorepo `metro.config.js`, strict-base tsconfig, ESLint v8 cjs, expo-router
bottom-tab shell + themed placeholders, RN theme adapter over `@orqafy/ui/theme` token VALUES. **Verified
green independently:** `tsc --noEmit` exit 0, `eslint` exit 0, `expo config` resolves + plugins parse, zero
forbidden server-package imports, asset guard clean. One commit `dc138a4`, HARD HOLD local. **Two [HOW] gaps
recorded for chunk 3** (no server bearer-token path yet — web is Auth.js cookie/JWT; `createOrqafyClient`
lacks superjson + subscription link). **Cross-scope:** `apps/mobile` now depends on `@orqafy/ui` (workspace:*)
for the pure /theme values only — follow-up logged to enforce Rule 13 via eslint `no-restricted-imports`.
**NEXT = chunk 2 (offline data layer).**

## Session note — 2026-09-09 (prod-build unblock — `fix/prod-build-clean`)

Resume session. Reconciled cold-start authority vs ground truth (clean tree, 0 open `[WHAT]`, tip
`feat/document-review-search` `28355dd`). Owner: "resume the web-first build." Top un-gated web item was the
HIGH `<Html>`/404 production-build blocker — worked it under systematic-debugging (reproduce before fixing).
**Surprise/RINGER:** it does NOT reproduce. Two clean `rm -rf .next && pnpm --filter @orqafy/web build` runs
each exit 0, generate all 6 static pages (incl. `/_not-found` as static ○), zero `<Html>` errors. Root cause
of the *original* failure: the pre-`b59b086` ocr.ts `Blob([Uint8Array])` BlobPart issue distorted the
server module graph feeding the `/_error` chunk (compounded by a stale `.next`) — the ocr.ts fix already
cleared it; no code change was needed for the 404. **Lesson worth carrying:** a build failure logged HIGH
was fixed as a side-effect of an unrelated typecheck fix — always re-reproduce a stale blocker before
investing in it (verify-vs-ground-truth). Then closed the *next* build 🔴: silenced the benign BullMQ
`@valkey/valkey-glide` warning with a webpack `IgnorePlugin` in `apps/web/next.config.mjs` (ioredis path
only; glide never taken) — verified gone, build exit 0, `/api/trpc`→jobs→bullmq route still bundles. Logged
one remaining benign warning (`jose`/Edge `CompressionStream`, Auth.js, no runtime effect) as 🟡 do-not-chase.
One commit `64f4806`, asset guard clean, HARD HOLD local. **NEXT = Expo mobile (Part 6) + Tauri desktop
(own sessions).** RBAC-retrofit SessionStart flag re-declined (D-5 single-org).

## Session note — 2026-09-09 (Live kanban drag-drop — `feat/web-kanban-dnd`)

Worked the top remaining web-scope stub: **live kanban drag-drop** on the project board (branch
`feat/web-kanban-dnd` off `feat/web-map-picker`). Replaced the hand-rolled stub in
`packages/ui/src/components/kibo/kanban.tsx` with a real `@dnd-kit/core@^6.3.1` board — `DndContext`,
`useDroppable` columns keyed to the four `TaskStatus` values, `useDraggable` cards, Pointer (6px activation)
+ Keyboard sensors; `onCardMove(cardId, toColumnId)` fires only on a cross-column drop. Kept the existing
themed column/card look (subtle grabbing-cursor + dragged-opacity + hovered-column ring only). Wired
`apps/web/src/app/(app)/projects/[id]/page.tsx`: `trpc.tasks.move` mutation with react-query v5 optimistic
update (onMutate cancels + snapshots + `setData` to move the card, onError rolls back, onSettled invalidates
`projects.byId`). Column ids === `TaskStatus` values, so no mapping. Static gates green (ui/web typecheck,
web lint, web build). **PM runtime-verified via Playwright on the live dev stack** (`admin@orqafy.local`,
Harbourview project): note the well-known dnd-kit+Playwright `dragTo` limitation — the MCP `browser_drag`
(HTML5-style) always resolved collision to the source column; a **stepped `page.mouse` pointer drag** (down →
25 interpolated moves → up) worked, dnd-kit announced "dropped over droppable area blocked", the board moved
the card optimistically (To-do 1→0, Blocked 0→1), `tasks.move` persisted `status=blocked` to Postgres (psql
confirmed), and the move **survived a full page reload**. Reverted the test fixture (task back to `todo`).
One commit `c43ed89`, AGPL guard clean (pre-commit hook), HARD HOLD local. **Two infra footguns found +
logged to TASK_QUEUE (not fixed — out of scope):** dev Docker rebuild fails on pnpm-purge-no-TTY; no
`.dockerignore` sends host node_modules into the build context. Verification used the host hot-reload dev
path (the supported path — `.env.dev` is already host-shaped).

## Session note — 2026-09-09 (Leaflet map picker — `feat/web-map-picker`)

Worked the top remaining web-scope item: **Leaflet map picker for task geofence location** (branch
`feat/web-map-picker` off `feat/web-document-management`). Delivered a new `MapPicker` in `@orqafy/ui`
(click-to-place + draggable marker + `Circle` radius preview, inline-SVG `divIcon` so no CDN marker asset,
env-configurable tile URL `NEXT_PUBLIC_MAP_TILE_URL` default OSM), exposed via the `@orqafy/ui/map-picker`
**subpath** export (NOT the barrel — keeps leaflet from evaluating server-side, which had caused a `/setup`
SSR `window is not defined` crash); `apps/web` wraps it in a `next/dynamic` `ssr:false` client component and
integrates it into `task-form.tsx` (map writes `geofenceLat/Lng` at 6dp via `setValue`, radius input drives the
circle, numeric inputs retained). Added `parseGeofenceStrings` + 8 vitest in `@orqafy/shared`. Static gates green
(typecheck 9/9, lint 9/9, web build, new tests 8/8 · geofence 12/12 · storage 10/10). **PM runtime-verified via
Playwright on the live dev stack** (`admin@orqafy.local`): New-task map rendered, 6/6 OSM tiles loaded, click set
lat 14.600066 / lng 120.984192, radius 150 drove the circle, created task persisted `{"lat":14.600066,"lng":120.984192,"radiusMeters":150}`
to the DB (confirmed via psql); only a benign favicon 404 in console. Deps added: `@orqafy/ui` leaflet@^1.9.4 +
react-leaflet@^5.0.0 + @types/leaflet (dev); `@orqafy/shared` vitest (dev). One commit `93008dc`, AGPL guard clean,
HARD HOLD local. **NEXT = remaining web scope** (live kanban DnD · WS transport D-22 · self-hosted woff2 fonts),
then Document OCR/matching processors. SessionStart RBAC-retrofit flag re-declined — false positive, D-5 single-org.

## Session note — 2026-09-09 (loop slot 12 — document upload/management)

Loop wake, empty handoff. Re-derived the queue (0 open `[WHAT]`, clean tree, un-gated work available) → worked
the top item: **Document upload + management** (branch `feat/web-document-management` off
`feat/web-permission-builder`; scout-mapped the module, then two serial Opus workers: backend/transport, then
frontend). **[HOW] decided: server-proxied `/api/media` upload** (StorageAdapter streams server-side; no
browser-direct presigned PUT — local-disk can't presign + avoids the MinIO signed-host mismatch; LAN-first
D-15). Delivered: `/api/media` POST (manage_files-gated, 50MiB cap, exec/script denylist) + `/api/media/[id]`
GET (auth + isSPI/view_finances gated) download proxy; documents `create`(+best-effort OCR enqueue)/`update`/
`delete`(+best-effort object delete); `buildDocumentKey` traversal-safe helper (+10 vitest); env→storage-config
mapper + BullMQ queue singletons; Files-page upload dialog + per-row download/edit/delete + Restricted badge.
**PM runtime-verified via Playwright on the live dev stack** (infra in Docker + web on host, `.env.dev` sourced):
upload→object in MinIO at the safe key + `bull:ocr` job enqueued + DB row; download returned the real 85 bytes;
metadata edit (project preserved); delete cascaded row+object; console clean (only pre-existing favicon 404).
**Caught + fixed a data-loss defect in verification:** the edit dialog's project/client `<select>`s load async,
so RHF applied the saved id before its `<option>` existed → value fell back to "None" → saving would silently
unset the filing. Fixed with a re-sync `useEffect` once the option lists resolve; lesson logged
(`react-hook-form.async-select.prefill-data-loss`). One commit `206c66d`, asset guard clean, HARD HOLD local.
Cross-scope note: `apps/web` now depends on `@orqafy/storage`+`@orqafy/jobs` and talks to MinIO+Valkey via the
`/api/media` proxy + `getQueues()`. **NEXT = remaining web scope** (Leaflet map picker · kanban DnD · WS · fonts).
RBAC-retrofit SessionStart note re-declined (superseded by D-5).

## Session note — 2026-09-09 (loop slot 11 — permission-builder editor UI, D-17)

Loop wake. Re-derived the queue per ⚠RESCAN: 0 open `[WHAT]`, clean tree, un-gated work available → worked
the top item. Built the **D-17 permission-builder editor UI** (branch `feat/web-permission-builder` off
`feat/web-mgmt-forms`; scout-mapped the RBAC API + form idiom, then dispatched one Opus worker). Backend API
already existed — front end only. Delivered: dependency-free `Checkbox` in `@orqafy/ui`; `/settings/roles`
group builder (create/edit/delete custom groups, edit system-group permissions with name locked); per-user
overrides dialog on the Users table (3-state override over the role+group base); shared permission labels.
**PM runtime-verified via Playwright on the live dev stack** (infra in Docker + web on host): created a custom
group (persisted), confirmed system-group name-lock, set+persisted a per-user override across a full reload,
cleared it, deleted the custom group. typecheck/lint/`@orqafy/web build` green; only console error is a
pre-existing favicon 404. One commit `701d6b4`, pre-commit asset guard clean. HARD HOLD — nothing pushed.
**NEXT = Document upload/management.** RBAC-retrofit SessionStart note re-declined (superseded by D-5).

## Session note — 2026-09-09 (resume + save, slot 11 — no code change)

Reconcile-only session. Loaded cold-start authority, reconciled vs ground truth: clean tree, branch
`feat/web-mgmt-forms` tip `b614da5`, **0 open `[WHAT]`**. Corrected the stale tip references in STATE.md
header + cold-start memory (was `feat/phase4-part8-docs` → now `feat/web-mgmt-forms`) and re-derived NEXT
from the queue = **permission-builder editor UI (D-17)**. Re-flagged and re-declined the SessionStart
3-tier RBAC retrofit — superseded by D-5 (single-company, no tenant model). Owner asked to save + hand off;
no build work performed. HARD HOLD held (nothing pushed).

## Session note — 2026-09-08 (Phase 0 scaffold — branch `chore/phase0-scaffold`)

Executed Phase 0 tasks P0.1→P0.6 (stopped at the exit gate; did NOT run Phase-4 B1-B8). Six atomic
local commits on `chore/phase0-scaffold` (off `docs/research-integration`), HARD HOLD — no push.
P0.1 extended the AGPL asset guard for framework tooling (19/19 fixtures blocked); P0.2 seeded
`.ai_prompt/` + ran `deploy.sh` (all framework IP gitignored+guarded; closed a missed
`scripts/audit-scope.mjs` gap); P0.3 authored `inputs.yml` + `inputs.schema.json` (validates);
P0.4 non-destructive bootstrap scaffold (approved docs untouched — `git diff` empty); P0.5 Rule-22
dev ports (base 56473) + `.env.dev`/`.env.example`; P0.6 exit gate. CREDENTIALS.md is dev-only,
generated secrets, NO Powerbyte creds (D-5). `check-public-assets.sh --tracked` green throughout.

## Session note — 2026-09-08 (loop iteration, slot 11)

Loop wake with an empty handoff. Reconciled vs ground truth (clean, 0 open `[WHAT]`). Worked the
highest-priority un-gated task: **wired the public-repo asset guard enforcement** (pre-commit/pre-push
hooks refuse framework IP / AdminCN slice; verified by a refused force-add). Also corrected the stale
README stage. Two local commits (`chore/asset-guard` 99feae9, `docs/readme-status-refresh` 8a00746);
HARD HOLD, no push. Remaining 🔴s are phase-deferred verification (devices / running stack / near-phase).
The **owner mockup confirm** remains the gate before Phase 0. RBAC retrofit stays **declined** (D-5).

## Session note — 2026-09-08 (earlier, slot 12)

Resumed loop session (slot 12). Reconciled state vs ground truth: 0 open `[WHAT]`, clean tree. Owner
chose "confirm the mockup" → rendered Dashboard PNG delivered via SendUserFile. Owner then requested
save + stop the loop **before** giving an explicit mockup confirm — so the mockup confirm remains the
open gate. Flagged (and declined pending owner word) the SessionStart RBAC-retrofit
suggestion: **superseded by D-5** (single-company install, no tenant model — fleet 3-tier RBAC does not
apply here).

## Session note — 2026-09-08 (Phase 4 Part 4 — branch `feat/phase4-part4`)

Built the shared runtime packages off `feat/phase4-part3`. Five new typed, testable workspace
packages behind clean interfaces; feature internals stubbed with explicit TODOs, signatures + wiring
complete and typecheck-green:

- **`@orqafy/ui`** — MIT shadcn/ui + Kibo UI layer themed to DESIGN.md tokens (slate + blueprint-blue +
  geofence-amber; IBM Plex Sans + JetBrains Mono). Base primitives (button/card/input/label/dialog/
  table/form) + Kibo wrappers (kanban/gantt/dropzone stubs) + tokens/theme module + Tailwind preset +
  globals.css. **No AdminCN / shadcn-studio Pro paid components (D-26).**
- **`@orqafy/storage`** — one `StorageAdapter` interface, config-selected `S3StorageAdapter`
  (MinIO/S3/R2, incl. NFS-mounted MinIO — R-2/D-27) **and** `LocalDiskStorageAdapter` fallback;
  presigned up/down URLs; path-traversal-guarded.
- **`@orqafy/jobs`** — BullMQ (Valkey) queues + typed job defs (OCR, doc-matching, sync-orchestration,
  notification-dispatch, scheduled-reminders, progress-rollup) + real worker bootstrap, stub processors.
- **`@orqafy/sync`** — `FileSyncProvider` port + `NextcloudCmdDriver` (R8 approach a; argv builder real,
  spawn/supervision = Part 7 Tauri sidecar) + `WebDavSyncDriver` fallback seam (D-10a b).
- **`@orqafy/geofence`** — pure on-device logic (D-19/R6): region model, haversine inside/outside eval,
  iOS 20-region prioritisation, app-side dwell state machine. 12 vitest tests pass.

Verify: `pnpm install`; `pnpm typecheck` + `pnpm lint` green across all 8 packages; `prettier --check`
clean; `pnpm test` → geofence 12/12. Layering respected (ui/storage/jobs/geofence → only `@orqafy/shared`;
no `apps/*` imports). Asset guard `--staged` + `--tracked` clean; `git ls-files` shows NO framework IP /
AdminCN slice. One commit (`98a0505`), HARD HOLD — LOCAL only, no push/PR/merge. **Next → Phase 4 Part 5.**

## Session note — 2026-09-09 (self-hosted fonts — branch `feat/self-hosted-fonts`)

Vendored the two brand faces as latin-subset OFL woff2 and wired self-hosting so the app makes NO external
font request at build or runtime (D-3 offline-first; no Google Fonts in the AGPL public repo).

- **Fonts:** `apps/web/src/fonts/{ibm-plex-sans,jetbrains-mono}-latin-{400,500,600}-normal.woff2` (weights
  scoped to what the UI renders — `font-medium`=500, `font-semibold`=600, body=400; no 700). OFL 1.1 license
  text vendored beside them (`LICENSE-*.txt`) + a `README.md`.
- **Loader:** `apps/web/src/lib/fonts.ts` — `next/font/local` `fontSans`/`fontMono`, `display:swap`, system
  fallbacks, exposed as `--font-plex-sans` / `--font-jetbrains-mono`; classes applied to `<html>` in
  `layout.tsx`.
- **Cross-scope:** shared `packages/ui/src/theme/globals.css` (@orqafy/ui, consumed only by apps/web) now
  reads `--font-sans`/`--font-mono` via the var() FALLBACK form (`var(--font-plex-sans, 'IBM Plex Sans',
  …)`) — a bare undefined var() would invalidate the whole declaration, so the literal+system fallback lives
  inside var() for any consumer that hasn't wired next/font.

Verify: `pnpm --filter @orqafy/web typecheck` + `lint` + `build` all green. Production `next start` + isolated
Playwright: all 6 faces served from `/_next/static/media/*.woff2` (200); ZERO requests to fonts.googleapis /
fonts.gstatic / jsdelivr; `--font-sans` resolves fontSans-first with IBM Plex Sans 400/500/600 `loaded`;
`--font-mono` resolves fontMono; login renders in Plex (screenshot `screenshots/login-fonts-check.png`).
One commit (`0560001`), asset guard clean, HARD HOLD — LOCAL only. **Next → Document OCR/matching processors
(`@orqafy/jobs` stubs).**
