import { describe, expect, it } from 'vitest';
import { auditIp, writeAudit } from './audit';

function makePrisma() {
  const rows: Array<Record<string, unknown>> = [];
  const prisma = {
    auditLog: {
      create: ({ data }: { data: Record<string, unknown> }) => {
        rows.push(data);
        return Promise.resolve({ id: `a${rows.length}`, ...data });
      },
    },
  };
  return { prisma, rows };
}

describe('writeAudit', () => {
  it('writes userId/action/targetType/targetId/metadata', async () => {
    const { prisma, rows } = makePrisma();
    await writeAudit(prisma as never, {
      userId: 'u1',
      action: 'org.settings.update',
      targetType: 'organization',
      targetId: 'org1',
      metadata: { changedKeys: ['dpoName'] },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: 'u1',
      action: 'org.settings.update',
      targetType: 'organization',
      targetId: 'org1',
      metadata: { changedKeys: ['dpoName'] },
    });
  });

  it('accepts userId null (unauthenticated actor) and writes it as NULL', async () => {
    const { prisma, rows } = makePrisma();
    await writeAudit(prisma as never, {
      userId: null,
      action: 'auth.login_failed',
      targetType: 'user',
      ip: '10.0.0.1',
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: null, action: 'auth.login_failed', ip: '10.0.0.1' });
  });

  it('omits targetId/ip/metadata when not provided (no explicit undefined keys)', async () => {
    const { prisma, rows } = makePrisma();
    await writeAudit(prisma as never, {
      userId: 'u1',
      action: 'org.settings.update',
      targetType: 'organization',
    });
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (row === undefined) throw new Error('expected a row');
    expect('targetId' in row).toBe(false);
    expect('ip' in row).toBe(false);
    expect('metadata' in row).toBe(false);
  });

  it('includes ip when provided', async () => {
    const { prisma, rows } = makePrisma();
    await writeAudit(prisma as never, {
      userId: 'u1',
      action: 'org.settings.update',
      targetType: 'organization',
      ip: '203.0.113.7',
    });
    expect(rows[0]).toMatchObject({ ip: '203.0.113.7' });
  });
});

describe('auditIp', () => {
  it('returns the TCP peer stamped by the custom server', () => {
    const req = new Request('http://x/', { headers: { 'x-orqafy-peer-ip': '198.51.100.9' } });
    expect(auditIp(req)).toBe('198.51.100.9');
  });

  it('ignores a client-sent X-Forwarded-For (forged audit IP)', () => {
    const req = new Request('http://x/', {
      headers: { 'x-orqafy-peer-ip': '198.51.100.9', 'x-forwarded-for': '6.6.6.6' },
    });
    expect(auditIp(req)).toBe('198.51.100.9');
  });

  it('returns null when the IP is unknown', () => {
    expect(auditIp(new Request('http://x/'))).toBeNull();
  });
});

describe('writeAudit ip null', () => {
  it('omits ip when null', async () => {
    const { prisma, rows } = makePrisma();
    await writeAudit(prisma as never, {
      userId: 'u1',
      action: 'a',
      targetType: 'user',
      ip: null,
    });
    const row = rows[0];
    if (row === undefined) throw new Error('expected a row');
    expect('ip' in row).toBe(false);
  });
});
