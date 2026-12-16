import { describe, expect, it, vi } from 'vitest';
import type { StorageAdapter, StorageHealth } from '@orqafy/storage';
import { createStorageHealthMonitor, StorageUnavailableError } from './storage-health';

type Probe = (o: { timeoutMs: number }) => Promise<StorageHealth>;

function setup(probe: Probe, ttlMs = 15_000, timeoutMs = 3_000) {
  const health = vi.fn(probe);
  let t = 1_000;
  const monitor = createStorageHealthMonitor({
    getAdapter: () => ({ health }) as unknown as StorageAdapter,
    ttlMs,
    timeoutMs,
    now: () => t,
  });
  return { monitor, health, advance: (ms: number): void => void (t += ms) };
}

const OK: StorageHealth = { ok: true, latencyMs: 3 };
const BAD: StorageHealth = { ok: false, latencyMs: 9, error: 'EIO' };

describe('storage health monitor', () => {
  it('passes timeoutMs to the adapter probe', async () => {
    const { monitor, health } = setup(() => Promise.resolve(OK), 15_000, 1234);
    await monitor.getStorageHealth();
    expect(health).toHaveBeenCalledWith({ timeoutMs: 1234 });
  });

  it('caches within the TTL and re-probes after it', async () => {
    const { monitor, health, advance } = setup(() => Promise.resolve(OK), 15_000);
    await monitor.getStorageHealth();
    advance(14_000);
    await monitor.getStorageHealth();
    expect(health).toHaveBeenCalledTimes(1);
    advance(2_000);
    await monitor.getStorageHealth();
    expect(health).toHaveBeenCalledTimes(2);
  });

  it('dedupes concurrent callers onto one in-flight probe', async () => {
    let release: (h: StorageHealth) => void = () => undefined;
    const { monitor, health } = setup(() => new Promise<StorageHealth>((r) => (release = r)));
    const calls = Promise.all([monitor.getStorageHealth(), monitor.getStorageHealth(), monitor.getStorageHealth()]);
    release(OK);
    const results = await calls;
    expect(health).toHaveBeenCalledTimes(1);
    expect(results.every((r) => r.ok)).toBe(true);
  });

  it('assertStorageWritable resolves when healthy (healthy path unaffected)', async () => {
    const { monitor } = setup(() => Promise.resolve(OK));
    await expect(monitor.assertStorageWritable()).resolves.toBeUndefined();
  });

  it('assertStorageWritable throws a typed error when unhealthy', async () => {
    const { monitor } = setup(() => Promise.resolve(BAD));
    await expect(monitor.assertStorageWritable()).rejects.toBeInstanceOf(StorageUnavailableError);
  });

  it('treats a probe that throws as unhealthy and recovers on the next window', async () => {
    let n = 0;
    const { monitor, advance } = setup(() => (n++ === 0 ? Promise.reject(new Error('boom')) : Promise.resolve(OK)));
    expect((await monitor.getStorageHealth()).ok).toBe(false);
    advance(16_000);
    expect((await monitor.getStorageHealth()).ok).toBe(true);
  });

  it('fails fast (503-ready) with a hung backend within timeout + margin', async () => {
    // Adapter honours its deadline contract; simulate with a real timer.
    const { monitor } = setup(
      ({ timeoutMs }) => new Promise((r) => setTimeout(() => r({ ok: false, latencyMs: timeoutMs, error: 'timed out' }), timeoutMs)),
      15_000,
      100,
    );
    const started = Date.now();
    await expect(monitor.assertStorageWritable()).rejects.toBeInstanceOf(StorageUnavailableError);
    expect(Date.now() - started).toBeLessThan(600);
  });
});
