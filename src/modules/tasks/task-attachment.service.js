const crypto = require('crypto');
const { uploadFileToSpaces, deleteFileFromSpaces } = require('../uploads/upload.service');
const logger = require('../../infrastructure/logger/logger');

const TASK_ATTACHMENT_FOLDER = 'task-attachments';
const MAX_TASK_ATTACHMENTS = 20;

function taskAttachmentRetentionDays() {
  const raw =
    process.env.TASK_ATTACHMENT_RETENTION_DAYS ??'30';
  return Math.max(1, parseInt(raw, 10) || 30);
}

function isAttachmentSoftDeleted(a) {
  if (!a || typeof a !== 'object') return false;
  return a.isDeleted === true || a.is_deleted === true;
}

function getAttachmentDeletedAt(a) {
  const raw = a?.deletedAt ?? a?.deleted_at ?? null;
  if (raw == null || String(raw).trim() === '') return null;
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function formatAttachmentForApi(a) {
  if (!a || typeof a !== 'object' || isAttachmentSoftDeleted(a)) return null;
  return ensureAttachmentId({
    id: a.id ?? a.attachmentId ?? a.attachment_id ?? null,
    name: a.name || null,
    contentType: a.contentType || a.content_type || null,
    sizeBytes: a.sizeBytes != null ? Number(a.sizeBytes) : a.size_bytes != null ? Number(a.size_bytes) : null,
    key: a.key != null ? String(a.key) : null,
    url: a.url ? String(a.url) : null,
    isDeleted: false,
  });
}

function markAttachmentSoftDeleted(attachment) {
  const base = ensureAttachmentId(attachment);
  return {
    ...base,
    isDeleted: true,
    deletedAt: new Date().toISOString(),
  };
}

function stripDataUrlPrefix(base64) {
  const raw = String(base64 || '').trim();
  const marker = ';base64,';
  const idx = raw.indexOf(marker);
  return idx >= 0 ? raw.slice(idx + marker.length) : raw;
}

async function uploadTaskAttachmentToSpaces(attachment) {
  const base64 = stripDataUrlPrefix(attachment.contentBase64);
  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length) {
    const err = new Error('Attachment content is empty');
    err.statusCode = 400;
    throw err;
  }

  const originalName = attachment.name || 'attachment';
  const mimeType = attachment.contentType || 'application/octet-stream';

  const { key, url } = await uploadFileToSpaces({
    buffer,
    originalName,
    mimeType,
    folder: TASK_ATTACHMENT_FOLDER,
  });

  return {
    id: attachment.id || crypto.randomUUID(),
    name: attachment.name || originalName,
    contentType: mimeType,
    sizeBytes: buffer.length,
    key,
    url,
  };
}

function attachmentFingerprint(a) {
  if (!a || typeof a !== 'object') return '';
  if (a.id) return `id:${String(a.id)}`;
  if (a.key) return `key:${String(a.key)}`;
  if (a.url) return `url:${String(a.url)}`;
  const name = a.name != null ? String(a.name).trim() : '';
  return name ? `name:${name}` : '';
}

function ensureAttachmentId(attachment) {
  if (!attachment || typeof attachment !== 'object') return attachment;
  const id = attachment.id != null && String(attachment.id).trim() !== '' ? String(attachment.id).trim() : null;
  return id ? attachment : { ...attachment, id: crypto.randomUUID() };
}

function ensureAttachmentIdsOnList(attachments) {
  const list = Array.isArray(attachments) ? attachments : [];
  return list.map((a) => ensureAttachmentId(a)).filter(Boolean);
}

/** Merge active attachments; soft-deleted rows are preserved separately (retention cron). */
function mergeAttachmentLists(existing, additions) {
  const all = Array.isArray(existing) ? existing : [];
  const retainedSoftDeleted = all.filter((a) => isAttachmentSoftDeleted(a));
  const activeExisting = all.filter((a) => !isAttachmentSoftDeleted(a));

  const out = [];
  const seen = new Set();
  for (const raw of [...activeExisting, ...(additions || [])]) {
    if (!raw || typeof raw !== 'object') continue;
    const a = ensureAttachmentId(raw);
    if (isAttachmentSoftDeleted(a)) continue;
    const fp = attachmentFingerprint(a);
    if (!fp || seen.has(fp)) continue;
    seen.add(fp);
    out.push(a);
  }
  const mergedActive = out.slice(0, MAX_TASK_ATTACHMENTS);
  return [...retainedSoftDeleted, ...mergedActive];
}

function findActiveAttachmentIndex(attachments, attachmentId) {
  const want = String(attachmentId || '').trim();
  if (!want) return -1;
  return (Array.isArray(attachments) ? attachments : []).findIndex((a) => {
    if (!a || typeof a !== 'object' || isAttachmentSoftDeleted(a)) return false;
    if (a.id != null && String(a.id) === want) return true;
    if (a.key != null && String(a.key) === want) return true;
    if (a.url != null && String(a.url) === want) return true;
    return false;
  });
}

/**
 * Split attachments into kept vs purged when soft-deleted longer than retentionDays.
 */
function purgeExpiredSoftDeletedFromAttachmentList(attachments, olderThanDays) {
  const safeDays = Math.max(1, parseInt(olderThanDays, 10) || taskAttachmentRetentionDays());
  const cutoffMs = Date.now() - safeDays * 24 * 60 * 60 * 1000;
  const kept = [];
  const purged = [];
  for (const raw of Array.isArray(attachments) ? attachments : []) {
    if (!raw || typeof raw !== 'object') continue;
    if (!isAttachmentSoftDeleted(raw)) {
      kept.push(raw);
      continue;
    }
    const deletedAt = getAttachmentDeletedAt(raw);
    const t = deletedAt ? new Date(deletedAt).getTime() : NaN;
    if (Number.isFinite(t) && t <= cutoffMs) {
      purged.push(raw);
    } else {
      kept.push(raw);
    }
  }
  return { kept, purged };
}

/**
 * @param {'append'|'replace'} mode — append keeps existing files; replace uses incoming list only.
 */
async function resolveTaskAttachmentsForUpdate(existingAttachments, incomingAttachments, options = {}) {
  const mode = options.mode === 'replace' ? 'replace' : 'append';
  const existing = Array.isArray(existingAttachments) ? existingAttachments : [];
  const softDeletedRetained = existing.filter((a) => isAttachmentSoftDeleted(a));
  const persisted = await persistTaskAttachments(incomingAttachments);

  if (mode === 'replace') {
    const activeOnly = persisted.slice(0, MAX_TASK_ATTACHMENTS);
    return [...softDeletedRetained, ...activeOnly];
  }
  return mergeAttachmentLists(existing, persisted);
}

/**
 * Soft-delete a task attachment (file removed later by retention cron, same as order service documents).
 */
async function softDeleteAttachmentFromList(attachments, attachmentId) {
  const list = Array.isArray(attachments) ? attachments.map((a) => ensureAttachmentId(a)) : [];
  const idx = findActiveAttachmentIndex(list, attachmentId);
  if (idx < 0) {
    const err = new Error('Attachment not found');
    err.statusCode = 404;
    throw err;
  }
  const removed = markAttachmentSoftDeleted(list[idx]);
  const next = [...list];
  next[idx] = removed;
  return {
    attachments: next,
    removed,
    cleanup: {
      mode: 'retention_cron',
      retention_days: taskAttachmentRetentionDays(),
    },
  };
}

/**
 * Persist task attachments: Spaces upload for base64 bodies; pass-through when `url` already set.
 * Same storage layout as POST /api/v1/uploads/task-attachments (companybureau/task-attachments/...).
 */
async function persistTaskAttachments(attachments) {
  const list = Array.isArray(attachments) ? attachments : [];
  const out = [];
  for (const a of list) {
    if (!a || typeof a !== 'object') continue;
    if (a.url && !a.contentBase64) {
      out.push(
        ensureAttachmentId({
          id: a.id ?? a.attachmentId ?? a.attachment_id ?? null,
          name: a.name || null,
          contentType: a.contentType || null,
          sizeBytes: a.sizeBytes != null ? Number(a.sizeBytes) : null,
          key: a.key != null ? String(a.key) : null,
          url: String(a.url),
        })
      );
      continue;
    }
    if (!a.contentBase64) continue;
    out.push(await uploadTaskAttachmentToSpaces(a));
  }
  return out;
}

function withAttachmentUrls(task) {
  if (!task) return task;
  const mapped = Array.isArray(task.attachments)
    ? task.attachments.map((a) => formatAttachmentForApi(a)).filter(Boolean)
    : [];
  return { ...task, attachments: mapped };
}

module.exports = {
  MAX_TASK_ATTACHMENTS,
  taskAttachmentRetentionDays,
  persistTaskAttachments,
  withAttachmentUrls,
  mergeAttachmentLists,
  resolveTaskAttachmentsForUpdate,
  softDeleteAttachmentFromList,
  purgeExpiredSoftDeletedFromAttachmentList,
  ensureAttachmentIdsOnList,
  isAttachmentSoftDeleted,
};
