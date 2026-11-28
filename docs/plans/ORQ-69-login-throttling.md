# ORQ-69 — Login throttling (fleet standard, adapted for offline single-org)

**Tier:** architect/full-swarm · **Branch:** `feat/login-throttling` · **Board:** ORQ-69
**Status:** PLAN (pre-build) → UPDATE on execution. HARD HOLD (local commits only, never push).
**Authority:** `~/.claude/library/login-throttling-standard.md` v1.1, overridden by owner decisions 2026-11-28
(no Turnstile/Cloudflare; Valkey outage = memory fallback with SAME limits + ERROR; trusted-device cookie
bypasses B/B2 only). D-5 single-org: no tenant segment anywhere. D-37: no email reset; admin reset is recovery.
**Decision to log:** D-39 (this plan) in `docs/DECISIONS_LOG.md`.

## Goal / done-definition

Every endpoint that checks a password (web credentials callback, mobile login, `auth.changePassword`) runs
through ONE throttle module, `apps/web/src/server/login-throttle/`, that enforces limiters A / B / B2 / C / G
atomically before the password is checked. It never fails open. It resolves the client IP from a source the
client cannot forge, and it writes the audit events. An admin with `manage_users` can lift an account lock
(reason required, audited), and the admin password reset re-enables an account that C-24h disabled.

**Single acceptance test:** `pnpm --filter @orqafy/web test` passes, including the new suite
`src/server/login-throttle/dod.test.ts` that encodes the adapted §10 list below (every case named
`DoD-<n>`). `typecheck` and `lint` are green. Live dev check: 6 bad logins show "Too many attempts. Try again
in 30 minutes." on /login, and an already-signed-in tab keeps working.

**Limiters (env-tunable, defaults below; never weaker without an owner `[WHAT]`):**

| # | Key (`H` = HMAC-SHA256, `{kid}` = key id) | Counts | Threshold → action |
|---|---|---|---|
| A | `lt:v{kid}:a:g{gen}:{acct}:{ip}` | fails for account from this IP | 5 / 15 min → 30 min lock (account@IP). Reset on success. Under G spike: 3 / 15 min. |
| B | `lt:v{kid}:b:{ip}` (IPv4, or IPv6 /64) | all fails from IP | 30 / 30 min → 30 min IP lock; repeat within 24 h doubles the lock, max 2 h. Not reset by success. |
| B2 | `lt:v{kid}:b2:{ipv6 /48}` | all fails from /48 | 300 / 30 min → 30 min lock. |
| C1 | `lt:v{kid}:c1:g{gen}:{acct}` | fails for account, any IP | 10 / 1 h → **1 h account lock** (owner override, replaces Turnstile). |
| C24 | `lt:v{kid}:c24:{acct}` + DB `User.passwordLoginDisabledAt` | fails for account, any IP | 50 / 24 h → password login disabled until an admin resets the password (D-37). |
| G | `lt:v{kid}:g` | global fails / min | > `LOGIN_THROTTLE_G_FAILS_PER_MIN` (default 100) → 30 min spike mode: ERROR log + `auth.spike_mode_started` audit + stricter A. |

`{acct}` = resolved `User.id` when the email exists, else `H(canonical email)`. `{gen}` = per-account
generation counter (`lt:v{kid}:gen:{acct}`). Admin unlock INCRs it, which orphans every A and C1 key for
that account without a SCAN. The old keys expire on their own TTL. Trusted-device cookie (signed, httpOnly,
90 d, bound to `User.id` + `passwordChangedAt`) skips **B and B2 only**, never A, C1, C24 or G.

**Proposed `docs/PRODUCT.md` text** (PM proposes, owner pastes under "Passwords (D-37)"; agents do NOT edit PRODUCT.md):

> **Login protection (D-39):** wrong-password attempts are counted per account and per network. Five wrong
> tries on one account from the same network lock that account there for 30 minutes, and 30 wrong tries from
> one network lock every login from that network for 30 minutes (up to 2 hours if it keeps happening). Ten
> wrong tries on one account from anywhere lock it for 1 hour, and 50 in a day switch off password login for
> that account until an admin with `manage_users` resets the password. People already signed in are never
> logged out by a lock, and a device that signed in to that account before can still sign in during a network
> lock. It works fully offline (no Cloudflare or captcha); an admin can lift an account lock early with a
> written reason, and every lock and unlock is recorded in the audit log.

**Adapted §10 Definition-of-Done tests** (`dod.test.ts`, DI-level unless marked):
1. The 6th wrong password for X from IP1 → 429 + `Retry-After` ≈ 1800, and the correct password is refused while locked.
2. User Y from IP1 still logs in after X is A-locked.
3. 30 fails from IP1 (mixed/unknown emails) → Y@IP1 gets 429. Y@IP2 logs in. Y@IP1 with a valid device cookie logs in. A forged or other-account device cookie does not bypass.
4. An authenticated tRPC/session request from IP1 succeeds during the IP1 lock (middleware + `createContext` never consult the throttle).
5. Success resets A, not B.
6. Unknown, inactive, C24-disabled-wrong-password and wrong password give an identical status + body. bcrypt runs exactly once on each path (spy on `verifyPassword`; unknown/inactive use `DUMMY_HASH`). Timing is within margin: the median of 20 runs differs by < 25%.
7. Spoofed `X-Forwarded-For` / `X-Real-IP` / `X-Orqafy-Peer-Ip` from an untrusted peer are ignored (custom server overwrites; `getClientIp` unit tests).
8. 50 parallel wrong passwords for one account@IP → at most 5 reach `verifyPassword`. Run on both the memory store and the Valkey store (Valkey case gated on `VALKEY_URL`, as the existing `rate-limit-valkey-client.test.ts` does).
9. A cross-site POST (Origin ≠ request host, or `Sec-Fetch-Site: cross-site`) to `/api/auth/callback/credentials` → 403 and no counter changes (assert with store spy).
10. A Valkey store that throws → memory fallback enforces the same limits (6th fail → 429). `console.error` is called. Admin logins are still allowed (owner override). No code path returns `allowed:true` from a catch.
11. Mobile login and `auth.changePassword` are both throttled: the 6th bad current-password → TOO_MANY_REQUESTS, and changePassword fails count toward C1/C24. (OTP/MFA: none exists in this app; the route-inventory check in T8 guards any future one.)
12. 10 fails on one account from 10 IPs → 11th attempt (any IP, correct password) gets 429 with Retry-After ≈ 3600. 50 fails in 24 h → `passwordLoginDisabledAt` set, the correct password is refused, then admin `users.resetPassword` → login with the new password works.
13. Email variants (`  X@Ex.com `, `x@ex.com`) hit the same A/C key (canonicalisation = `trim().toLowerCase()`, matching the DB lookup in `credentials-auth.ts`). Accent folding is NOT applied, because Postgres `email` is a plain case-sensitive unique column and the app lowercases on write. The test asserts that accented variants produce DIFFERENT keys *and* different DB lookups, so key and DB stay consistent.
14. A failed login writes no password or request body to logs or audit metadata (capture `console.*` + audit `metadata`, grep for the password literal).
15. Admin `users.unlockLogin` (manage_users, reason ≥ 5 chars) clears A + C1 for that account. It writes `auth.unlock_manual {reason}`, refuses callers without `manage_users`, and does not clear B or C24.

## Files touched + blast radius

**New**
- `apps/web/server.mjs`: custom Node server (Next 15 custom-server API). Overwrites `x-orqafy-peer-ip` with `req.socket.remoteAddress` on every request before `handle()`.
- `apps/web/src/server/login-throttle/{config.ts, client-ip.ts, keys.ts, device-cookie.ts, engine.ts, context.ts, dummy-hash.ts, index.ts}` + tests + `dod.test.ts`.
- `packages/db/prisma/migrations/<ts>_user_password_login_disabled/`: adds `User.passwordLoginDisabledAt DateTime?`.
- `scripts/check-auth-route-inventory.sh` (CI gate).

**Changed**
- `apps/web/package.json` scripts `dev`/`start` → `node server.mjs` (port 56483 kept). The dev Dockerfile CMD `pnpm --filter @orqafy/web dev` inherits it, so the owner must restart the dev pane or container.
- `apps/web/src/server/rate-limit.ts`: adds `consume()` to `RateLimitStore`, a bounded memory store and ERROR-level fallback logging, and **removes every catch→`allowed:true`** (login, photo upload, change-password). `clientIp` is deleted and replaced by `getClientIp`.
- `apps/web/src/server/rate-limit-valkey-store.ts`: adds the `CONSUME_SCRIPT` Lua + `MinimalRedisClient.set?`. No change to `hit()`.
- `apps/web/src/app/api/auth/[...nextauth]/route.ts` (wrapper), `src/auth.ts` (authorize = read ALS result), `src/server/credentials-auth.ts` (becomes thin adapter or deleted), `src/app/login/login-page-content.tsx` (429 message), `src/app/api/mobile/login/route.ts`, `src/server/routers/auth.ts` (changePassword), `src/server/routers/users.ts` (`resetPassword` clears disable + C24, new `unlockLogin`), `src/app/(app)/settings/users/page.tsx` + new `components/forms/user-unlock-login-form.tsx`.
- `packages/db/prisma/schema.prisma` (User column).
- `deploy/compose/dev/docker-compose.infra.yml`: valkey `--maxmemory-policy noeviction`.
- `.env.example`: `LOGIN_THROTTLE_*` block; removes `TRUSTED_PROXY_HOPS`, `MOBILE_LOGIN_*`, `CHANGE_PASSWORD_*`.
- `.github/workflows/ci.yml` (+ inventory script step).
- Governance: `docs/DECISIONS_LOG.md` D-39, `docs/IMPLEMENTATION_MAP.md`, `docs/CHANGELOG_AI.md`, `docs/TASK_QUEUE.md`.

**Consumers of changed contracts (regression net)**
- `clientIp` → `getClientIp`, 6 importers: `server/audit.ts` (`auditIp`), `server/context.ts`, `app/api/photos/[id]/route.ts`, `app/api/media/[id]/route.ts`, `app/api/mobile/login/route.ts`, `server/credentials-auth.ts`. Tests: `audit.test.ts`, `context.test.ts`, `rate-limit.test.ts`, `credentials-auth.test.ts`, `app/api/media/[id]/route.test.ts`.
- `RateLimitStore` interface (adds `consume`): `createMemoryStore`, `withMemoryFallback`, `createValkeyStoreFromClient`, and every test fake that implements the interface (`rate-limit*.test.ts`, `photo-upload.test.ts`, `routers/auth.test.ts`; grep `RateLimitStore` for any others).
- `checkPhotoUploadRateLimit` behaviour change (no fail-open): `app/api/photos/route.ts` + `photo-upload.test.ts`.
- `User` model column: Prisma client regen. The worker (`packages/jobs`) and seed scripts get the column, and nothing else reads it.
- `users.resetPassword` side effects: `user-reset-password-form.tsx` (no contract change), `routers/users.test.ts`.
- Auth.js callback response shape: `next-auth/react` `signIn()` (beta.32, verified in `node_modules/next-auth/react.js` L153-185) does `await res.json()` then `new URL(data.url)`. **Every wrapper short-circuit response must therefore be JSON `{ url: <absolute URL> }`**, or the client throws. Callers: `login-page-content.tsx`, `setup-page-content.tsx` (first-run auto sign-in).
- Mobile app (`apps/mobile`): already treats 429 as retryable (`offline/errors.ts`). No change needed. The login screen shows its generic error.
- Valkey shared with BullMQ (`packages/jobs`): the `noeviction` policy is also what BullMQ requires. No key-space overlap (prefix `lt:`).

## Worker tasks (ordered; [P]=parallelizable)

Fleet rules every worker prompt must carry (workers do not load global rules): work on branch
`feat/login-throttling` (no new branch); Conventional Commits; **no** `Co-Authored-By`/`Claude-Session`/
"Generated with" lines; local commits only, never `git push`; never start a second dev server (`pnpm dev` is
the owner's pane); read project `CLAUDE.md` first; TDD (red test first, show it red, then green); do not
read `.ai_prompt/` into commits (public AGPL repo, never commit `.ai_prompt/`, `AI/`, `starter/admincn/`).
Commands: `pnpm --filter @orqafy/web test -- <path>`, `pnpm --filter @orqafy/web typecheck`,
`pnpm --filter @orqafy/web lint`, migration `pnpm --filter @orqafy/db db:migrate:dev --name <name>`.

0. [ ] **Spike: verify the two load-bearing assumptions.** Files: new `src/server/login-throttle/spike.test.ts` (kept as a regression test).
   (a) Characterize today's hole: a request with client-sent `X-Forwarded-For: 6.6.6.6` and no proxy makes `clientIp()` return `6.6.6.6`. Next 15.5 `base-server.js` L565 sets XFF with `??=`, so a client copy survives. Write it as a documented "current behaviour" test, deleted in T1.
   (b) An `AsyncLocalStorage` store set around `handlers.POST(req)` is visible inside Credentials `authorize()`. Build a throwaway `NextAuth({ providers:[Credentials({authorize})], secret:'x', trustHost:true })`, GET `/api/auth/csrf` for cookie + token, then POST a form to `/api/auth/callback/credentials` with `X-Auth-Return-Redirect: 1`.
   Load: `test-driven-development`, `context7` (Auth.js `/websites/authjs_dev`). Done/verify: both tests green, with the output pasted. **FAIL branch:** if (b) can't see the store, STOP and report. The architect then switches T5 to a per-request ticket (`Map<nonce, ctx>` + header). Do not improvise. complexity: 3/10

1. [P] **Trusted client IP.** Files: `apps/web/server.mjs`, `apps/web/package.json` scripts, `src/server/login-throttle/client-ip.ts` (+test), the 6 `clientIp` importers + their tests, `.env.example`.
   - `server.mjs` follows the Next 15.5 custom-server doc (`next({ dev, hostname, port })`, `getRequestHandler`, `createServer`). It ALWAYS sets `req.headers['x-orqafy-peer-ip'] = req.socket.remoteAddress ?? ''` (overwrites any client copy).
   - `getClientIp(req)` behaviour:
     - The peer is `x-orqafy-peer-ip`.
     - If the peer ∈ `LOGIN_THROTTLE_TRUSTED_PROXIES` (comma CIDR list, default empty, matched with `node:net` `BlockList` — no new dependency), the client is the right-most XFF entry not in that list. Otherwise the client is the peer.
     - Canonicalise: v4-mapped → v4, strip `%zone`, lowercase.
     - Export `ipv6Prefix(ip, 64|48)` with a small hand-written expander plus tests for `::`, mapped, and zone forms.
     - Missing peer header → return `null`. Never return `'unknown'`. `auditIp` maps null → NULL as today.
   - Delete `clientIp` + `TRUSTED_PROXY_HOPS`.
   Load: `test-driven-development`, `secure-code-guardian`, `context7` (`/vercel/next.js` v15.5 custom-server). Done/verify: DoD-7 tests green, the spike (a) test deleted or inverted, `grep -rn "clientIp\|TRUSTED_PROXY_HOPS" apps/web/src` empty, full web suite + typecheck green. **FAIL:** any importer left on the old helper, or the suite red → stop and report the failing list. complexity: 5/10

2. [P] **Store: atomic consume + fail-closed fallback.** Files: `rate-limit.ts`, `rate-limit-valkey-store.ts`, their tests, `photo-upload.test.ts`, `routers/auth.test.ts` fakes, `docker-compose.infra.yml`.
   - Add `consume(counterKey, lockKey, windowMs, max, blockMs): Promise<{ blocked: boolean; count: number; retryAfterMs: number }>`.
   - The Valkey version is ONE Lua script:
     - If the lock exists, return blocked with its PTTL, without incrementing.
     - Otherwise INCR, and PEXPIRE when count == 1.
     - If count > max, `SET lock 1 PX blockMs` and return blocked.
     - Return the count.
   - The memory version has identical semantics, a bounded Map (100k entries: prune expired first, then drop oldest with `console.error`), and an injectable `now`.
   - Add `lock(key, ms)`, `lockTtl(key)`, `incr(key, windowMs)` (= `hit`) for escalation/gen.
   - `withMemoryFallback`: `console.error` (throttled to 1 per 60 s per process) and forward to memory for every method.
   - Remove all catch→allow in `checkLoginRateLimit` / `checkPhotoUploadRateLimit` / `checkChangePasswordRateLimit`. An unexpected throw propagates, so the route returns 5xx, not an allow.
   - Construction failure → memory + `console.error`.
   - Valkey compose: add `--maxmemory-policy noeviction`.
   Load: `test-driven-development`, `context7` (Valkey `/valkey-io/valkey-doc` INCR rate-limiter + EVAL atomicity). Done/verify:
   - Contract tests run the same table on memory and a fake-client Valkey store: lock path, crossing path, expiry, and 50 concurrent `consume` → exactly `max` unblocked.
   - Real-Valkey variant when `VALKEY_URL` is set.
   - DoD-10 store half.
   - `grep -n "allowed: true" rate-limit.ts` shows no line inside a `catch`.
   **FAIL:** concurrency test lets > max through → stop, paste the counts. complexity: 6/10

3. [ ] **Config, keys, device cookie** (after 1, 2). Files: `login-throttle/config.ts`, `keys.ts`, `device-cookie.ts`, `dummy-hash.ts` + tests, `.env.example`.
   - Env contract (`LOGIN_THROTTLE_`): `ENABLED` (default true; `false` honoured only when `NODE_ENV !== 'production'`, else ERROR + ignored), `A_POINTS=5 A_WINDOW_S=900 A_BLOCK_S=1800`, `B_POINTS=30 B_WINDOW_S=1800 B_BLOCK_S=1800 B_MAX_BLOCK_S=7200`, `B2_POINTS=300 B2_WINDOW_S=1800`, `C_LOCK_POINTS=10 C_LOCK_WINDOW_S=3600 C_LOCK_BLOCK_S=3600`, `C_DISABLE_POINTS=50 C_DISABLE_WINDOW_S=86400`, `G_FAILS_PER_MIN=100 G_SPIKE_S=1800 G_STRICT_A_POINTS=3`, `KEY_SECRET`, `KEY_ID=1`, `KEY_SECRET_PREV`/`KEY_ID_PREV` (rotation: lock checks read old + new kid, consumes write only the new one), `TRUSTED_PROXIES`, `DEVICE_COOKIE_DAYS=90`.
   - Parse with zod. NaN or values below the defaults' floor → default + `console.error` (never weaker silently).
   - `KEY_SECRET` unset → derive `HMAC(AUTH_SECRET, 'orqafy-login-throttle')` with a one-time warn, and throw if `AUTH_SECRET` is also unset.
   - `keys.ts`: builders for every key in the Goal table. `canonicalEmail = trim().toLowerCase()`. Cap at 254 bytes.
   - `device-cookie.ts`: `orq_td` = base64url(`{uid, pca: passwordChangedAt epoch|0, exp, kid}`) + `.` + HMAC (purpose label `device`), verified with `timingSafeEqual`. Cookie attributes: `HttpOnly; SameSite=Strict; Path=/api; Max-Age=90d; Secure` when the request proto is https.
   - `dummy-hash.ts`: a bcrypt hash at `ROUNDS=12`, computed once at module load.
   Load: `test-driven-development`, `secure-code-guardian`. Done/verify:
   - DoD-13 key tests.
   - Cookie tests: tampered, expired, other uid, stale `pca` → invalid.
   - Config floor tests.
   - Secret never appears in any thrown or logged string (test).
   **FAIL:** any secret appears in output → stop. complexity: 5/10

4. [P] **DB + admin actions** (after 3; parallel with 5). Files: `schema.prisma` + migration, `routers/users.ts` + test, `components/forms/user-unlock-login-form.tsx`, `app/(app)/settings/users/page.tsx`.
   - Add `User.passwordLoginDisabledAt DateTime?`.
   - `resetPassword` also sets `passwordLoginDisabledAt: null` in the SAME update, deletes the C24 key, and adds audit metadata `{ reenabledPasswordLogin: boolean }`.
   - New `unlockLogin: manageUsers().input({ userId, reason: z.string().trim().min(5).max(500) })`:
     - The user is resolved server-side, so the input is never a raw key.
     - INCR the gen key and delete the C1 lock.
     - Per-actor cap 20/day via `consume` → TOO_MANY_REQUESTS.
     - `writeAudit` with action `auth.unlock_manual`, targetType `user`, metadata `{ reason }`.
     - Does NOT touch B, C24 or the disable flag.
   - UI: an "Unlock sign-in" row action + a dialog with a required reason textarea. Copy the shadcn shape of `user-reset-password-form.tsx`, using existing `components/ui` only.
   Load: `test-driven-development`, `secure-code-guardian`, `context7` (Prisma migrate). Done/verify:
   - The migration SQL is a single nullable ADD COLUMN (paste it).
   - DoD-15 + DoD-12 reset half in `users.test.ts`.
   - typecheck green.
   **FAIL:** migration touches other columns → stop. complexity: 5/10

5. [ ] **Throttle engine** (after 3). Files: `login-throttle/engine.ts` + test, `dod.test.ts` (DI-level cases).
   - `attemptPassword(deps, { action: 'web'|'mobile'|'changepw', ip: string|null, email?: string, userId?: string, password, deviceCookie? })` returns `{ kind:'ok', user } | { kind:'invalid' } | { kind:'blocked', retryAfterSec } | { kind:'disabled', retryAfterSec: C_DISABLE_WINDOW_S }`.
   - Order:
     1. Input caps: email ≤ 254 bytes, password ≤ 1024 bytes → `invalid`, run uncounted but with the dummy hash so timing stays the same.
     2. Look up the user by canonical email. For changepw, look up by `userId`.
     3. Resolve `acct` and `gen`.
     4. Check G spike state.
     5. Consume in order G (counter only), B2 (IPv6 only, skipped by a valid device cookie), B (with escalation: on lock start, INCR `b:esc:{ip}` 24 h; block = min(B_BLOCK_S·2^(n-1), B_MAX_BLOCK_S); skipped by a valid device cookie), C24 (DB flag OR count ≥ max → `disabled`), C1, then A.
     6. Any blocked → no verify, return blocked with the max retry.
     7. Verify: exactly one bcrypt per call, `DUMMY_HASH` for unknown or inactive.
     8. On success: reset A, refund nothing, return user.
     9. On failure, and on C24 crossing: set the DB flag + `auth.lockout_started {limiter:'C24'}`.
   - `ip === null`: skip B/B2 and use A keyed by `ip='none'`. C1/C24/G still apply (no shared IP bucket; standard §3).
   - Audit via injected `writeAudit`:
     - `auth.login_failed`: userId null, targetType `user`, targetId = user id or absent, metadata `{ action, acctHash }`. Only while the A count ≤ 5 per window.
     - `auth.lockout_started {limiter, until}` on each crossing.
     - `auth.spike_mode_started` (targetType `organization`) on G entry, plus `console.error('[login-throttle] ALERT ...')`.
   - Never log the password, email or body.
   Load: `test-driven-development`, `secure-code-guardian`. Done/verify: DoD-1, 2, 3 (DI), 5, 6, 8 (memory), 12, 13, 14 green in `dod.test.ts`. **FAIL:** DoD-8 shows > 5 verifies, or DoD-6 bcrypt-count mismatch → stop with numbers. complexity: 7/10. If it overruns ~40 calls, split it as 5a (engine without G and escalation) + 5b (G + B escalation + audit).

6. [ ] **Wire web credentials** (after 0, 5). Files: `app/api/auth/[...nextauth]/route.ts`, `login-throttle/context.ts`, `src/auth.ts`, `server/credentials-auth.ts` (+test → rewrite to adapter), `app/login/login-page-content.tsx`.
   - `POST` wrapper, only for pathname `/api/auth/callback/credentials`. Other paths pass straight through to `handlers.POST`.
     1. CSRF/Origin: `Origin` must equal `${x-forwarded-proto ?? 'http'}://${host}`, or `Sec-Fetch-Site === 'same-origin'`. Otherwise → 403 JSON `{ url: <AUTH_URL>/login?error=CredentialsSignin&code=forbidden }` with zero store calls.
     2. Body cap: content-length > 8 KiB → same uniform invalid.
     3. `await req.clone().formData()`.
     4. `getClientIp`.
     5. Read the `orq_td` cookie.
     6. `attemptPassword(...)` runs inside `throttleAls.run(result, () => handlers.POST(req))`.
   - `blocked`/`disabled`: return 429 + `Retry-After` and JSON `{ url: absolute /login?error=CredentialsSignin&code=rate_limited&retry=<sec> }`, without calling handlers.
   - `ok` + response ok → append `Set-Cookie orq_td`.
   - `authorize()` only reads `throttleAls.getStore()`. No store → `console.error` + return null, which fails closed for any path that bypasses the wrapper.
   - Login page: `res.status === 429` or `res.code === 'rate_limited'` → "Too many attempts. Try again in N minutes." (N from `retry`). Otherwise keep "Invalid email or password."
   Load: `test-driven-development`, `secure-code-guardian`, `context7` (Auth.js `CredentialsSignin`/authorize docs). Done/verify:
   - Route-level tests through the real `handlers.POST`, with Prisma mocked like `credentials-auth.test.ts`: DoD-1, 3 (cookie via Set-Cookie round-trip), 9.
   - `setup-page-content.tsx` first-run sign-in still works: its Origin is same-host.
   - DoD-4: `middleware.test.ts`/`context.test.ts` unchanged and green.
   **FAIL:** the Auth.js client gets non-JSON or a relative url → stop. complexity: 6/10

7. [P] **Wire mobile + change-password** (after 5; parallel with 6). Files: `app/api/mobile/login/route.ts` (+ new route test), `routers/auth.ts` + `routers/auth.test.ts`, `rate-limit.ts` (delete the now-dead `checkLoginRateLimit`/`recordLoginSuccess`/`checkChangePassword*` + `MOBILE_LOGIN_*`/`CHANGE_PASSWORD_*` env).
   - Mobile: no Origin check, because a bearer login has no cookie and so no CSRF surface (documented in a code comment). Body cap 8 KiB. Response: `blocked` → 429 `{ error:'Too many attempts' }` + `Retry-After`; `invalid`/`disabled`-generic → keep the existing uniform 401/429 shapes.
   - changePassword: `attemptPassword({ action:'changepw', userId: ctx.userId, ip: ctx.ip })`, with an extra per-user cap (A key with ip=`session`). `blocked` → TOO_MANY_REQUESTS with the existing message.
   Load: `test-driven-development`, `secure-code-guardian`. Done/verify: DoD-11 green, `grep -rn "checkLoginRateLimit\|recordLoginSuccess\|checkChangePasswordRateLimit" apps/web/src` empty, full suite green. **FAIL:** stop with the list of red tests. complexity: 4/10

8. [ ] **Gates + docs** (after 4, 6, 7). Files: `scripts/check-auth-route-inventory.sh`, `.github/workflows/ci.yml`, `.env.example`, `docs/DECISIONS_LOG.md` (D-39: the owner overrides 1–3 verbatim + the deviations listed in Risks), `docs/IMPLEMENTATION_MAP.md`, `docs/CHANGELOG_AI.md` (attribution CLAUDE_CODE), `docs/TASK_QUEUE.md` (ORQ-69 PARTIAL + agent-found follow-ups).
   - The script: every `apps/web/src/**/route.ts` and `server/routers/*.ts` that matches `/password|otp|passcode/i` in an input schema must import from `login-throttle`, with an explicit allowlist for `users.ts` resetPassword/create (admin sets a password and verifies none) and `setup.ts`. Exit 1 on a miss.
   Load: none beyond the project CLAUDE.md. Done/verify:
   - The script exits 0 on the branch, and exits 1 on a scratch copy where the import is removed from `mobile/login/route.ts` (diff the mutated copy vs pristine, then restore).
   - The `ci.yml` step was added.
   **FAIL:** the script passes on the mutated copy → stop. complexity: 3/10

9. [ ] **Checker pass** (`checker`, Haiku): `pnpm --filter @orqafy/web test`, `typecheck`, `lint`, `bash scripts/check-auth-route-inventory.sh`, `grep -rn "catch" apps/web/src/server/rate-limit.ts -A3 | grep "allowed: true"` (must be empty), `git diff main --stat`, plus check that no `.ai_prompt/`, `AI/` or `starter/admincn/` paths are in the diff. PASS = all exit 0 and the greps are empty. One re-check after fixes, and a third failure goes back to the PM.

10. [ ] **PM live check** (after the owner restarts the dev pane on the new `node server.mjs` script — never start a second server). Steps: 6 bad logins at `http://localhost:56483/login` → 429 copy with minutes. A second tab already signed in keeps loading `/dashboard`. Admin unlock from Settings → Users → that account logs in. Screenshot to `screenshots/` (gitignored).

## Risks

- **Live hole today (fixed by T1):** on a direct LAN install (no proxy), a client-sent `X-Forwarded-For` reaches the app untouched (Next 15.5 `??=`), and `clientIp()` trusts the right-most entry. Every per-IP limiter can be bypassed with a rotating header, and audit IPs are forgeable. Behind Traefik/Pangolin with `TRUSTED_PROXY_HOPS=1`, the right-most entry is the proxy's own address, so every user shares one IP bucket. T1 closes both.
- **Custom server (`server.mjs`) changes the start command** for dev and any future prod image. It is incompatible with `output: 'standalone'` (Next docs), which is not used today. It disables Automatic Static Optimization (pages-router only, so minor for this App Router app). The owner must restart the dev pane. If the owner rejects the custom server, the only offline alternative is "always run behind the bundled Traefik, which overwrites XFF". That is a `[WHAT]`.
- **Deviations from the standard, recorded in D-39:**
  - No Turnstile; C10 → 1 h lock and G → stricter A instead (owner).
  - Valkey outage keeps admin logins allowed and uses memory with the same limits (owner). Per-process counters mean a multi-replica deploy gets N× the points. Single replica today; documented.
  - Admin password reset clears C24 + the disable flag. Required by D-37's "disabled until reset"; the standard says reset does not clear C.
  - No MFA step-up on unlock (the app has no MFA). manage_users + reason + 20/day cap instead.
  - No IP (B) manual unlock. It expires in ≤ 2 h, and single-org has no tech-support tier.
  - Notify-owner email skipped (no SMTP, D-37). Audit + ERROR log + spike-mode audit stand in for alerts.
  - Mobile has no device token yet, so B can lock a CGNAT carrier IP for mobile. Follow-up task, agent-found.
- **ALS propagation through Auth.js internals** is unverified until T0. The fallback is designed (ticket header) and is the architect's call, not the worker's.
- **Memory-store bound:** dropping the oldest entries under a flood could release a lock early. It logs ERROR. 100k entries is about 10 MB.
- **Shared Valkey with BullMQ:** `noeviction` means a full Valkey rejects writes, so `consume` throws, falls back to memory, and logs ERROR (still enforced). Every key has a TTL.
- **Audit volume / RA 10173:** IPs and hashed ids are personal data. `login_failed` is capped at 5 per key-window. Retention follows the existing AuditLog policy (no new purge job; flag in TASK_QUEUE if none exists).
- **Uniform 429 for C24-disabled accounts** also applies to unknown emails at 50/day. No enumeration, but an attacker can make an unknown-email string "disabled" (harmless).
- **Cross-scope:** the `RateLimitStore` interface change touches the photo-upload limiter (`/api/photos`). Its fail-open removal is a behaviour change: a Valkey + memory double failure now returns 5xx instead of allowing. Note in SESSION_LOG.

## Proof / verify per step

| Step | Proof (paste real output) | FAIL branch |
|---|---|---|
| T0 | `vitest run src/server/login-throttle/spike.test.ts` → 2 passed | (b) red → STOP, architect picks ticket fallback |
| T1 | DoD-7 tests + full web suite green; empty `grep clientIp\|TRUSTED_PROXY_HOPS` | importer missed → stop, list files |
| T2 | store contract table green on memory + fake Valkey; concurrency count == max | count > max → stop with numbers |
| T3 | keys/cookie/config tests green; secret-leak test green | secret leaked → stop |
| T4 | migration SQL pasted (1 ADD COLUMN); DoD-15 + reset tests green | extra DDL → stop |
| T5 | `dod.test.ts` DoD-1,2,3,5,6,8,12,13,14 green | DoD-8 > 5 or bcrypt-count ≠ 1 → stop |
| T6 | route tests DoD-1,3,9 via real `handlers.POST` green; setup flow test green | client JSON/url contract broken → stop |
| T7 | DoD-11 green; dead-helper grep empty | red tests → stop with list |
| T8 | inventory script exit 0 on branch, exit 1 on mutated copy (diff shown) | passes on mutation → stop |
| T9 | checker report all PASS | 3rd fail → PM |
| T10 | screenshot + observed 429 copy + surviving tab | any miss → back to the owning worker |

Library facts cited:
- Auth.js `/websites/authjs_dev`: a `null` return or a `CredentialsSignin` throw from `authorize()` redirects with `error=CredentialsSignin&code=<code>`, and `authorize(credentials, request)` receives the original request.
- Next.js `/vercel/next.js` v15.5: `NextRequest.ip` was removed in 15 (host-provided). The custom-server API exists, and custom servers cannot be combined with `output: 'standalone'`.
- Valkey `/valkey-io/valkey-doc`: INCR + EXPIRE rate limiter needs a Lua EVAL to avoid the race, and EVAL scripts run atomically.
- Local source: `next/dist/server/base-server.js` L565 (`x-forwarded-for ??= socket.remoteAddress`) and `next-auth/react.js` L153-185 (client `signIn` parses JSON `url`).
- **Unverified until T0/T6:** ALS propagation into `authorize()`; that a 429 JSON body with an absolute `url` is handled by `signIn({redirect:false})` (read from source, not docs).
- **Why not `rate-limiter-flexible`:** the existing `RateLimitStore` + Lua path is already atomic across instances (`hit()`), tested on both backends, and has the memory fallback that plays the role of `insuranceLimiter`. Adding a lock-aware `consume()` script is ~20 lines. rlf would add a dependency, an intake-check, a second ioredis usage pattern and a second fallback mechanism for no capability we lack.

## Review   (recorded per library/review-policy.md)
_Pending — reviewer must not be the plan author (this architect) or the implementing workers. Record: reviewer instance · checklist result · PASS/FAIL · evidence (test output, diff stat, screenshot)._
