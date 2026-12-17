# Decisions Log — Orqafy-Self-Hosted

Append-only record of every owner-confirmed `[WHAT]` decision. Newest at the bottom of each session
block. A decision lands here **and** in `docs/PRODUCT.md` before any code depends on it.
Open decisions live in `PENDING_DECISIONS.md`; they move here once answered.

---

## 2026-09-06 — Founding session

### D-1 · Stack and Kaneo's role
**Decision:** Build on the AIEF locked stack — Next.js · tRPC · Prisma · Auth.js v5 · Postgres ·
Valkey · BullMQ · MinIO→S3 · shadcn/ui. Kaneo (`usekaneo/kaneo`, MIT) is a **UI/UX and domain
reference only**; its Hono + Drizzle backend is not adopted.
**Why:** the fleet stack is where our leverage, conventions and reusable packages already are.
Adopting a second backend architecture for one app would fork our maintenance surface for no gain.

### D-2 · Licence and visibility
**Decision:** **AGPL-3.0, public repo.**
**Why:** AGPL's network clause is what protects commercial Orqafy — anyone reselling this as a SaaS
must publish their modifications, which removes the incentive to do so. Public is the point: this is
the free, open sibling.
**Consequence (hard):** the repo can never contain the AIEF framework files (`.ai_prompt/`, `AI/`)
or the paid AdminCN slice (`starter/admincn/`). Built *with* the framework, shipped *without* it.

### D-3 · Server install form
**Decision:** **Docker Compose first.** A native desktop installer (Tauri/Electron) is a later
track, not v1.
**Why:** Compose is the shortest path to a working desktop-as-server install and matches how every
other app in the fleet ships. Packaging a one-click installer is its own project.

### D-4 · v1 scope
**Decision:** **Phased.** v1 = project management + Drive-like file sync + geofenced notifications +
the mobile app. v2 = standalone invoicing, POs→inventory, company expenses, inventory chain-of-custody.
**Why:** the geofenced-task differentiator and the PM core are what make the product worth running.
The finance modules are large, well-understood, and can follow.

---

## 2026-09-06 — Resume session

### D-5 · Multi-tenancy shape
**Decision:** **Single-company install.** One organisation per install; **clients and projects are
first-class records** underneath it. No tenant model.
**Why:** the deployment target is one construction firm running its own server — a tenant dimension
would tax every query, every RBAC check and every schema table to serve a case that does not exist
in the self-hosted product. Tenancy can be layered on later if a hosted edition ever appears; the
reverse (removing tenancy once it is threaded through) is far more expensive.
**Consequences:**
- Schema carries **no `tenant_id`**. The root scope is the single organisation.
- RBAC is **role-per-user within the one org**, scoped down to projects — not the fleet's 3-tier
  tenant RBAC standard. That standard governs tenant-based Powerbyte apps; this is deliberately not
  one, and `~/.claude/library/tenant-rbac-standard.md` does **not** apply here.
- The fleet **universal login credentials** (tenant_manager / tenant_superadmin / tenant_admin) do
  **not** apply. This is a public AGPL product installed by third parties — seeding Powerbyte
  credentials into it would be a credential leak. First-run setup creates the owner's own admin
  account interactively.
- Diverges from commercial Orqafy's schema. Accepted: the two products are siblings, not forks.

### D-6 · Mobile distribution
**Decision:** **Sideload / self-build only.** No Play Store or App Store listing under Powerbyte.
**Why:** geofencing is the product's differentiator, and background-location justification is exactly
what store review scrutinises hardest — a generic self-hosted client pointing at a user-supplied
server is a known rejection risk. Self-build keeps the capability unconstrained and costs nothing.
**Consequences:**
- Expo config targets **local/EAS self-build**, not store submission. No store signing identities to
  manage under Powerbyte.
- **Android** is the primary mobile surface — APK built and distributed by the firm running the
  install. This is where site staff are.
- **iOS is the weak spot and must be stated honestly in the README:** without a store listing, iOS
  users need TestFlight or their own Apple developer account. There is no free, unlimited sideload
  path on iOS. Document it as a known limitation rather than implying parity.
- Revisit only if a hosted edition appears, which would change the review calculus.

---

## 2026-09-06 — Client platforms and remote-access hosting

### D-7 · Client platforms — desktop and mobile apps are in scope
**Decision:** Ship **installable client apps for Windows and macOS** (FennecNotes-style) **and mobile
apps for both Android and iOS**, alongside the web UI.
**Critically: the desktop app is a CLIENT ONLY.** The server is still installed via Docker Compose —
**D-3 stands and is not superseded.** The desktop app connects to a server; it does not bundle or
become one.
**Why:** site staff and office staff both need a first-class native surface. Geofencing already forced
a native mobile app (D-6); the desktop client makes file sync and project work feel like a real
application rather than a browser tab.
**Consequences:**
- Four client targets to build and keep in step: web, Windows, macOS, Android, iOS.
- Packaging, code signing and auto-update become real workstreams per desktop platform.
- Bundling a database or object store into the desktop app is explicitly **out of scope** — that was
  the "server as installer" option, and it was rejected.

### D-8 · One language, many frameworks
**Decision:** **TypeScript across the whole product.** Frameworks may differ per platform — Next.js
for web, an Expo/React Native app for mobile, a TypeScript desktop shell for Windows/macOS — but the
language is one.
**Why:** matches the Spec-Driven policy and keeps every developer able to work on every surface.
Shared types, shared validation, and shared domain logic across web, desktop and mobile.
**Consequences:**
- **Dependencies that force another language into OUR codebase are disfavoured.** Wrapping a
  third-party service through its API is fine (it is a black box); having to write PHP, Go or Python
  to extend it is not. This is what put R-3's Nextcloud pick back under review — deep modification of
  Nextcloud means PHP.
- Desktop shell choice must weigh this: an Electron-family shell stays TypeScript end to end, whereas
  Tauri brings a Rust toolchain for anything beyond the webview. Not yet decided — a `[HOW]` to settle
  when the desktop client is specified.

### D-9 · Remote access runs on a DEDICATED VPS, never the production box
**Decision:** Pangolin runs on its **own small VPS** (~2 vCPU / 2 GB, ~$4–6/mo). **Do not install it
on `Powerbyte-Hostinger`**, which already fronts production apps with its own Traefik.
**Why (evidence: `docs/planning/R1a_PANGOLIN_SIZING.md`):** Pangolin publishes host 80/443 and UDP
51820 and runs its own Traefik inside Gerbil's network namespace under a config provider it owns. The
only vendor-shaped way to share a host couples **every unrelated app's uptime to the WireGuard
process**. At $4–6/mo for a dedicated box, that blast radius is not worth taking.
**Consequences:**
- The existing 8 GB production VPS is **not** the target and stays untouched by this project.
- Two distinct questions must not be conflated: how *we* host our own install (a dedicated VPS), and
  what *third-party self-hosters* are told to do (their own VPS — ours can never serve them).
- **Mandatory in our bundle:** Newt ≥ 1.16.0 with `USE_NATIVE_MAIN_INTERFACE=true` and host
  networking. Without it, throughput has historically been ~1–6 MB/s single-stream, which would be
  crippling for a photo-and-file product. Must be throughput-tested before any customer install.
- **Never ship or reference the `ee-*` image** — the FCL licence forbids redistributing it. CE only.
- Known CE gap: **all audit/access logging is Enterprise-only.** If we need an access audit trail, it
  is ours to build at the application layer.

---

## 2026-09-06 — Sync engine, desktop shell, document AI

### D-10 · File sync — Nextcloud, driven by a hard read-only requirement
**Decision:** **Nextcloud**, because **per-user read-only file access is a hard product requirement.**
Some users must be able to view drawings, permits and contracts without being able to modify or
delete them, enforced server-side.
**Why:** this is the one capability Syncthing cannot provide. R-3b established that Syncthing's
folder authorisation IS a real server-side boundary (`lib/model/model.go:1982` — a modified client
cannot pull an unshared folder), correcting R-3's wrong claim that it had none. But sharing is
all-or-nothing per device: **there is no per-device read-only enforcement.** Given read-only is
required, Syncthing is out regardless of its other advantages.
**Costs accepted — recorded honestly, not glossed:**
- **No delta sync.** Nextcloud still has none. An edited 50 MB CAD file re-uploads in full. Over the
  relayed tunnel this is the expensive case, which makes the **Pangolin throughput tuning task
  (Newt ≥1.16.0 + `USE_NATIVE_MAIN_INTERFACE=true` + host networking) load-bearing, not optional.**
  On-site LAN use talks to the server directly and is unaffected.
- **~530 MB plus a second database** on the server, versus ~18 MB for the alternative.
- **PHP.** Acceptable only as a black-box sidecar wrapped through its API (D-8 permits this). If we
  ever find ourselves needing to *modify* Nextcloud, that is a signal to revisit this decision.
- **Superseded:** `docs/SEED_BRIEF.md` §4.4's Syncthing prior is formally retired.

### D-10a · OPEN CONSEQUENCE — the desktop sync client is now unresolved `[HOW→WHAT]`
R-3's original case for Nextcloud rested substantially on its **mature desktop client**. D-7 says we
ship our OWN Tauri client, so that asset is not automatically available. Three paths, none yet chosen:
- **(a) Bundle the official Nextcloud desktop client** alongside our app. GPL-2.0, compatible with our
  AGPL-3.0, least engineering — but the user installs and sees two applications.
- **(b) Implement WebDAV sync inside our Tauri client.** One app, full control, all TypeScript. Real
  work, and still delta-less because the limitation is Nextcloud's, not the client's.
- **(c) No desktop folder sync.** Our app is a project/file browser doing on-demand upload/download;
  users wanting a synced folder install the Nextcloud client themselves.
**Tracked in `PENDING_DECISIONS.md`. Must be settled before the desktop client is specified.**

### D-11 · Desktop shell — Tauri
**Decision:** **Tauri**, accepting roughly 50–300 lines of Rust confined to sidecar supervision.
**Why:** ~17 MB installer versus ~112 MB for Electron, and materially lower RAM per running client —
which matters for firms on poor rural connections and modest office hardware.
**Consequence:** a deliberate, contained exception to D-8. The Rust surface is boilerplate, written
once, and must be **documented as the sole non-TypeScript code in the product**. All UI and
application logic stay TypeScript. If the Rust surface ever grows beyond sidecar supervision, that is
a signal to revisit.

### D-12 · Document AI — feasible, and the licence-clean toolchain is now fixed
**Status:** feasibility settled (`docs/planning/R5_DOCUMENT_AI.md`); **phasing still an open `[WHAT]`.**
**Verdict:** **qualified yes** — free, self-hosted, CPU-only, licence-clean, and TypeScript-only in our
own code, **but only as a DB-matching-first pipeline.** An LLM-first design is not feasible on the
hardware these firms own.
**Key finding:** **L0 heuristics + L2 matching against our own records carry ~55–80% of the job with no
LLM at all.** Per-supplier template learning from a single human correction beats a small LLM on repeat
suppliers — and belongs in **v1, not v2**.
**Licence blockers found (these would have bitten us at ship time):**
- **Surya** — weights are OpenRAIL-M, free only under $5M revenue. **Not shippable** in our product.
- **Gemma** — pass-through use restrictions, and its HF repo is gated, so auto-download is impossible.
- **Llama** — Community License adds non-free terms for no benefit here.
- **Clean lane:** RapidOCR / Tesseract (Apache-2.0) + Ollama (MIT) + Qwen3-4B / Phi-4-mini
  (Apache-2.0 / MIT).
**Cost:** thin slice ≈ **3–4 weeks** (drop folder → OCR → full-text search → exact-ID auto-file →
review tray, no LLM). Full v1 ≈ **3–3.5 months**.
**Top risks:** the accuracy ceiling is informational, not technical — it is bounded by what the
documents actually contain; **one silent payroll misfile destroys trust permanently**, which is why
the confidence-gated review tray is non-negotiable; and RAM/CPU cost on a small firm's box.

---

## 2026-09-06 — v1 scope resolution (four decisions)

### D-13 · Document AI — thin slice in v1, full version later
**Decision:** the **thin slice ships in v1** (~3–4 weeks): drop folder → OCR → full-text search →
exact-ID auto-file → review tray. **No LLM.** The LLM layer and per-supplier template learning follow
once the v2 finance modules give richer targets to file into.
**Why:** delivers the drag-and-drop experience and searchable OCR'd documents immediately, at low risk,
while the highest-value auto-filing (invoices/POs/expenses) naturally waits for the modules that own
those records. Refines D-4 without moving its other v1 commitments.
**Consequence:** v1 depends only on the licence-clean OCR lane (RapidOCR/Tesseract); Ollama + the local
model are a v1.x/v2 addition, so v1's footprint stays small.

### D-14 · Desktop sync — headless Nextcloud client sidecar'd behind our UI
**Decision:** bundle **Nextcloud's headless/command-line sync client** and supervise it from the Tauri
shell (this is precisely what D-11's Rust sidecar-supervision surface exists for). The user sees **one
app**; we write no sync engine. Resolves D-10a.
**Why:** single-app experience without building or maintaining sync ourselves. GPL-2.0 headless client
is compatible with our AGPL-3.0.
**OPEN CAVEAT — must be verified before this is load-bearing:** the headless client is understood to be
**one-shot rather than a continuous daemon**, so continuous sync may require us to drive it on a
schedule or a filesystem watch. Queued as a feasibility check in `docs/TASK_QUEUE.md`. **If continuous
background sync proves impractical this way, the fallback is D-10a option (b)** — WebDAV sync in our
own client. Not a reopening of Nextcloud vs Syncthing; only *how* our client talks to Nextcloud.

### D-15 · Remote access — an add-on, not the v1 bar; mobile is offline-first
**Decision:** v1 targets a **LAN install with no VPS required.** Remote access (Pangolin on a dedicated
VPS per D-9) is a **documented, optional add-on.** The **mobile app is offline-first.**
**Why:** preserves the "free, runs on your own desktop" promise for the common case. Crucially,
**geofencing does not need remote access** — the phone caches its task list, evaluates the geofence
locally, and fires the notification with no server contact; photo uploads and task updates queue
offline and flush on WiFi. So the differentiator works LAN-only.
**Consequences:**
- **Offline-first is now a v1 design commitment, from the start** — cached tasks, local geofence
  evaluation, an outbound queue with conflict handling on reconnect. Retrofitting this later is
  expensive, which is exactly why it is committed now rather than deferred.
- Remote access, when a firm opts in, still carries the D-9 dedicated-VPS rule and the mandatory
  Pangolin throughput tuning.
- The no-VPS remote fallback (Traefik + Let's Encrypt + port-forward, where a routable IP exists)
  stays documented for the technically-capable.

### D-16 · Local-AI hosting — local-only default, bring-your-own-key opt-in
**Decision:** the document AI ships **local-only by default** — CPU models, free, private, no account,
no keys in our repo. A firm may supply **their own API key** in settings to raise accuracy; it is
**off by default** and gated behind a clear warning that documents then leave their server.
**Why:** the only model consistent with a public AGPL product and the self-hosted privacy promise. We
can never ship our own keys, and financial documents must not leave a firm's server without an
explicit, informed opt-in.
**Consequence:** BYO-key is a settings toggle, not a setup-time prompt — we do not nudge users toward
sending payroll and invoices off-site.

---

## 2026-09-06 — Planning Assistant interview (PRODUCT.md written)

### D-17 · Roles & RBAC shape
Architect and Engineer collapse into one **Project Manager** role (shared permissions). RBAC is
**predefined roles + custom permission-groups + per-user overrides** — finance visibility and the like
are permissions, not role-hardwired. A **permission builder is a v1 build item.** Single-org (no tenant
dimension, per D-5).

### D-18 · Client portal — v2, read-only + milestone sign-off
External clients get accounts in **v2**: read-only view of their own project (progress, milestones,
milestone photos, their invoices) plus **milestone sign-off/reject** (the one write action, notifies
the PM). Cannot see internal tasks, costs, other clients, or unshared files.

### D-19 · Geofence behaviour
**~3-minute dwell** inside the radius triggers; **re-alerts on every re-entry** (no quiet-hours in v1);
multiple tasks in one radius fire **one grouped** "N things to do here"; fires **only for the assigned
worker**. Tasks carry a **schedule**: required **active-from** date (arms the geofence) + optional
**active-until**. Evaluated **on-device, offline**. **Presence-only — no location history.**

### D-20 · Data sensitivity & DPA posture
**Payroll documents kept** as an AI filing category, treated as **SPI** (encrypted at rest,
finance-permission-gated, excluded from broad search); the app computes no payroll. **DPA mechanisms in
v1:** retention config, export/delete data-subject actions, access audit log (built at the app layer —
the sync/tunnel tools' own audit logging is enterprise-only). **Worker location is presence-only.**
Installing firm is the data controller; product provides the mechanisms. `gov_lgu_flag: false`; WCAG
2.2 AA a build target regardless.

### D-21 · Leave management — v1, scoped
**Leave management only** (apply / approve / balances / leave calendar) enters **v1**. Approver is
anyone granted the **`approve_leave`** permission (custom-group model). Attendance, timekeeping and
payroll processing stay **out of scope**. Reopens SEED_BRIEF §6's "Payroll/HR out of scope" narrowly —
leave only. Sick-leave reason optional, no required health detail (SPI care).

### D-22 · Realtime, maps, dashboard, mobile push
- **Realtime:** web is real-time (websocket board + notifications); mobile is offline-first,
  sync-on-reconnect.
- **Maps:** **Leaflet + OpenStreetMap** (no API keys, self-hostable) for task location+radius and site
  views. Kanban/Gantt/dropzone from **Kibo UI**; dashboard charts from **shadcn Chart (Recharts)**.
- **Home dashboard:** active projects %, my tasks due/overdue, recent site photos, unsorted-docs count,
  pending leave approvals, v2 finance strip.
- **Mobile push:** v1 = **foreground/websocket + on-device geofence/reminders** (no FCM/APNs
  dependency — stays self-hosted). Background push (UnifiedPush Android / APNs iOS) is **v1.x**.

### D-23 · Design identity
**Simple, uncluttered, user-friendly, common modern interface** (owner's explicit steer). Kaneo as
visual reference; shadcn/ui + Kibo UI; IBM Plex Sans + JetBrains Mono; neutral base + one accent.
Field pages Mobile First, admin/ops pages Mobile Ready.

### D-24 · Mockup approved + Phase-0-prep research resolved (2026-09-08)
- Owner **approved** the Phase 2.8 dashboard mockup (`docs/MOCKUP.jsx` / `mockup-dashboard.png`) — the
  design gate is cleared and **Phase 0 scaffold is unblocked**.
- Four pre-scaffold research tasks resolved, context7-grounded (cited + unverified flags): **R6** Expo
  background-geofencing verified (native-build-only, iOS 20-region cap, Enter/Exit-only → app-side dwell);
  **D-15** offline-first mobile design specced (cache + local geofence eval + outbound queue + reconnect
  conflict handling); **R7** Tauri packaging + minisign self-hosted auto-update + Rust sidecar surface;
  **D-14 RESOLVED** — `nextcloudcmd` is one-shot, so the Rust sidecar drives continuous sync (debounced
  fs-watch + timer), WebDAV-in-client as fallback.
- Three tasks remain **BLOCKED** on real hardware / a running stack / a live tunnel (geofence-over-tunnel
  latency, sync-engine resource cost, Pangolin throughput) — they gate a later phase, not Phase 0.

### D-25 · Phase 0 scaffold parameters (owner, 2026-09-08)
Resolves the four `[WHAT]`s from `docs/planning/PHASE0_SCAFFOLD_PLAN.md` §8, unblocking Phase 0 execution.
- **W-1 Breadth → WEB FIRST.** Scaffold `apps/web` to a running vertical slice first; `apps/mobile` (Expo)
  and `apps/desktop` (Tauri) shells come in later build waves.
- **W-4 UI baseline → INHERIT AdminCN LOCALLY, SHIP DERIVED shadcn output.** Framework default: AdminCN
  app-shell as local reference only; the public AGPL repo commits ONLY our own data-decoupled shadcn/ui
  code — no AdminCN paid-slice files in history.
- **W-2 Dev admin → SEED A DEV-ONLY ADMIN** (generated, in gitignored `CREDENTIALS.md`). Real installs
  still use interactive first-run, NO Powerbyte universal creds (D-5 preserved).
- **W-3 Framework tooling files → LOCAL-ONLY / HIDDEN.** `docs/tasks/phase4-part*.md`, `.clinerules`,
  `.mcp.json`, etc. are gitignored ("built with the framework, shipped without it").
- **Also (HOW, not owner-gated):** extend the asset guard BEFORE any framework seeding (plan task P0.1,
  covers `.github/skills/`, framework `scripts/*`, `.clinerules`, `.mcp.json`, `.vscode/`); override the
  Part-3 DB seed to the app's own role model + interactive first-run (plan R-4 / build-task B3).
- **`docker.publish: false`** (owner-confirmed) — ships as a Compose bundle; no registry image, no CI
  publish, no staging/prod.

### D-26 · Web UI baseline — plain shadcn/ui + Kibo (owner, 2026-09-08; supersedes D-25/W-4)
Web UI is built on **plain shadcn/ui + Kibo UI, Next.js-native** — NOT the AdminCN (shadcn/studio Pro)
starter, and NOT `marmelab/shadcn-admin-kit`.
- **shadcn-admin-kit evaluated + rejected on STACK FIT (not licence):** it is MIT ✅ but a react-admin
  (`ra-core`) client-side SPA using `dataProvider`/`authProvider` — it diverges from our locked Next.js +
  tRPC + Auth.js stack (D-1), is CRUD-admin-centric, needs custom tRPC/Auth adapters, and does nothing for
  the Expo mobile app. May harvest individual MIT components as inspiration only.
- **AdminCN (shadcn/studio Pro):** the owner HOLDS a paid shadcn/studio licence (valid for OSS + commercial
  apps), so *use* is not the issue. The owner nonetheless chose plain shadcn/ui + Kibo for the cleanest
  public-repo story (zero paid-slice dependency, fully MIT even locally). Standing safeguard regardless:
  a paid template's SOURCE is never committed to this public AGPL repo — only our own derived shadcn/ui code.
- Consistent with DESIGN.md D-23 (shadcn/ui + Kibo UI; Kaneo as visual reference). Governs the Phase-4
  web-UI build (plan §7 B4/B5). The Phase-0 local AdminCN seed is now an unused local reference (harmless,
  gitignored).

### D-27 · Commercial model — optional cloud-storage add-on on Cloudflare R2 (owner, 2026-09-08)
The app stays **free/OSS/self-hosted**; the ONLY paid offering is an **optional cloud-hosted storage add-on**
— subscribe to store assets in Powerbyte's cloud, **monthly tier by storage size**. Analysis:
`docs/planning/R9_CLOUD_STORAGE_PRICING.md`.
- **Backend = Cloudflare R2** (over AWS S3). This workload is EGRESS-HEAVY (firms re-view/download site
  photos + drawings); R2 egress is **$0** vs S3 ~$0.09/GB, making R2 **~2.5×–13× cheaper** (e.g. 1 TB @ 2×
  egress: R2 ≈ $15 vs S3 ≈ $199). Same code path as the MinIO→S3 storage abstraction (R-2). *(R2 rates
  verified official 2026-09-08; S3 rates secondary-source-corroborated — re-verify at build.)*
- **Tiers ratified (USD/mo):** Starter 25 GB **$3** · Team 100 GB **$6** · Business 250 GB **$12** ·
  Pro 500 GB **$19** · Scale 1 TB **$35** · Max 2 TB **$60**. Unlimited viewing/downloads (R2 egress free);
  margins 49–93%, cover a ~$10/mo VPS (÷ ~20 subs) + net profit. Overage ~$0.03–0.05/GB or upgrade-prompt.
- **Billing lives on Powerbyte's HOSTED control plane, NOT in the OSS app** — the app just points its
  storage backend at the subscriber's bucket; no payment gateway in the shipped product (reconciles the
  earlier `payment.gateway: none` — that holds for the self-hosted app itself).
- **Timing: POST-V1.** v1 ships the free self-hosted app; the storage subscription + billing control plane
  is a later monetization track. Captured as a post-v1 task in `docs/TASK_QUEUE.md`.

### D-22 (impl) · Realtime transport realized as tRPC v11 SSE, not WebSocket ([HOW], 2026-09-09)
D-22 (live board / notification updates) shipped over **tRPC v11 SSE (`httpSubscriptionLink`)**, riding the
existing Next.js fetch route handler (`app/api/trpc/[trpc]/route.ts`, `force-dynamic`) via a client
`splitLink`. This **supersedes the code's original `realtime.ts` comment** that envisioned a standalone Node
WS server (`@trpc/server/adapters/ws` + `applyWSSHandler`). Rationale (technical, [HOW]):
- `apps/web` is default App Router with **no custom server and no docker-compose app tier wired for a WS
  sidecar** — WS would need a second process + a new `ws` dependency; SSE needs neither.
- **Single-process self-hosted (D-3)** is the deployment target; SSE over the existing handler is sufficient.
- SSE is **same-origin fetch → Auth.js session cookies flow automatically** (a WS `createContext` would need
  bespoke cookie/session handling).
- **SCALE SEAM (POST-V1, not built):** the `realtimeBus` is an in-memory single-process singleton. A
  multi-instance deployment must back it with **Valkey pub/sub** (the BullMQ Valkey connection already exists;
  a pub/sub client would be added then). Recorded so a future scale-out doesn't silently break cross-instance
  realtime. Verified live two-client (`feat/web-realtime-sse` e3484e1).

## 2026-09-26 — Resume session

### D-28 · Field-staff site-photo upload permission (ORQ-23) (owner, 2026-09-26)
**Decision:** Option (a) — add a NEW narrow, task-scoped photo-upload path: a `photos.create` tRPC procedure
plus a narrow photo permission, so an assigned field worker can upload site photos ONLY against tasks they are
assigned to, without holding the broad `manage_files` permission. `manage_files` stays reserved for full
document management.
**Why:** Least privilege — field staff must capture evidence photos (core field workflow) but must not
edit/delete other people's documents.
- Rejected (b) assignee-check bypass on a photo-only endpoint — couples authorization to assignment logic with
  no auditable permission.
- Rejected (c) grant field staff `manage_files` — far too broad.
**Consequence:** Unblocks the mobile photo-capture piece (ORQ-23); build proceeds on `feat/mobile-photo-capture`.
**PRODUCT.md back-port candidate:** Roles & Permissions — field staff may upload site photos to their assigned tasks (D-28). Back-ported to PRODUCT.md 2026-09-27.

## 2026-09-27 — Resume session

### D-29 · Product branding for sidebar / login / favicon (ORQ-37) (owner, 2026-09-27)
**Decision:** Option (A) — Orqafy carries its **own product brand**. A distinct Orqafy product logo + favicon
are used for the sidebar, login screen, and favicon. The **Powerbyte** mark appears ONLY in the "Developed by
Powerbyte IT Solutions" white-label footer (per `~/.claude/rules/design-defaults.md` Entry 3).
**Why:** Orqafy-Self-Hosted is a distinct, customer-facing **AGPL-3.0 public product**. Applying the Powerbyte
*company* brand to the product's own chrome (sidebar/login/favicon) would misbrand the product. This scopes the
2026-09-21 official-Powerbyte-logo broadcast to the footer credit only, for this repo.
- Rejected (B) Powerbyte-branded everywhere — misbrands a public product.
- Rejected (C) defer — owner chose to resolve.
**Open sub-gate (asset source):** the repo has NO Orqafy product logo/favicon asset yet, and the commercial
Orqafy `logo.png` is a separate product (read-only reference, not to be lifted). The Orqafy-Self-Hosted logo
asset source is still to be settled with the owner before the UI wiring can proceed.
**Consequence:** No UI change lands until the asset source is decided; ORQ-37 stays open in TASK_QUEUE.md as
the asset-source sub-gate. HARD HOLD (local only).
**PRODUCT.md back-port candidate:** Branding — Orqafy uses its own product logo/favicon; Powerbyte mark only in
the footer credit (D-29). Back-ported to PRODUCT.md 2026-09-27.

### D-30 · Desktop track (R7a §7 Q1–Q3) (owner, 2026-09-27)
**Decision:**
- **Q1 timing:** the desktop track stays **DEFERRED (post-v1)**. First come on-device mobile verification, the
  Pangolin throughput test, geofence-over-tunnel, the security audit, and the sync-engine resource check.
- **Q2 UI reuse:** reuse `apps/web` inside the Tauri WebView — no separate desktop SPA.
- **Q3 auth:** Auth.js **cookie session, same origin** — the embedded web app keeps its normal session. A
  scoped token is added ONLY if native Rust code must call the Orqafy API directly. The Nextcloud sidecar
  authenticates separately.
**Parked:** Q4–Q7 (sync-engine confirmation, signing certs, release host, `notify_push`) stay in
`docs/planning/R7a_TAURI_WAVE_PLAN.md` §7 — they need hardware/certs/a release host.

### D-31 · First public release (owner, 2026-09-27)
**Decision:** Created the PUBLIC repo `bonitobonita24/Orqafy-Self-Hosted` (AGPL-3.0, per D-2) and pushed `main`
+ the annotated tag `v0.1.0` only (no other branches).
- **Preflight:** gitleaks clean (1 hit = a synthetic test fixture).
- **Published as-is:** one deleted `.playwright-mcp/` mockup snapshot from `f79db7c` remains in history. It
  holds only fictional mockup data already in `docs/MOCKUP.jsx`; a history rewrite would have misaligned 41
  local branches.
- **Evidence:** CI run 36286246150 green.

### D-32 · Audit fix scope (owner, 2026-09-27)
**Decision:** Fix every HIGH (H-1…H-5) and MEDIUM (M-1…M-5) finding from the 2026-09-27 Tier 1+2 security
audit — each on its own branch, verified locally, merged to `main` — then push as release **v0.1.1**. The owner
pre-authorized that push once gates are green and PM-verified. The 10 LOW items (L-1…L-10) go to the backlog.
**Source:** `test-artifacts/audit-2026-09-27/REPORT.md` (gitignored). Queue: `docs/TASK_QUEUE.md`.

### D-33 · M-4 production compose — repo stays dev-only (owner, 2026-10-10)
**Decision:** Audit fix M-4 splits in two. **M-4a (done):** every published dev-compose port binds to
`127.0.0.1` only — this removes the LAN-exposure risk the finding was about. **M-4b (scoped OUT of v0.1.1):**
do NOT author a production compose in this repo. The repo is deliberately **dev-only** (D-3; `deploy/compose/
start.sh` refuses any non-dev env), and the staging/demo/prod stacks are **Komodo-managed on the server**
(EC2-Komodo for staging/demo, Hostinger for prod — infra broadcast 2026-09-11). A production compose with the
correct Komodo/Traefik labels, image source, resource limits, and SOPS-sourced secrets is owned **server-side**,
not committed into this PUBLIC AGPL repo. Owner chose option (b): "keep the repo dev-only, scope out M-4b, merge
and push v0.1.1." **Consequence:** the v0.1.1 release ships the 9 verified audit fixes (H-1…H-5, M-1…M-3, M-4a,
M-5); M-4b is closed as will-not-do-in-repo. The OCR hmac constant-time polish remains an un-gated follow-up now
that H-4 is on `main`.

### D-34 · Residual dev-tooling CVEs with no upstream fix — risk accepted (agent [HOW], 2026-10-10)
**Context:** After the 2026-10-10 follow-up wave (ORQ-51 vite/vitest major upgrade + audit L-6/L-8/L-9
overrides), `pnpm audit --audit-level=high` on `main` reports **0 CRITICAL, 2 HIGH, 4 moderate** (was 3/6/11).
The 2 HIGH are both inside the **Expo mobile developer toolchain** and have **no patched release upstream**
(advisory "Patched versions: <0.0.0"): `node-forge` (GHSA-86w9-cpqp-85rv, via `expo > @expo/cli`) and `braces`
(GHSA-vfj7-8cjw-p6xm, via `expo > @expo/metro > metro-file-map > micromatch`).
**Decision — risk accepted: YES.** Neither package ships in any runtime artifact: the web app and worker images
have 0 fixable CRIT/HIGH in Trivy after ORQ-51 + L-10, and both paths execute only on a developer machine
during `expo` CLI / Metro bundling over trusted local input. A forced override to an unreleased-fixed major
risks breaking the Expo CLI with no security gain.
**Mitigation:** re-run `pnpm audit` on every dependency bump; when Expo ships a release pulling patched versions,
upgrade and drop this acceptance. Revisit at the next Expo SDK upgrade at the latest.

**Update 2026-10-31:** fixes now exist and are applied via root `pnpm.overrides` (`node-forge@<1.4.1` -> `^1.4.1`,
resolves 1.4.2, which also clears the formerly unpatched node-forge advisory; `undici@<6.29.1` -> `^6.29.1`;
`decode-uri-component@<0.5.1` -> `^0.5.1`). Same change bumps `next` to 15.5.28 (CRITICAL image-optimizer RCE).
The node-forge acceptance above is withdrawn; the `braces` item is not re-evaluated here. Remaining HIGH: zod (needs v4).

### D-35 · SEO posture — noindex everywhere; Lighthouse SEO gate N/A (agent [HOW], 2026-10-10)
**Context:** Phase 5 finding F-3 (Rule 35 SEO Foundation missing). Rule 35's adaptive baseline gives public
routes full SEO and private routes `noindex`. Orqafy-Self-Hosted is a single-org internal tool (D-5) installed
on an unknown, per-install domain; its only unauthenticated routes are `/login` and `/setup`, neither of which
should surface in search.
**Decision:** treat the whole app as private. `noindex,nofollow` on every route (root metadata default +
`X-Robots-Tag` header), `robots.txt` `Disallow: /`, empty sitemap, no JSON-LD. `/login` and `/setup` still carry
their own title/description/canonical/OpenGraph so shared links render a sensible preview. `metadataBase`
resolves from `NEXT_PUBLIC_APP_URL` → `AUTH_URL` → localhost; no hardcoded domain. Shipped `fb62748`.
**Consequence:** the Rule 35 Phase-5 hard gate (Lighthouse SEO ≥ 90) applies only to apps with a public-facing
surface — this app has none, so the gate is **N/A** (Lighthouse will, correctly, report "blocked from indexing").
If a public marketing/landing surface is ever added, it gets full Rule 35 SEO and the gate applies to it.

### D-36 · Audit L-3 — non-SPI document download scope: accept as designed (owner, 2026-10-11)
**Context:** Audit finding L-3 / ORQ-54. Any signed-in user can download any document NOT flagged SPI via
`/api/media/[id]` — which matches exactly what `documents.list` already surfaces to them. Options were
(a) accept as designed, (b) restrict download to the document's project assignees + oversight roles
(`view_all_projects`).
**Decision — option (a), accept as designed.** This is a **single-company install (D-5)**: non-SPI documents
are org-shared by design, and the Files list already shows every non-SPI document to every signed-in user, so
gating only the byte-download would be inconsistent, not more secure. SPI documents remain gated
(`isSPI`/`view_finances`). No code change.
**Consequence:** documented as intended behaviour; the SPI flag stays the single confidentiality boundary for
documents in v1. If a future install needs per-project document confidentiality, that is a new feature
([WHAT]), not a bug fix. PRODUCT.md back-port DRAFTED (`docs/planning/PRODUCT_BACKPORT_D36-38.md`) — awaiting owner paste (Rule 1); corrected 2026-10-31, the earlier "back-ported" note was wrong.

### D-37 · Password change / reset — add self-service + admin reset in v1 (owner, 2026-10-11)
**Context:** v1 (ORQ-55) had no password change or reset flow; the only password write was at user creation
(`users.create` / first-run `setup`). A user who forgot their password had no recovery path, and audit
finding **L-2** (revoke the 60-day mobile bearer token on password change) had nothing to hook into. Options:
(a) self-service "change password" + admin "reset password"; (b) admin reset only; (c) leave out of v1.
**Decision — option (a).** Add: (1) self-service **change password** for every signed-in user (requires current
password); (2) admin **reset password** gated on `manage_users`. Each password write bumps a new
`passwordChangedAt` timestamp that **invalidates older mobile bearer tokens** (bearer context rejects a token
whose issued-at predates `passwordChangedAt`) — this closes audit **L-2**. **No email-based reset** (LAN-first
install, no SMTP assumption); admin reset is the recovery path for a forgotten password. Deactivation continues
to revoke access via the existing per-request `isActive` re-check — not duplicated here.
**Consequence:** ORQ-55 unblocks and audit L-2 closes. Build on `feat/orq55-password-reset`, HARD HOLD.
PRODUCT.md back-port DRAFTED (`docs/planning/PRODUCT_BACKPORT_D36-38.md`) — awaiting owner paste (Rule 1); corrected 2026-10-31, the earlier "back-ported" note was wrong.

### D-38 · DPA wave v1 defaults — confirmed as built (owner, 2026-10-11)
**Context:** Phase 5 F-2 / ORQ-56. The v1 DPA mechanisms (ORQ-57) were built with conservative, reversible
defaults pending owner confirmation.
**Decision — confirm all four defaults as-is:**
(1) **Breach-notification path** — NOT built (not in PRODUCT.md/D-20; Rule 10 — do not infer). Optional later:
a minimal `breach_incident` audit action + DPO checklist page.
(2) **Retention categories** — `audit_log, notification, photo, document, completed_project, leave_request`;
0/absent = never auto-delete; SPI/payroll is never a retention category. The retention job ships **dry-run by
default**.
(3) **Erasure vs SPI/payroll documents** — **retain** (the controller's legal records); the uploader reference
is pseudonymized rather than the document destroyed.
(4) **Who can erase** — **admin-only** (`manage_users`); every user can self-export their own data.
**Consequence:** the ORQ-57 DPA build is ratified unchanged. PRODUCT.md back-port DRAFTED (`docs/planning/PRODUCT_BACKPORT_D36-38.md`) — awaiting owner paste (Rule 1); corrected 2026-10-31, the earlier "back-ported" note was wrong.

### D-39 · Document.size stays Int for v1 (owner, 2026-11-09)
**Context:** ORQ-67. `Document.size` is a 32-bit Int, capping a single upload at ~2.1 GB. Question was whether to
migrate Prisma + Zod to BigInt now in case of very large files (CAD/BIM, site video).
**Decision — keep `Document.size` as Int for v1.** Construction photos and documents are far below 2 GB; the
BigInt migration (Prisma schema + Zod, superjson handles bigint) is small and reversible later.
**Revisit trigger:** the first reported upload over 2 GB (CAD/BIM, site video) — then migrate to BigInt.
**Consequence:** ORQ-67 closed, no schema change. Source: owner, 2026-11-09.

### D-40 · Self-hosted object store = Versity S3 Gateway (posix), MinIO retired (owner go 2026-11-09)
**Context:** ORQ-68. `minio/minio` and `minio/mc` are no longer pullable (Docker Hub pull denied, quay.io 401,
bitnami gone); dev ran only from a 14-month-old cached image, so a fresh host or a customer Compose bundle (D-3)
could not start. Candidates were pull-tested anonymously and probed live against the exact S3 surface the app
uses (Put/Get/Head/Delete/ListObjectsV2 + presigned PUT/GET), default SDK checksums vs `WHEN_REQUIRED`.
Plan + comparison table: `docs/plans/ORQ-68-s3-store.md`.
**Decision — Versity S3 Gateway, `posix` backend, pinned `versity/versitygw:v1.10.0`** (Apache-2.0, 117 MB, ~38 MiB
idle, 15/15 probe with default SDK settings). Objects are plain files on a POSIX dir, so the NAS NFS mount can be
the bucket (R-2); `--sidecar` covers filesystems without xattrs. Bucket bootstrap = `mkdir` in the entrypoint, no
init container. MinIO removed from dev compose.
**Fallback:** Garage `dxflrs/garage:v2.5.0` (AGPL-3.0, ~9 MiB; needs the `WHEN_REQUIRED` checksum fix, already in).
**Not chosen:** Silo (MinIO fork, single maintainer, "no SLA") is a stopgap only, never the bundle default;
Chainguard MinIO has no pinnable free tag; RustFS is young; SeaweedFS heavy.
**Unaffected:** Cloudflare R2 (D-27) uses the same `S3StorageAdapter` code path.
**Consequence:** SDK `requestChecksumCalculation/responseChecksumValidation: 'WHEN_REQUIRED'` (W1); dev compose
switched (W4a); data migrated with rclone, 4/4 objects, 0 differences. Old `orqafy_dev_minio` volumes kept for
rollback. Open: NFS behaviour test on the NAS (plan R2). Resolved by owner 2026-11-21: PRODUCT.md wording applied,
customer object console (decided: none shipped), NOTICE attribution (decided: NOTICE file only). Source: owner, 2026-11-09.

### D-41 · Login throttling: one module, offline, no Turnstile (owner decisions 2026-11-28)
**Context:** ORQ-69. Fleet standard `~/.claude/library/login-throttling-standard.md` v1.1 adapted for an offline,
single-org install (D-5 no tenant segment; D-37 no email reset). Live hole found: on a direct LAN install a
client-sent `X-Forwarded-For` reaches the app untouched, so every per-IP limiter is bypassable. Plan:
`docs/plans/ORQ-69-login-throttling.md`.
**Decision (owner, 2026-11-28):**
1. No Turnstile/Cloudflare. 10 fails/1 h on an account from any IP -> 1 h account lock; 50 fails/24 h -> password
   login switched off until an admin with `manage_users` resets the password. Global spike mode tightens limiter A instead.
2. Valkey outage -> in-memory fallback enforcing the SAME limits plus an ERROR log. Admin logins are not refused.
   No code path fails open.
3. Signed trusted-device cookie (90 days, bound to user id + `passwordChangedAt`) bypasses the IP locks B/B2 only,
   never A, C1, C24 or G.
**Also approved:** custom `apps/web/server.mjs` (`node server.mjs` for dev/start) so the peer address is set by the
server and not by the client. Incompatible with `output: 'standalone'` (not used). The owner restarts the dev pane.
**Deviations from the standard (plan Risks):** no Turnstile (above); admin password reset clears C24 + the disable
flag (D-37 "disabled until reset"; the standard says reset does not clear C); no MFA step-up on unlock (no MFA in the
app), so `manage_users` + written reason + 20/day cap instead; no manual IP (B) unlock (expires in <= 2 h, no
tech-support tier in single-org); no notify-owner email (no SMTP, D-37), audit + ERROR log + spike-mode audit stand in;
mobile carries the same signed device value as an `X-Orqafy-Device` header (ORQ-74); per-process memory counters
mean N replicas get N times the points (single replica today).
**UX (PM, 2026-11-28):** a C24-disabled account (correct password only) gets code `login_disabled` (HTTP 429 kept) on web and mobile with an "ask an administrator to reset your password" message, not a minutes count. Unknown / wrong-password answers stay identical (DoD-6).
**Consequence:** PRODUCT.md "Login protection (D-41)" paragraph added. Tasks 0-10 on `feat/login-throttling`.
Source: owner, 2026-11-28.
**Implementation note (2026-11-28, PM [HOW]):** B/B2/C1/C24 are reserved before verify and refunded 1 point on success, so they count failures only (standard §1 table); A is reset on success.
**Implementation note (2026-12-18, ORQ-74, [HOW]):** the mobile login returns `deviceToken` (the same signed value and keyring as `orq_td`); the app stores it in SecureStore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) and sends it as `X-Orqafy-Device` on login only. Same scope: bypasses B/B2 only, 90 days, bound to user id + passwordChangedAt; sign-out keeps it (not a credential).

### D-42 — Storage outage = deny uploads (STORAGE_FALLBACK=deny), app-level health probe (ORQ-70)
**Decision:** The app probes real storage I/O (canary put→head→delete, 3 s timeout, cached 15 s) and refuses uploads with 503 when unhealthy; no local-disk fallback in v1 (later opt-in `STORAGE_FALLBACK=local` per R2 §5.4). `GET /api/health/storage` is public at the edge and returns only a bare status.
**Why:** ORQ-68 test 4 — Versity `/health` stays 200 while the NFS backend hangs; a silent local fallback splits the corpus across two media.
**Consequence:** PRODUCT.md "File Uploads" wording changed (removed "with a local-disk fallback"). Merged b99d0d1.
Source: owner "apply it", 2026-12-17.
