const taskRepo = require('../../database/repositories/task.repository');
const {
  purgeExpiredSoftDeletedFromAttachmentList,
  taskAttachmentRetentionDays,
} = require('./task-attachment.service');
const { deleteFileFromSpaces } = require('../uploads/upload.service');
const logger = require('../../infrastructure/logger/logger');

function taskAttachmentRetentionBatchSize() {
  const raw =
    process.env.TASK_ATTACHMENT_RETENTION_BATCH ??
    process.env.ORDER_SERVICE_DOCUMENT_RETENTION_BATCH ??
    '200';
  return Math.min(500, Math.max(1, parseInt(raw, 10) || 200));
}

/**
 * Permanently remove task attachments soft-deleted longer than retention window (Spaces + JSONB row).
 */
async function runTaskAttachmentRetention(client, options = {}) {
  const retentionDays = options.retentionDays ?? taskAttachmentRetentionDays();
  const batchSize = options.batchSize ?? taskAttachmentRetentionBatchSize();
  const candidates = await taskRepo.listTasksWithAttachmentRetentionCandidates(
    client,
    retentionDays,
    batchSize
  );

  if (!candidates.length) {
    return { tasksScanned: 0, filesDeleted: 0, attachmentsPurged: 0 };
  }

  let filesDeleted = 0;
  let attachmentsPurged = 0;

  for (const row of candidates) {
    const { kept, purged } = purgeExpiredSoftDeletedFromAttachmentList(
      row.attachments,
      retentionDays
    );
    if (!purged.length) continue;

    for (const attachment of purged) {
      const fileKey = attachment?.key != null ? String(attachment.key).trim() : '';
      if (!fileKey) continue;
      try {
        await deleteFileFromSpaces(fileKey);
        filesDeleted += 1;
      } catch (e) {
        logger.error('TaskAttachmentRetention file delete failed', {
          taskId: row.id,
          attachmentId: attachment?.id ?? null,
          fileKey,
          error: e?.message || String(e),
        });
      }
    }

    await taskRepo.updateById(client, row.id, { attachments: kept });
    attachmentsPurged += purged.length;
  }

  return {
    tasksScanned: candidates.length,
    filesDeleted,
    attachmentsPurged,
  };
}

module.exports = {
  runTaskAttachmentRetention,
  taskAttachmentRetentionDays,
  taskAttachmentRetentionBatchSize,
};
