# IMPLEMENTATION_MAP

Status of areas touched by tasks (disposable derivation; PRODUCT.md is the contract).

## Login throttling (ORQ-69, D-41) — built, PARTIAL until PM live check

| Area | Where | Status |
|---|---|---|
| Throttle engine (A/B/B2/C1/C24/G, one bcrypt, never fail-open) | `apps/web/src/server/login-throttle/engine.ts`, `keys.ts`, `config.ts` | done |
| Client IP from a forge-proof source | `login-throttle/client-ip.ts`, `apps/web/server.mjs` | done |
| Trusted-device cookie (skips B/B2 only) | `login-throttle/device-cookie.ts` | done |
| Engine adapter (Prisma, bcrypt, audit, `passwordLoginDisabledAt`) | `login-throttle/prisma-deps.ts` (single adapter) | done |
| Web credentials login wrapper | `app/api/auth/[...nextauth]/route.ts`, `login-throttle/web-login.ts`, `app/login/login-error.ts` | done (`login_disabled` code) |
| Mobile login | `app/api/mobile/login/route.ts` | done (`login_disabled` code); no device token yet (follow-up) |
| Change password | `server/routers/auth.ts` | done |
| Admin unlock / reset clears C24 | `server/routers/users.ts` | done |
| Store (memory + Valkey) | `server/rate-limit.ts` (login helpers removed; photo limiter kept) | done |
| CI gate | `scripts/check-auth-route-inventory.sh`, `.github/workflows/ci.yml` | done |
| Live check | plan task 10 | pending (PM) |
