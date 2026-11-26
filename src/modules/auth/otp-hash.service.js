const bcrypt = require('bcrypt');

/** Lower rounds than passwords — OTPs are short-lived and verified often. */
const OTP_SALT_ROUNDS = parseInt(process.env.OTP_HASH_SALT_ROUNDS || '8', 10);

async function hashOtp(plainOtp) {
  return bcrypt.hash(String(plainOtp), OTP_SALT_ROUNDS);
}

async function compareOtp(plainOtp, hashToCompare) {
  return bcrypt.compare(String(plainOtp), hashToCompare);
}

module.exports = {
  hashOtp,
  compareOtp,
  OTP_SALT_ROUNDS,
};
