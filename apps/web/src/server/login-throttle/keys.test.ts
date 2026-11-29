// ORQ-69 T3 / DoD-13: key builders, canonicalisation, kid rotation.
import { describe, expect, it } from 'vitest';
import { Secret, type Keyring } from './config';
import { buildKeys, canonicalEmail, keysForRead } from './keys';

const ring: Keyring = {
  current: { kid: '2', secret: new Secret('current-secret-0123456789abcdef0123') },
  previous: { kid: '1', secret: new Secret('previous-secret-0123456789abcdef012') },
};
const k = buildKeys(ring.current);

describe('canonicalEmail (DoD-13)', () => {
  it('trims and lowercases', () => {
    expect(canonicalEmail('  X@Ex.com ')).toBe('x@ex.com');
  });
  it('does NOT fold accents', () => {
    expect(canonicalEmail('é@ex.com')).not.toBe(canonicalEmail('e@ex.com'));
  });
  it('rejects > 254 bytes (UTF-8) and empty', () => {
    expect(canonicalEmail('a'.repeat(250) + '@x.co')).toBeNull();
    expect(canonicalEmail('é'.repeat(130))).toBeNull(); // 260 bytes, 130 chars
    expect(canonicalEmail('   ')).toBeNull();
  });
});

describe('account ref', () => {
  it('email variants map to the same ref; accented variants differ', () => {
    expect(k.acctByEmail('  X@Ex.com ')).toBe(k.acctByEmail('x@ex.com'));
    expect(k.acctByEmail('é@ex.com')).not.toBe(k.acctByEmail('e@ex.com'));
  });
  it('same email hashes differently under a different kid secret', () => {
    expect(buildKeys(ring.previous!).acctByEmail('x@ex.com')).not.toBe(k.acctByEmail('x@ex.com'));
  });
  it('user id and email-hash namespaces cannot collide', () => {
    expect(k.acctByUserId('abc')).not.toBe(k.acctByEmail('abc'));
  });
  it('null for an over-long email', () => {
    expect(k.acctByEmail('a'.repeat(300))).toBeNull();
  });
});

describe('key shapes', () => {
  const acct = k.acctByUserId('u1');
  it('carry kid and never the raw email or ip', () => {
    const all = [k.a(0, acct, '10.0.0.7'), k.b('10.0.0.7')!, k.b2('2001:db8:1:2::5')!, k.c1(0, acct), k.c24(acct), k.g(), k.gen(acct)];
    for (const key of all) {
      expect(key.startsWith('lt:v2:')).toBe(true);
      expect(key).not.toContain('10.0.0.7');
      expect(key).not.toContain('2001:db8');
    }
    expect(k.a(0, acct, '10.0.0.7')).toMatch(/^lt:v2:a:g0:/);
    expect(k.b('10.0.0.7')).toMatch(/^lt:v2:b:/);
    expect(k.b2('2001:db8:1:2::5')).toMatch(/^lt:v2:b2:/);
    expect(k.c1(3, acct)).toMatch(/^lt:v2:c1:g3:/);
    expect(k.c24(acct)).toMatch(/^lt:v2:c24:/);
    expect(k.gen(acct)).toMatch(/^lt:v2:gen:/);
    expect(k.g()).toBe('lt:v2:g');
  });
  it('gen change orphans A and C1 but not C24', () => {
    expect(k.a(1, acct, '1.2.3.4')).not.toBe(k.a(0, acct, '1.2.3.4'));
    expect(k.c1(1, acct)).not.toBe(k.c1(0, acct));
    expect(k.c24(acct)).toBe(k.c24(acct));
  });
  it('B groups IPv6 by /64, B2 by /48, B2 is null for IPv4', () => {
    expect(k.b('2001:db8:1:2::1')).toBe(k.b('2001:db8:1:2:ffff::9'));
    expect(k.b('2001:db8:1:2::1')).not.toBe(k.b('2001:db8:1:3::1'));
    expect(k.b2('2001:db8:1:2::1')).toBe(k.b2('2001:db8:1:9::1'));
    expect(k.b2('2001:db8:1:2::1')).not.toBe(k.b2('2001:db8:2:2::1'));
    expect(k.b2('10.0.0.1')).toBeNull();
    expect(k.b('not-an-ip')).toBeNull();
  });
  it('lock key and escalation key are distinct, derived from the counter', () => {
    const b = k.b('10.0.0.7')!;
    expect(k.lockOf(b)).not.toBe(b);
    expect(k.lockOf(b).startsWith(b)).toBe(true);
    expect(k.bEsc('10.0.0.7')).toMatch(/^lt:v2:b:esc:/);
  });
});

describe('rotation', () => {
  it('keysForRead returns builders for new and old kid (new first); writes use only current', () => {
    const ks = keysForRead(ring);
    expect(ks.map((x) => x.kid)).toEqual(['2', '1']);
    expect(ks[1]!.g()).toBe('lt:v1:g');
    expect(keysForRead({ current: ring.current, previous: null }).map((x) => x.kid)).toEqual(['2']);
  });
});
