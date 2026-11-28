// Session / identity router. The credentials sign-in itself is handled by
// Auth.js (src/auth.ts); this exposes the authenticated caller + their resolved
// permissions to the app.
import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { router, protectedProcedure } from '../trpc';
import { writeAudit } from '../audit';
import { hashPassword } from '../../lib/password';
import { getRateLimitStore } from '../rate-limit';
import { getLoginThrottleConfig } from '../login-throttle/config';
import { attemptPassword } from '../login-throttle/engine';
import { keysForRead } from '../login-throttle/keys';
import { createPrismaAttemptDeps } from '../login-throttle/prisma-deps';

const TOO_MANY = 'Too many attempts. Try again later.';

export const authRouter = router({
  /** The current user (safe fields) + their effective permissions (D-17). */
  me: protectedProcedure.query(async ({ ctx }) => {
    const user = await ctx.prisma.user.findUnique({
      where: { id: ctx.userId },
      include: { role: true },
    });
    return {
      id: ctx.userId,
      name: user?.name ?? null,
      email: user?.email ?? null,
      role: user?.role.name ?? null,
      roleKey: user?.role.systemKey ?? null,
      permissions: [...ctx.permissions],
    };
  }),

  /**
   * Self-service password change (ORQ-55). Requires the caller's current
   * password; never reveals which field is wrong (generic UNAUTHORIZED).
   * passwordHash and passwordChangedAt are always set together (L-2).
   *
   * Throttled (ORQ-69 / D-41): the current-password check runs through the
   * shared login-throttle engine (`attemptPassword`, action 'changepw'), so
   * failures count toward limiters A / C1 / C24 / G / B / B2 exactly like a
   * login, and a blocked or password-login-disabled account never reaches
   * bcrypt. On top, a per-session cap (limiter-A shape, ip='session') keeps a
   * stolen session from guessing the current password by rotating IPs.
   */
  changePassword: protectedProcedure
    .input(
      z.object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(8),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const store = getRateLimitStore();
      const config = getLoginThrottleConfig();
      const keys = keysForRead(config.keyring)[0]!;
      const acct = keys.acctByUserId(ctx.userId);
      const gen = (await store.peek(keys.gen(acct)))?.count ?? 0;
      const capKey = keys.a(gen, acct, 'session');
      const cap = await store.consume(
        capKey,
        keys.lockOf(capKey),
        config.a.windowS * 1000,
        config.a.points,
        config.a.blockS * 1000,
      );
      if (cap.blocked) throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: TOO_MANY });

      const result = await attemptPassword(createPrismaAttemptDeps(ctx.prisma), {
        action: 'changepw',
        ip: ctx.ip,
        userId: ctx.userId,
        password: input.currentPassword,
      });
      if (result.kind === 'blocked' || result.kind === 'disabled') {
        throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: TOO_MANY });
      }
      if (result.kind !== 'ok') {
        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Current password is incorrect.' });
      }
      await store.reset(capKey);

      await ctx.prisma.user.update({
        where: { id: ctx.userId },
        data: {
          passwordHash: await hashPassword(input.newPassword),
          passwordChangedAt: new Date(),
        },
      });

      await writeAudit(ctx.prisma, {
        userId: ctx.userId,
        ip: ctx.ip,
        action: 'auth.password_change',
        targetType: 'user',
        targetId: ctx.userId,
      });

      return { ok: true as const };
    }),
});
