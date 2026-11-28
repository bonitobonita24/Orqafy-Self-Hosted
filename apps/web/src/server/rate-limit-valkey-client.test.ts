// Root-cause regression: ioredis with lazyConnect:true + enableOfflineQueue:false
// rejects the FIRST command ("Stream isn't writeable and enableOfflineQueue
// options is false") because the socket is not up yet, so a healthy stack
// fell back to in-memory limiting. The fake below mimics that ioredis rule.
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

interface FakeOpts {
  lazyConnect?: boolean;
  enableOfflineQueue?: boolean;
  maxRetriesPerRequest?: number | null;
  commandTimeout?: number;
}
const state = vi.hoisted(() => ({ healthy: true, lastOpts: undefined as FakeOpts | undefined }));

vi.mock('ioredis', () => {
  class Redis {
    private ready = false;
    private opts: FakeOpts;
    constructor(_url: string, opts: FakeOpts) {
      this.opts = opts;
      state.lastOpts = opts;
    }
    on(): this {
      return this;
    }
    private send<T>(value: T): Promise<T> {
      if (!this.ready) {
        if (this.opts.enableOfflineQueue === false) {
          return Promise.reject(
            new Error("Stream isn't writeable and enableOfflineQueue options is false"),
          );
        }
        if (!state.healthy) return Promise.reject(new Error('connect ECONNREFUSED'));
        this.ready = true; // queued, then flushed on connect
      }
      return Promise.resolve(value);
    }
    eval() {
      return this.send([1, 1000]);
    }
    get() {
      return this.send(null);
    }
    pttl() {
      return this.send(-2);
    }
    del() {
      return this.send(1);
    }
    set() {
      return this.send('OK');
    }
  }
  return { Redis };
});

import { createMemoryStore, withMemoryFallback } from './rate-limit';
import { createValkeyStore } from './rate-limit-valkey-store';

describe('createValkeyStore (not-yet-connected client)', () => {
  it('serves the first hit from Valkey without falling back', async () => {
    state.healthy = true;
    const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fallback = createMemoryStore();
    const store = withMemoryFallback(createValkeyStore('redis://x'), fallback);
    const res = await store.hit('k', 1000);
    expect(res.count).toBe(1);
    expect(warn).not.toHaveBeenCalled();
    expect(await fallback.peek('k')).toBeNull();
    warn.mockRestore();
  });

  it('uses a bounded command wait', () => {
    createValkeyStore('redis://x');
    const o = state.lastOpts ?? {};
    expect(o.enableOfflineQueue).not.toBe(false);
    expect(o.maxRetriesPerRequest).toBe(1);
    expect(o.commandTimeout).toBeGreaterThan(0);
  });

  it('still falls back when Valkey is genuinely down', async () => {
    state.healthy = false;
    const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fallback = createMemoryStore();
    const store = withMemoryFallback(createValkeyStore('redis://x'), fallback);
    const res = await store.hit('k2', 1000);
    expect(res.count).toBe(1);
    expect((await fallback.peek('k2'))?.count).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
