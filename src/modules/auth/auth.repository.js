const userRepository = require('../../database/repositories/user.repository');

async function findUserByEmail(email) {
  return userRepository.findByEmail(email);
}

async function findUserByEmailIgnoreCase(email) {
  return userRepository.findByEmailIgnoreCase(email);
}

async function findUserById(id) {
  return userRepository.findById(id);
}

module.exports = {
  findUserByEmail,
  findUserByEmailIgnoreCase,
  findUserById,
};
