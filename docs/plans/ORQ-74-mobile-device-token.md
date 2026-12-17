# ORQ-74 — Mobile trusted-device token (carrier/CGNAT IPs skip the IP lock)

**Tier:** architect → 2 parallel workers + 1 docs worker + checker · **Branch:** `feat/orq-74-mobile-device-token`
**Board:** ORQ-74 (ORQ-69 follow-up) · **Status:** PLAN (pre-build). HARD HOLD: local commits only, never push.
**Authority:** D-41 item 3 (`docs/DECISIONS_LOG.md` ~line 539), `docs/plans/ORQ-69-login-throttling.md`,
`~/.claude/library/login-throttling-standard.md` §"Trusted-device bypass of B only" (lines 36-38).

## Goal / done-definition

The mobile login (`POST /api/mobile/login`) issues and accepts a signed trusted-device token with exactly the
web cookie's scope: it bypasses the per-IP limiters **B and B2 only**, never A, C1, C24 or G; it lives 90 days
(`LOGIN_THROTTLE_DEVICE_COOKIE_DAYS`, default 90); it is bound to `User.id` + `passwordChangedAt`. A missing,
invalid, expired, stale or other-user token falls back to the normal limits; it never errors and never fails open.

**Design (decided, [HOW]):**
- **Reuse, no second scheme.** The token is byte-for-byte the web `orq_td` value: `signDeviceCookie` /
  `verifyDeviceCookie` in `apps/web/src/server/login-throttle/device-cookie.ts`, same keyring
  (`LOGIN_THROTTLE_KEY_SECRET`, kid rotation incl. `previous`), same claims `{uid, pca, exp, kid}`, same purpose
  label `device`. The engine already takes `input.deviceCookie` and does the B/B2-only bypass
  (`engine.ts` step 3, `bypassIp`); nothing in the engine changes. A web cookie value would also work in the
  mobile header and vice versa. That is harmless because scope and binding are identical (proof of correct
  password is still required on every attempt). No separate purpose label is needed.
- **Transport:** request header **`X-Orqafy-Device: <token>`** on `POST /api/mobile/login` only (never on tRPC
  calls). Response: a new optional JSON field **`deviceToken`** next to `token` and `user`, only on HTTP 200.
  Not a cookie: the Expo fetch has no reliable cookie jar, and a header keeps the bearer endpoint's "no
  ambient credential" CSRF posture unchanged.
- **Issue on every successful mobile login** (refreshes the 90 days), same as web (`web-login.ts` step 5).
  Never on 401 / 429 `blocked` / 429 `login_disabled` / 5xx.
- **Mobile storage:** `expo-secure-store` key **`orqafy.mobile.deviceToken`**, option
  `keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY` (Expo docs: "not migrated to a new device when
  restoring from a backup", source context7 `/websites/expo_dev` SecureStore page; that page is "latest", the app
  pins `expo-secure-store ~15.0.8`, so the worker confirms the constant exists in the installed `.d.ts`). The
  token is only read at a foreground login, so it does not need the bearer token's `AFTER_FIRST_UNLOCK`. One
  slot per install (last user who signed in), the same as the single web cookie.
- **Rotation / revocation:**
  - Password change (`routers/auth.ts` ~line 87) and admin reset (`routers/users.ts` ~line 109) set
    `passwordChangedAt` → `pca` mismatch → token rejected → normal limits. The next good login issues a fresh one.
  - Key rotation: `LOGIN_THROTTLE_KEY_ID` change keeps the previous kid verifiable until it is dropped (existing keyring).
  - Deactivated user: login fails at verify anyway; the bypass only removes B/B2.
  - **Logout keeps the device token** (web logout keeps `orq_td` too: nothing outside `login-throttle/` touches
    it). It is not a credential: it grants nothing without the correct password. The hydrate-401 path in
    `AuthContext.tsx` (`clearToken()` ~line 72) also leaves it alone.
- **Old clients** (no header) get today's behaviour unchanged and ignore the extra `deviceToken` field. **A new
  client on an old server** gets no `deviceToken` and saves nothing; login still succeeds.
- **Spec wording:** PRODUCT.md "Login protection (D-41)" already says "a device that signed in to that account
  before can still sign in during a network lock". That covers phones, so **no PRODUCT.md change is needed**.
  DECISIONS_LOG is agent-owned. T3 appends an implementation note to D-41 and strikes the "mobile has no device
  token yet" deviation. No `[WHAT]`.

**Single acceptance test:** `pnpm --filter @orqafy/web test` and `pnpm --filter @orqafy/mobile test` pass,
including the new cases below. `typecheck` and `lint` are green in both packages.

## Files touched + blast radius

| File | Change | Consumers / blast radius |
|---|---|---|
| `apps/web/src/server/login-throttle/device-cookie.ts` | ADD `DEVICE_HEADER_NAME = 'x-orqafy-device'` + `readDeviceHeader(req: Request): string \| null` (trim; empty → null; length > 1024 → null). No change to sign/verify. | Imported by `engine.ts`, `web-login.ts`, `device-cookie.test.ts`, `dod.test.ts`. Additive only. |
| `apps/web/src/app/api/mobile/login/route.ts` | Read the header → pass `deviceCookie` to `attemptPassword`; on `ok` sign + return `deviceToken`. | Only caller: the Expo app (`apps/mobile/src/auth/auth.ts`). Response is a superset (new optional field). |
| `apps/web/src/app/api/mobile/login/route.test.ts` | New cases (T1). | — |
| `apps/web/src/server/login-throttle/device-cookie.test.ts` | Cases for `readDeviceHeader`. | — |
| `apps/mobile/src/auth/token-store.ts` | ADD `DEVICE_TOKEN_KEY`, `saveDeviceToken`, `getDeviceToken` (never throw; null on error). `clearToken` unchanged. | Native module, typecheck-only (no vitest). |
| `apps/mobile/src/auth/auth.ts` | `login()` sends `X-Orqafy-Device` when a token is stored; saves `deviceToken` from the 200 body. `logout()` unchanged. | `AuthContext.tsx` (`signIn`/`signOut`), `app/login.tsx` (`AuthError`). The `AuthError` contract is unchanged. |
| `apps/mobile/src/auth/auth.test.ts` | NEW (vitest, node env, `./token-store` mocked). | — |
| `docs/DECISIONS_LOG.md` (D-41), `docs/TASK_QUEUE.md`, `docs/CHANGELOG_AI.md`, this plan's Review | Docs (T3). | — |

Not touched: `engine.ts`, `prisma-deps.ts`, `config.ts`, `web-login.ts`, `middleware.ts` (`/api/mobile` is
already a public prefix), `server.mjs`, Prisma schema (no migration), `lib/mobile-token.ts` (the bearer JWT is
unrelated).
**Cross-scope note:** the token's validity depends on `User.passwordChangedAt` written by `routers/auth.ts` and
`routers/users.ts`. If either stops setting it, tokens survive a password change. That is already covered by
the web cookie's tests; T1 adds a mobile case.

## Worker tasks (ordered; [P]=parallelizable)

### T1 [P] — Server: accept + issue the device token on `/api/mobile/login` (worker, Sonnet)
Skills: `test-driven-development`, `fullstack-dev-skills:secure-code-guardian`. Read the project `CLAUDE.md` first.
Repo `/home/me/UbuntuDevFiles/1_COMPANY_DEV/Orqafy-Self-Hosted`, branch `feat/orq-74-mobile-device-token`
(already checked out; never commit to `main`, never push, no `Co-Authored-By`/`Claude-Session`/"Generated with" lines).
Files: `apps/web/src/server/login-throttle/device-cookie.ts` (+ `.test.ts`),
`apps/web/src/app/api/mobile/login/route.ts` (+ `route.test.ts`). Read for patterns: `web-login.ts` (step 5
signing), `engine.ts` (`AttemptInput.deviceCookie`, `bypassIp`), `dod.test.ts` lines 114-160 (B + device-cookie cases).
1. RED first. In `device-cookie.test.ts`, test `readDeviceHeader`: absent → null; `''`/whitespace → null;
   1025 chars → null; `' abc.def '` → `'abc.def'`; header lookup is case-insensitive (`X-Orqafy-Device`).
2. RED in `route.test.ts` (keep the existing mocks; do NOT mock `device-cookie`; get thresholds from
   `getLoginThrottleConfig()` and keys from its `keyring`, never hardcode 30/5). Cases:
   a. 200 body has `deviceToken`, and `verifyDeviceCookie(keyring, deviceToken, {userId, passwordChangedAt})` is true.
   b. Trip B from one IP (B.points failures on throwaway emails). User Y from the same IP: no header → 429;
      valid header → 200 + token.
   c. Same locked IP. Each of these → 429 (normal limits): forged MAC, token signed for another user, expired
      token (`now` in the past via `signDeviceCookie({... now})`), token whose `passwordChangedAt` differs from
      the row (simulates a password change / admin reset), garbage `'x'`, 2000-char value.
   d. Never bypasses A: valid header, A.points wrong passwords for Y → next attempt (even with the correct
      password) → 429.
   e. 401 / 429 / `login_disabled` responses have NO `deviceToken` field.
   f. No header at all: the existing tests still pass unchanged (old clients).
3. GREEN. `device-cookie.ts`: export `DEVICE_HEADER_NAME = 'x-orqafy-device'` and `readDeviceHeader`.
   `route.ts`: `const deviceCookie = readDeviceHeader(req) ?? undefined;` → spread into the `attemptPassword`
   input exactly as `web-login.ts` does. On `ok`: `const { config } = deps` (build deps once:
   `const deps = createPrismaAttemptDeps(prisma)`), then `signDeviceCookie(config.keyring, { userId,
   passwordChangedAt, days: config.deviceCookieDays })` and return `{ token, deviceToken, user }`. Update the
   header comment (one line: header in, field out, B/B2-only bypass per D-41). No other behaviour change.
4. Verify: `pnpm --filter @orqafy/web test`, `pnpm --filter @orqafy/web typecheck`, `pnpm --filter @orqafy/web lint`
   all exit 0. Prove a red→green: before step 3 the new cases fail (paste the failing names).
   **FAIL branch:** if any command fails, or if you cannot show the red run, STOP and report BLOCKED with the
   output. Do not loosen assertions or touch `engine.ts`/`config.ts`. If the engine looks like it needs a
   change, stop and report why.
5. Commit: `feat(auth): mobile login accepts/issues trusted-device token (ORQ-74)`. Body: blast radius = mobile
   login route + device-cookie helper; engine unchanged.

### T2 [P] — Mobile: store + send the device token (worker, Sonnet)
Skills: `test-driven-development`, `fullstack-dev-skills:secure-code-guardian`, `context7` (expo-secure-store).
Same repo/branch/commit rules as T1. If T1 is running in parallel, use a git worktree
(`superpowers:using-git-worktrees`) or coordinate so the two commits do not collide; files do not overlap.
Files: `apps/mobile/src/auth/token-store.ts`, `apps/mobile/src/auth/auth.ts`, NEW `apps/mobile/src/auth/auth.test.ts`.
Read: `apps/mobile/src/auth/AuthContext.tsx`, `apps/mobile/vitest.config.ts`, `apps/mobile/src/geofence/arming.teardown.test.ts` (vi.mock pattern).
1. Confirm with context7 + `apps/mobile/node_modules/expo-secure-store/build/*.d.ts` that
   `WHEN_UNLOCKED_THIS_DEVICE_ONLY` exists in the installed version. If it does not, STOP and report.
2. RED: `auth.test.ts`, `vi.mock('./token-store', ...)` with `saveToken`, `clearToken`, `getDeviceToken`,
   `saveDeviceToken` as `vi.fn`; stub `globalThis.fetch`. Cases:
   a. Stored device token → the fetch request has header `X-Orqafy-Device: <it>`.
   b. `getDeviceToken` → null → no such header.
   c. 200 with `deviceToken: 'd1'` → `saveDeviceToken('d1')` called once and the bearer is saved.
   d. 200 without `deviceToken`, or with a non-string, empty or > 1024-char value → not saved, login resolves.
   e. `saveDeviceToken` rejects → login still resolves with the user.
   f. 401 → `AuthError('Invalid credentials')`, `saveDeviceToken` not called. 429 → `AuthError('Login failed')` (unchanged).
   g. `logout()` calls `clearToken` and never touches the device token.
3. GREEN. `token-store.ts`: `export const DEVICE_TOKEN_KEY = 'orqafy.mobile.deviceToken'`;
   `saveDeviceToken(v)` → `setItemAsync(DEVICE_TOKEN_KEY, v, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY })`
   wrapped in try/catch (swallow); `getDeviceToken()` → try `getItemAsync` / catch → null. Comment: not a
   credential, survives sign-out by design (D-41/ORQ-74), only skips the per-network lock.
   `auth.ts`: read the device token before fetch (a read failure → no header); add the header when non-null;
   after the bearer `saveToken`, save `data.deviceToken` if it is a string of length 1..1024. Do not change the
   `AuthError` messages.
4. Verify: `pnpm --filter @orqafy/mobile test`, `pnpm --filter @orqafy/mobile typecheck`,
   `pnpm --filter @orqafy/mobile lint` exit 0, with the red run shown first. **FAIL branch:** same as T1. Report
   BLOCKED with output. Never mock away the assertion under test.
5. Commit: `feat(mobile): persist and send trusted-device token at login (ORQ-74)`.

### T3 — Docs + bookkeeping (worker, Sonnet; after T1 + T2 are green)
Skills: none special (`humanize` not needed, internal docs). Files:
- `docs/DECISIONS_LOG.md` D-41. In "Deviations", replace the clause "mobile has no device token yet, so B can
  lock a CGNAT carrier IP for mobile (follow-up);" with "mobile carries the same signed device value as an
  `X-Orqafy-Device` header (ORQ-74);". Append: `**Implementation note (2026-12-18, ORQ-74, [HOW]):** the mobile
  login returns \`deviceToken\` (the same signed value and keyring as \`orq_td\`); the app stores it in SecureStore
  (\`WHEN_UNLOCKED_THIS_DEVICE_ONLY\`) and sends it as \`X-Orqafy-Device\` on login only. Same scope: bypasses B/B2
  only, 90 days, bound to user id + passwordChangedAt; sign-out keeps it (not a credential).`
- `docs/TASK_QUEUE.md`: the ORQ-69 follow-up line → ✅ with the commit SHAs. `docs/CHANGELOG_AI.md`: entry with `[CLAUDE_CODE]`.
- Verify: `git diff --stat` shows only these 3 docs files. Commit `docs(auth): ORQ-74 device token recorded in D-41`.

### T4 — Checker (Haiku), after T1-T3
Run and report PASS/FAIL with the tail of each output: `pnpm --filter @orqafy/web test`,
`pnpm --filter @orqafy/web typecheck`, `pnpm --filter @orqafy/web lint`, the same three for `@orqafy/mobile`,
`git log --format='%H %s%n%b' main..HEAD | grep -ciE 'co-authored-by|claude-session|generated with'` (PASS = 0),
`git diff main --stat` (PASS = only the files in the blast-radius table + this plan). One re-check after fixes;
a third failure goes back to the PM.

## Risks

- **Shared phone / field-crew handset:** one slot per install. When user B signs in on A's phone, A's token
  is "foreign" → B gets normal limits once, then B's token replaces A's. Same as the web cookie. See owner Q1.
- **Token exfiltration:** a stolen token only skips the IP lock for that one account. The attacker still needs
  the password, and A (5/30 min per account+IP), C1 (10/h) and C24 (50/day) still apply. Same exposure as the
  web cookie, accepted in D-41.
- **Precision of `passwordChangedAt`:** `pca` compares ms epoch. Prisma `DateTime` round-trips ms, and the web
  cookie has relied on this since ORQ-69. Test c covers a changed value.
- **SecureStore constant on SDK 54:** the docs looked up are for "latest". T2 step 1 verifies the installed `.d.ts`.
- **Android backup:** expo-secure-store auto-excludes its prefs from Auto Backup when the app has no custom
  backup config (Expo docs). The app has none, so the token does not follow a restore.
- **Mobile 429 UX (pre-existing, not this task):** `auth.ts` maps any non-401 to `'Login failed'`, so
  `app/login.tsx` shows "Could not reach the server" on a lock or on `login_disabled`. That goes against the
  D-41 UX line for mobile. See owner Q2.
- **Live check locks the dev IP:** the PM live check trips B for localhost for 30 minutes on the dev stack. Run
  it last or flush the Valkey `login:*` keys afterwards.

## Proof / verify per step

| Step | Proof |
|---|---|
| T1 | Red list, then green `@orqafy/web` test/typecheck/lint output. Cases a-f named in `route.test.ts`. |
| T2 | Installed `.d.ts` grep for `WHEN_UNLOCKED_THIS_DEVICE_ONLY`. Red, then green `@orqafy/mobile` test/typecheck/lint. |
| T3 | `git diff --stat` (3 docs files). |
| T4 | Checker PASS table. |
| PM final | Live on dev `:56483`. (1) `curl` a good mobile login → body has `deviceToken`. (2) 30 bad logins on throwaway emails from localhost. (3) Good login without the header → 429. (4) Same with `-H 'X-Orqafy-Device: <token>'` → 200. (5) A forged header → 429. Device E2E: NOT tested on a phone (no hardware in this seat). Say so in the report. |

## Review

T1 4dec854, T2 c15cbae, T3 220d594. Checker PASS 8/8 (web 485+1 skip, mobile 169, typecheck/lint green, diff scope exact). PM live check on dev :56483 PASS: good login → 200 + deviceToken; 32 bad logins → IP 429; good login no header 429, valid header 200, forged 429, oversized 429. NOT tested on a phone (no hardware).

## Questions for the owner

1. **Shared phones:** should one phone remember the trusted device for several users (for example a crew
   handset), or only the last person who signed in? **Recommendation:** last person only, the same as the web
   browser cookie. It is simpler, and a second user only gets the normal limits until their own first sign-in
   on that phone.
   **Answer (owner, 2026-12-18):** recommendation accepted: last signed-in user only.
2. **Mobile lock message (found while planning):** today the app shows "Could not reach the server" when an
   account or network is locked, or when password sign-in is turned off. D-41 says mobile should show "ask an
   administrator to reset your password" and the wait time. Fold that fix into ORQ-74 or log it as a separate
   task? **Recommendation:** separate task (ORQ-75). It is a UI change with its own copy, and ORQ-74 stays a
   pure security change.
   **Answer (owner, 2026-12-18):** recommendation accepted: separate task ORQ-75.
