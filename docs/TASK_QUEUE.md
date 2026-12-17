# Task Queue — Orqafy-Self-Hosted

Fleet-standard task backlog (`task-capture-discipline.md`). Status: **TODO 🔴 · PARTIAL 🟡 · DONE ✅**.
Captures owner-dumped asks AND agent-found out-of-scope items. Distilled spec only — never raw prose.
Not a decisions log — owner-gated `[WHAT]`s live in `PENDING_DECISIONS.md`.

## 🔴 / 🟡 Open

- ✅ **ORQ-69 · Login throttling (D-41)** — plan docs/plans/ORQ-69-login-throttling.md on feat/login-throttling; tasks 0–10. source: owner 2026-11-28 (fleet standard 2026-11-26) **DONE 2026-11-28 on `feat/login-throttling` (not merged to main — owner call):** suite 460/461 (1 Valkey-only skip), typecheck + lint + auth-route inventory green; live dev check on `node server.mjs`: 5×invalid → 6th 429 `Retry-After: 1800`, spoofed XFF still 429, cross-site 403, mobile wrong pw 401; browser shows "Too many attempts. Try again in 30 minutes." Migration `20261128090000_user_password_login_disabled` applied to dev DB.
  **STATUS:** tasks 0–8 built and merged on the branch (suite, typecheck, lint, inventory gate green); PARTIAL until task 9 checker pass + task 10 PM live check (6 bad logins -> 429 copy, signed-in tab survives, admin unlock).
- ✅ **ORQ-69 follow-up · Mobile device token so carrier IPs skip the IP lock** — DONE 2026-12-18 on `feat/orq-74-mobile-device-token` (ORQ-74; T1 server `4dec854`, T2 mobile `c15cbae`, plan `64844f8`, docs `220d594`; checker 8/8 PASS; PM live dev check PASS (valid header 200 on B-locked IP, forged/oversized 429); not tested on a phone). Mobile login now issues/accepts the signed device token (`X-Orqafy-Device`, same B/B2-only bypass as the web cookie, D-41). `source: agent-found 2026-11-28`
- ✅ **ORQ-75 · Mobile login shows "Could not reach the server" on account/IP lock or password-login-disabled** — D-41 says mobile should say "ask an administrator to reset your password" (disabled) and show the wait time (locked). Done = apps/mobile login maps the server's 429 / login_disabled responses to the D-41 messages + tests; server response shape unchanged unless needed. `source: agent-found 2026-12-18 (ORQ-74 planning; owner: separate task)` **DONE 2026-12-18 `ed2dfe4`:** mobile 183/183, typecheck/lint green, live dev 429 shape confirmed; not tested on a phone.
- ✅ **ORQ-69 follow-up · `effect` ReDoS advisory via `@hookform/resolvers`** — MERGED 0bc727a, released v0.4.0 (effect 3.22.6). — transitive `effect` < 3.22.1 is flagged. Done = a pnpm override `effect >=3.22.1` in the root package.json, `pnpm install` + web suite/typecheck/build green, `pnpm audit` no longer lists it. `source: agent-found 2026-11-28`
- 🟡 **ORQ-68 · Replace MinIO with Versity S3 Gateway (D-40)** — MERGED `8855bf2`, released in v0.3.0 (pushed 2026-11-22). Only NFS-on-NAS test remains (candidate: owner home server prodesk-media). DONE: W1 `6f471ce` SDK `WHEN_REQUIRED`; W2 `41d544e` `s3` service; W3 `79285ae` rclone migration (4/4, 0 diffs); W4a `7ed3d77` dev compose switched, MinIO removed (web 314/314, jobs 25/25, typecheck/lint 10/10); W4b real-app browser doc+photo upload/download/delete verified (sha256); W6 docs (D-40, R2 addendum, lessons). REMAINING: W5 2026-11-10: fresh Versity volume bootstraps the bucket + contract 30/30 ✅, versitygw v1.10.0 pulls by digest with empty DOCKER_CONFIG ✅, mailhog/pgbouncer/pgadmin pull ✅; `valkey/valkey:8-alpine` + `postgres:16-alpine` clean pulls ✅ 2026-11-21 (empty DOCKER_CONFIG; default config hit the credential-helper error on the ocr build) (Docker Desktop daemon DNS `lookup registry-1.docker.io: no such host`, intermittent; host DNS fine) — re-run on a healthy network; OCR end-to-end on Versity unproven (item c below); NFS test on the NAS (plan R2). Owner `[WHAT]`s RESOLVED by owner 2026-11-21: (1) `docs/PRODUCT.md` MinIO wording applied; (2) customer object console: none shipped; (3) NOTICE attribution for Versity: NOTICE file only (created). Non-dev compose still referencing minio: none (only `deploy/compose/dev/docker-compose.infra.yml` is a compose file and it has just a "replaced MinIO" comment; `deploy/compose/ocr`, `start.sh` clean); the customer bundle compose does not exist in this repo yet, so it must be built on Versity. Old `orqafy_dev_minio` volumes kept for rollback; delete once W5 + owner confirm. `source: agent-found 2026-11-09` `gate: none (owner [WHAT]s resolved 2026-11-21; remaining W5 items only)` **NFS hardware test DONE 2026-12-01** on prodesk-media stand-in (Wi-Fi): results in R2 §"Hardware test 2026-12-01" — 1/5/6/7 PASS, 2 PARTIAL (multipart sidecar leak), 3 PASS-warn (list 10k = 176 s), 4 safe + auto-recovery but gateway /health stays 200 during NAS outage. Remaining: UGREEN-on-real-NAS confirm + 24 h soak (owner hardware).
- ✅ **ORQ-70 · App storage health probe** — MERGED b99d0d1, RELEASED v0.4.0 (2026-12-17); PRODUCT.md wording applied (D-42). Live hung-NFS check on a running stack still not done. Built 2026-12-16 `f2dd50b` on `feat/orq-70-storage-health` (worktree `../orq-wt-orq70`, unmerged): storage 31 pass/7 skip, web health/media/photo 121 pass (PM re-run); typecheck/lint green (worker). Remaining: owner OK to merge + PRODUCT.md wording (`docs/planning/ORQ-70-product-wording-proposal.md` on the branch); live-stack hung-NFS check not done. Original: — Versity `/health` stays 200 while the NFS backend hangs (ORQ-68 test 4); `health()` must do a real put/head with a short timeout so the app returns 503 + STORAGE_FALLBACK=deny holds. Done = test that a hung backend → 503 within N s. `source: agent-found 2026-12-01`
- 🟡 **ORQ-73 · New audit advisories (1 critical, 28 high)** — MERGED 0bc727a, released v0.4.0; open only for the Expo tar-8 remainder. FIXED 2026-12-16 `445cd98` on `fix/orq-73-audit-advisories` (stacked on `fix/effect-redos-override` b30ecbc, worktree `../orq-wt-effect`, unmerged): audit 47→37, 0 critical / 21 high (PM re-ran audit). cross-spawn/ws/minimatch fixed; 1 tar fixed in-major. REMAINING ~20 tar (need tar 8) = Expo @expo/cli mobile dev tooling only, not in web/worker images — wait for an Expo release on tar 8. test/typecheck/lint/build --force green (worker). Original: — `pnpm audit` 2026-12-16: cross-spawn >=7.0.0 <7.1.0 (critical, 3), tar <8.0.0 (~21), ws (3), minimatch 11.0.0-11.0.6 (1). Done = overrides/upgrades → 0 critical/0 high or each remaining one justified (dev-only path), suite/typecheck/build green. Fix before v0.4.0 release. `source: agent-found 2026-12-16`
- ✅ **[watch] Worker transient `getaddrinfo EAI_AGAIN valkey` after start** — seen 2026-11-21 right after `worker up` on several queues, then recovered (OCR job processed). Likely Docker Desktop DNS flakiness (same as W5). Done = confirm on a later restart; if it recurs, add backoff or a depends_on check. `source: agent-found 2026-11-21` **CLOSED 2026-11-28:** fresh start after the 11-26 prune, worker log `grep -c EAI_AGAIN` = 0 at start and +2 min; no backoff needed.

### Security audit fixes → release v0.1.1 (D-32, un-gated, ordered)

Source: `test-artifacts/audit-2026-09-27/REPORT.md` (gitignored). One branch per fix, verified locally, merged
to `main`; then push v0.1.1 (owner pre-authorized once gates green + PM-verified). Done-criterion for each item:
the fix is in + a regression test where the fix is app code + gates green (typecheck/lint/test/build).

- ✅ **H-1 · SPI gate bypass via document metadata** — DONE 2026-10-10 (branch `fix/audit-h1-spi-gate-bypass` `e60d753`, 13 regression tests, gates green, PM-verified; LOCAL/HARD HOLD, not merged). Orig spec: `apps/web/src/server/routers/documents.ts` (`update`
  185-199, `reviewTray` 67-77, `delete` 202, `decideReview`). Fix: deny when `doc.isSPI && !view_finances` in
  update/delete/decideReview; only `view_finances` holders may change `isSPI`; `update` returns a
  `select`-limited shape (no `ocrText`); filter `reviewTray` by `isSPI`. Done: `project_manager` test cannot
  read/flip/delete an SPI doc. `source: audit 2026-09-27`
- ✅ **H-2 · Deactivated user keeps web session** — DONE 2026-10-10 (branch `fix/audit-h2-deactivated-session` `a567c50`, shared `isUserActive` re-check on cookie path + media/SSE + 8h session.maxAge, 6 tests, gates green, PM-verified; LOCAL/HARD HOLD). Orig spec: `server/context.ts:43-46`, `server/request-auth.ts:15-17`,
  `server/permissions.ts:72-90`, both `/api/media` routes. Fix: resolve no user/permissions when `!isActive` on
  the cookie path; set a short `session.maxAge`. Done: deactivated user's cookie → 401 on tRPC, media and SSE.
  `source: audit 2026-09-27`
- ✅ **H-3 · Web login has no brute-force limit** — DONE 2026-10-10 (branch `fix/audit-h3-web-login-ratelimit` `b378137`, shared rate-limit store in `authorize()` via extracted `credentials-auth.ts`, 6 tests, gates green, PM-verified; LOCAL/HARD HOLD). Note: lockout-DoS + non-atomic check-then-increment mirror the pre-existing mobile limiter → backlog (Valkey atomic store already POST-V1). Orig spec: `apps/web/src/auth.ts:24-36`. Fix: call
  `checkLoginRateLimit` / `recordLoginFailure` / `recordLoginSuccess` inside `authorize(credentials, request)`
  on the same store as `/api/mobile/login`. Done: N failed web logins → locked, test proves it.
  `source: audit 2026-09-27`
- ✅ **H-5 · Stale base layers in container images** — DONE 2026-10-10 (branch `fix/audit-h5-stale-base-layers`
  `e026d82`, stacked on H-4; gates green — frozen install/tsc/lint/352 tests/web build; PM-verified; LOCAL/HARD
  HOLD, not merged). Base-layer scope complete: **OCR 2→0 fixable CRIT/HIGH (fully clean)** via `apt-get upgrade`
  + pip/setuptools/wheel upgrade + drop bundled `pip` (H-4 non-root untouched); **app+worker 68→34 fixable** via
  `apk upgrade` (libssl3/libcrypto3 →3.5.8-r0) + delete bundled `npm` (clears CRIT `tar@7.5.11`/pacote/sigstore/
  brace-expansion) + bump `packageManager` pin `pnpm@10.33.2→10.34.6` + same-major `pnpm.overrides`
  (brace-expansion/compression/postcss/sharp/shell-quote/source-map-js). `nodemailer@9.0.1`: confirmed NOT a
  resolved dep (optional `@auth/core` peer only, absent from the image) — no change needed. Boot: app/worker/ocr
  all up (worker consuming 6 queues, ocr `/health` 200). Evidence `test-artifacts/audit-h5-2026-10-10/` (gitignored).
  **Residual 34 (app+worker) carved out → the vite/vitest toolchain task below** — NOT stale base layers; does
  NOT gate the v0.1.1 10-item wave. `source: audit 2026-09-27`
- ✅ **M-1 · First-run `/setup` claimable by first visitor + race** — DONE 2026-10-10 (branch `fix/audit-m1-setup-token`
  `3729b95`, 5 regression tests, gates green incl. concurrency test, PM-verified; LOCAL/HARD HOLD, not merged).
  Fix: require a one-time `SETUP_TOKEN` (constant-time `timingSafeEqual`, `PRECONDITION_FAILED` if unset,
  `UNAUTHORIZED` on mismatch, checked before any DB work) + enforce single setup INSIDE the `$transaction` behind
  `pg_advisory_xact_lock` + authoritative recheck → concurrent setup yields exactly one owner (loser `CONFLICT`).
  `source: audit 2026-09-27`
- ✅ **M-2 · Rate limiter trusts client IP** — DONE 2026-10-10 (branch `fix/audit-m2-xff-trust` `b47ee31`,
  5 new clientIp tests (15 in rate-limit suite), gates green, PM-verified; LOCAL/HARD HOLD). Fix: `clientIp()`
  resolves the Nth-from-right XFF entry (new `TRUSTED_PROXY_HOPS`, default 1, lazy read) = the hop added by the
  trusted proxy, not the spoofable leftmost. Test (c) proves rotating fake left entries share one rate-limit
  bucket. `source: audit 2026-09-27`
- ✅ **M-3 · No security headers** — DONE 2026-10-10 (branch `fix/audit-m3-security-headers` `087dac8`,
  4 tests + `next build` passed, gates green, PM-verified; LOCAL/HARD HOLD). Fix: `async headers()` in
  `next.config.mjs` (via `src/lib/security-headers.ts`) → app-correct CSP (`frame-ancestors 'none'`,
  `default-src 'self'`, OSM tile `img-src`, same-origin `connect-src`, Next `'unsafe-inline'` v1 posture +
  nonce POST-V1 seam, `CSP_EXTRA_IMG_SRC` hook) + HSTS + `nosniff` + Referrer-Policy + `X-Frame-Options: DENY`.
  `source: audit 2026-09-27`
- ✅ **M-4a · Dev compose publishes every service on 0.0.0.0** — DONE 2026-10-10 (branch `fix/audit-m4-compose-bind`
  `2e6593c`, verified via `docker compose config` static render — all 10 published ports bind `127.0.0.1`,
  PM-verified; LOCAL/HARD HOLD). Fix: prefixed every published dev port (valkey/minio×2/mailhog×2/pgadmin/postgres/
  pgbouncer/app/ocr) with `127.0.0.1:`; internal container ports untouched. `source: audit 2026-09-27`
- ✅ **M-4b · Ship a production compose** — CLOSED (will-not-do-in-repo) 2026-10-10 per **D-33**: owner chose
  option (b) — keep the repo dev-only; the prod/staging/demo stacks are Komodo-managed server-side (EC2-Komodo +
  Hostinger), not committed into this public AGPL repo. M-4a's 127.0.0.1 binding already removed the exposure.
  `source: audit 2026-09-27 (M-4 split)`
- ✅ **M-5 · `/api/media/[id]` serves client-declared Content-Type** — DONE 2026-10-10 (branch
  `fix/audit-m5-media-content-type` `1f02f74`, 16 regression tests (146 web tests), gates green, PM-verified;
  LOCAL/HARD HOLD). Fix: layer 1 — download route serves `safeDownloadContentType()` (risky types→octet-stream) +
  `nosniff` + `default-src 'none'; sandbox` CSP + `private, no-store`; layer 2 — upload denylist→allowlist
  (`isAllowedUpload`, requires BOTH extension AND MIME, blocks HTML/SVG incl. relabel both directions).
  `source: audit 2026-09-27`

### Other open

- ✅ **Audit LOW backlog — ALL CLOSED (L-2 by ORQ-55, L-3 D-36)** — L-1, L-4…L-10 ✅ DONE 2026-10-10 (see Done).
  - L-2 60-day mobile token not revoked on password change → ✅ **CLOSED 2026-10-11 by ORQ-55** — `passwordChangedAt`
    bump invalidates older mobile bearer tokens AND web cookie sessions (immutable `authTime`). Live-verified:
    mobile old-bearer `auth.me` → 401 after change; web pre-change session → 401. `gate: none`
  - L-3 any signed-in user can download non-SPI docs → ✅ **RESOLVED (accept-as-designed, D-36 / ORQ-54)** — owner
    confirmed non-SPI docs are org-shared in a single-company install; SPI flag stays the confidentiality boundary.
    Doc-only (DECISIONS_LOG + PRODUCT.md Files section). `gate: none`
- ✅ **ORQ-55 · Password change / reset (D-37)** — DONE 2026-10-11, merged to `main` (`dbfa0f6`, branch
  `feat/orq55-password-reset` 9 commits). Self-service change (current-pw required, rate-limited) + admin reset
  (`manage_users`); every password write bumps `passwordChangedAt` → invalidates older mobile bearer tokens
  (`bearer-identity.ts`) AND web cookie sessions (immutable `authTime`, not rotatable `iat`) → **closes audit L-2**.
  No email reset (LAN-first). Full gate green (typecheck 10/10, lint 10/10, test 309 web); live e2e verified
  (`test-artifacts/orq55-verify-2026-10-11/`: mobile 200/200/401, web pre-change→401, both UIs). 2 security-review
  findings fixed in-wave (brute-force rate-limit, `iat`→`authTime` bypass); same-second window accepted (documented).
  `source: owner 2026-10-11`
- ✅ **ORQ-56 · DPA v1 defaults (D-38)** — CONFIRMED as built (breach-notif not built, retention dry-run,
  SPI/payroll retained on erase, admin-only erase + self-export). Doc-only back-port. `source: owner 2026-10-11`
- ✅ **ORQ-37 · Orca product logo (D-29, Concept A)** — DONE 2026-10-11, merged to `main` (`b003e06`, branch
  `feat/orq37-orca-logo` `7b60c9c`). Owner picked the orca motif ("three orcas moving forward", Concept A);
  wired `OrcaMark` into sidebar + login (via `OrqafyWordmark`) + `app/icon.svg` favicon; Powerbyte footer
  text-only (D-29). Typecheck+lint 20/20, build green, login live-verified (`screenshots/orca-login-2026-10-11.png`).
  The logo asset-source sub-gate is now closed. `source: owner 2026-10-11`
- ✅ **[chore] Worker image build resolves the WHOLE workspace** — DONE 2026-10-31 (ORQ-60, merge `0b1e651`): scoped install (`--filter "@orqafy/jobs..." --filter @orqafy/db`, 4 of 11 projects) + esbuild bundle `dist/main.mjs`; runtime externals (bullmq, @prisma/client) copied lockfile-exact from the store via `packages/jobs/scripts/collect-externals.mjs`. Image 881MB→401MB. `source: agent-found 2026-10-10`
- 🟡 **[watch] `uuid@14` (ESM-only) forced onto Expo's `xcode` via root override** — works on Node 24 (`require(esm)`),
  verified; an EAS/native build host on Node <20.19 would fail. Revisit at first real native build. `source: agent-found 2026-10-10 (ORQ-51)`
- ✅ **[chore][LOW] Thread request IP into `writeAudit`** — DONE 2026-10-31 on branch `fix/audit-request-ip` (`4fc6210`, not merged): tRPC ctx `ip` via `clientIp`, `auditIp()` maps `unknown`→null, 6 router + 2 route-handler call sites. turbo typecheck/lint/test green (web 314). `source: agent-found 2026-10-10 (DPA W3)`
- ✅ **[watch] Expo dev-tooling CVEs** — fixes appeared; v0.2.1 overrides node-forge 1.4.2, undici 6.29.1, decode-uri-component 0.5.1 (D-34 note). `pnpm audit` 2026-11-01: 0 critical / 0 high. `source: agent-found 2026-10-10`
- 🔴 **AIEF tooling defects found during the audit/release (cross-scope — fix in the Powerbyte-AIEF seat, NOT here)** — `gate: external (AIEF seat)` `source: agent-found 2026-09-27`
  (a) `scripts/audit-app.sh:284` ESLint detection misses `eslint.base.mjs` (only looks for `eslint.config.*` /
  `.eslintrc*`); (b) `audit-app.sh` reports a Trivy DB download failure as a CVE finding; (c)
  `gen-release-notes` writes a stale "Claude Opus 4.8" co-author trailer.
  (d) Squirlnote displayId-ambiguity guard hook owed — LESSONS_GLOBAL `squirlnote.mcp.add-label-by-displayid-ambiguous-across-shared-prefix` escalated after 3rd recurrence (2026-11-08).

_The two remaining below are BLOCKED — they require real hardware / a running stack / a live tunnel, none of which
exist yet. They are NOT actionable now; they gate a later phase._

- 🔴 **[BLOCKED-hardware] Real-device geofence-over-tunnel test** (iOS + Android) before Phase 3 — needs `gate: external`
  physical devices + a live tunnel. R-1 found **no source** proving a VPN blocks geofence *triggering*;
  the open risk is notification *delivery* within the OS wake budget over an idle WireGuard tunnel.
  Decides whether the reverse-tunnel choice (Pangolin `newt`) is merely preferred or actually required.
  Done: measured trigger→delivery latency on both platforms, recorded in `docs/planning/R1_REMOTE_ACCESS.md`.
  `<source: agent-found 2026-09-06>`
- ✅ **[BLOCKED-post-scaffold] Sync-engine resource-cost check** — DONE 2026-11-08 (ORQ-9) — measured on dev box, figures in docs/planning/R8_NEXTCLOUD_SYNC.md; verdict acceptable, min 8 GB/4 cores. Concurrent-client load still untested.
- 🔴 **[BLOCKED-infra] Pangolin throughput test — BLOCKING before any customer install** — needs a live `gate: owner (HARD HOLD — needs live tunnel deploy)`
  tunnel deploy (HARD HOLD). Newt/Gerbil has maintainer-acknowledged sequential-packet processing:
  historically ~1–6 MB/s single-stream, reaching ~180 Mbit/s only with **Newt ≥1.16.0 +
  `USE_NATIVE_MAIN_INTERFACE=true` + host networking**. Those settings are mandatory in our bundle.
  Done: measured real throughput for a large photo upload over the tunnel, recorded in
  `docs/planning/R1a_PANGOLIN_SIZING.md`. `<source: agent-found 2026-09-06>`

### Post-v1 (deferred, not blocked)

- 🔴 **[POST-V1] Cloud-storage add-on + billing control plane** (D-27) — the paid monetization track: point `gate: owner`
  the storage abstraction at **Cloudflare R2** per-subscriber bucket; build the hosted billing/subscription
  control plane (tiers Starter…Max, metering, payment gateway) OUTSIDE the OSS app. Ships after v1. Pricing +
  provider analysis: `docs/planning/R9_CLOUD_STORAGE_PRICING.md`. `<source: owner 2026-09-08>`

### Agent-found (Phase 4 build)

- ✅ **[follow-up] Concurrent-client sync load + whole-file re-upload cost** — DONE 2026-11-08 (ORQ-65) — 4 cores ≈ 3 concurrent clients, 6 cores for 5+; no delta sync confirmed. See R8.

- 🟡 **[BENIGN] `jose`/Auth.js Edge-runtime `CompressionStream` build warning** — `next build` emits a single `gate: external`
  "A Node.js API is used (CompressionStream) which is not supported in the Edge Runtime" warning from
  `jose` (pulled in by `@auth/core`, which runs in the Edge middleware). Benign: `CompressionStream` is only
  used for JWE `zip`-compressed tokens, which Auth.js does NOT use for its default JWT sessions. Pre-existing,
  third-party, no runtime effect. Left as-is (any suppression would be a hack into a dependency's Edge path).
  Do NOT re-investigate. `<source: agent-found 2026-09-09>`
  drawings are usually well under, so Int is fine for v1 — revisit if large-file uploads surface.
  `<source: agent-found 2026-09-08>`
- 🔴 **[mobile][BLOCKED-hardware] On-device chunk-5 verification** — the chunk-5 screens + geofence arming are `gate: external`
  static+unit verified only (no device here). Exercise login→My Tasks→mark-done→Leave→Notifications + live
  geofence arm/dwell on a real device when hardware exists (ties to the existing BLOCKED-hardware geofence task).
  ALSO (ORQ-23, 2026-09-26): My Tasks "Photo" → camera permission/denied → capture offline → drain uploads
  (`POST /api/photos` + `photos.create`) → local file deleted; confirm RN multipart sends a Content-Length
  (server returns 411 otherwise — source-level evidence says yes on both platforms, unverified).
  `<source: agent-found 2026-09-10>`
<!-- ORQ-28 (pending-photo badge + the 5 outbox-hygiene follow-ups) DONE this session — see ✅ Done recently (`d375fdf`/`a66a055`). -->

### Remaining web scope (finish before mobile — web-first, D-25/W-1)

- ✅ **Entity forms — DONE** — Leave (apply/approve) · Milestones · Users (create/edit + role assign)
  (`feat/web-mgmt-forms` 583efad) · **Permission-builder editor UI (D-17)** (`feat/web-permission-builder`
  701d6b4) · **Document upload + metadata form** (`feat/web-document-management` 206c66d). All runtime-verified.
- ✅ **Stubbed web features — DONE** — ~~live kanban drag-drop~~ ✅ (`feat/web-kanban-dnd` c43ed89) ·
  ~~realtime transport (D-22)~~ ✅ **SSE** (`feat/web-realtime-sse` e3484e1) · ~~self-hosted woff2 fonts~~ ✅
  (`feat/self-hosted-fonts` 0560001) · ~~OCR/matching processors~~ ✅ (`feat/document-ocr-matching` af0d71d).
  `<source: agent-found 2026-09-08>`
- 🟡 **[BLOCKED-hardware remainder] Expo mobile (Part 6)** — BUILD COMPLETE incl. photo capture (ORQ-23/D-28); `gate: external`
  only hardware-blocked on-device tests remain (see the BLOCKED on-device item). Originally noted as (wave
  plan: `docs/tasks/mobile-wave-plan.md`; tip branch `feat/mobile-chunk5-screens`). ✅ **Chunks 1–5 DONE +
  verified** (static+unit bar; NO device). ✅ **Chunk 1 scaffold DONE + verified** (`dc138a4`): `apps/mobile` Expo SDK 54
  (expo ~54.0.37 / expo-location ~19.0.8 / expo-task-manager ~14.0.9), config-plugin bg-geofence permissions,
  monorepo Metro, expo-router tab shell, RN theme from `@orqafy/ui/theme` values; tsc+eslint+`expo config`
  green, Rule 13 clean. ✅ **Chunk 2 offline data layer DONE + verified** (`1abc877`): pure outbox (idempotent
  by client UUID) + reconcile (record-level LWW + soft-conflict + tombstones) + drainOutbox (injected send
  seam), 29 vitest green, split from a typecheck-only expo-sqlite adapter (cache_records/outbox/tombstones/
  sync_meta). ✅ **Chunk 3a auth server-side DONE + verified LIVE** (`3d2d78e`): mobile bearer-token path in
  `apps/web` (jose HS256 alg-pinned, identity-only claim, per-request isActive re-check, header-only, uniform
  401, `/api/mobile/login` Node route, `PUBLIC_PREFIXES` fix) + `createOrqafyClient` superjson+subscription
  link; cookie path preserved; 7 unit + web build + **5 live tests** (login 200+token, bad-pw 401, bearer→
  auth.me 200+10 perms, no/garbage bearer 401). ✅ **Chunk 3b mobile-side DONE + verified** (`66ded68`):
  SecureStore token store + `createAuthedClient` (Bearer header) + `login()`/`logout()` + `useAuth()` context
  + outbox `SendFn` seam (typed registry, mappings deferred to chunk 5) + Rule-13 `no-restricted-imports`
  eslint guard (probe-confirmed); tsc+lint+31 vitest green. **Chunk 3 (auth) WHOLE.** ✅ **Chunk 4 geofence
  integration DONE + verified** (`feat/mobile-geofence`): `apps/mobile/src/geofence/` — pure adapter
  (region/event-type mapping, iOS-20-cap arm selection) + module-scope `defineTask` (registration proven by
  unit test) + dwell via scheduled `TIME_INTERVAL` notification (arm-on-Enter/cancel-on-Exit, no double-fire) +
  `armGeofences`/`stopGeofences` permission+arming service; 43 vitest green (+12), tsc/lint/`expo config`/Rule-13/
  asset-guard clean. NOT device-tested (hardware-blocked). ✅ **Security-review teardown fix** (`b30dc86`):
  sign-out left geofences armed (previous user's sites kept alerting; a pending dwell could still fire) →
  `teardownGeofencing()` wired into `signOut` + the token-invalid hydrate branch; 46 vitest. ✅ **Branches
  consolidated** (`2e10551`, 2026-09-10): `fix/mobile-login-rate-limit` merged into the `feat/mobile-geofence`
  tip; merged tree re-verified (web tsc + 13/13 vitest + eslint green). ✅ **Chunk-4 finding #4 ADJUDICATED**
  (`fix config.ts`, 2026-09-10): the un-surfaced 4th finding = cleartext-transport of creds+bearer token when
  API_URL is non-localhost http (D-15 LAN-first). ACCEPTED for v1 (beyond-LAN path is TLS-terminated by the
  BLOCKED Pangolin tunnel) with 3 hardenings folded into chunk 5. ✅ **Chunk 5 core screens DONE + verified**
  (`feat/mobile-chunk5-screens`, 7b606ea + 597ade9): login+gate · outbox runtime+mappings · My Tasks · Notifications
  · Apply-Leave + Leave tab · geofence arming-caller (has-location ∩ active-window authz filter) · 3 security
  hardenings. mobile tsc 0 · eslint 0 · vitest 64/64 · expo config resolves · Rule-13 clean. NOT device-tested.
  **Photo capture carved out → separate task (ORQ-23): no server photos.create + manage_files RBAC question.**
  `<source: plan 2026-09-08>`
- 🔴 **[DEFERRED-owner-gated] Tauri desktop** — later wave (own sessions): Tauri client + Rust sync sidecar `gate: owner`
  (D-11/D-14). ✅ Wave PLAN written: `docs/planning/R7a_TAURI_WAVE_PLAN.md` (chunks 1–7 + 7 open [WHAT]s).
  BUILD is owner-gated (D-3 later track). **D-30 (2026-09-27):** stays deferred post-v1; Q2 = reuse `apps/web`
  in the WebView, Q3 = Auth.js cookie same-origin; Q4–Q7 parked in R7a §7. `<source: plan 2026-09-08>`

- 🟡 **[watch] apps/mobile react 19.1.0 vs react-dom 19.2.8 peer warning** — `pnpm install` warns; predates the
  2026-10-31 changes. Align on the next Expo SDK bump. `gate: external (Expo SDK)` `source: agent-found 2026-11-01`
- ✅ **Dev admin login — reset + vaulted (ORQ-64)** — 2026-11-01: `admin@orqafy.local` new random pw, in pb-cred vault `orqafy-self-hosted-dev` (DEV_ADMIN_EMAIL/DEV_ADMIN_PASSWORD; AIEF mapped the folder, Server-Setups `fff0c07`) + gitignored `.env.dev` for seed.ts. Agents: `pb-cred exec --only orqafy-self-hosted-dev -- <cmd>`. `source: agent-found 2026-11-01`

## ✅ Done recently
- ✅ **ORQ-72 · Slow LIST on NFS** — DONE 2026-12-17 on `fix/orq-72-no-bucket-list`: no app code lists the bucket; ESLint `no-restricted-syntax` guard on `.listObjects()` in the shared base (storage package exempt); probe file in apps/web fired the ORQ-72 error, storage lints clean; cost (~57 obj/s, 10k = 176 s) recorded in R2/R8 docs.
- ✅ **ORQ-71 · versitygw multipart sidecar leak** — DONE 2026-12-17 on `fix/orq-71-versitygw-bump`: dev image bumped v1.10.0 -> v1.12.0 (upstream versity/versitygw#2561, fixed by #2585 in v1.11.0). Throwaway-container repro (5x 6x5 MB multipart + 1 aborted): v1.10.0 leaves 75 sidecar files in `meta/.sgwtmp`, v1.12.0 leaves 0 (objects dir 0 on both); 5/5 sha256 match; storage suite 38/38 (contract not skipped).
- ✅ **v0.3.0 release** (2026-11-22, `fadab16`, tag v0.3.0) — pushed to origin/main; CI run 44990553238 green; local gates 28/28.
- ✅ **Worker job-failure logging** — `0f79cb5`, merged to main `697d2ef`; live: worker-level error lines now appear in `docker logs orqafy_dev_worker` (2026-11-21)
- ✅ **Rate-limit Valkey fallback** — `f981ab8`, merged `89a6fa6`; live: login attempts wrote `rl:mlogin:*` keys to Valkey, 0 fallback warnings (2026-11-21)
- ✅ **OCR end-to-end on Versity** — real upload → ocrStatus done in <20s, ocrText "ORQAFY 0CR TEST 2026"; test doc deleted (2026-11-21)
- ✅ **ORQ-68 W4b residue removed** — task + photo rows + S3 object deleted, verified 0 rows / 404; 2 photo.download AuditLog rows kept (audit trail) (2026-11-21)
- ✅ **Dev `OCR_SHARED_SECRET` rotated** — new random value in gitignored .env.dev; OCR sidecar accepts worker calls (2026-11-21)
- ✅ **ORQ-66 Windows reserved TCP 56440–56539** — range cleared by owner winnat/reboot; dev stack re-verified 2026-11-09
- ✅ **`Document.size` Int→BigInt (ORQ-67)** — decided: keep Int for v1 (D-39, owner 2026-11-09); revisit on first >2 GB upload
- ✅ **ORQ-62 CRITICAL next RCE** — next 15.5.28 + tooling overrides, released v0.2.1 (`771fc44`, CI green, 2026-10-31)
- ✅ **ORQ-63 zod 3→4.6.7** — HIGH memory-exhaustion advisory; resolvers 5; live-verified on dev; released v0.2.2 (`e81a326`, 2026-11-01)
- ✅ **pnpm audit 2026-11-08** — overrides kept: postcss-selector-parser ^6.1.5, minimatch ^11.0.1, glob ^14.0.2; accepted: deepmerge 4.3.1 low via expo>@expo/config (dev/tooling-only, no patch) (`0869b3c`, 2026-11-08)

- ✅ **setup.ts duplicate-PermissionGroup risk** — `createFirstAdmin` now `tx.permissionGroup.upsert()`s by
  `systemKey` (mirrors `seed.ts` `seedSystemRoles()`) instead of blind `create`, so a pre-seeded DB no longer
  rolls back the whole first-run transaction on a unique-constraint violation; 2 new regression tests (fresh
  + pre-seeded paths), turbo typecheck/lint/test 27/27 green. (`0db98c9`, 2026-10-10, branch
  `fix/setup-reuse-system-roles`, LOCAL/HARD HOLD, not merged)
- ✅ **[bug][HIGH] Two Organization rows break the single-org invariant (D-5)** — fixed on
  `fix/single-organization` (deterministic `findFirst` ordering + setup/seed reuse + dedupe migration), merged
  to local `main`. (`2f607d0`, merge `b389b9d`, 2026-10-10)

All 2026-10-10 items below: merged to LOCAL `main` (HARD HOLD — not pushed); combined `main` turbo 27/27 green,
web build green; dev stack rebuilt off `main` and Phase-6 re-run live-verified (see SESSION_LOG 2026-10-10).
- ✅ **ORQ-53 OCR hardening** — `hmac.compare_digest`; own `MAX_OCR_BYTES` (bounded read → 413) + `MAX_OCR_PAGES`
  (pdfinfo probe → 413); pytest 9/9; live wrong-secret → 401. (`25ec369`, 2026-10-10)
- ✅ **ORQ-19 Valkey atomic rate-limit store (closes login-limiter TOCTOU)** — atomic `hit()` (Lua INCR+PEXPIRE) for
  per-IP AND per-email, fail-open-to-memory, `VALKEY_URL ?? REDIS_URL`; 50-parallel test → exactly limit; live 429 on
  6th attempt with `rl:*` keys in Valkey. (`9dc8ffb`/`0ef1c40`/`2004015`, compose `d324eff`, 2026-10-10)
- ✅ **ORQ-51 vite/vitest major upgrade (absorbs L-7, L-9)** — vitest 5.0.3, vite 8.3.4; overrides deepmerge-ts/
  image-size/uuid; tests 407 identical; Trivy dev images 34 → 0 fixable CRIT/HIGH. (`1166766`, 2026-10-10)
- ✅ **Audit L-1** media upload cap enforced while streaming (`04d099b`) · **L-4** CI actions SHA-pinned +
  `permissions: contents: read` · **L-5** pnpm `minimumReleaseAge`/`trustPolicy`/`blockExoticSubdeps` · **L-6**
  decode-uri-component 0.5.0 · **L-8** postcss 8.5.29 (`ca7f283`) · **L-10** worker runtime = prod deps only,
  2.18GB → 551MB, Trivy HIGH 3 → 0 (`2df91c6`) + trust-policy fix (`87e83ab`). (2026-10-10)
- ✅ **Phase 5 F-3 SEO Foundation (Rule 35)** — noindex everywhere, robots `Disallow: /`, empty sitemap, `/login`
  `/setup` metadata; D-35 (Lighthouse gate N/A). (`4035f8f`, 2026-10-10)
- ✅ **Phase 6 blockers** — worker image build (trust-policy) + dev-only CSP `unsafe-eval` for Fast Refresh (prod CSP
  byte-identical). (`87e83ab`, `41ca850`, 2026-10-10)
- ✅ **Phase 5 F-2 v1 DPA mechanisms (ORQ-57)** — W1 contracts · W2 `User.anonymizedAt` · W3 `writeAudit` + org
  DPO/retention router · W4 export-my-data (self; on-behalf needs `manage_users`, SPI needs `view_finances`, photos
  need oversight) · W5 erasure (pseudonymize-in-place, last-admin + self guards) · W6 daily retention sweep (dry-run
  default; `AuditLog.userId` nullable for system actor, FK RESTRICT kept) · W7 Settings→Privacy page · W8 admin
  export/erase (typed-email confirm) · W9 "Download my data" · W10 access audit log on document/photo downloads +
  SPI views. Security-review export-authz findings fixed (`ea0db24`); single permission resolver (`ef6e33f`).
  Live-verified in Phase 6 re-run except Settings→Privacy persistence (Organization-row bug above). (2026-10-10)
- ✅ **Board reconcile: pipelineStage** — 22 code cards → `pushed`, 7 planning cards → null; no card shows `staging`.
  (2026-10-10)

- ✅ **H-4 · OCR sidecar hardened (audit, v0.1.1)** — `fix/audit-h4-ocr-hardening` `47da244` (LOCAL, not merged/pushed).
  pillow 11.1→12.3.0, python-multipart 0.0.20→0.0.31, fastapi 0.115.6→0.140.13 + `starlette>=1.3.1` (resolved 1.7.0);
  non-root `appuser`; dropped host port 9003; `X-OCR-Secret` shared-secret auth on `/ocr` (fail-closed: 503 unset,
  401 wrong); `Image.MAX_IMAGE_PIXELS=64M`; secret wired through `packages/jobs` ocr client + runtime-deps.
  PM-verified: jobs vitest 17/17 (incl. 2 new header tests), tsc+lint 0, Trivy fs 0 on the 3 named deps,
  unauth `/ocr`→401 / correct→200, OCR e2e "INVOICE 12345" extracted, host `:9003` refused. (2026-10-10)
- ✅ **[branding] Orqafy product wordmark + favicon + Powerbyte footer (ORQ-37 / D-29)** — `<OrqafyWordmark>`
  in sidebar + login, `icon.svg` favicon, sidebar footer (version tag + Powerbyte credit). Merged to `main`
  (`eceed30`) + app version 0.1.0 (`c042948`); dev stack rebuilt; pushed in release v0.1.0. (2026-09-27)
- ✅ **Dev compose `restart: "no"` (ORQ-36, broadcast 2026-09-23)** — merged to `main` (`a79a7de`); all 10 dev
  containers verified `RestartPolicy=no`; pushed in release v0.1.0. (2026-09-27)
- ✅ **[mobile] Offline non-photo mutations stay pending for retry (ORQ-35)** — root cause: `send.ts` dispatched
  generic handlers with NO error classification (only photo/create classified), so an offline throw reached
  `sync-engine.ts` as an untyped error → marked `failed` on the first drain (only `RetryableSendError` stays
  pending). Fix (DRY): wrap the handler dispatch in `classifyTrpcError` — transport/offline + 401/408/429/5xx →
  RetryableSendError (stays pending, bounded by maxAttempts=25); genuine 4xx → PermanentSendError; photo.ts
  untouched (already classified). +9 tests (create+update+status matrix). Gates: mobile tsc/eslint + vitest 157
  + `expo config`. Note: current registry maps task/update, notification/update, leave/create, photo/create;
  future delete/create ops inherit the shared wrapper. (`ad8849c`, branch `fix/offline-mutations-retryable`, 2026-09-26)
- ✅ **ESLint 8→9 flat-config migration (ORQ-34)** — all 10 workspaces off EOL ESLint 8.57.1/legacy `.eslintrc`
  to ESLint 9.39.5 flat config (`eslint.base.mjs` shared base + per-workspace `eslint.config.mjs`;
  typescript-eslint v8; web needed no eslint-config-next/FlatCompat — it lints plain `src` globs). Every
  rule/override/ignore/env reproduced (no relaxation): recommendedTypeChecked, the 3 base rules + web's 6
  relaxations, reportUnusedDisableDirectives off, dot-dir ignores restated. Real v8-surfaced violations fixed
  properly (no disables). Rule-13 mobile no-restricted-imports guard re-proven (PM re-ran the probe: banned
  `@orqafy/ui`/`@orqafy/db` imports error with the exact message, then reverted clean). Gates: `pnpm -r lint` 0
  across 10 workspaces, web/mobile/db tsc clean, vitest web 130 / mobile 145 / shared 13, `expo config` OK.
  (`136d146`, branch `chore/eslint9-flat-config`, 2026-09-26)
- ✅ **[web] Friendly `documents.create` CONFLICT handling + retry in the Files form (ORQ-33)** — pure testable
  mapper `conflict-error.ts` (`isConflictError`/`conflictMessage`); on tRPC CONFLICT the form shows "This file
  was already uploaded. Please choose the file again to retry." (app's inline `text-destructive` convention),
  drops the staged file + `create.reset()` so a fresh upload mints a new storageKey; other errors unchanged;
  server/upload pipeline untouched. Gates green: web tsc/eslint + vitest 130 (conflict-error 6). Live browser
  repro deferred (no web server). (`07d53f5`, branch `fix/files-conflict-ux`, 2026-09-26)
- ✅ **[mobile] Outbox hygiene + pending-photo badge (ORQ-28)** — Pass A (`d375fdf`, branch
  `fix/mobile-outbox-hygiene`): prune synced rows post-drain (failed kept as dead-letter); close single-flight
  gap (re-drain when a capture lands during an in-flight drain, bounded ×3); revive/retryAllFailed; discard +
  free lingering local photo file; age-guarded orphan-photo-file sweep; pure countPending/failedEntries/
  partitionDrained/reviveEntry/orphanPhotoFiles selectors; My Tasks pending-photo badge + failed-upload
  retry/dismiss banner via reactive useOutboxStatus. Pass B (`a66a055`, branch `fix/photo-idempotent-recovery`,
  item 4): capturer-scoped `photos.existsByClientId` (bytes-free, no oracle) — a missing-local-file drain now
  confirms server-side commit by clientId and marks done, permanent only when never committed / retryable when
  the check itself fails. Gates green: web tsc/eslint + vitest 124; mobile tsc/eslint + vitest 145 + `expo
  config`. Static+unit bar (no device — post-crash sequence + badge render deferred to device). 2026-09-26.
- ✅ **[server][security] Scoped photo byte-download route + web thumbnails (ORQ-32)** — `GET /api/photos/[id]`
  serves bytes only to viewers allowed by the shared photo-policy (`canReadStoredPhoto` → `canViewTaskPhotos`
  assignee-OR-oversight for task photos; oversight-only for milestone photos). Missing + denied + bytes-gone are a
  byte-identical 404 (no existence oracle on GPS rows); 401 only when unauthenticated; `nosniff` + inline
  `Content-Disposition` + `private, no-store`; storageKey read only from the DB row. Logic in a testable
  injected-deps handler (`photo-download.ts`) + 13-case allow/deny vitest matrix; web `TaskPhotoStrip` renders
  scoped thumbnails in the task dialog (no storageKey exposed). Gates green: tsc/eslint clean, vitest web 121.
  Live curl DEFERRED (no web server running; env step). Note: unscoped `tasks.byId`/`listByProject` METADATA
  reads are intended for this single-org install (D-5: authenticated = org member); only GPS photo BYTES need
  per-assignee scoping, now done. (`ec76903`, branch `fix/photo-download-scope`, 2026-09-26)
- ✅ **[rbac] Single canonical role-grant source — seed↔first-run drift closed (ORQ-27)** — grants moved to
  `@orqafy/shared/roles`; the db seed (`packages/db/prisma/seed.ts`) and web first-run (`setup.ts` via
  `apps/web/src/server/roles.ts` re-export) now consume ONE source. roles.ts's richer values canonical
  (project_manager gains view_all_projects+export_data; accountant gains manage_files). Added
  `packages/shared/src/roles.test.ts` parity/regression tripwire. tsc shared/db/web + eslint + vitest
  (shared 13, web 101) green; photo-policy F2 drift comment updated. Static+unit verified; live seed/first-run
  re-seed is an env step. (`d7e1e95`, branch `fix/rbac-grants-single-source`, 2026-09-26)

- ✅ **Middleware 10 MB body cap on upload routes (ORQ-31)** — the middleware `matcher` now skips `/api/photos` and
  `/api/media` (+ `/api/media/[id]`); their handlers authenticate themselves. Matcher regression test with Next's own
  matcher compiler. Live: 12 MiB photo → 200 + `photos.create` 200, 17 MiB → 413, chunked → 411, 20 MiB document →
  200 + `documents.create` 200; unauthenticated upload/download → 401 (no redirect). (`47cf2ca`, 2026-09-26)
- ✅ **One Document per storageKey — SPI re-commit bypass closed (ORQ-26)** — `Document.storageKey @unique`
  (additive migration; dev DB had no duplicates) + `documents.create` rejects a used key (CONFLICT, generic message),
  maps a racing P2002 to CONFLICT, and requires the object to exist in storage. Live: re-committing an SPI key as
  non-SPI → 409 for owner and project_manager; project_manager still gets 403 on the SPI download. (`4a4f04c`, 2026-09-26)
  Evidence for both: `test-artifacts/photo-upload-2026-09-26/orq31-orq26.md`.

- ✅ **Re-run live photo-upload tests POST-hardening (ORQ-29)** — all 14 checks pass live: bearer and cookie
  paths, 409/403 clientId immutability, 411/413/415/400, 429 + Retry-After, F2 read scoping, and a web
  Files/dashboard regression. Found the 10 MB middleware truncation bug (see Open). Evidence:
  `test-artifacts/photo-upload-2026-09-26/post-hardening.md` (2026-09-26)

- ✅ **[security][mobile] Outbox clientId no longer falls back to Math.random** (2026-09-26, `5b02b29`) —
  `expo-crypto` ~15.0.9 `randomUUID` injected into a pure `createUuidGenerator` (`uuid.ts`, lowercases +
  validates v4, THROWS with no CSPRNG source) bound in `uuid-native.ts`; `Math.random` path removed; comment
  now states the id is a capability key (F1/D-28). Stale `runtime.ts` "fail permanently" comment corrected.
  mobile tsc 0 · eslint 0 · vitest 125/125 · `expo config` 0 · asset guard clean.

- ✅ **Site-photo capture upload path** (ORQ-23 / D-28) (2026-09-26, `feat/mobile-photo-capture`). Server half
  `f845130`…`1daeb4f`; mobile half `5c6763a` (outbox `photo/create` drain: multipart `/api/photos` → `photos.create`
  with the outbox clientId, revived Date, delete-after-commit; 409+storageKey reuse; typed Permanent/Retryable send
  errors — retryable now stays pending up to 25 attempts, previously every failure was terminal) + `723dc3f`
  (capture screen, hidden route, My Tasks "Photo" action). Static+unit only: tsc 0 · eslint 0 · vitest 122/122 ·
  `expo config` resolves the camera plugin. On-device pending under the BLOCKED-hardware chunk-5 item.
  **COMPLETE — merged tip `c494f98`** (merge of `fix/photo-upload-hardening` `a5317c0`, F1–F5: committed-clientId
  immutability 403/409, assignee-or-oversight photo reads in `tasks.byId`/`dashboard.summary`, Content-Length
  411/413 gate before `formData()`, per-user upload rate limit, MIME-trust note). Combined re-verify 2026-09-26:
  tsc 0 ×6 pkgs · eslint web+mobile 0 · vitest web 80 / storage 23 / mobile 122 · web build 0 · `expo config` 0 ·
  asset guard clean. Server live-verified pre-hardening only; on-device BLOCKED-hardware.

- ✅ **Rate-limit `POST /api/mobile/login` (brute-force protection)** (2026-09-10, `fix/mobile-login-rate-limit`).
  Closes the chunk-3a security follow-up (endpoint had no brute-force protection). New DI'd limiter
  `apps/web/src/server/rate-limit.ts`: in-memory fixed-window store behind a `RateLimitStore` interface
  (`incr`/`get`/`reset`), globalThis singleton, `clientIp()` (XFF-leftmost → x-real-ip, front-proxy-trust
  documented), env-overridable limits (`MOBILE_LOGIN_IP_MAX`=20 · `MOBILE_LOGIN_EMAIL_MAX`=5 ·
  `MOBILE_LOGIN_WINDOW_SEC`=900). Two dimensions: per-IP counter (every attempt) + per-email **failure**
  counter (read-only in the check so checking never self-locks; incremented only on real failures; reset on
  success). **Fail-open** on any store error (never block a legit login on limiter failure). Route returns
  `429 {error:'Too many attempts'} + Retry-After` before the DB lookup; uniform 401 / no-enumeration preserved.
  6 vitest cases (IP over-limit, email lockout, success-reset, window-expiry, fail-open, email canonicalization).
  Verified: web test 13/13 · tsc · eslint · asset-guard all green (re-run independently). In-memory = accepted
  single-process v1 posture (same precedent as the SSE bus); Valkey adapter is a documented `getRateLimitStore()`
  SEAM, logged as POST-V1. NOT live-429-tested (endpoint is localhost-only until the exposure this guards).
  AGPL guard clean, HARD HOLD local.
- ✅ **Production `next build` is GREEN — HIGH `<Html>`/404 blocker resolved + valkey warning silenced**
  (2026-09-09, `fix/prod-build-clean`, `64f4806`). The previously-logged HIGH blocker (`<Html> should not be
  imported outside pages/_document` on default `/404` static-gen) **no longer reproduces**: two clean
  `rm -rf .next && pnpm --filter @orqafy/web build` runs each exit 0, generate all 6 static pages (incl.
  `/_not-found` as static ○), zero `<Html>` errors. Root cause of the original failure was almost certainly
  the pre-`b59b086` ocr.ts BlobPart issue distorting the server module graph feeding the `/_error` chunk
  (compounded by a stale `.next`); the ocr.ts fix cleared it — no code change was needed for the 404 itself.
  Separately silenced the benign BullMQ `@valkey/valkey-glide` "Module not found" warning via a webpack
  `IgnorePlugin` on that exact optional module in `apps/web/next.config.mjs` (we use ioredis; the glide path
  is never taken) — verified gone, build still exit 0, the `/api/trpc`→jobs→bullmq route still bundles. Only
  remaining build warning is the benign `jose`/Edge `CompressionStream` note (see Open, left as-is). AGPL
  guard clean, HARD HOLD local. **Prod/docker image build path is now unblocked.**
- ✅ **Document review-tray + OCR-text search UI** (2026-09-09, `feat/document-review-search`, tip `b59b086`).
  The two remaining web surfaces over the D-13 OCR pipeline. **Review tray** (`/review`, new `Inbox` nav entry):
  lists pending `DocumentReview` rows (`documents.reviewTray`) with per-row **Confirm** (accept the auto-filer
  suggestion) and **Reassign** (pick project/client/category) → `documents.decideReview`; invalidates
  reviewTray+list+unsortedCount+dashboard.summary; graceful FORBIDDEN/empty/loading. **OCR-text search**
  (`/files`): `documents.list` gains optional `q` → case-insensitive `ocrText contains` (v1; tsvector+GIN is
  the noted graduation path) + a search box. Verified LIVE on the dev stack (Playwright + DB + tRPC 200s):
  reassign persisted (review=reassigned, doc re-filed to chosen project+category, pending 1→0); search
  q=RANDOM→1, q=invoice→2 (case-insensitive), q=zzznomatch→empty. web+jobs tsc + web eslint + jobs 15 tests
  green; AGPL guard clean; HARD HOLD local. ⚠ `next build` static-gen still blocked by a **pre-existing**
  `<Html>`/404 issue (logged agent-found, HIGH) — feature is dev/runtime-verified, prod build is a separate
  open blocker.
- ✅ **Build-gate fix: OCR Blob typecheck under web DOM lib** (2026-09-09, `b59b086`). `new Blob([Uint8Array])`
  failed the web app's stricter tsc (`Uint8Array<ArrayBufferLike>` ⊄ `BlobPart`) — blocked the `next build`
  type gate though `@orqafy/jobs`' own tsc accepted it. Fixed with `input.body.slice().buffer as ArrayBuffer`
  (valid in both libs, runtime-identical). Cross-scope (OCR-worker path, touched only to restore the shared
  gate; worker rebuild picks it up, behaviour identical). Lesson
  `typescript.monorepo.uint8array-blobpart-cross-tsconfig`.
- ✅ **Document OCR + doc-matching pipeline (D-13 thin slice)** (2026-09-09, `feat/document-ocr-matching`, 8 commits, tip `af0d71d`). The `ocr` + `document-matching` BullMQ processors are now real: the worker fetches bytes via `@orqafy/storage`, POSTs to a **profile-gated offline RapidOCR HTTP sidecar** (`deploy/compose/ocr/` — no OCR lib in the TS repo, per R-5/D-13), persists `Document.ocrText`/`ocrStatus`, then runs a deterministic exact-ID matcher (`Project.code`/name, NO LLM) that auto-files a confident hit (`Document.projectId`/`clientId` + a `confirmed` DocumentReview @0.95) or writes a `pending` DocumentReview to the match tray. `createProcessors(deps)` DI seam; 15 vitest unit tests. Live e2e verified **from the committed containers** (worker+ocr, no host workaround): positive `PRJ-017`→confirmed 0.95 invoice + negative no-code→pending 0. Evidence: `test-artifacts/ocr-e2e-2026-09-09/`. AGPL guard clean, HARD HOLD local. Follow-up (agent-found): review-tray + full-text-search **UI** surfaces — data is correct, screens may not exist yet.
- ✅ **Docker dev-build fixes (closed 2 known 🔴)** (2026-09-09, `af0d71d`). Root-caused `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`: no repo `.dockerignore` → host `node_modules` (~1.3GB) shipped into the `../../..` build context → pnpm refuses to purge without a TTY. Added repo-root `.dockerignore` (`**/node_modules`, `.git`, `.next`, `dist`, `test-artifacts`, `.env*` with `!.env.example`) + `CI=true` on the worker install line. **Cross-scope note:** the `.dockerignore` also fixes `Dockerfile.app`'s identical latent bug. Also added `libgl1 libglib2.0-0` to the OCR image (opencv/cv2 needs `libGL.so.1`). Both images build + boot clean, container-verified.
- ✅ **Self-hosted brand fonts (woff2)** (2026-09-09, `feat/self-hosted-fonts` 0560001). Vendored IBM Plex
  Sans + JetBrains Mono as latin-subset OFL woff2 (weights 400/500/600 — scoped to `font-medium`/
  `font-semibold`/body; no 700 in the UI) under `apps/web/src/fonts`, loaded via `next/font/local`
  (`apps/web/src/lib/fonts.ts`), classes applied to `<html>` in `layout.tsx`. Shared `@orqafy/ui`
  `theme/globals.css` now consumes `--font-plex-sans`/`--font-jetbrains-mono` via the var() FALLBACK form.
  Result: **no external font request** at build/runtime (D-3 offline-first + no Google Fonts in the AGPL
  public repo). Verified: typecheck/lint/build green; Playwright — all 6 faces served from
  `/_next/static/media/*.woff2` (200), zero googleapis/gstatic/jsdelivr requests, `--font-sans` resolves
  fontSans-first + weights loaded. OFL license text vendored beside the fonts. HARD HOLD local.
- ✅ **Realtime board updates over SSE (D-22)** (2026-09-09, `feat/web-realtime-sse` e3484e1). Wired the
  in-memory `realtimeBus` to a live carrier: tRPC v11 SSE over the existing Next.js fetch route handler
  (`force-dynamic`) + client `httpSubscriptionLink`/`splitLink` — no WS server / custom Next server needed
  (single-process self-hosted, D-3); Auth.js cookies flow same-origin. New `tasks.onBoardChanged` subscription
  (`board:changed`/`task:updated`, per-project) → board page invalidates `projects.byId` on each event.
  Playwright **two-client** verified: a task change in client A appeared live in client B with **no reload**;
  both held a persistent SSE stream; onData fired on both; no server errors. Scale seam noted (in-memory bus →
  Valkey pub/sub for multi-instance, POST-V1). Static gates green, AGPL guard clean, HARD HOLD local.
- ✅ **Live kanban drag-drop** (2026-09-09, `feat/web-kanban-dnd` c43ed89). Replaced the static board stub
  with real `@dnd-kit/core` DnD: droppable columns keyed to `TaskStatus`, draggable cards, Pointer+Keyboard
  sensors, `onCardMove` fires only on cross-column drops → `tasks.move` mutation with react-query v5
  optimistic update (snapshot + setData, onError rollback, onSettled invalidate). Kept the existing themed
  look (subtle drag/over affordances only). Static gates green (ui/web typecheck, lint, build); Playwright
  runtime-verified on the live stack — dragged a card To-do→Blocked, DB persisted `status=blocked`, survived
  a full page reload. AGPL guard clean, HARD HOLD local.
- ✅ **Leaflet map picker for task geofence** (2026-09-09, `feat/web-map-picker` 93008dc). Interactive MapPicker
  in `@orqafy/ui` (click/drag to set anchor, radius→circle preview, inline-SVG pin, env-configurable OSM tiles),
  ssr:false subpath-exported to dodge the server-side leaflet crash; task-form two-way bound (map writes lat/lng
  6dp, numeric inputs retained); `parseGeofenceStrings` +8 vitest. Static green + Playwright runtime-verified
  (tiles load, click→coords→circle, created task persisted location JSON to DB). AGPL guard clean, HARD HOLD local.
- ✅ **Document upload + management** (2026-09-09, `feat/web-document-management` 206c66d). Server-proxied
  `/api/media` upload (StorageAdapter, no browser-direct presign) + `/api/media/[id]` gated download +
  documents `create`/`update`/`delete` (`manage_files`) + a Files-page upload dialog with per-row
  download/edit/delete + Restricted badge; wired `@orqafy/storage`+`@orqafy/jobs` into web, `buildDocumentKey`
  traversal-safe helper (+10 vitest). Runtime-verified (Playwright + live stack): upload→MinIO object at safe
  key + `bull:ocr` job + DB row; download real bytes; edit (project preserved); delete cascades row+object.
  Fixed an async-select prefill data-loss bug found in verification (lesson
  `react-hook-form.async-select.prefill-data-loss`). Green, AGPL guard clean, HARD HOLD local.
- ✅ **Permission-builder editor UI (D-17)** (2026-09-09, `feat/web-permission-builder` 701d6b4). Custom
  permission groups (create/edit/delete on `/settings/roles`; system-group name locked, permissions editable,
  no delete) + per-user overrides dialog on the Users table (3-state Inherit/Force-grant/Force-revoke over the
  role+group base). New dependency-free `Checkbox` in `@orqafy/ui`; no server changes (API already existed).
  Runtime-verified (Playwright+live DB): created/edited/deleted a custom group, confirmed system name-lock,
  set+persisted+cleared a per-user override. typecheck/lint/build green, AGPL guard clean, HARD HOLD local.
- ✅ **Web management UIs — Leave / Milestones / Users** (2026-09-08, `feat/web-mgmt-forms` 583efad). Leave
  apply + approve/reject (D-21) · Milestone create/edit on project detail · Users list/create/edit + role
  assignment (D-17, role-assign only — permission-builder deferred). Added a minimal `milestones` router.
  Runtime-verified (Playwright+DB): created a User+role, a Milestone, applied+approved Leave. Green, boundary
  clean, HARD HOLD local.
- ✅ **`dashboard.summary` 500 + host-run PgBouncer error — FIXED** (`fix/web-dashboard-pgbouncer` `be54aee`,
  2026-09-08). Single root cause: pooled `DATABASE_URL` missing `?pgbouncer=true` (transaction pooling +
  Prisma named prepared statements collide); the dashboard 500 was a *symptom*, not a separate bug. Fixed in
  `.env.example` (tracked) + `.env.dev`; verified dashboard 200 with KPIs + list query over the pooled URL.
  Lesson `prisma.pgbouncer.missing-pgbouncer-true-prepared-stmt`.
- ✅ **Web core v1 — Parts 5, 7, 8 (FULL AUTO, 2026-09-08)** — `apps/web` (Next.js+tRPC+Auth.js v5, plain
  shadcn/Kibo) built; dev Compose bundle live runtime-verified (first-run→login→dashboard→CRUD); LICENSE
  (AGPL-3.0) + README (honest status + quickstart) + `.github/workflows/ci.yml` (no publish). All green,
  boundary verified after each step, HARD HOLD local.

- ✅ **Web usable end-to-end — first-run redirect fix + create/edit form UIs** (2026-09-08,
  `feat/web-create-forms`). Fixed the first-run entry (`/` now reaches its RSC → 0 users → `/setup`; login
  links to setup when needed; auth still enforced elsewhere). Built Client/Project/Task create+edit form
  dialogs (react-hook-form + zodResolver bound to `@orqafy/shared`, wired to existing tRPC mutations) + a
  `/clients` admin page + New/Edit affordances on projects & the project board; added `Textarea`/`Select`
  to `@orqafy/ui`. Static green (build/typecheck/lint/prettier). Runtime-verified via Playwright on a fresh
  DB: `/`→`/setup` → create admin → login → **create Client → Project → Task (with geofence) via the FORM
  UIs** → persisted after reload (+ client edit). AGPL guard clean, no framework IP tracked. HARD HOLD local.

- ✅ **Phase 4 build (FULL AUTO) — Parts 1–4** (2026-09-08): root config (`feat/phase4-part1`) · `@orqafy/shared`
  Zod + `api-client` (part2) · `@orqafy/db` Prisma no-tenant + R-4 seed override (part3) · `ui`/`storage`/`jobs`/
  `sync`/`geofence` runtime packages (part4). All typecheck/lint/test green, AGPL boundary verified after each
  Part, HARD HOLD local. **Next: Part 5 `apps/web`.**

- ✅ **MOCKUP.jsx — owner-approved** (2026-09-08). Dashboard PNG delivered + confirmed; design gate cleared,
  Phase 0 scaffold unblocked. (`docs/MOCKUP.jsx`, `mockup-dashboard.png`.)
- ✅ **Verify Expo background-geofencing (context7)** → `docs/planning/R6_EXPO_GEOFENCING.md` + PRODUCT.md
  mobile section. Background Enter/Exit confirmed on iOS+Android via `startGeofencingAsync` +
  `TaskManager.defineTask`, **native-build-only**; iOS 20-region cap (app re-arms nearest active tasks);
  Enter/Exit-only (no native dwell → app-side 3-min timer); Always permission. On-device/offline confirmed
  (one literal "no network" claim flagged unverified). (2026-09-08)
- ✅ **Offline-first mobile design (D-15)** → PRODUCT.md mobile section + DESIGN.md §8. Cached read model,
  local OS geofence eval with no server contact, durable ordered outbound queue (client-id idempotency),
  reconnect conflict handling (LWW + monotonic completion + tombstones). (2026-09-08)
- ✅ **Desktop packaging workstream (Tauri, D-11)** → `docs/planning/R7_DESKTOP_PACKAGING.md` + DESIGN.md §9.
  Per-platform signing (macOS notarytool / Windows Authenticode / Linux GPG), minisign auto-update from our
  own domain (AGPL, no store), and the 7-point Rust sidecar-supervision surface as the sole non-TS code.
  (2026-09-08)
- ✅ **Verify headless Nextcloud continuous-sync approach (D-14)** → `docs/planning/R8_NEXTCLOUD_SYNC.md`.
  `nextcloudcmd` confirmed one-shot (no daemon/interval/watch flag). v1 recommendation: supervise
  `nextcloudcmd` from the Rust sidecar via debounced fs-watch + periodic timer, serialized per project
  folder; WebDAV-in-client is the fallback behind a `FileSyncProvider` port. Follow-up: verify
  `nextcloudcmd --help` on the actually-bundled binary. (2026-09-08)

- ✅ **Public-repo asset guard** — `scripts/check-public-assets.sh` (`--staged`/`--tracked`) +
  `scripts/install-git-hooks.sh` wiring pre-commit/pre-push. Refuses `.ai_prompt/`, `AI/`,
  `starter/admincn/`, `.claude/`, `CLAUDE.md`. Verified: a force-added `.ai_prompt/` commit was refused.
  README contributor note added. (`chore/asset-guard`, 2026-09-08).
- ✅ **README stage refreshed** — corrected "pre-spec / interview not yet run" → "spec approved ·
  pre-scaffold" (`docs/readme-status-refresh`, 2026-09-08).
- ✅ **PRODUCT.md owner-approved** (2026-09-06).
- ✅ **DESIGN.md** → `docs/DESIGN.md`. Tokens (slate base + blueprint-blue primary + geofence-amber
  accent), IBM Plex Sans + JetBrains Mono, component conventions, the geofence assertive treatment, and
  the per-page Mobile First/Ready table (2026-09-06).

- ✅ **Planning Assistant interview** → `docs/PRODUCT.md` written (12 required sections + conditional +
  Design Identity + Out of Scope). Interview produced D-17…D-23. Feature-boundary [WHAT] resolved.
  **Owner-approved** (2026-09-06).

- ✅ **R-3b file-sync re-comparison** → `docs/planning/R3b_FILE_SYNC_REVISED.md`. Corrected R-3's wrong
  claim that Syncthing has no access-control boundary (it does — server-side, `lib/model/model.go:1982`).
  Owner's hard per-user read-only requirement decided it: **Nextcloud** (D-10), since Syncthing has no
  per-device read-only. Own-build priced honestly at 4–7 months (2026-09-06).
- ✅ **R-5 document-AI feasibility** → `docs/planning/R5_DOCUMENT_AI.md`. **Qualified yes** — free,
  CPU-only, licence-clean, TypeScript-only, but DB-matching-first; LLM-first is not feasible on this
  hardware. L0+L2 carry ~55–80% with no LLM. Licence blockers found: Surya weights (OpenRAIL-M revenue
  cap), Gemma (gated + use restrictions), Llama (non-free terms). Clean lane: RapidOCR/Tesseract +
  Ollama + Qwen3-4B/Phi-4-mini. Thin slice 3–4 weeks, full v1 3–3.5 months (2026-09-06).

- ✅ **R-1 remote-access overlay survey** → `docs/planning/R1_REMOTE_ACCESS.md`. Pangolin CE (AGPL-3.0)
  reverse tunnel primary, plain Traefik + port-forward fallback. Cloudflare Tunnel disqualified on ToS
  (self-hosted large-file/video restrictions); Netmaker ruled out (paid CGNAT relay + `pro/` licence
  claims modification ownership) (2026-09-06).
- ✅ **R-2 NAS storage access (DH2300)** → `docs/planning/R2_NAS_STORAGE.md`. **No Docker, no S3 on this
  model** (verified per-model). MinIO runs on the Linux host over an NFS mount of a Btrfs RAID-1 share;
  no-NAS fallback is the identical code path on local disk (2026-09-06).
- ✅ **R-3 file-sync engine** → `docs/planning/R3_FILE_SYNC.md`. **Nextcloud** (Team folder per project),
  Seafile CE fallback; **Syncthing rejected** — no user model, would force us to hand-write the whole
  server-authoritative access-control layer. Overturns the seed brief's Syncthing prior (2026-09-06).
- ✅ **R-4 Kaneo teardown** → `docs/planning/R4_KANEO_TEARDOWN.md`. Verdict: shortens ~10% of the build
  (~600–900 liftable lines + ~2 weeks of UI/UX and schema decisions), **0% of what makes the product ours**
  — geofencing, clients, revisions, evidence photos, inventory are all net-new (2026-09-06).
- ✅ **Project seeded** — folder created, git initialised, seed brief + decisions + backlog written
  (2026-09-06).
