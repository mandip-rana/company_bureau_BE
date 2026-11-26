const bcrypt = require('bcrypt');

const SALT_ROUNDS = 12;

/**
 * Hash a plain password. Never store plain passwords.
 */
async function hash(plainPassword) {
  return bcrypt.hash(plainPassword, SALT_ROUNDS);
}

/**
 * Compare plain password with stored hash.
 */
async function compare(plainPassword, hashToCompare) {
  return bcrypt.compare(plainPassword, hashToCompare);
}

module.exports = {
  hash,
  compare,
  SALT_ROUNDS,
};
