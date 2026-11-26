const jwt = require('jsonwebtoken');

const originalEnv = process.env;

beforeEach(() => {
  jest.resetModules();
  process.env = { ...originalEnv, JWT_SECRET: 'test-secret', JWT_ACCESS_EXPIRES_IN: '15m', JWT_REFRESH_EXPIRES_IN: '7d' };
});

afterAll(() => {
  process.env = originalEnv;
});

describe('jwt.service', () => {
  it('signAccessToken produces a JWT with userId and role', () => {
    const jwtService = require('../../../src/modules/auth/jwt.service');
    const token = jwtService.signAccessToken({ userId: 'u1', role: 'admin', email: 'a@b.com' });
    expect(token).toBeDefined();
    expect(typeof token).toBe('string');
    const decoded = jwt.verify(token, 'test-secret');
    expect(decoded.userId).toBe('u1');
    expect(decoded.role).toBe('admin');
    expect(decoded.email).toBe('a@b.com');
    expect(decoded.exp).toBeDefined();
  });

  it('verifyAccessToken decodes token signed with current secret', () => {
    const jwtService = require('../../../src/modules/auth/jwt.service');
    const token = jwtService.signAccessToken({ userId: 'u2', role: 'agent' });
    const decoded = jwtService.verifyAccessToken(token);
    expect(decoded.userId).toBe('u2');
    expect(decoded.role).toBe('agent');
  });

  it('verifyAccessToken throws for invalid token', () => {
    const jwtService = require('../../../src/modules/auth/jwt.service');
    expect(() => jwtService.verifyAccessToken('invalid')).toThrow();
  });

  it('hashRefreshToken returns a hex string', () => {
    const jwtService = require('../../../src/modules/auth/jwt.service');
    const hash1 = jwtService.hashRefreshToken('token-a');
    const hash2 = jwtService.hashRefreshToken('token-a');
    expect(hash1).toBe(hash2);
    expect(hash1).toMatch(/^[a-f0-9]+$/);
    expect(jwtService.hashRefreshToken('token-b')).not.toBe(hash1);
  });
});
