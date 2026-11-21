// Live contract test for S3StorageAdapter against a real S3-compatible store
// (Garage, Versity, MinIO, R2...). Skipped unless the S3_CONTRACT_* env is set.
//
//   S3_CONTRACT_ENDPOINT=http://127.0.0.1:39900 S3_CONTRACT_ACCESS_KEY=... \
//   S3_CONTRACT_SECRET_KEY=... S3_CONTRACT_BUCKET=... pnpm --filter @orqafy/storage test

import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import { ObjectNotFoundError } from './adapter';
import { S3StorageAdapter } from './s3-adapter';

const endpoint = process.env['S3_CONTRACT_ENDPOINT'];
const accessKeyId = process.env['S3_CONTRACT_ACCESS_KEY'];
const secretAccessKey = process.env['S3_CONTRACT_SECRET_KEY'];
const bucket = process.env['S3_CONTRACT_BUCKET'];
const enabled = [endpoint, accessKeyId, secretAccessKey, bucket].every((v) => v !== undefined && v !== '');

describe.skipIf(!enabled)('S3StorageAdapter live contract', () => {
  const adapter = new S3StorageAdapter({
    provider: 's3',
    bucket: bucket ?? '',
    region: 'us-east-1',
    forcePathStyle: true,
    ...(endpoint !== undefined ? { endpoint } : {}),
    ...(accessKeyId !== undefined ? { accessKeyId } : {}),
    ...(secretAccessKey !== undefined ? { secretAccessKey } : {}),
  });
  const prefix = `contract-${randomUUID()}/`;
  const written = new Set<string>();
  const key = (name: string): string => {
    const k = `${prefix}${name}`;
    written.add(k);
    return k;
  };

  afterAll(async () => {
    for (const k of written) {
      await adapter.deleteObject(k).catch(() => undefined);
    }
  });

  it('putObject with contentType + metadata, then getObject round-trips', async () => {
    const k = key('a.txt');
    const res = await adapter.putObject({
      key: k,
      body: 'hello',
      contentType: 'text/plain',
      metadata: { owner: 'x' },
    });
    expect(res.size).toBe(5);
    const got = await adapter.getObject(k);
    expect(Buffer.from(got.body).toString()).toBe('hello');
    expect(got.contentType).toBe('text/plain');
    expect(got.size).toBe(5);
  });

  it('round-trips a 12 MiB buffer byte-equal', async () => {
    const k = key('big.bin');
    const big = Buffer.alloc(12 * 1024 * 1024, 7);
    await adapter.putObject({ key: k, body: big, contentType: 'application/octet-stream' });
    const got = await adapter.getObject(k);
    expect(Buffer.from(got.body).equals(big)).toBe(true);
  });

  it('objectExists is true for a written key and false for a missing one', async () => {
    const k = key('exists.txt');
    await adapter.putObject({ key: k, body: 'x' });
    expect(await adapter.objectExists(k)).toBe(true);
    expect(await adapter.objectExists(`${prefix}missing`)).toBe(false);
  });

  it('getObject on a missing key throws ObjectNotFoundError', async () => {
    await expect(adapter.getObject(`${prefix}missing`)).rejects.toBeInstanceOf(ObjectNotFoundError);
  });

  it('listObjects by prefix returns exactly the written keys', async () => {
    const listPrefix = `${prefix}list/`;
    const keys = [key('list/one'), key('list/two')];
    for (const k of keys) {
      await adapter.putObject({ key: k, body: 'l' });
    }
    const listed = (await adapter.listObjects(listPrefix)).map((o) => o.key).sort();
    expect(listed).toEqual([...keys].sort());
  });

  it('presigned upload URL accepts a PUT and presigned download URL returns the body', async () => {
    const k = key('presigned.txt');
    const up = await adapter.getPresignedUploadUrl(k, { contentType: 'text/plain' });
    const putRes = await fetch(up.url, {
      method: 'PUT',
      body: 'presigned',
      headers: { 'content-type': 'text/plain' },
    });
    const putBody = await putRes.text();
    expect(putRes.ok, `PUT ${putRes.status} ${putBody.slice(0, 200)}`).toBe(true);
    const down = await adapter.getPresignedDownloadUrl(k);
    const getRes = await fetch(down.url);
    expect(getRes.ok).toBe(true);
    expect(await getRes.text()).toBe('presigned');
  });

  it('deleteObject removes the object', async () => {
    const k = key('delete.txt');
    await adapter.putObject({ key: k, body: 'd' });
    await adapter.deleteObject(k);
    expect(await adapter.objectExists(k)).toBe(false);
  });
});
