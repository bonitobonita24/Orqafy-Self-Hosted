# ORQ-70 — proposed docs/PRODUCT.md wording change (NOT applied)

Conflict: PRODUCT.md "Conditional Features > File Uploads" (~L217-218) says the NAS-backed install has
"a local-disk fallback". docs/planning/R2_NAS_STORAGE.md §5.4 says the opposite default:
`STORAGE_FALLBACK=deny` (unhealthy primary -> clear 503, nothing queued; silent local fallback splits the
corpus across two media). ORQ-70 implements deny only.

## Current

> Storage via an S3-compatible store (Versity S3 Gateway, D-40); on a NAS-backed install, the Versity
> gateway's posix backend sits on the NFS mount (R-2), with a local-disk fallback; same code path either
> way. No object-store web console is shipped to customers.

## Proposed

> Storage via an S3-compatible store (Versity S3 Gateway, D-40); on a NAS-backed install, the Versity
> gateway's posix backend sits on the NFS mount (R-2); same code path either way. The app probes real
> storage I/O itself (the gateway's own health check can stay green while the NFS backend hangs) and, when
> storage is unhealthy, refuses uploads with a clear 503 rather than writing elsewhere
> (`STORAGE_FALLBACK=deny`, the default). A local-disk fallback is a possible later opt-in
> (`STORAGE_FALLBACK=local`, with per-object backend tracking and a pending-migration admin banner per
> R2_NAS_STORAGE.md §5.4); it is not part of v1. No object-store web console is shipped to customers.
