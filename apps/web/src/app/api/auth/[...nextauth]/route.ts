// Auth.js v5 route handlers (sign-in / callback / session).
// ORQ-69 T6 (D-41): POST /api/auth/callback/credentials goes through the throttle wrapper
// (origin check, caps, limiters, single bcrypt, device cookie). Every other auth path
// (csrf, session, signout, providers) passes straight through to Auth.js.
import { handlers } from '@/auth';
import { prisma } from '@orqafy/db';
import { createPrismaAttemptDeps } from '@/server/login-throttle/prisma-deps';
import { CREDENTIALS_CALLBACK_PATH, handleCredentialsPost } from '@/server/login-throttle/web-login';

export const { GET } = handlers;

export async function POST(req: Request): Promise<Response> {
  if (new URL(req.url).pathname !== CREDENTIALS_CALLBACK_PATH) {
    return handlers.POST(req as Parameters<typeof handlers.POST>[0]);
  }
  return handleCredentialsPost(req, {
    attempt: createPrismaAttemptDeps(prisma),
    handlersPost: (r) => handlers.POST(r as Parameters<typeof handlers.POST>[0]),
  });
}
