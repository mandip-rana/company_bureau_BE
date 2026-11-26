const crypto = require('crypto');
const { pool } = require('../../config/database');
const passwordService = require('../auth/password.service');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const paPortalJwt = require('./pa-portal-jwt.service');
const constants = require('../../shared/constants');

function generateTemporaryPassword() {
  return crypto.randomBytes(9).toString('base64url').replace(/[^a-zA-Z0-9]/g, 'x').slice(0, 12);
}

function mapPaClientPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    paCode: row.paCode,
    firmName: row.firmName,
    contactName: row.contactName,
    email: row.email,
    phone: row.phone,
    mustChangePassword: row.mustChangePassword,
    loginSentAt: row.loginSentAt,
    lastLoginAt: row.lastLoginAt,
  };
}

async function login(email, password) {
  const client = await pool.connect();
  try {
    const row = await paClientRepo.findByEmailNormalized(client, email);
    if (!row || !row.isActive) {
      const err = new Error('Invalid email or password');
      err.statusCode = constants.HTTP_STATUS.UNAUTHORIZED;
      throw err;
    }
    const valid = await passwordService.compare(password, row.passwordHash || '');
    if (!valid) {
      const err = new Error('Invalid email or password');
      err.statusCode = constants.HTTP_STATUS.UNAUTHORIZED;
      throw err;
    }
    await paClientRepo.updateLastLogin(client, row.id);
    const accessToken = paPortalJwt.signPaPortalAccessToken({
      paClientId: row.id,
      email: row.email,
    });
    return {
      accessToken,
      expiresIn: process.env.PA_PORTAL_JWT_EXPIRES_IN || '8h',
      paClient: mapPaClientPublic(row),
    };
  } finally {
    client.release();
  }
}

async function changePassword(paClientId, currentPassword, newPassword) {
  if (String(newPassword).length < 8) {
    const err = new Error('New password must be at least 8 characters');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const client = await pool.connect();
  try {
    const row = await paClientRepo.findById(client, paClientId);
    if (!row) {
      const err = new Error('PA client not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const valid = await passwordService.compare(currentPassword, row.passwordHash || '');
    if (!valid) {
      const err = new Error('Current password is incorrect');
      err.statusCode = constants.HTTP_STATUS.UNAUTHORIZED;
      throw err;
    }
    const passwordHash = await passwordService.hash(newPassword);
    await paClientRepo.updatePassword(client, row.id, {
      passwordHash,
      mustChangePassword: false,
    });
    return { changed: true };
  } finally {
    client.release();
  }
}

module.exports = {
  generateTemporaryPassword,
  mapPaClientPublic,
  login,
  changePassword,
};
