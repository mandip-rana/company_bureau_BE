const constants = require('../../../src/shared/constants');

jest.mock('../../../src/modules/auth/auth.repository', () => ({
  findUserByEmail: jest.fn(),
  findUserById: jest.fn(),
}));
jest.mock('../../../src/database/repositories/user.repository', () => ({
  create: jest.fn(),
  findById: jest.fn(),
}));
jest.mock('../../../src/modules/auth/password.service', () => ({
  hash: jest.fn((p) => Promise.resolve('hashed-' + p)),
  compare: jest.fn(),
}));
jest.mock('../../../src/modules/auth/jwt.service', () => ({
  signAccessToken: jest.fn(() => 'access-token'),
  signRefreshToken: jest.fn(() => 'refresh-token'),
  verifyRefreshToken: jest.fn(),
  hashRefreshToken: jest.fn((t) => 'hash-' + t),
}));
jest.mock('../../../src/modules/auth/refresh-token.service', () => ({
  createRefreshToken: jest.fn(() => Promise.resolve('new-refresh-token')),
  validateAndRotate: jest.fn(),
  revokeAllForUser: jest.fn(() => Promise.resolve()),
}));

const authRepository = require('../../../src/modules/auth/auth.repository');
const userRepository = require('../../../src/database/repositories/user.repository');
const passwordService = require('../../../src/modules/auth/password.service');
const refreshTokenService = require('../../../src/modules/auth/refresh-token.service');
const authService = require('../../../src/modules/auth/auth.service');

describe('auth.service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('login', () => {
    it('returns access and refresh token for valid credentials', async () => {
      authRepository.findUserByEmail.mockResolvedValue({
        id: 'user-1',
        email: 'u@test.com',
        password_hash: 'hashed',
        role: constants.ROLES.AGENT,
        is_active: true,
      });
      passwordService.compare.mockResolvedValue(true);

      const result = await authService.login('u@test.com', 'password');

      expect(result.accessToken).toBe('access-token');
      expect(result.refreshToken).toBeDefined();
      expect(result.user).toEqual({ id: 'user-1', email: 'u@test.com', role: constants.ROLES.AGENT });
      expect(refreshTokenService.createRefreshToken).toHaveBeenCalledWith('user-1');
    });

    it('throws for invalid password', async () => {
      authRepository.findUserByEmail.mockResolvedValue({
        id: 'user-1',
        email: 'u@test.com',
        password_hash: 'hashed',
        role: constants.ROLES.CUSTOMER,
        is_active: true,
      });
      passwordService.compare.mockResolvedValue(false);

      await expect(authService.login('u@test.com', 'wrong')).rejects.toMatchObject({
        message: 'Invalid email or password',
        statusCode: 401,
      });
    });

    it('throws for unknown email', async () => {
      authRepository.findUserByEmail.mockResolvedValue(null);

      await expect(authService.login('unknown@test.com', 'pass')).rejects.toMatchObject({
        message: 'Invalid email or password',
        statusCode: 401,
      });
    });
  });

  
});
