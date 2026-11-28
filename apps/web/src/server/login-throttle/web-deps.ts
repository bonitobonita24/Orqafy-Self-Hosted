// ORQ-69 T6: production wiring of the throttle engine for the web login (Prisma + bcrypt +
// the shared rate-limit store). Kept out of web-login.ts so that file stays DI-pure.
import 'server-only';
import { prisma } from '@orqafy/db';
import { verifyPassword } from '../../lib/password';
import { writeAudit } from '../audit';
import { getRateLimitStore } from '../rate-limit';
import { getLoginThrottleConfig } from './config';
import type { AttemptDeps } from './engine';

export function createWebAttemptDeps(): AttemptDeps {
  return {
    store: getRateLimitStore(),
    config: getLoginThrottleConfig(),
    findUserByEmail: (email) => prisma.user.findUnique({ where: { email } }),
    findUserById: (id) => prisma.user.findUnique({ where: { id } }),
    verifyPassword,
    writeAudit: (entry) =>
      writeAudit(prisma, {
        userId: entry.userId,
        action: entry.action,
        targetType: entry.targetType,
        ...(entry.targetId !== undefined ? { targetId: entry.targetId } : {}),
        ...(entry.ip !== undefined ? { ip: entry.ip } : {}),
        metadata: entry.metadata,
      }),
    markPasswordLoginDisabled: async (userId) => {
      await prisma.user.update({ where: { id: userId }, data: { passwordLoginDisabledAt: new Date() } });
    },
  };
}
