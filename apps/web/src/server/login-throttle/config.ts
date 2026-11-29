// ORQ-69 T3 (D-41): login-throttle configuration. Env contract is LOGIN_THROTTLE_*.
// Defaults are the weakest acceptable values: an env value that is invalid, or
// weaker than its default, is replaced by the default with a console.error
// (never weaker silently). Secrets live in `Secret` so they cannot leak through
// JSON.stringify / util.inspect / string interpolation / log lines.
import { createHmac } from 'node:crypto';
import { inspect } from 'node:util';
import { z } from 'zod';

const REDACTED = '[REDACTED]';

/** Wrapper that keeps key material out of logs, JSON and error strings. */
export class Secret {
  readonly #value: string;
  constructor(value: string) {
    this.#value = value;
  }
  reveal(): string {
    return this.#value;
  }
  toString(): string {
    return REDACTED;
  }
  toJSON(): string {
    return REDACTED;
  }
  [inspect.custom](): string {
    return REDACTED;
  }
}

export interface KeyMaterial {
  kid: string;
  secret: Secret;
}

export interface Keyring {
  /** Used for every write (consume, lock, sign). */
  current: KeyMaterial;
  /** Rotation only: read (lock checks, cookie verify), never written. */
  previous: KeyMaterial | null;
}

export interface LoginThrottleConfig {
  enabled: boolean;
  a: { points: number; windowS: number; blockS: number };
  b: { points: number; windowS: number; blockS: number; maxBlockS: number };
  b2: { points: number; windowS: number };
  c1: { points: number; windowS: number; blockS: number };
  c24: { points: number; windowS: number };
  g: { failsPerMin: number; spikeS: number; strictAPoints: number };
  deviceCookieDays: number;
  keyring: Keyring;
}

/** `max`: value must be <= default (a count: higher = weaker). `min`: value must be >= default (a duration: shorter = weaker). */
const INT_SPECS = {
  A_POINTS: { def: 5, dir: 'max' },
  A_WINDOW_S: { def: 900, dir: 'min' },
  A_BLOCK_S: { def: 1800, dir: 'min' },
  B_POINTS: { def: 30, dir: 'max' },
  B_WINDOW_S: { def: 1800, dir: 'min' },
  B_BLOCK_S: { def: 1800, dir: 'min' },
  B_MAX_BLOCK_S: { def: 7200, dir: 'min' },
  B2_POINTS: { def: 300, dir: 'max' },
  B2_WINDOW_S: { def: 1800, dir: 'min' },
  C_LOCK_POINTS: { def: 10, dir: 'max' },
  C_LOCK_WINDOW_S: { def: 3600, dir: 'min' },
  C_LOCK_BLOCK_S: { def: 3600, dir: 'min' },
  C_DISABLE_POINTS: { def: 50, dir: 'max' },
  C_DISABLE_WINDOW_S: { def: 86400, dir: 'min' },
  G_FAILS_PER_MIN: { def: 100, dir: 'max' },
  G_SPIKE_S: { def: 1800, dir: 'min' },
  G_STRICT_A_POINTS: { def: 3, dir: 'max' },
  DEVICE_COOKIE_DAYS: { def: 90, dir: 'max' },
} as const;

type IntKey = keyof typeof INT_SPECS;

const intString = z
  .string()
  .trim()
  .regex(/^[0-9]{1,9}$/)
  .transform(Number)
  .pipe(z.number().int().min(1));

const kidSchema = z.string().trim().regex(/^[A-Za-z0-9_-]{1,16}$/);

const DERIVE_LABEL = 'orqafy-login-throttle';
let warnedDerived = false;

export function resetLoginThrottleConfigForTests(): void {
  warnedDerived = false;
  cached = undefined;
}

function readInt(env: NodeJS.ProcessEnv, name: IntKey): number {
  const spec = INT_SPECS[name];
  const envName = `LOGIN_THROTTLE_${name}`;
  const raw = env[envName];
  if (raw === undefined || raw.trim() === '') return spec.def;
  const parsed = intString.safeParse(raw);
  if (!parsed.success) {
    console.error(`[login-throttle] ${envName} is not a positive integer; using default ${spec.def}`);
    return spec.def;
  }
  const v = parsed.data;
  const weaker = spec.dir === 'max' ? v > spec.def : v < spec.def;
  if (weaker) {
    console.error(`[login-throttle] ${envName}=${v} is weaker than the default ${spec.def}; using default`);
    return spec.def;
  }
  return v;
}

function loadKeyring(env: NodeJS.ProcessEnv): Keyring {
  const kidRaw = env.LOGIN_THROTTLE_KEY_ID;
  let kid = '1';
  if (kidRaw !== undefined && kidRaw.trim() !== '') {
    const p = kidSchema.safeParse(kidRaw);
    if (p.success) kid = p.data;
    else console.error('[login-throttle] LOGIN_THROTTLE_KEY_ID is invalid (allowed: A-Z a-z 0-9 _ -, max 16); using "1"');
  }

  let secretValue = env.LOGIN_THROTTLE_KEY_SECRET;
  if (secretValue === undefined || secretValue === '') {
    const auth = env.AUTH_SECRET;
    if (auth === undefined || auth === '') {
      throw new Error('LOGIN_THROTTLE_KEY_SECRET is not set and AUTH_SECRET is not available to derive it');
    }
    if (!warnedDerived) {
      warnedDerived = true;
      console.warn('[login-throttle] LOGIN_THROTTLE_KEY_SECRET is not set; deriving the key secret from AUTH_SECRET');
    }
    secretValue = createHmac('sha256', auth).update(DERIVE_LABEL).digest('hex');
  }

  let previous: KeyMaterial | null = null;
  const prevSecret = env.LOGIN_THROTTLE_KEY_SECRET_PREV;
  const prevKidRaw = env.LOGIN_THROTTLE_KEY_ID_PREV;
  const hasPrevSecret = prevSecret !== undefined && prevSecret !== '';
  const hasPrevKid = prevKidRaw !== undefined && prevKidRaw.trim() !== '';
  if (hasPrevSecret || hasPrevKid) {
    const p = kidSchema.safeParse(prevKidRaw ?? '');
    if (!hasPrevSecret || !hasPrevKid || !p.success) {
      console.error('[login-throttle] rotation needs both LOGIN_THROTTLE_KEY_SECRET_PREV and a valid LOGIN_THROTTLE_KEY_ID_PREV; previous key ignored');
    } else if (p.data === kid) {
      console.error('[login-throttle] LOGIN_THROTTLE_KEY_ID_PREV equals the current key id; previous key ignored');
    } else {
      previous = { kid: p.data, secret: new Secret(prevSecret) };
    }
  }

  return { current: { kid, secret: new Secret(secretValue) }, previous };
}

export function loadLoginThrottleConfig(env: NodeJS.ProcessEnv = process.env): LoginThrottleConfig {
  const isProd = env.NODE_ENV === 'production';
  let enabled = true;
  if (env.LOGIN_THROTTLE_ENABLED?.trim().toLowerCase() === 'false') {
    if (isProd) console.error('[login-throttle] LOGIN_THROTTLE_ENABLED=false is ignored in production');
    else enabled = false;
  }
  const i = (n: IntKey): number => readInt(env, n);
  return {
    enabled,
    a: { points: i('A_POINTS'), windowS: i('A_WINDOW_S'), blockS: i('A_BLOCK_S') },
    b: { points: i('B_POINTS'), windowS: i('B_WINDOW_S'), blockS: i('B_BLOCK_S'), maxBlockS: i('B_MAX_BLOCK_S') },
    b2: { points: i('B2_POINTS'), windowS: i('B2_WINDOW_S') },
    c1: { points: i('C_LOCK_POINTS'), windowS: i('C_LOCK_WINDOW_S'), blockS: i('C_LOCK_BLOCK_S') },
    c24: { points: i('C_DISABLE_POINTS'), windowS: i('C_DISABLE_WINDOW_S') },
    g: { failsPerMin: i('G_FAILS_PER_MIN'), spikeS: i('G_SPIKE_S'), strictAPoints: i('G_STRICT_A_POINTS') },
    deviceCookieDays: i('DEVICE_COOKIE_DAYS'),
    keyring: loadKeyring(env),
  };
}

let cached: LoginThrottleConfig | undefined;

/** Process-wide config, loaded once from process.env. */
export function getLoginThrottleConfig(): LoginThrottleConfig {
  cached ??= loadLoginThrottleConfig(process.env);
  return cached;
}
