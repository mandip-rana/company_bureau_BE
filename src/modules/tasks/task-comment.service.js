const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const taskRepo = require('../../database/repositories/task.repository');
const taskCommentRepo = require('../../database/repositories/task-comment.repository');
const userRepo = require('../../database/repositories/user.repository');
const notificationService = require('../notifications/notification.service');
const notificationSocket = require('../notifications/notification.socket');
const constants = require('../../shared/constants');
const logger = require('../../infrastructure/logger/logger');

/** @token until next whitespace (FE can send explicit mentioned_user_ids for ambiguous names). */
function extractMentionTokens(text) {
  if (!text || typeof text !== 'string') return [];
  const re = /@([^\s@]+)/g;
  const out = [];
  let m;
  while ((m = re.exec(text))) {
    const t = m[1].trim();
    if (t) out.push(t);
  }
  return [...new Set(out)];
}

function normalizeMentionedIds(raw) {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : [raw];
  const ids = [];
  const seen = new Set();
  for (const v of arr) {
    const n = typeof v === 'number' ? v : parseInt(String(v).trim(), 10);
    if (!Number.isNaN(n) && n > 0 && !seen.has(n)) {
      seen.add(n);
      ids.push(n);
    }
  }
  return ids;
}

async function resolveMentionTargets(client, body, mentionedUserIds, authorUserId) {
  const targets = new Set();
  const explicit = normalizeMentionedIds(mentionedUserIds);

  for (const id of explicit) {
    if (id === authorUserId) continue;
    const u = await client.query(
      `SELECT id FROM users WHERE id = $1 AND is_active = true
       AND LOWER(COALESCE(TRIM(role), '')) NOT IN ('customer')`,
      [id]
    );
    if (u.rows[0]) targets.add(id);
  }

  const tokens = extractMentionTokens(body);
  for (const token of tokens) {
    if (token.toLowerCase() === 'all') {
      const allIds = await userRepo.findAllStaffIdsExcept(client, authorUserId);
      allIds.forEach((id) => targets.add(id));
      continue;
    }
    const ids = await userRepo.findStaffIdsByMentionToken(client, token);
    ids.forEach((id) => {
      if (id !== authorUserId) targets.add(id);
    });
  }

  targets.delete(authorUserId);
  return [...targets];
}

async function notifyMentionedUsers(client, {
  taskId,
  commentId,
  taskCode,
  authorUserId,
  authorName,
  mentionedUserIds,
  bodyPreview,
}) {
  const preview =
    bodyPreview.length > 120 ? `${bodyPreview.slice(0, 117)}...` : bodyPreview;
  const title = 'You were mentioned in a task comment';
  const message = `${authorName}: ${preview}`;

  for (const userId of mentionedUserIds) {
    if (userId === authorUserId) continue;
    try {
      const n = await notificationService.create(client, {
        userId,
        assignedByUserId: authorUserId,
        type: constants.NOTIFICATION_TYPES.MENTION,
        entityType: 'task',
        entityId: taskId,
        title,
        message,
        metadata: {
          taskId,
          taskCode: taskCode ?? null,
          commentId: String(commentId),
        },
        uniqueKey: `task_mention_${taskId}_c${commentId}_u${userId}`,
      });
      if (n) {
        notificationSocket.emitNewNotification(userId, {
          id: n.id,
          title: n.title,
          message: n.message,
        });
      }
      notificationSocket.emitUnreadCount(userId).catch(() => {});
    } catch (e) {
      logger.warn('task comment mention notify failed', { userId, error: e.message });
    }
  }
}

async function listComments(taskId, currentUserId) {
  const tid = normalizeId(taskId);
  if (!tid || Number.isNaN(tid)) {
    const err = new Error('Invalid task id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const client = await pool.connect();
  try {
    const task = await taskRepo.findById(client, tid);
    if (!task) {
      const err = new Error('Task not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const rows = await taskCommentRepo.listByTaskId(client, tid);
    const cids = rows.map((c) => normalizeId(c.id));
    const mentionMap = await taskCommentRepo.listMentionsByCommentIds(client, cids);
    const allMentioned = [...new Set([].concat(...[...mentionMap.values()]))];
    const mentionUsers = allMentioned.length ? await userRepo.findByIds(allMentioned) : [];
    const userById = new Map(mentionUsers.map((u) => [u.id, u]));

    return rows.map((c) => {
      const mids = mentionMap.get(String(c.id)) || [];
      return {
        id: c.id,
        taskId: c.taskId,
        authorUserId: c.authorUserId,
        body: c.body,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        author: {
          firstName: c.authorFirstName,
          lastName: c.authorLastName,
          profileImageUrl: c.authorProfileImageUrl,
        },
        isAuthor: c.authorUserId === currentUserId,
        mentions: mids.map((uid) => {
          const u = userById.get(uid);
          return {
            userId: uid,
            firstName: u?.first_name ?? null,
            lastName: u?.last_name ?? null,
          };
        }),
      };
    });
  } finally {
    client.release();
  }
}

async function searchMentionUsers(q, limit) {
  const client = await pool.connect();
  try {
    return await userRepo.searchStaffForMention(client, q, limit);
  } finally {
    client.release();
  }
}

async function addComment(taskId, data, currentUserId) {
  const tid = normalizeId(taskId);
  if (!tid || Number.isNaN(tid)) {
    const err = new Error('Invalid task id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const body = typeof data.body === 'string' ? data.body.trim() : '';
  if (!body) {
    const err = new Error('body is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (body.length > 10000) {
    const err = new Error('body must be at most 10000 characters');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const task = await taskRepo.findById(client, tid);
    if (!task) {
      const err = new Error('Task not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }

    const comment = await taskCommentRepo.create(client, {
      taskId: tid,
      authorUserId: currentUserId,
      body,
    });

    const mentioned = await resolveMentionTargets(
      client,
      body,
      data.mentioned_user_ids ?? data.mentionedUserIds,
      currentUserId
    );

    await taskCommentRepo.insertMentions(client, Number(comment.id), mentioned);

    const author = await userRepo.findById(currentUserId);
    const authorName = [author?.first_name, author?.last_name].filter(Boolean).join(' ').trim() || 'Someone';

    await notifyMentionedUsers(client, {
      taskId: tid,
      commentId: comment.id,
      taskCode: task.taskCode,
      authorUserId: currentUserId,
      authorName,
      mentionedUserIds: mentioned,
      bodyPreview: body,
    });

    await client.query('COMMIT');

    return {
      id: comment.id,
      taskId: comment.taskId,
      authorUserId: comment.authorUserId,
      body: comment.body,
      createdAt: comment.createdAt,
      updatedAt: comment.updatedAt,
      mentionedUserIds: mentioned,
      author: {
        firstName: author?.first_name,
        lastName: author?.last_name,
        profileImageUrl: author?.profileImageUrl ?? null,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function updateComment(taskId, commentId, data, currentUserId) {
  const tid = normalizeId(taskId);
  const cid = normalizeId(commentId);
  if (!tid || !cid || Number.isNaN(tid) || Number.isNaN(cid)) {
    const err = new Error('Invalid task or comment id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const body = typeof data.body === 'string' ? data.body.trim() : '';
  if (!body) {
    const err = new Error('body is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (body.length > 10000) {
    const err = new Error('body must be at most 10000 characters');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const task = await taskRepo.findById(client, tid);
    if (!task) {
      const err = new Error('Task not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const existing = await taskCommentRepo.findById(client, cid);
    if (!existing || existing.isDeleted || normalizeId(existing.taskId) !== tid) {
      const err = new Error('Comment not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    if (existing.authorUserId !== currentUserId) {
      const err = new Error('Only the author can edit this comment');
      err.statusCode = constants.HTTP_STATUS.FORBIDDEN;
      throw err;
    }

    const updated = await taskCommentRepo.updateBody(client, cid, body);
    await client.query('COMMIT');
    return {
      id: updated.id,
      taskId: updated.taskId,
      authorUserId: updated.authorUserId,
      body: updated.body,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function deleteComment(taskId, commentId, currentUserId) {
  const tid = normalizeId(taskId);
  const cid = normalizeId(commentId);
  if (!tid || !cid || Number.isNaN(tid) || Number.isNaN(cid)) {
    const err = new Error('Invalid task or comment id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const task = await taskRepo.findById(client, tid);
    if (!task) {
      const err = new Error('Task not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const existing = await taskCommentRepo.findById(client, cid);
    if (!existing || existing.isDeleted || normalizeId(existing.taskId) !== tid) {
      const err = new Error('Comment not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    if (existing.authorUserId !== currentUserId) {
      const err = new Error('Only the author can delete this comment');
      err.statusCode = constants.HTTP_STATUS.FORBIDDEN;
      throw err;
    }

    await taskCommentRepo.softDelete(client, cid);
    await client.query('COMMIT');
    return { deleted: true };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  listComments,
  searchMentionUsers,
  addComment,
  updateComment,
  deleteComment,
};
