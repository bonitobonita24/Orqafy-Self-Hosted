# ORQ-68 — Replace MinIO with a pullable S3-compatible store

Board: ORQ-68 (raw id `cmw82jqzr018k01mpbil8tmsd`). Author: architect, 2026-11-09. Status: **PLAN — awaiting PM approval.**
Local only, HARD HOLD (no push, no deploy). Public AGPL repo: never commit `.ai_prompt/`, `AI/`, `starter/admincn/`, `.env.*`.

## Context (verified 2026-11-09)

- `docker pull minio/minio:*` / `minio/mc:*` → "pull access denied"; `quay.io/minio/minio:latest` → 401;
  `bitnami/minio:latest` → not found. Dev runs only from a 14-month-old cached `minio/minio:latest`. A fresh
  host or a customer install (D-3 Compose bundle) cannot pull MinIO.
- Upstream status (third-party sources, primary MinIO announcement not fetched — treat dates as approximate):
  free images/binaries stopped ~2025-10-23 ([Chainguard](https://www.chainguard.dev/unchained/secure-and-free-minio-chainguard-containers),
  [Gigazine](https://www.gigazine.net/gsc_news/en/20251023-minio-stops-distributing-free-docker-images));
  maintenance mode 2025-12-03, repo archived 2026 ([linuxiac](https://linuxiac.com/minio-ends-active-development/),
  [vonng](https://blog.vonng.com/en/db/minio-resurrect/)).

### S3 surface the app actually uses (inventory)

`packages/storage/src/s3-adapter.ts` (`@aws-sdk/client-s3` + `s3-request-presigner` **3.1127.0** installed):
PutObject (Body = Buffer/string, ContentType, user Metadata) · GetObject (`transformToByteArray`) · HeadObject ·
DeleteObject · ListObjectsV2 (Prefix, single page, no continuation) · presigned PUT/GET (`getSignedUrl`).
Path-style always (`forcePathStyle: true` in both env mappers). Error mapping relies on `err.name` ∈
{`NotFound`, `NoSuchKey`}. **Not used:** multipart, CopyObject, CreateBucket, versioning, object lock.
SDK ≥3.729 sends flexible checksums (CRC32) by default — this matters (see Risks R1).

Call sites: `apps/web/src/app/api/media/route.ts` (put), `api/media/[id]/route.ts` (get), `api/photos/route.ts`
(put), `api/photos/[id]/route.ts` (get), `server/routers/documents.ts` (objectExists, deleteObject),
`packages/jobs/src/worker.ts` (OCR get). **Presigned URLs are minted nowhere in the app** — transport is
server-proxied (`apps/web/src/server/storage.ts` header). Presign stays in the adapter for D-27 (R2).

### Candidates — pull test (empty `DOCKER_CONFIG`, i.e. no login) + live contract probe

Probe = scratch script exercising every op above with the repo's installed SDK, default checksum settings
vs `requestChecksumCalculation/responseChecksumValidation: 'WHEN_REQUIRED'`. Idle RAM from `docker stats`.

| Image | Anonymous pull | License | Probe (default / WHEN_REQUIRED) | Idle RAM | Notes |
|---|---|---|---|---|---|
| `versity/versitygw:latest` (v1.10.0) | ✅ 117 MB | Apache-2.0 | 15/15 / 15/15 | ~38 MiB | Objects = plain files on a POSIX dir; `--sidecar` metadata dir for FS without xattrs (NFS); image has a shell |
| `dxflrs/garage:v2.5.0` | ✅ 97 MB | AGPL-3.0 | **12/14** (presigned PUT `InvalidDigest`) / 14/14 | ~9 MiB | `server --single-node --default-bucket` + `GARAGE_DEFAULT_{ACCESS_KEY,SECRET_KEY,BUCKET}` = no init container; key format `GK`+24 hex / 64 hex |
| `rustfs/rustfs:latest` | ✅ 419 MB | Apache-2.0 | 15/15 / 15/15 | ~220 MiB | 1.0 GA ~2026-09 per secondary sources ([linuxiac](https://linuxiac.com/rustfs-1-0-s3-compatible-object-storage-reaches-ga/)) — young |
| `chrislusf/seaweedfs:latest` | ✅ 1.08 GB | Apache-2.0 | **13/15** / 15/15 | ~320 MiB | Probe ran without S3 auth config; heaviest |
| `pgsty/silo:latest` (MinIO fork) | ✅ 230 MB | AGPL-3.0 | 15/15 / 15/15 | ~72 MiB | Drop-in (same env/`mc`); community fork, "no new features, CVE tracking, not an SLA" ([silo.pigsty.io](https://silo.pigsty.io/_print/blog/)) |
| `cgr.dev/chainguard/minio:latest` | ✅ 236 MB | AGPL-3.0 (MinIO) | 15/15 / 15/15 | ~160 MiB | Free tier = `latest` only; version tags need paid access ([Chainguard](https://www.chainguard.dev/unchained/secure-and-free-minio-chainguard-containers)) — unpinnable for a customer bundle |
| `bitnamilegacy/minio` | ✅ | — | not probed | — | 17 months old, frozen — rejected |
| `minio/minio`, `quay.io/minio/minio`, `bitnami/minio` | ❌ | — | — | — | Unpullable |
| Ceph RGW | not tested | LGPL | — | — | Too heavy for desktop-as-server (R8 sizing) |

Baseline: cached `minio/minio:latest` passed 15/15 with default checksums.

### Decision

**Primary: Versity S3 Gateway, `posix` backend, pinned `versity/versitygw:v1.10.0`.**
1. Pullable anonymously, Apache-2.0 (no licence interaction with our AGPL bundle), small (~38 MiB idle).
2. 15/15 on the real adapter surface **with default SDK settings**.
3. Best fit for R-2 / the NAS deployment: objects are ordinary files under one directory, so the NAS NFS mount
   *is* the bucket. MinIO-on-NFS was an open caveat in `docs/planning/R2_NAS_STORAGE.md`; a POSIX gateway is the
   intended use. `--sidecar` keeps Content-Type/metadata when the NFS export has no xattr support.
4. Bucket bootstrap = `mkdir -p <root>/<bucket>` in the service entrypoint (image ships `sh`) — no `mc`, no init container.
5. Keeps D-27: R2 stays the same `S3StorageAdapter` code path; only the self-hosted server changes.

**Fallback: Garage `dxflrs/garage:v2.5.0`** (AGPL-3.0, ~9 MiB, built-in single-node + default bucket/key).
Requires R1 fix (WHEN_REQUIRED). Opaque chunk store; SQLite metadata dir must sit on local disk — NFS data_dir
is **unverified**. Use if Versity fails W2/W4 verification or NAS tests.
**Stopgap only:** `pgsty/silo` (zero-code drop-in) if the cutover must slip; single-maintainer fork.

## Goal / done-definition

Dev (and, by extension, the future customer bundle) uses Versity in place of MinIO. DONE when **all** hold, each with evidence:
1. **Clean-host pull:** with an empty `DOCKER_CONFIG` and the storage image removed from the local cache, every image in
   `docker compose … config --images` for the dev bundle pulls successfully (log captured).
2. **Bucket bootstrap:** a brand-new empty volume, started under a throwaway compose project name, exposes bucket
   `${S3_BUCKET}` with zero manual steps (ListObjectsV2 on it returns 200).
3. **Real-app flows** against the running dev app (Playwright, `--isolated`, headless): photo upload + download, document
   upload + download + delete, OCR worker reads a stored document (worker log shows the getObject succeeded).
4. **Presigned flows:** presigned PUT then GET verified against the dev store by the new contract test (the app itself
   mints no presigned URLs — grep evidence recorded).
5. **Tests green:** `pnpm --filter @orqafy/storage test`, `pnpm --filter web test`, `pnpm --filter @orqafy/jobs test`,
   `pnpm typecheck` (or `turbo run typecheck`), lint; plus the new contract test against the live store.
6. **Dev data migration:** objects in volume `orqafy_dev_minio` copied to the new store, `rclone check` reports 0
   differences; old volume left in place (not deleted) until the owner says so. (Dev data is non-customer, but it is
   migrated rather than declared throwaway because the cached MinIO image is still available to read it.)
7. No `minio` reference left in dev compose, `.env.example`, `tools/dev-smoke.sh`, READMEs; `docs/PRODUCT.md` edit
   **proposed** (human-owned, Rule 1), not applied.

## Files touched + blast radius

| File | Change | Consumers / blast radius |
|---|---|---|
| `packages/storage/src/s3-adapter.ts` | S3Client gets `requestChecksumCalculation: 'WHEN_REQUIRED'`, `responseChecksumValidation: 'WHEN_REQUIRED'` | Every storage call (web + worker). Also R2 (D-27): R2 accepts both modes, change is permissive. |
| `packages/storage/src/s3-adapter.contract.test.ts` (new) | Live contract test, `describe.skipIf(!process.env.S3_CONTRACT_ENDPOINT)` | Test only; skipped in CI (no store there). |
| `deploy/compose/dev/docker-compose.infra.yml` | add `s3` (Versity), then remove `minio` + `minio-init`; volume `orqafy_dev_s3` | Dev infra; `tools/dev-smoke.sh` probes; `start.sh`. |
| `deploy/compose/dev/docker-compose.app.yml` | app + worker `S3_ENDPOINT: "http://s3:7070"`, keys from `S3_ACCESS_KEY`/`S3_SECRET_KEY`; add `depends_on: s3 (service_healthy)` | App + worker containers (Rule 39: rebuild both). |
| `.env.example` | `MINIO_*` → `S3_PORT`, drop `MINIO_CONSOLE_PORT`, `S3_ENDPOINT=http://localhost:<s3-port>` | Every new dev setup. `.env.dev` (gitignored) updated locally, **never committed**. |
| `tools/dev-smoke.sh`, `deploy/compose/start.sh` (comment), `deploy/compose/dev/README.md`, `README.md`, `inputs.yml` (`storage:` line + port comment) | rename / reword | Docs + smoke script. |
| `docs/DECISIONS_LOG.md` (D-40), `docs/CHANGELOG_AI.md`, `docs/planning/R2_NAS_STORAGE.md` (addendum), `docs/TASK_QUEUE.md`, `docs/memory/lessons.md` | governance | Docs only. |
| `docs/PRODUCT.md` | **proposal text only** in the PM report (MinIO → "S3-compatible store (Versity S3 Gateway)") | Owner applies. |

Not touched: `apps/web/src/server/storage.ts`, `packages/jobs/src/runtime-deps.ts` (env names unchanged:
`S3_ENDPOINT/S3_ACCESS_KEY/S3_SECRET_KEY/S3_BUCKET`), `.github/workflows/ci.yml` (no S3 service), the local-disk adapter.

## Worker tasks

Order: W1 ∥ W2 → W3 → W4 → W5 ∥ W6. **W3 and W4 stop/restart this project's own running dev containers — PM gives an
explicit go before dispatching them** (owner may have a pane on the stack). Scope every container command by
`--filter label=com.docker.compose.project=orqafy_dev`; never touch other projects' containers.

Shared rules for every worker (they do not see the global rules):
- Branch `feat/orq-68-s3-store` (create from `main` if absent; W1 and W2 can run in separate git worktrees, PM merges).
  Conventional Commits, **no** `Co-Authored-By`/`Claude-Session`/"Generated with" lines. Never push, never deploy.
- Never commit `.env.*`, `.ai_prompt/`, `AI/`, `starter/admincn/`. Read `CLAUDE.md` first.
- Library/CLI facts come from `context7` (or the tool's own `--help`), never memory. If a needed tool/skill is missing,
  STOP and report. Fail closed: if the verify output named below is absent, report BLOCKED with what is missing.

### W1 [P] — SDK checksum hardening + live contract test
Skills: `test-driven-development`, `context7` (`/aws/aws-sdk-js-v3`: `requestChecksumCalculation`).
1. Add `packages/storage/src/s3-adapter.contract.test.ts` (vitest). Skipped unless `S3_CONTRACT_ENDPOINT`,
   `S3_CONTRACT_ACCESS_KEY`, `S3_CONTRACT_SECRET_KEY`, `S3_CONTRACT_BUCKET` are set. Through `S3StorageAdapter`
   (forcePathStyle true) cover: putObject (contentType + metadata) → getObject body/contentType equal; 12 MiB
   buffer round-trip byte-equal; objectExists true/false; getObject missing → `ObjectNotFoundError`; listObjects
   prefix returns exactly the written keys; presigned upload URL → `fetch` PUT 2xx → presigned download URL →
   `fetch` GET body equal; deleteObject → objectExists false. Use a unique key prefix per run and clean up.
2. Red first: start a throwaway Garage (`dxflrs/garage:v2.5.0`, `server --single-node --default-bucket`, minimal
   toml with `rpc_secret`, `replication_factor = 1`, `db_engine = "sqlite"`, port 127.0.0.1:39900, keys `GK`+24 hex /
   64 hex via `GARAGE_DEFAULT_*`, container name `orq68_w1_garage`) and show the presigned test FAILS (`InvalidDigest`).
3. Green: set `requestChecksumCalculation: 'WHEN_REQUIRED'` and `responseChecksumValidation: 'WHEN_REQUIRED'` in the
   `S3Client` constructor in `packages/storage/src/s3-adapter.ts` (one-line comment: why — non-AWS servers reject the
   empty-body CRC32 the presigner hoists). Re-run → all pass. Remove the throwaway container.
Verify: test output red→green captured; `pnpm --filter @orqafy/storage test` and typecheck green; without the env
vars the contract suite reports skipped (not failed). Commit `fix(storage): send S3 checksums only when required + live contract test`.

### W2 [P] — Add Versity `s3` service alongside MinIO (no cutover yet)
Skills: `docker-expert`, `context7`/`versitygw --help` for flags.
In `deploy/compose/dev/docker-compose.infra.yml` add service `s3`: image `versity/versitygw:v1.10.0` (confirm tag pulls
with empty `DOCKER_CONFIG`; if the tag name differs, use the exact v1.10.0 tag published), `container_name: orqafy_dev_s3`,
`restart: "no"`, env `ROOT_ACCESS_KEY: ${S3_ACCESS_KEY}`, `ROOT_SECRET_KEY: ${S3_SECRET_KEY}`, entrypoint
`/bin/sh -c "mkdir -p /data/objects/${S3_BUCKET} /data/meta && exec <versitygw binary path> posix --sidecar /data/meta /data/objects"`
(find the binary path with `docker inspect` / `which versitygw`), port `127.0.0.1:${S3_PORT}:7070`, volume
`orqafy_dev_s3:/data`, network `orqafy_dev_net`, healthcheck using a tool present in the image (check `wget`/`curl`;
an unauthenticated GET returning any HTTP status counts as up), declare volume `orqafy_dev_s3` with `name:`.
Leave `minio`/`minio-init` untouched. Add `S3_PORT=<s3-port>` to `.env.example`; locally set `S3_PORT` in `.env.dev`
to a free port (e.g. 56481 if unbound — check `ss -ltn`) — `.env.dev` is never committed.
Start only this service: `docker compose -p orqafy_dev --env-file .env.dev -f deploy/compose/dev/docker-compose.db.yml -f deploy/compose/dev/docker-compose.infra.yml up -d s3`
(match how `deploy/compose/start.sh` composes files). Verify: healthy; run W1's contract test (if W1 not merged yet, run
`/home/me/.cache/claude-tmp/claude-1000/-home-me-UbuntuDevFiles-1-COMPANY-DEV-Orqafy-Self-Hosted/f258f946-bd98-42f7-ba2b-1635ef9b9661/scratchpad/s3probe/probe.cjs <endpoint> <ak> <sk> <bucket> 0`)
→ all PASS. Commit `feat(dev): add Versity S3 gateway service alongside MinIO`.

### W3 — Migrate dev objects MinIO → Versity (needs W2; PM go required)
Skills: `docker-expert`, `context7` (rclone S3 remote env config).
Run one-shot `rclone/rclone:latest` on network `orqafy_dev_net` with remotes from env only (no config file with secrets on
disk): `RCLONE_CONFIG_SRC_TYPE=s3 RCLONE_CONFIG_SRC_PROVIDER=Minio RCLONE_CONFIG_SRC_ENDPOINT=http://minio:9000` +
MinIO root creds from `.env.dev`; `DST` = `Other`, `http://s3:7070`, `S3_ACCESS_KEY/S3_SECRET_KEY`. `rclone sync src:$S3_BUCKET dst:$S3_BUCKET`
then `rclone check src:$S3_BUCKET dst:$S3_BUCKET`. Pass secrets via `--env-file` or `-e VAR` reading from the shell, never on a
logged command line. Verify: `rclone check` "0 differences", object counts equal (print both). Do NOT delete `orqafy_dev_minio`
volume. No commit unless a helper script is added (`tools/migrate-minio-to-s3.sh`, then commit `chore(dev): minio→s3 migration helper`).

### W4 — Cutover: app/worker to Versity, remove MinIO (needs W1, W3; PM go required)
Skills: `docker-expert`, `verification-before-completion`; Playwright via `qa-skills:smoke-tester` or `playwright-expert` (headless, `--isolated`).
1. `docker-compose.app.yml`: app + worker `S3_ENDPOINT: "http://s3:7070"`, `S3_ACCESS_KEY: ${S3_ACCESS_KEY}`,
   `S3_SECRET_KEY: ${S3_SECRET_KEY}`; add `s3: condition: service_healthy` to both `depends_on`.
2. Remove `minio` and `minio-init` services and the `orqafy_dev_minio` volume **declaration** (the Docker volume itself stays).
3. `.env.example`: remove `MINIO_PORT`, `MINIO_CONSOLE_PORT`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`; `S3_ENDPOINT=http://localhost:<s3-port>`.
   Mirror locally in `.env.dev` (not committed). `tools/dev-smoke.sh`: probe `s3` on `S3_PORT`, drop minio-ui.
   Update `deploy/compose/start.sh` comment, `deploy/compose/dev/README.md` (services, volumes, port table),
   `README.md` line ~50 and ~69, `inputs.yml` `storage:` + port comment. `grep -rni minio` over those files → only
   historical/doc-planning hits remain.
4. Bring up the stack the way `deploy/compose/start.sh` does; rebuild **app AND worker** (Rule 39). Stop the old
   `orqafy_dev_minio` container (project-label filter).
5. Real-app verify (dev app :56483, dev admin creds via `pb-cred exec --only orqafy-self-hosted-dev -- <cmd>`, never printed):
   upload a photo → view/download it; upload a document → download → delete; confirm the worker log shows OCR getObject
   success for the uploaded document (if the `ocr` profile is off, verify the worker `getObject` path with the jobs test
   and say so explicitly); open a pre-migration photo/document (proves W3 data). Screenshots → `screenshots/orq-68/`.
Verify: Playwright run green + screenshots + `docker ps` shows no minio container in project `orqafy_dev`; storage/web/jobs
tests + typecheck + lint green. Commit `feat(dev): switch object storage to Versity S3 gateway, drop MinIO`.

### W5 [P] — Clean-host pull + fresh-bootstrap proof (checker tier, after W4)
Agent: `checker`. Commands only, no edits.
1. `docker compose --env-file .env.dev -f deploy/compose/dev/docker-compose.db.yml -f deploy/compose/dev/docker-compose.infra.yml -f deploy/compose/dev/docker-compose.app.yml config --images`
   → list. For each image not built locally: with `DOCKER_CONFIG=<empty dir>`, `docker pull <image>`; for the Versity image
   first `docker image rm` its tag (only if no running container uses it; else pull by digest into a fresh tag). PASS = every pull exits 0.
   Report any other unpullable image (mailhog/pgadmin) as a separate finding.
2. Throwaway project `-p orq68_fresh` with a fresh named volume, `up -d s3` on another free port; list bucket `${S3_BUCKET}` via the
   contract test env → 200. Tear down `-p orq68_fresh` including its volume.
PASS/FAIL with logs.

### W6 [P] — Governance + lessons (after W4; docs-only, may commit on `main` per docs exemption or on the branch)
Agent: `worker`. Skills: none beyond reading `CLAUDE.md`.
`docs/DECISIONS_LOG.md` D-40 "Self-hosted object store = Versity S3 Gateway (posix), MinIO retired" (why: unpullable
upstream, probe table summary, Garage fallback, Silo stopgap); `docs/planning/R2_NAS_STORAGE.md` addendum (NAS mount =
Versity root, `--sidecar` for no-xattr NFS, NFS test still owed); `docs/CHANGELOG_AI.md` entry (CLAUDE_CODE); `docs/TASK_QUEUE.md`
ORQ-68 status; `docs/memory/lessons.md` 🔴 entry: "aws-sdk-js-v3 ≥3.729 presigned PUT hoists an empty-body CRC32 → Garage/SeaweedFS
reject with InvalidDigest; set requestChecksumCalculation WHEN_REQUIRED". Draft the `docs/PRODUCT.md` text change (lines ~208, ~246) in
the report for the owner — do NOT edit PRODUCT.md. Verify: `git diff --stat` shows only these docs.

## Risks

- **R1 — SDK flexible checksums.** Default SDK presigned PUT carries an empty-body CRC32; Garage and SeaweedFS reject
  it (observed `InvalidDigest`). Versity/MinIO tolerate it. W1 sets WHEN_REQUIRED so any backend (and R2) works.
- **R2 — NAS/NFS behaviour unproven.** Versity on an NFS mount (xattrs, rename atomicity, permissions/squash) not tested on
  the UGREEN NAS; `--sidecar` is the mitigation. Owed as a hardware test (same bucket as R-2's open caveat).
- **R3 — Pinning/supply chain.** Pin `versity/versitygw:v1.10.0` (later by digest for the customer bundle). Track Versity releases.
- **R4 — No web console.** MinIO's console (port 56477) disappears. Dev can browse via files in the volume or rclone. A customer-facing
  object browser, if wanted, is a `[WHAT]`.
- **R5 — Running dev stack.** W3/W4 restart this project's containers; owner's pane may be live → PM go gate. Never touch other projects.
- **R6 — Listing semantics.** `listObjects` is a directory walk on POSIX; fine at our scale, and the adapter reads only one page
  (pre-existing limit of 1000 keys — unchanged, noted).
- **R7 — Versity key format/permissions.** Root creds via `ROOT_ACCESS_KEY/ROOT_SECRET_KEY` env (observed working); existing
  48-char secrets assumed fine — W2 verifies.
- **R8 — Fact freshness.** Upstream MinIO dates and RustFS GA date come from secondary sources; Chainguard tag policy from their blog.
  The probe results and pull results are first-hand (2026-11-09).

## Proof / verify per step

| Step | Proof |
|---|---|
| W1 | Contract test red (Garage, InvalidDigest) → green; storage tests + typecheck green; suite skipped without env |
| W2 | `orqafy_dev_s3` healthy; contract test/probe all PASS against it; compose config valid |
| W3 | `rclone check` 0 differences; equal object counts; old volume still present |
| W4 | Playwright photo + document flows green with screenshots; pre-migration object opens; worker getObject evidence; no minio container; all tests/lint/typecheck green; `grep -rni minio` on touched files clean |
| W5 | Every bundle image pulls with empty `DOCKER_CONFIG`; fresh-volume bucket lists 200 |
| W6 | Diff limited to listed docs; PRODUCT.md proposal text in report |
| PM final | Open 2–3 screenshots, re-run the contract test once, read the branch diff |

## Review

- Writer ≠ reviewer (`review-policy.md`): W1–W4 reviewed by the architect against this plan (diff + rerun of the verify
  commands); W5 is the mechanical gate; PM does the final real-output check.
- Owner `[WHAT]` items (record in `PENDING_DECISIONS.md` if not answered at approval):
  1. Approve `docs/PRODUCT.md` wording change (MinIO → Versity S3 Gateway) — Rule 1, human-owned.
  2. Is a customer-facing object browser/console needed now that MinIO's console is gone? (Default: no.)
  3. Third-party component in the customer bundle: Versity (Apache-2.0) instead of MinIO (AGPL) — any branding/attribution
     preference for the bundle README/NOTICE? (Default: list it with licence in NOTICE.)
- No customer installs exist, so no customer data migration is in scope.
