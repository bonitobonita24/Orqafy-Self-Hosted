// ORQ-70: GET /api/health/storage — 200 when the real-I/O probe is ok, 503 when
// not, and never any internal error detail for the (unauthenticated) caller.
import { describe, expect, it, vi } from 'vitest';
import type { StorageHealth } from '@orqafy/storage';

const state = vi.hoisted(() => {
  const initial: StorageHealth = { ok: true, latencyMs: 4 };
  return { health: initial, delayMs: 0 };
});
vi.mock('@/server/storage', () => ({
  getStorageHealth: async () => {
    if (state.delayMs > 0) await new Promise((r) => setTimeout(r, state.delayMs));
    return state.health;
  },
}));

const { GET } = await import('./route');

describe('GET /api/health/storage', () => {
  it('200 {status:"ok"} when healthy', async () => {
    state.health = { ok: true, latencyMs: 4 };
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('503 within the probe deadline and leaks no internal detail when unhealthy', async () => {
    state.health = { ok: false, latencyMs: 300, error: 'EIO: /mnt/nas/orqafy stale handle' };
    state.delayMs = 50;
    const started = Date.now();
    const res = await GET();
    state.delayMs = 0;
    expect(res.status).toBe(503);
    expect(Date.now() - started).toBeLessThan(1000);
    const text = JSON.stringify(await res.json());
    expect(JSON.parse(text)).toEqual({ status: 'unavailable' });
    expect(text).not.toMatch(/EIO|nas|stale/i);
  });
});
