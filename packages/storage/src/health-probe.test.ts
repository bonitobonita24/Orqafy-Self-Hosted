import { describe, expect, it } from 'vitest';

import { runHealthProbe } from './health-probe';

describe('runHealthProbe', () => {
  it('returns ok:true with latency when the canary resolves', async () => {
    const res = await runHealthProbe(() => Promise.resolve(), 500);
    expect(res.ok).toBe(true);
    expect(res.latencyMs).toBeGreaterThanOrEqual(0);
    expect(res.error).toBeUndefined();
  });

  it('returns ok:false with the error message when the canary rejects', async () => {
    const res = await runHealthProbe(() => Promise.reject(new Error('EIO')), 500);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('EIO');
  });

  it('resolves ok:false within timeoutMs when the canary never settles, and aborts the signal', async () => {
    let aborted = false;
    const started = Date.now();
    const res = await runHealthProbe(
      (signal) =>
        new Promise<void>(() => {
          signal.addEventListener('abort', () => {
            aborted = true;
          });
        }),
      150,
    );
    const elapsed = Date.now() - started;
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/timed out/i);
    expect(elapsed).toBeLessThan(150 + 250);
    expect(aborted).toBe(true);
  });
});
