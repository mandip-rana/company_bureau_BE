const { Pool } = require('pg');
require('dotenv').config();
const logger = require('../infrastructure/logger/logger');

const pool = new Pool({
  host: process.env.TCX_DB_HOST,
  port: parseInt(process.env.TCX_DB_PORT || '5432', 10),
  database: process.env.TCX_DB_NAME,
  user: process.env.TCX_DB_USER,
  password: process.env.TCX_DB_PASSWORD,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  logger.error('Unexpected error on idle 3CX database client', err);
});

const query = (text, params) => {
  const start = Date.now();
  return pool
    .query(text, params)
    .then((res) => {
      logger.debug('3CX DB query', { duration: Date.now() - start, rows: res.rowCount });
      return res;
    })
    .catch((err) => {
      logger.error('3CX database query error', { text, error: err.message });
      throw err;
    });
};

module.exports = { pool, query };
