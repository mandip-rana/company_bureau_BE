const cron = require('node-cron');
const { pool } = require('../config/database');
const logger = require('../infrastructure/logger/logger');
const orderServiceDocumentRepo = require('../database/repositories/order-service-document.repository');
const { runTaskAttachmentRetention } = require('../modules/tasks/task-attachment-retention.service');
const { deleteFileFromSpaces } = require('../modules/uploads/upload.service');

const SCHEDULE = process.env.ORDER_SERVICE_DOCUMENT_RETENTION_CRON_SCHEDULE || '10 0 * * *'; // Daily 00:10 UTC
const RETENTION_DAYS = parseInt(process.env.ORDER_SERVICE_DOCUMENT_RETENTION_DAYS || '30', 10);
const BATCH_SIZE = parseInt(process.env.ORDER_SERVICE_DOCUMENT_RETENTION_BATCH || '500', 10);

let task = null;

function isEnabled() {
  return String(process.env.ENABLE_ORDER_SERVICE_DOCUMENT_RETENTION_CRON || 'true').toLowerCase() !== 'false';
}

async function runOrderServiceDocumentRetention(client) {
  const candidates = await orderServiceDocumentRepo.listSoftDeletedOlderThan(
    client,
    RETENTION_DAYS,
    BATCH_SIZE
  );
  if (!candidates.length) {
    return { scanned: 0, filesDeleted: 0, rowsDeleted: 0 };
  }

  const idsToDelete = [];
  let filesDeleted = 0;
  for (const row of candidates) {
    try {
      if (row.fileKey) {
        await deleteFileFromSpaces(row.fileKey);
      }
      idsToDelete.push(row.id);
      filesDeleted += 1;
    } catch (e) {
      logger.error('OrderServiceDocumentRetentionCron file delete failed', {
        id: row.id,
        fileKey: row.fileKey,
        error: e?.message || String(e),
      });
    }
  }

  const { deleted } = await orderServiceDocumentRepo.hardDeleteByIds(client, idsToDelete);
  return { scanned: candidates.length, filesDeleted, rowsDeleted: deleted };
}

async function run() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderDocs = await runOrderServiceDocumentRetention(client);
    const taskAttachments = await runTaskAttachmentRetention(client, {
      retentionDays: RETENTION_DAYS,
      batchSize: BATCH_SIZE,
    });

    await client.query('COMMIT');

    logger.info('DocumentRetentionCron completed', {
      retentionDays: RETENTION_DAYS,
      orderServiceDocuments: orderDocs,
      taskAttachments,
    });

    return {
      orderServiceDocuments: orderDocs,
      taskAttachments,
    };
  } catch (dbErr) {
    await client.query('ROLLBACK').catch(() => {});
    throw dbErr;
  } finally {
    client.release();
  }
}

function start() {
  if (!isEnabled()) {
    logger.info('OrderServiceDocumentRetentionCron disabled');
    return;
  }
  if (task) return;
  task = cron.schedule(SCHEDULE, () => {
    run().catch((err) =>
      logger.error('OrderServiceDocumentRetentionCron failed', { error: err.message })
    );
  });
  logger.info('DocumentRetentionCron scheduled (order service documents + task attachments)', {
    schedule: SCHEDULE,
    retentionDays: RETENTION_DAYS,
    batchSize: BATCH_SIZE,
  });
}

function stop() {
  if (task) {
    task.stop();
    task = null;
  }
}

module.exports = { start, stop, run, isEnabled };

