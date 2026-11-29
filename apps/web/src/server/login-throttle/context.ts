// ORQ-69 T6 (D-41): hands the throttle verdict from the route wrapper to Auth.js
// `authorize()`. The wrapper runs `attemptPassword` (which already did the single
// bcrypt compare) and then calls `handlers.POST(req)` inside `throttleAls.run(result, ...)`.
// `authorize()` only reads this store; with no store (any path that bypasses the
// wrapper) it fails closed. Verified by the T0 spike (spike.test.ts).
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AttemptResult } from './engine';

export const throttleAls = new AsyncLocalStorage<AttemptResult>();
