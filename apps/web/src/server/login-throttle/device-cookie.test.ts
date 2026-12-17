// ORQ-69 T3: signed trusted-device cookie.
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Secret, type Keyring } from './config';
import {
  DEVICE_COOKIE_NAME,
  DEVICE_HEADER_NAME,
  deviceCookieSetHeader,
  readDeviceCookie,
  readDeviceHeader,
  signDeviceCookie,
  verifyDeviceCookie,
} from './device-cookie';

const ring: Keyring = { current: { kid: '2', secret: new Secret('current-secret-0123456789abcdef0123') }, previous: { kid: '1', secret: new Secret('previous-secret-0123456789abcdef012') } };
const NOW = 1_800_000_000_000;
const pca = new Date(1_700_000_000_000);
const sign = (over: Partial<Parameters<typeof signDeviceCookie>[1]> = {}) =>
  signDeviceCookie(ring, { userId: 'u1', passwordChangedAt: pca, days: 90, now: NOW, ...over });
const ok = (v: string, over: Partial<Parameters<typeof verifyDeviceCookie>[2]> = {}) =>
  verifyDeviceCookie(ring, v, { userId: 'u1', passwordChangedAt: pca, now: NOW + 1000, ...over });

describe('device cookie', () => {
  it('round-trips', () => {
    expect(ok(sign())).toBe(true);
  });
  it('null passwordChangedAt binds as 0 and round-trips', () => {
    expect(ok(sign({ passwordChangedAt: null }), { passwordChangedAt: null })).toBe(true);
    expect(ok(sign({ passwordChangedAt: null }))).toBe(false);
  });
  it('tampered payload or signature is invalid', () => {
    const v = sign();
    const [p, s] = v.split('.') as [string, string];
    const forged = Buffer.from(JSON.stringify({ uid: 'u2', pca: pca.getTime(), exp: NOW + 9e9, kid: '2' })).toString('base64url');
    expect(ok(`${forged}.${s}`)).toBe(false);
    expect(ok(`${p}.${s.slice(0, -2)}AA`)).toBe(false);
    expect(ok(`${p}x.${s}`)).toBe(false);
    expect(ok(p)).toBe(false);
    expect(ok('')).toBe(false);
    expect(ok('a.b.c')).toBe(false);
    expect(ok('!!!.???')).toBe(false);
    expect(ok('x'.repeat(5000))).toBe(false);
  });
  it('expired is invalid', () => {
    expect(ok(sign({ days: 1 }), { now: NOW + 86_400_000 + 1 })).toBe(false);
    expect(ok(sign({ days: 1 }), { now: NOW + 86_400_000 - 1 })).toBe(true);
  });
  it('other uid is invalid', () => {
    expect(ok(sign(), { userId: 'u2' })).toBe(false);
  });
  it('stale passwordChangedAt is invalid', () => {
    expect(ok(sign(), { passwordChangedAt: new Date(pca.getTime() + 1) })).toBe(false);
  });
  it('old kid verifies during rotation; unknown kid and wrong secret do not', () => {
    const old = signDeviceCookie({ current: ring.previous!, previous: null }, { userId: 'u1', passwordChangedAt: pca, days: 90, now: NOW });
    expect(ok(old)).toBe(true);
    expect(verifyDeviceCookie({ current: ring.current, previous: null }, old, { userId: 'u1', passwordChangedAt: pca, now: NOW })).toBe(false);
    const other = signDeviceCookie({ current: { kid: '2', secret: new Secret('different-secret-0123456789abcdef01') }, previous: null }, { userId: 'u1', passwordChangedAt: pca, days: 90, now: NOW });
    expect(ok(other)).toBe(false);
  });
  it('new cookies are signed with the current kid only', () => {
    const payload = JSON.parse(Buffer.from(sign().split('.')[0]!, 'base64url').toString()) as { kid: string };
    expect(payload.kid).toBe('2');
  });
  it('a key-purpose HMAC cannot be replayed as a device cookie (purpose separation)', () => {
    const v = sign();
    const [p] = v.split('.') as [string];
    // signature computed without the "device" label must fail
    const bad = createHmac('sha256', ring.current.secret.reveal()).update(p).digest('base64url');
    expect(ok(`${p}.${bad}`)).toBe(false);
  });
});

describe('Set-Cookie / Cookie header', () => {
  it('attributes', () => {
    const h = deviceCookieSetHeader('VAL', { days: 90, secure: false });
    expect(h).toContain(`${DEVICE_COOKIE_NAME}=VAL`);
    expect(h).toContain('HttpOnly');
    expect(h).toContain('SameSite=Strict');
    expect(h).toContain('Path=/api');
    expect(h).toContain(`Max-Age=${90 * 86400}`);
    expect(h).not.toContain('Secure');
    expect(deviceCookieSetHeader('VAL', { days: 90, secure: true })).toContain('; Secure');
  });
  it('readDeviceCookie picks the cookie from a Cookie header', () => {
    expect(readDeviceCookie(`a=1; ${DEVICE_COOKIE_NAME}=abc.def; b=2`)).toBe('abc.def');
    expect(readDeviceCookie('a=1')).toBeNull();
    expect(readDeviceCookie(null)).toBeNull();
  });
});

describe('readDeviceHeader (mobile X-Orqafy-Device)', () => {
  const mk = (v?: string) =>
    new Request('http://localhost/x', { headers: v === undefined ? {} : { [DEVICE_HEADER_NAME]: v } });
  it('absent, empty and whitespace-only -> null', () => {
    expect(readDeviceHeader(mk())).toBeNull();
    expect(readDeviceHeader(mk(''))).toBeNull();
    expect(readDeviceHeader(mk('   '))).toBeNull();
  });
  it('trims the value', () => {
    expect(readDeviceHeader(mk(' abc.def '))).toBe('abc.def');
  });
  it('oversized (> 1024 chars) -> null; exactly 1024 is kept', () => {
    expect(readDeviceHeader(mk('x'.repeat(1025)))).toBeNull();
    expect(readDeviceHeader(mk('x'.repeat(1024)))).toBe('x'.repeat(1024));
  });
  it('header name lookup is case-insensitive', () => {
    const r = new Request('http://localhost/x', { headers: { 'X-Orqafy-Device': 'tok' } });
    expect(DEVICE_HEADER_NAME).toBe('x-orqafy-device');
    expect(readDeviceHeader(r)).toBe('tok');
  });
});
