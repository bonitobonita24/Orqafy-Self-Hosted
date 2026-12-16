// Cached storage health probe (ORQ-70). The Versity gateway's own /health can
// stay 200 while its NFS backend hangs, so the app probes real storage I/O
// itself (StorageAdapter.health) and refuses uploads with 503 when it fails —
// the R2 STORAGE_FALLBACK=deny default; there is deliberately no local-disk
// fallback. Pure + injectable (no `server-only`) so it is unit-testable.
import type { StorageAdapter, StorageHealth } from '@orqafy/storage';

/** Thrown by {@link StorageHealthMonitor.assertStorageWritable} when the last probe failed. */
export class StorageUnavailableError extends Error {
  constructor() {
    super('File storage is temporarily unavailable.');
    this.name = 'StorageUnavailableError';
  }
}

export interface StorageHealthMonitor {
  /** Latest probe result; re-probes at most once per TTL, concurrent callers share one probe. */
  getStorageHealth(): Promise<StorageHealth>;
  /** Resolves when storage is writable; throws {@link StorageUnavailableError} otherwise. */
  assertStorageWritable(): Promise<void>;
}

export interface StorageHealthMonitorOptions {
  getAdapter: () => StorageAdapter;
  ttlMs: number;
  timeoutMs: number;
  now?: () => number;
}

export function createStorageHealthMonitor(opts: StorageHealthMonitorOptions): StorageHealthMonitor {
  const now = opts.now ?? Date.now;
  let cached: { at: number; value: StorageHealth } | undefined;
  let inFlight: Promise<StorageHealth> | undefined;

  const probe = async (): Promise<StorageHealth> => {
    const started = now();
    try {
      return await opts.getAdapter().health({ timeoutMs: opts.timeoutMs });
    } catch (err) {
      // health() must not reject, but a misconfigured adapter must not 500 the app.
      return {
        ok: false,
        latencyMs: now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };

  const getStorageHealth = (): Promise<StorageHealth> => {
    if (cached !== undefined && now() - cached.at < opts.ttlMs) {
      return Promise.resolve(cached.value);
    }
    inFlight ??= probe()
      .then((value) => {
        cached = { at: now(), value };
        return value;
      })
      .finally(() => {
        inFlight = undefined;
      });
    return inFlight;
  };

  const assertStorageWritable = async (): Promise<void> => {
    const health = await getStorageHealth();
    if (!health.ok) throw new StorageUnavailableError();
  };

  return { getStorageHealth, assertStorageWritable };
}

const envInt = (name: string, fallback: number): number => {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

/** Defaults: re-probe every 15 s, 3 s probe deadline. */
export const STORAGE_HEALTH_TTL_MS_DEFAULT = 15_000;
export const STORAGE_HEALTH_TIMEOUT_MS_DEFAULT = 3_000;

export const readStorageHealthConfig = (): { ttlMs: number; timeoutMs: number } => ({
  ttlMs: envInt('STORAGE_HEALTH_TTL_SECONDS', STORAGE_HEALTH_TTL_MS_DEFAULT / 1000) * 1000,
  timeoutMs: envInt('STORAGE_HEALTH_TIMEOUT_MS', STORAGE_HEALTH_TIMEOUT_MS_DEFAULT),
});
