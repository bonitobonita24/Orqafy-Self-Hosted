// Users + roles + permission groups + per-user overrides (D-17). All writes are
// gated behind `manage_users`; the permission builder (custom groups, overrides)
// is a v1 build item and its full editor UI is Part 6 — the API surface is here.
import { randomBytes } from 'crypto';
import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import type { Permission } from '@orqafy/db';
import { permissionEnum, systemRoleEnum, eraseUserSchema } from '@orqafy/shared';
import { router, protectedProcedure, permissionProcedure } from '../trpc';
import { omitUndefined } from '../util';
import { writeAudit } from '../audit';
import { hashPassword } from '../../lib/password';
import { computeEffectivePermissions } from '../permissions';
import { getRateLimitStore } from '../rate-limit';
import { getLoginThrottleConfig } from '../login-throttle/config';
import { keysForRead } from '../login-throttle/keys';

const UNLOCK_CAP_PER_DAY = 20;
const DAY_MS = 86_400_000;
// Generation counters only need to outlive the A/C1 keys they orphan (<= 1 h).
const GEN_TTL_MS = 7 * DAY_MS;

const manageUsers = () => permissionProcedure('manage_users');

const ADMIN_PERMISSIONS: readonly Permission[] = ['manage_users', 'configure_server'];

function hasAdminPower(perms: ReadonlySet<Permission>): boolean {
  return ADMIN_PERMISSIONS.some((p) => perms.has(p));
}

export const usersRouter = router({
  list: manageUsers().query(async ({ ctx }) => {
    return ctx.prisma.user.findMany({
      orderBy: { createdAt: 'asc' },
      include: { role: { select: { name: true, systemKey: true } } },
    });
  }),

  byId: manageUsers()
    .input(z.object({ id: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      return ctx.prisma.user.findUnique({
        where: { id: input.id },
        include: { role: true, groups: true, overrides: true },
      });
    }),

  create: manageUsers()
    .input(
      z.object({
        name: z.string().min(1),
        email: z.string().email(),
        password: z.string().min(8),
        roleId: z.string().min(1),
        groupIds: z.array(z.string().min(1)).default([]),
        phone: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const passwordHash = await hashPassword(input.password);
      return ctx.prisma.user.create({
        data: {
          name: input.name,
          email: input.email.trim().toLowerCase(),
          passwordHash,
          roleId: input.roleId,
          groups: { connect: input.groupIds.map((id) => ({ id })) },
          ...omitUndefined({ phone: input.phone }),
        },
      });
    }),

  update: manageUsers()
    .input(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1).optional(),
        roleId: z.string().min(1).optional(),
        phone: z.string().optional(),
        isActive: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { id, ...rest } = input;
      return ctx.prisma.user.update({ where: { id }, data: omitUndefined(rest) });
    }),

  /**
   * Admin-set password reset (ORQ-55). The admin types the new password
   * directly — no system-generated OTP (owner decision). passwordHash and
   * passwordChangedAt are always set together in one update call (L-2).
   */
  resetPassword: manageUsers()
    .input(
      z.object({
        userId: z.string().min(1),
        newPassword: z.string().min(8),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const before = await ctx.prisma.user.findUnique({
        where: { id: input.userId },
        select: { passwordLoginDisabledAt: true },
      });
      await ctx.prisma.user.update({
        where: { id: input.userId },
        data: {
          passwordHash: await hashPassword(input.newPassword),
          passwordChangedAt: new Date(),
          // D-37/D-41: an admin reset is the recovery for a C24-disabled account.
          passwordLoginDisabledAt: null,
        },
      });

      // Clear the 24 h failure counter under every key id in play (rotation).
      const store = getRateLimitStore();
      for (const keys of keysForRead(getLoginThrottleConfig().keyring)) {
        await store.reset(keys.c24(keys.acctByUserId(input.userId)));
      }

      await writeAudit(ctx.prisma, {
        userId: ctx.userId,
        ip: ctx.ip,
        action: 'auth.password_reset',
        targetType: 'user',
        targetId: input.userId,
        metadata: { reenabledPasswordLogin: before?.passwordLoginDisabledAt != null },
      });

      return { ok: true as const };
    }),

  /**
   * Lift an account lock early (ORQ-69 / D-41). Bumps the account's generation
   * counter (orphans every A + C1 key) and clears the current C1 counter+lock.
   * Does NOT touch B (network lock), C24 or the disable flag (only resetPassword
   * re-enables). Reason required; capped per actor per day; audited.
   */
  unlockLogin: manageUsers()
    .input(
      z.object({
        userId: z.string().min(1),
        reason: z.string().trim().min(5).max(500),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const store = getRateLimitStore();
      const cap = await store.consume(
        `lt:unlock:${ctx.userId}`,
        `lt:unlock:${ctx.userId}:lock`,
        DAY_MS,
        UNLOCK_CAP_PER_DAY,
        DAY_MS,
      );
      if (cap.blocked) {
        throw new TRPCError({
          code: 'TOO_MANY_REQUESTS',
          message: 'Daily unlock limit reached. Try again tomorrow.',
        });
      }

      const target = await ctx.prisma.user.findUnique({
        where: { id: input.userId },
        select: { id: true },
      });
      if (target === null) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'User not found' });
      }

      const cfg = getLoginThrottleConfig();
      for (const keys of keysForRead(cfg.keyring)) {
        const acct = keys.acctByUserId(target.id);
        const genKey = keys.gen(acct);
        const gen = (await store.peek(genKey))?.count ?? 0;
        const c1 = keys.c1(gen, acct);
        await store.reset(keys.lockOf(c1));
        await store.reset(c1);
        await store.incr(genKey, GEN_TTL_MS);
      }

      await writeAudit(ctx.prisma, {
        userId: ctx.userId,
        ip: ctx.ip,
        action: 'auth.unlock_manual',
        targetType: 'user',
        targetId: target.id,
        metadata: { reason: input.reason },
      });

      return { ok: true as const };
    }),

  /** Per-user permission override (D-17): grant or revoke a single permission. */
  setOverride: manageUsers()
    .input(
      z.object({
        userId: z.string().min(1),
        permission: permissionEnum,
        granted: z.boolean(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      return ctx.prisma.userPermissionOverride.upsert({
        where: { userId_permission: { userId: input.userId, permission: input.permission } },
        create: { userId: input.userId, permission: input.permission, granted: input.granted },
        update: { granted: input.granted },
      });
    }),

  clearOverride: manageUsers()
    .input(z.object({ userId: z.string().min(1), permission: permissionEnum }))
    .mutation(async ({ ctx, input }) => {
      await ctx.prisma.userPermissionOverride.deleteMany({
        where: { userId: input.userId, permission: input.permission },
      });
      return { ok: true as const };
    }),

  /**
   * Right-to-erasure (DPA W5, `.ai_prompt/privacy.md` dsr.erase) — CONTROLLER-
   * OPERATED, pseudonymize-in-place. Never hard-deletes the User row: tasks,
   * documents, photos, milestones, and AuditLog rows reference it as a
   * business/legal record and are RETAINED. Session/mobile-token revocation
   * is implicit — `isActive: false` is re-checked on every request (H-2),
   * there is no token table to separately invalidate.
   */
  erase: manageUsers()
    .input(eraseUserSchema)
    .mutation(async ({ ctx, input }) => {
      if (input.userId === ctx.userId) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'You cannot erase your own account — ask another administrator.',
        });
      }

      const target = await ctx.prisma.user.findUnique({
        where: { id: input.userId },
        include: { role: true, groups: true, overrides: true },
      });
      if (target === null) throw new TRPCError({ code: 'NOT_FOUND' });
      if (target.anonymizedAt !== null) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'This user is already erased.' });
      }

      // Last-admin guard: if the target currently holds admin-tier power
      // (manage_users or configure_server, via role ∪ groups ∪ overrides —
      // same resolution as context.ts/trpc.ts), at least one OTHER active,
      // non-erased user must retain that power after this erasure.
      if (hasAdminPower(computeEffectivePermissions(target))) {
        const others = await ctx.prisma.user.findMany({
          where: { id: { not: target.id }, isActive: true, anonymizedAt: null },
          include: { role: true, groups: true, overrides: true },
        });
        const adminRemains = others.some((u) => hasAdminPower(computeEffectivePermissions(u)));
        if (!adminRemains) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Cannot erase the last administrator.',
          });
        }
      }

      // Scrub PII. User columns beyond id/roleId/isActive/timestamps are:
      // name, email, phone, passwordHash — all four are scrubbed below.
      const randomPasswordHash = await hashPassword(randomBytes(32).toString('hex'));
      const anonymizedEmail = `erased+${target.id}@orqafy.invalid`;

      await ctx.prisma.$transaction(async (tx) => {
        // Notifications are transient per-user alerts — no retention value once erased.
        await tx.notification.deleteMany({ where: { userId: target.id } });
        // Leave requests themselves are a business/attendance record and are
        // RETAINED; only the free-text `reason` (potentially sensitive) is cleared.
        await tx.leaveRequest.updateMany({
          where: { userId: target.id },
          data: { reason: null },
        });
        await tx.user.update({
          where: { id: target.id },
          data: {
            name: 'Erased user',
            email: anonymizedEmail,
            phone: null,
            passwordHash: randomPasswordHash,
            isActive: false,
            anonymizedAt: new Date(),
          },
        });
      });

      await writeAudit(ctx.prisma, {
        userId: ctx.userId,
        ip: ctx.ip,
        action: 'data_subject.erase',
        targetType: 'user',
        targetId: target.id,
        metadata: {},
      });

      return { ok: true as const };
    }),
});

export const rolesRouter = router({
  /** The full permission vocabulary — the atoms the group builder composes. */
  permissions: protectedProcedure.query(() => permissionEnum.options),

  /** All permission groups (system roles + custom groups). */
  list: protectedProcedure.query(async ({ ctx }) => {
    return ctx.prisma.permissionGroup.findMany({ orderBy: { createdAt: 'asc' } });
  }),

  create: permissionProcedure('manage_users')
    .input(
      z.object({
        name: z.string().min(1),
        permissions: z.array(permissionEnum).default([]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      return ctx.prisma.permissionGroup.create({
        data: { name: input.name, permissions: input.permissions, isSystem: false },
      });
    }),

  update: permissionProcedure('manage_users')
    .input(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1).optional(),
        permissions: z.array(permissionEnum).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const group = await ctx.prisma.permissionGroup.findUnique({ where: { id: input.id } });
      if (group === null) throw new TRPCError({ code: 'NOT_FOUND' });
      // System-role groups keep their identity; only their permission set is editable.
      const data = omitUndefined({
        name: group.isSystem ? undefined : input.name,
        permissions: input.permissions,
      });
      return ctx.prisma.permissionGroup.update({ where: { id: input.id }, data });
    }),

  delete: permissionProcedure('manage_users')
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const group = await ctx.prisma.permissionGroup.findUnique({ where: { id: input.id } });
      if (group === null) throw new TRPCError({ code: 'NOT_FOUND' });
      if (group.isSystem) {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'System roles cannot be deleted.' });
      }
      await ctx.prisma.permissionGroup.delete({ where: { id: input.id } });
      return { ok: true as const };
    }),

  /** Enumerate the predefined system-role keys (UI labels). */
  systemKeys: protectedProcedure.query(() => systemRoleEnum.options),
});
