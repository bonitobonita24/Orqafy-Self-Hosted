// Regression tests for the document UPLOAD route's denylist→allowlist switch
// (audit M-5). The allowlist requires BOTH the extension AND the declared
// MIME type to be recognized — this is what blocks a relabel attack in
// EITHER direction (wrong extension on a real type, or a real extension
// carrying a lying Content-Type).
import { describe, expect, it, vi } from 'vitest';

vi.mock('@orqafy/db', () => ({ prisma: {} }));
vi.mock('@orqafy/storage', () => ({
  buildDocumentKey: (name: string) => `documents/u1/${name}`,
}));
// The route resolves the caller via resolveRequestUserId (audit H-2 — the
// isActive-aware bearer/cookie path), not auth() directly. Mock that module.
vi.mock('@/server/request-auth', () => ({
  resolveRequestUserId: (): Promise<string | null> => Promise.resolve('u1'),
}));
vi.mock('@/server/permissions', () => ({
  resolveUserPermissions: () => Promise.resolve(new Set(['manage_files'])),
}));
const storageState = vi.hoisted(() => ({ writable: true }));
vi.mock('@/server/storage', () => ({
  getStorageAdapter: () => ({ putObject: () => Promise.resolve() }),
  assertStorageWritable: async (): Promise<void> => {
    if (!storageState.writable) {
      const { StorageUnavailableError } = await import('@/server/storage-health');
      throw new StorageUnavailableError();
    }
  },
}));

const { POST, isAllowedUpload } = await import('./route');

describe('isAllowedUpload — allowlist (audit M-5)', () => {
  it('rejects evil.html declared as text/html', () => {
    expect(isAllowedUpload('evil.html', 'text/html')).toBe(false);
  });

  it('rejects evil.svg declared as image/svg+xml', () => {
    expect(isAllowedUpload('evil.svg', 'image/svg+xml')).toBe(false);
  });

  it('rejects evil.html relabeled as image/png (extension gate)', () => {
    expect(isAllowedUpload('evil.html', 'image/png')).toBe(false);
  });

  it('rejects evil.png relabeled as text/html (MIME gate)', () => {
    expect(isAllowedUpload('evil.png', 'text/html')).toBe(false);
  });

  it('accepts a legit photo.png as image/png', () => {
    expect(isAllowedUpload('photo.png', 'image/png')).toBe(true);
  });

  it('accepts a legit report.pdf as application/pdf', () => {
    expect(isAllowedUpload('report.pdf', 'application/pdf')).toBe(true);
  });
});

function uploadRequest(name: string, type: string): Request {
  const form = new FormData();
  form.set('file', new File([new Uint8Array([1, 2, 3])], name, { type }));
  return new Request('http://localhost/api/media', { method: 'POST', body: form });
}

describe('POST /api/media — storage health gate (ORQ-70)', () => {
  it('503s quickly, without reading the body, when storage is unhealthy', async () => {
    storageState.writable = false;
    try {
      const started = Date.now();
      const res = await POST(uploadRequest('photo.png', 'image/png'));
      expect(res.status).toBe(503);
      expect(res.headers.get('retry-after')).toBe('15');
      expect(Date.now() - started).toBeLessThan(1000);
      expect(JSON.stringify(await res.json())).not.toMatch(/EIO|nfs|timed out/i);
    } finally {
      storageState.writable = true;
    }
  });

  it('healthy path is unaffected', async () => {
    const res = await POST(uploadRequest('photo.png', 'image/png'));
    expect(res.status).toBe(200);
  });
});

describe('POST /api/media — upload allowlist enforcement (audit M-5)', () => {
  it('400s an evil.html upload declared as text/html', async () => {
    const res = await POST(uploadRequest('evil.html', 'text/html'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'This file type is not allowed.' });
  });

  it('400s a relabeled evil.html declared as image/png', async () => {
    const res = await POST(uploadRequest('evil.html', 'image/png'));
    expect(res.status).toBe(400);
  });

  it('accepts a legit photo.png upload', async () => {
    const res = await POST(uploadRequest('photo.png', 'image/png'));
    expect(res.status).toBe(200);
    expect((await res.json()).mimeType).toBe('image/png');
  });
});

// audit L-1 — the 50 MiB cap must be enforced WHILE the body is read, never
// after the whole thing has already been buffered via arrayBuffer()/formData().
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

function uploadRequestOfSize(sizeBytes: number): Request {
  const form = new FormData();
  form.set('file', new File([new Uint8Array(sizeBytes)], 'big.png', { type: 'image/png' }));
  return new Request('http://localhost/api/media', { method: 'POST', body: form });
}

/**
 * A raw oversized body with an explicit (possibly lying) Content-Length.
 * Deliberately NOT FormData-encoded: the cap must be enforced on raw body
 * bytes before any multipart parsing is attempted, so a plain byte stream
 * exercises the same `readBodyWithCap` path without engaging the FormData
 * multipart encoder (whose chunked producer keeps pushing after a consumer
 * cancel — a Node/undici body-stream quirk unrelated to this fix).
 */
function rawBodyRequest(sizeBytes: number, contentLengthHeader: string | undefined): Request {
  const headers = new Headers({ 'content-type': 'multipart/form-data; boundary=x' });
  if (contentLengthHeader !== undefined) headers.set('content-length', contentLengthHeader);
  return new Request('http://localhost/api/media', {
    method: 'POST',
    headers,
    body: new Blob([new Uint8Array(sizeBytes)]),
  });
}

describe('POST /api/media — upload size cap enforced while streaming (audit L-1)', () => {
  it('413s when the declared Content-Length exceeds the cap, without reading the body', async () => {
    const req = rawBodyRequest(1024, String(MAX_UPLOAD_BYTES + 1));
    const res = await POST(req);
    expect(res.status).toBe(413);
    expect((await res.json()).error).toContain(`${MAX_UPLOAD_BYTES}-byte limit`);
  });

  it('413s an oversized body even with a lying/understated Content-Length header', async () => {
    const req = rawBodyRequest(MAX_UPLOAD_BYTES + 1024, '10');
    const res = await POST(req);
    expect(res.status).toBe(413);
  });

  it('413s an oversized body with no Content-Length header at all', async () => {
    const req = rawBodyRequest(MAX_UPLOAD_BYTES + 1024, undefined);
    const res = await POST(req);
    expect(res.status).toBe(413);
  });

  it('accepts an in-cap upload unchanged', async () => {
    const res = await POST(uploadRequestOfSize(1024));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.name).toBe('big.png');
    expect(json.size).toBeGreaterThan(0);
  });
});
