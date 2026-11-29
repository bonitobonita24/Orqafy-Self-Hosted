// authRouter.changePassword (ORQ-55 — self-service password change). Proves:
// wrong current password rejects (generic UNAUTHORIZED, no update call), and a
// correct current password updates passwordHash AND sets passwordChangedAt in
// the SAME update call (the L-2 invariant).
import { describe, expect, it, vi } from 'vitest';
import type { Session } from 'next-auth';
import type { Permission } from '@orqafy/shared';
process.env.AUTH_SECRET ??= 'test-auth-secret-0123456789abcdef0123456789';
import { createCallerFactory } from '../trpc';
import type { TRPCContext } from '../context';

vi.mock('../../lib/password', () => ({
  hashPassword: (plain: string) => Promise.resolve(`hashed:${plain}`),
  verifyPassword: (plain: string, hash: string) =>
    Promise.resolve(hash === `hashed:${plain}`),
}));

const { authRouter } = await import('./auth');

interface UserRow {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  passwordChangedAt: Date | null;
  passwordLoginDisabledAt: Date | null;
  isActive: boolean;
  roleId: string;
}

interface Db {
  users: UserRow[];
  updateCalls: Array<{ where: { id: string }; data: Record<string, unknown> }>;
}

function createDb(): Db {
  return { users: [], updateCalls: [] };
}

function addUser(db: Db, overrides: Partial<UserRow> & { id: string }): UserRow {
  const user: UserRow = {
    name: 'User',
    email: `${overrides.id}@example.com`,
    passwordHash: 'hashed:old-password',
    passwordChangedAt: null,
    passwordLoginDisabledAt: null,
    isActive: true,
    roleId: 'role-staff',
    ...overrides,
  };
  db.users.push(user);
  return user;
}

function makePrisma(db: Db) {
  return {
    user: {
      findUnique: ({ where }: { where: { id?: string; email?: string } }) => {
        const user = db.users.find((u) =>
          where.id !== undefined ? u.id === where.id : u.email === where.email,
        );
        return Promise.resolve(
          user === undefined ? null : { ...user, role: { name: 'Staff', systemKey: null } },
        );
      },
      update: ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        db.updateCalls.push({ where, data });
        const user = db.users.find((u) => u.id === where.id);
        if (user === undefined) throw new Error('user not found');
        Object.assign(user, data);
        return Promise.resolve(user);
      },
    },
    auditLog: {
      create: ({ data }: { data: Record<string, unknown> }) => Promise.resolve({ id: 'a1', ...data }),
    },
  };
}

function caller(db: Db, opts: { asUserId?: string; ip?: string | null } = {}) {
  const userId = opts.asUserId ?? 'user-1';
  const ctx = {
    prisma: makePrisma(db) as unknown as TRPCContext['prisma'],
    session: { user: { id: userId }, expires: '2099-01-01T00:00:00.000Z' } as Session,
    userId,
    permissions: new Set<Permission>(),
    ip: opts.ip ?? null,
  } satisfies TRPCContext;
  return createCallerFactory(authRouter)(ctx);
}

describe('auth.changePassword', () => {
  it('rejects a wrong current password with a generic UNAUTHORIZED and makes no update call', async () => {
    const db = createDb();
    addUser(db, { id: 'user-1', passwordHash: 'hashed:correct-password' });
    const c = caller(db, { asUserId: 'user-1' });

    await expect(
      c.changePassword({ currentPassword: 'wrong-password', newPassword: 'new-password-123' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    expect(db.updateCalls).toHaveLength(0);
  });

  it('updates passwordHash AND sets passwordChangedAt in the same update call on success', async () => {
    const db = createDb();
    addUser(db, { id: 'user-1', passwordHash: 'hashed:correct-password' });
    const c = caller(db, { asUserId: 'user-1' });

    const result = await c.changePassword({
      currentPassword: 'correct-password',
      newPassword: 'new-password-123',
    });
    expect(result.ok).toBe(true);

    expect(db.updateCalls).toHaveLength(1);
    const call = db.updateCalls[0]!;
    expect(call.where).toEqual({ id: 'user-1' });
    expect(call.data.passwordHash).toBe('hashed:new-password-123');
    expect(call.data.passwordChangedAt).toBeInstanceOf(Date);

    const updated = db.users.find((u) => u.id === 'user-1')!;
    expect(updated.passwordHash).toBe('hashed:new-password-123');
    expect(updated.passwordChangedAt).toBeInstanceOf(Date);
  });
});

// ORQ-69 T7 (D-41): changePassword runs through the shared throttle engine
// (`attemptPassword`, action 'changepw') plus a per-session cap, BEFORE the
// bcrypt check. Each test uses its own userId so it never shares a counter
// window with another test (the store is the real process-wide one).
describe('auth.changePassword — login throttle (ORQ-69 DoD-11)', () => {
  const CHANGE_PASSWORD_MAX = 5; // module default in rate-limit.ts, no env override in tests

  it('allows CHANGE_PASSWORD_MAX failed attempts, then blocks the next with TOO_MANY_REQUESTS', async () => {
    const db = createDb();
    const userId = 'rl-user-1';
    addUser(db, { id: userId, passwordHash: 'hashed:correct-password' });
    const c = caller(db, { asUserId: userId });

    for (let i = 0; i < CHANGE_PASSWORD_MAX; i++) {
      await expect(
        c.changePassword({ currentPassword: 'wrong-password', newPassword: 'new-password-123' }),
      ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    }

    // The next attempt is blocked by the rate limiter BEFORE the password is
    // ever checked — even with the CORRECT current password.
    await expect(
      c.changePassword({ currentPassword: 'correct-password', newPassword: 'new-password-123' }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });

    expect(db.updateCalls).toHaveLength(0);
  });

  it('a successful change resets the counter so later failures start from zero', async () => {
    const db = createDb();
    const userId = 'rl-user-2';
    addUser(db, { id: userId, passwordHash: 'hashed:correct-password' });
    const c = caller(db, { asUserId: userId });

    // A few failures, well under the limit.
    for (let i = 0; i < CHANGE_PASSWORD_MAX - 1; i++) {
      await expect(
        c.changePassword({ currentPassword: 'wrong-password', newPassword: 'new-password-123' }),
      ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    }

    // A successful change resets the counter.
    const result = await c.changePassword({
      currentPassword: 'correct-password',
      newPassword: 'new-password-123',
    });
    expect(result.ok).toBe(true);

    // The user's password is now `new-password-123` — CHANGE_PASSWORD_MAX
    // more failures (against the NEW password) are allowed again, proving
    // the counter started from zero after the reset.
    for (let i = 0; i < CHANGE_PASSWORD_MAX; i++) {
      await expect(
        c.changePassword({ currentPassword: 'still-wrong', newPassword: 'another-password-1' }),
      ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    }
  });
});

describe('auth.changePassword — shares limiter C with login (DoD-11)', () => {
  it('failed change-password attempts count toward C1: login fails + one change fail lock the account', async () => {
    const { createPrismaAttemptDeps } = await import('../login-throttle/prisma-deps');
    const { attemptPassword } = await import('../login-throttle/engine');
    const db = createDb();
    const userId = 'c1-user';
    addUser(db, { id: userId, email: 'c1@example.com', passwordHash: 'hashed:correct-password' });
    const deps = createPrismaAttemptDeps(makePrisma(db) as never);
    // 9 wrong web logins from 9 different IPs (A never trips; C1 reaches 9/10).
    for (let i = 0; i < 9; i++) {
      const r = await attemptPassword(deps, {
        action: 'web',
        ip: `203.0.113.${i + 1}`,
        email: 'c1@example.com',
        password: 'wrong',
      });
      expect(r.kind).toBe('invalid');
    }
    const c = caller(db, { asUserId: userId, ip: '198.51.100.7' });
    // The 10th failure (a change-password attempt) is a normal wrong-password answer...
    await expect(
      c.changePassword({ currentPassword: 'wrong-password', newPassword: 'new-password-123' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    // ...and the account is now C1-locked, even for the correct current password.
    await expect(
      c.changePassword({ currentPassword: 'correct-password', newPassword: 'new-password-123' }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    expect(db.updateCalls).toHaveLength(0);
  });

  it('per-session cap: a rotating ctx.ip cannot dodge the limit (6th bad attempt blocked)', async () => {
    const db = createDb();
    const userId = 'cap-user';
    addUser(db, { id: userId, passwordHash: 'hashed:correct-password' });
    for (let i = 0; i < 5; i++) {
      const c = caller(db, { asUserId: userId, ip: `192.0.2.${i + 1}` });
      await expect(
        c.changePassword({ currentPassword: 'wrong-password', newPassword: 'new-password-123' }),
      ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    }
    const c6 = caller(db, { asUserId: userId, ip: '192.0.2.99' });
    await expect(
      c6.changePassword({ currentPassword: 'correct-password', newPassword: 'new-password-123' }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    expect(db.updateCalls).toHaveLength(0);
  });

  it('a password-login-disabled account cannot change its password either (TOO_MANY_REQUESTS)', async () => {
    const db = createDb();
    addUser(db, {
      id: 'dis-user',
      passwordHash: 'hashed:correct-password',
      passwordLoginDisabledAt: new Date(),
    });
    const c = caller(db, { asUserId: 'dis-user' });
    await expect(
      c.changePassword({ currentPassword: 'correct-password', newPassword: 'new-password-123' }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    expect(db.updateCalls).toHaveLength(0);
  });
});
