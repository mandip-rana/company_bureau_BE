/**
 * Integration test example: POST /api/auth/signin
 * Requires DB with users table and a test user, or use mocks. This version uses the real app and mocks DB.
 */
const request = require('supertest');

jest.mock('../../src/modules/auth/refresh-token.service');
jest.mock('../../src/modules/auth/auth.repository', () => ({
  findUserByEmail: jest.fn(),
  findUserById: jest.fn(),
}));

const refreshTokenService = require('../../src/modules/auth/refresh-token.service');
const authRepository = require('../../src/modules/auth/auth.repository');

const app = require('../../src/app');

describe('POST /api/auth/signin', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    refreshTokenService.createRefreshToken.mockResolvedValue('refresh-token-123');
  });

  it('returns 400 when email is missing', async () => {
    const res = await request(app)
      .post('/api/auth/signin')
      .send({ password: 'secret' })
      .expect(400);
    expect(res.body).toMatchObject({ status: 400 });
    expect(res.body.message).toMatch(/email/);
  });

  it('returns 400 when password is missing', async () => {
    const res = await request(app).post('/api/auth/signin').send({ email: 'a@b.com' }).expect(400);
    expect(res.body).toMatchObject({ status: 400 });
    expect(res.body.message).toMatch(/password/);
  });

  it('returns 401 for invalid credentials', async () => {
    authRepository.findUserByEmail.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/auth/signin')
      .send({ email: 'nobody@test.com', password: 'wrong' })
      .expect(401);
    expect(res.body).toMatchObject({ status: 401 });
    expect(res.body.message).toMatch(/Invalid/);
  });

  it('returns 200 and tokens for valid credentials with RBAC', async () => {
    const bcrypt = require('bcrypt');
    const hash = await bcrypt.hash('correctPassword', 12);
    authRepository.findUserByEmail.mockResolvedValue({
      id: 'user-id',
      email: 'user@test.com',
      password_hash: hash,
      role: 'agent',
      is_active: true,
    });

    const res = await request(app)
      .post('/api/auth/signin')
      .send({ email: 'user@test.com', password: 'correctPassword' })
      .expect(200);

    expect(res.body).toMatchObject({ status: 200, message: 'Signed in successfully' });
    expect(res.body.data).toBeDefined();
    expect(res.body.data.accessToken).toBeDefined();
    expect(res.body.data.refreshToken).toBe('refresh-token-123');
    expect(res.body.data.user).toEqual({ id: 'user-id', email: 'user@test.com', role: 'agent' });
    expect(res.body.data.rbac).toEqual({ role: 'agent' });
  });
});
