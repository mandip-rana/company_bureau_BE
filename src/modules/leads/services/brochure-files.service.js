const { pool } = require('../../../config/database');
const brochureFileRepo = require('../../../database/repositories/brochure-file.repository');

async function listBrochureFiles() {
  const client = await pool.connect();
  try {
    return await brochureFileRepo.listByFolder(client, 'brochure');
  } finally {
    client.release();
  }
}

async function listOnboardingFiles() {
  const client = await pool.connect();
  try {
    return await brochureFileRepo.listByFolder(client, 'onboarding');
  } finally {
    client.release();
  }
}

module.exports = {
  listBrochureFiles,
  listOnboardingFiles,
};

