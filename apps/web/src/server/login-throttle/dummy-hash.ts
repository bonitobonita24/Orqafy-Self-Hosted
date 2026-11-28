// ORQ-69 T3: a bcrypt hash used to burn the same work for unknown / inactive
// accounts, so response timing does not reveal whether an account exists.
// Cost matches src/lib/password.ts ROUNDS (12). Computed once at module load from
// random input, so it is never a known password's hash.
import 'server-only';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';

const ROUNDS = 12;

export const DUMMY_HASH: string = bcrypt.hashSync(randomBytes(24).toString('base64url'), ROUNDS);
