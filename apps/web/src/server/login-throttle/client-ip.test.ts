// ORQ-69 T1 / DoD-7: trusted client IP. The custom server (server.mjs) stamps
// `x-orqafy-peer-ip` from the socket; client-sent XFF / X-Real-IP / a forged
// peer header from an untrusted peer must never influence the result.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { canonicalIp, getClientIp, ipv6Prefix } from './client-ip';

function req(headers: Record<string, string>): Request {
  return new Request('http://localhost/api/auth/callback/credentials', { headers });
}

describe('getClientIp (DoD-7)', () => {
  beforeEach(() => {
    delete process.env.LOGIN_THROTTLE_TRUSTED_PROXIES;
  });
  afterEach(() => {
    delete process.env.LOGIN_THROTTLE_TRUSTED_PROXIES;
  });

  it('untrusted peer: spoofed X-Forwarded-For / X-Real-IP are ignored, peer wins', () => {
    const r = req({
      'x-orqafy-peer-ip': '192.168.1.50',
      'x-forwarded-for': '6.6.6.6',
      'x-real-ip': '7.7.7.7',
    });
    expect(getClientIp(r)).toBe('192.168.1.50');
  });

  it('rotating spoofed XFF from an untrusted peer yields one stable IP', () => {
    const a = getClientIp(req({ 'x-orqafy-peer-ip': '10.0.0.9', 'x-forwarded-for': '1.1.1.1' }));
    const b = getClientIp(req({ 'x-orqafy-peer-ip': '10.0.0.9', 'x-forwarded-for': '2.2.2.2' }));
    expect(a).toBe(b);
  });

  it('missing peer header returns null, never "unknown" (XFF alone is not trusted)', () => {
    expect(getClientIp(req({}))).toBeNull();
    expect(getClientIp(req({ 'x-forwarded-for': '6.6.6.6', 'x-real-ip': '7.7.7.7' }))).toBeNull();
    expect(getClientIp(req({ 'x-orqafy-peer-ip': '' }))).toBeNull();
    expect(getClientIp(req({ 'x-orqafy-peer-ip': 'not-an-ip' }))).toBeNull();
  });

  it('trusted proxy peer: client is the right-most XFF entry not in the trusted list', () => {
    process.env.LOGIN_THROTTLE_TRUSTED_PROXIES = '172.18.0.0/16, 10.0.0.1';
    const r = req({
      'x-orqafy-peer-ip': '172.18.0.4',
      'x-forwarded-for': '9.9.9.9, 203.0.113.7, 172.18.0.3',
    });
    expect(getClientIp(r)).toBe('203.0.113.7');
  });

  it('trusted proxy peer: client-prepended left entries are ignored', () => {
    process.env.LOGIN_THROTTLE_TRUSTED_PROXIES = '172.18.0.0/16';
    const r1 = req({ 'x-orqafy-peer-ip': '172.18.0.4', 'x-forwarded-for': 'aa, 203.0.113.7' });
    const r2 = req({ 'x-orqafy-peer-ip': '172.18.0.4', 'x-forwarded-for': '5.5.5.5, 203.0.113.7' });
    expect(getClientIp(r1)).toBe('203.0.113.7');
    expect(getClientIp(r2)).toBe('203.0.113.7');
  });

  it('trusted proxy peer with no / all-trusted / garbage XFF falls back to the peer', () => {
    process.env.LOGIN_THROTTLE_TRUSTED_PROXIES = '172.18.0.0/16';
    expect(getClientIp(req({ 'x-orqafy-peer-ip': '172.18.0.4' }))).toBe('172.18.0.4');
    expect(
      getClientIp(req({ 'x-orqafy-peer-ip': '172.18.0.4', 'x-forwarded-for': '172.18.0.9' })),
    ).toBe('172.18.0.4');
    expect(
      getClientIp(req({ 'x-orqafy-peer-ip': '172.18.0.4', 'x-forwarded-for': 'garbage' })),
    ).toBe('172.18.0.4');
  });

  it('empty default list: even a private/proxy-looking peer is not trusted', () => {
    const r = req({ 'x-orqafy-peer-ip': '172.18.0.4', 'x-forwarded-for': '203.0.113.7' });
    expect(getClientIp(r)).toBe('172.18.0.4');
  });

  it('canonicalises v4-mapped, zone ids and case', () => {
    expect(getClientIp(req({ 'x-orqafy-peer-ip': '::ffff:192.168.1.5' }))).toBe('192.168.1.5');
    expect(getClientIp(req({ 'x-orqafy-peer-ip': '::FFFF:c0a8:0105' }))).toBe('192.168.1.5');
    expect(getClientIp(req({ 'x-orqafy-peer-ip': 'FE80::1%eth0' }))).toBe('fe80::1');
    expect(getClientIp(req({ 'x-orqafy-peer-ip': '2001:DB8:0:0:0:0:0:1' }))).toBe('2001:db8::1');
  });

  it('trusted list matches a v4-mapped peer against v4 CIDRs and supports IPv6 CIDRs', () => {
    process.env.LOGIN_THROTTLE_TRUSTED_PROXIES = '172.18.0.0/16,fd00::/8';
    expect(
      getClientIp(
        req({ 'x-orqafy-peer-ip': '::ffff:172.18.0.4', 'x-forwarded-for': '203.0.113.7' }),
      ),
    ).toBe('203.0.113.7');
    expect(
      getClientIp(req({ 'x-orqafy-peer-ip': 'fd00::5', 'x-forwarded-for': '2001:db8::9' })),
    ).toBe('2001:db8::9');
  });
});

describe('canonicalIp', () => {
  it('returns null for non-IPs', () => {
    expect(canonicalIp('')).toBeNull();
    expect(canonicalIp('1.2.3')).toBeNull();
    expect(canonicalIp('::g')).toBeNull();
  });
});

describe('ipv6Prefix', () => {
  it('expands :: forms and masks to /64 and /48', () => {
    expect(ipv6Prefix('2001:db8:1:2:3:4:5:6', 64)).toBe('2001:db8:1:2::/64');
    expect(ipv6Prefix('2001:db8:1:2:3:4:5:6', 48)).toBe('2001:db8:1::/48');
    expect(ipv6Prefix('2001:db8::1', 64)).toBe('2001:db8::/64');
    expect(ipv6Prefix('::1', 64)).toBe('::/64');
    expect(ipv6Prefix('::', 48)).toBe('::/48');
  });
  it('handles mapped and zone forms', () => {
    expect(ipv6Prefix('::ffff:192.168.1.5', 64)).toBe('192.168.1.5');
    expect(ipv6Prefix('fe80::1%eth0', 64)).toBe('fe80::/64');
  });
  it('same /64, different host bits → same prefix', () => {
    expect(ipv6Prefix('2001:db8:aaaa:bbbb::1', 64)).toBe(ipv6Prefix('2001:db8:aaaa:bbbb:ffff::2', 64));
  });
  it('returns null for invalid input', () => {
    expect(ipv6Prefix('nope', 64)).toBeNull();
  });
});
