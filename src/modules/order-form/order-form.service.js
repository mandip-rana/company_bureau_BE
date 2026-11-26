const { pool } = require('../../config/database');
const orderFormRepo = require('../../database/repositories/order-form.repository');

async function create(data) {
  const client = await pool.connect();
  try {
    return await orderFormRepo.create(client, {
      name: data.name.trim(),
      link: data.link.trim(),
    });
  } finally {
    client.release();
  }
}

async function getById(formId) {
  const client = await pool.connect();
  try {
    return await orderFormRepo.findById(client, formId);
  } finally {
    client.release();
  }
}

async function listAll() {
  const client = await pool.connect();
  try {
    return await orderFormRepo.listAll(client);
  } finally {
    client.release();
  }
}

module.exports = {
  create,
  getById,
  listAll,
};
