// ORQ-70: StorageAdapter.health() against a real (in-process) HTTP server — one
// that behaves like S3, one that accepts connections and never answers (a hung
// NFS backend behind a still-200 gateway), plus the local-disk adapter.

import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LocalDiskStorageAdapter } from './local-disk-adapter';
import { S3StorageAdapter } from './s3-adapter';

const listen = (server: Server): Promise<number> =>
  new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });

const s3For = (port: number): S3StorageAdapter =>
  new S3StorageAdapter({
    provider: 's3',
    bucket: 'b',
    region: 'us-east-1',
    forcePathStyle: true,
    endpoint: `http://127.0.0.1:${port}`,
    accessKeyId: 'k',
    secretAccessKey: 's',
  });

describe('S3StorageAdapter.health', () => {
  let healthy: Server;
  let hung: Server;
  let healthyPort = 0;
  let hungPort = 0;
  const seen: string[] = [];

  beforeAll(async () => {
    healthy = createServer((req, res) => {
      seen.push(`${req.method ?? ''} ${req.url ?? ''}`);
      req.resume();
      req.on('end', () => {
        res.statusCode = req.method === 'DELETE' ? 204 : 200;
        res.setHeader('etag', '"x"');
        res.end();
      });
    });
    // Accepts the request and never responds.
    hung = createServer(() => undefined);
    healthyPort = await listen(healthy);
    hungPort = await listen(hung);
  });

  afterAll(() => {
    healthy.closeAllConnections();
    hung.closeAllConnections();
    healthy.close();
    hung.close();
  });

  it('is ok on a healthy backend and uses the reserved .health/ prefix (put, head, delete)', async () => {
    seen.length = 0;
    const res = await s3For(healthyPort).health({ timeoutMs: 2000 });
    expect(res.ok).toBe(true);
    expect(seen.map((s) => s.split(' ')[0])).toEqual(['PUT', 'HEAD', 'DELETE']);
    expect(seen.every((s) => s.includes('/b/.health/'))).toBe(true);
  });

  it('resolves ok:false within timeoutMs + margin when the backend never answers', async () => {
    const started = Date.now();
    const res = await s3For(hungPort).health({ timeoutMs: 300 });
    const elapsed = Date.now() - started;
    expect(res.ok).toBe(false);
    expect(res.error).toBeDefined();
    expect(elapsed).toBeLessThan(300 + 500);
  });

  it('resolves ok:false when the backend is unreachable', async () => {
    const res = await s3For(1).health({ timeoutMs: 1000 });
    expect(res.ok).toBe(false);
  });
});

describe('LocalDiskStorageAdapter.health', () => {
  let dir = '';
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'orq-health-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('is ok on a writable dir and leaves no canary behind', async () => {
    const adapter = new LocalDiskStorageAdapter({ provider: 'local', baseDir: dir });
    const res = await adapter.health({ timeoutMs: 2000 });
    expect(res.ok).toBe(true);
    const files = await readdir(join(dir, '.health')).catch(() => []);
    expect(files).toEqual([]);
  });

  it('is ok:false when baseDir is not a writable directory', async () => {
    const file = join(dir, 'not-a-dir');
    await writeFile(file, 'x');
    const adapter = new LocalDiskStorageAdapter({ provider: 'local', baseDir: file });
    const res = await adapter.health({ timeoutMs: 2000 });
    expect(res.ok).toBe(false);
    expect(res.error).toBeDefined();
  });
});
