const { hash, compare, SALT_ROUNDS } = require('../../../src/modules/auth/password.service');

describe('password.service', () => {
  describe('hash', () => {
    it('returns a hash different from plain password', async () => {
      const plain = 'mySecretPassword123';
      const hashed = await hash(plain);
      expect(hashed).not.toBe(plain);
      expect(hashed).toMatch(/^\$2[aby]\$/);
      expect(hashed.length).toBeGreaterThan(50);
    });

    it('produces different hashes for same password (salt)', async () => {
      const plain = 'samePassword';
      const h1 = await hash(plain);
      const h2 = await hash(plain);
      expect(h1).not.toBe(h2);
    });
  });

  describe('compare', () => {
    it('returns true for matching password and hash', async () => {
      const plain = 'testPassword';
      const hashed = await hash(plain);
      const result = await compare(plain, hashed);
      expect(result).toBe(true);
    });

    it('returns false for wrong password', async () => {
      const hashed = await hash('correct');
      const result = await compare('wrong', hashed);
      expect(result).toBe(false);
    });
  });

  describe('SALT_ROUNDS', () => {
    it('is 12', () => {
      expect(SALT_ROUNDS).toBe(12);
    });
  });
});
