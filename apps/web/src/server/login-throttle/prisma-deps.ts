// ORQ-69 (D-41): the ONE production wiring of the throttle engine's injected deps
// (Prisma lookups, bcrypt, audit, `markPasswordLoginDisabled` -> User.passwordLoginDisabledAt).
// Shared by the web credentials login, the mobile login route and change-password.
import 'server-only';
import type { PrismaClient } from '@orqafy/db';
import { verifyPassword } from '../../lib/password';
import { writeAudit } from '../audit';
import { getRateLimitStore } from '../rate-limit';
import { getLoginThrottleConfig } from './config';
import type { AttemptAudit, AttemptDeps, AttemptUser } from './engine';

type ThrottlePrisma = Pick<PrismaClient, 'user' | 'auditLog'>;

function toAttemptUser(row: {
  id: string;
  name: string | null;
  email: string;
  isActive: boolean;
  passwordHash: string;
  passwordChangedAt: Date | null;
  passwordLoginDisabledAt: Date | null;
}): AttemptUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    isActive: row.isActive,
    passwordHash: row.passwordHash,
    passwordChangedAt: row.passwordChangedAt,
    passwordLoginDisabledAt: row.passwordLoginDisabledAt,
  };
}

export function createPrismaAttemptDeps(prisma: ThrottlePrisma): AttemptDeps {
  return {
    store: getRateLimitStore(),
    config: getLoginThrottleConfig(),
    findUserByEmail: async (email) => {
      const row = await prisma.user.findUnique({ where: { email } });
      return row === null ? null : toAttemptUser(row);
    },
    findUserById: async (id) => {
      const row = await prisma.user.findUnique({ where: { id } });
      return row === null ? null : toAttemptUser(row);
    },
    verifyPassword,
    writeAudit: (entry: AttemptAudit) =>
      writeAudit(prisma, {
        userId: entry.userId,
        action: entry.action,
        targetType: entry.targetType,
        ...(entry.targetId !== undefined ? { targetId: entry.targetId } : {}),
        ...(entry.ip !== undefined ? { ip: entry.ip } : {}),
        metadata: entry.metadata,
      }),
    markPasswordLoginDisabled: async (userId) => {
      await prisma.user.update({
        where: { id: userId },
        data: { passwordLoginDisabledAt: new Date() },
      });
    },
  };
}
