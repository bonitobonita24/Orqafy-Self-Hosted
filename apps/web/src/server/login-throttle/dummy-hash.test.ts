// ORQ-69 T3: DUMMY_HASH for constant-work verification of unknown/inactive users.
import bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';
import { DUMMY_HASH } from './dummy-hash';

describe('DUMMY_HASH', () => {
  it('is a bcrypt hash at cost 12 (same work as real hashes)', () => {
    expect(DUMMY_HASH).toMatch(/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/);
  });
  it('compare runs and returns false for arbitrary input', async () => {
    expect(await bcrypt.compare('anything', DUMMY_HASH)).toBe(false);
  });
});
