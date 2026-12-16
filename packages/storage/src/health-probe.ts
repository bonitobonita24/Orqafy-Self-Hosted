// Shared deadline wrapper for StorageAdapter.health() (ORQ-70).
//
// A hung NFS backend can stall a syscall or socket forever, and an
// AbortSignal alone cannot interrupt a blocked filesystem call. So the canary
// is RACED against a timer: the probe always settles within `timeoutMs`, and
// the signal is aborted on timeout so cooperative callers (the AWS SDK) can
// tear down their request instead of leaking it.

import type { StorageHealth } from './adapter';

/** Reserved key prefix for health canaries — never used by app data keys. */
export const HEALTH_KEY_PREFIX = '.health/';

export async function runHealthProbe(
  canary: (signal: AbortSignal) => Promise<void>,
  timeoutMs: number,
): Promise<StorageHealth> {
  const started = Date.now();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`Storage health probe timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    // The canary may reject after losing the race (abort) — swallow that so it
    // never surfaces as an unhandled rejection.
    const work = canary(controller.signal);
    work.catch(() => undefined);
    await Promise.race([work, deadline]);
    return { ok: true, latencyMs: Date.now() - started };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}
