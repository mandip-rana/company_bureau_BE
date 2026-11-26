const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../shared/utils/id.util.js');
let pool;

// Prefer the path requested by the integration contract, then fall back
// to this codebase's current db module path.
try {
  ({ pool } = require('../config/db'));
} catch (err) {
  ({ pool } = require('../config/database'));
}

const ALLOWED_ACTIONS = new Set(['can_view', 'can_create', 'can_edit', 'can_delete']);
const rbacLogger = require('../infrastructure/logger/logger').child({ module: 'rbac' });

// --- Redis (cache-aside) ----------------------------------------------------
const RBAC_CACHE_TTL_SECONDS = 60 * 60 * 2; // 2h
const RBAC_CACHE_DEBUG =
  process.env.RBAC_CACHE_DEBUG === '1' ||
  String(process.env.RBAC_CACHE_DEBUG).toLowerCase() === 'true';

/**
 * Tries to reuse an existing Redis client if the app already provides one.
 * Falls back to creating an ioredis client using the same env vars BullMQ uses.
 *
 * NOTE: This module must never crash if Redis is down; all Redis ops are wrapped.
 */
let redisClient;
function getRedisClient() {
  if (redisClient) return redisClient;

  // Preferred: app-provided redis client module (if present).
  const candidateModules = [
    '../config/redis',
    '../config/redis.client',
    '../config/redisClient',
    '../redis',
  ];
  for (const mod of candidateModules) {
    try {
      // eslint-disable-next-line global-require, import/no-dynamic-require
      const client = require(mod);
      // Handle both "module.exports = client" and "{ redis }" exports
      redisClient = client && (client.redis || client.client || client);
      if (redisClient) return redisClient;
    } catch (e) {
      // ignore, try next
    }
  }

  // Fallback: create ioredis client using existing connection helper.
  try {
    // eslint-disable-next-line global-require
    const Redis = require('ioredis');
    // eslint-disable-next-line global-require
    const { getBullmqConnection } = require('../queues/redis.connection');
    const connection = getBullmqConnection();
    const connectMs = parseInt(process.env.RBAC_REDIS_CONNECT_TIMEOUT_MS || '5000', 10);
    const commandMs = parseInt(process.env.RBAC_REDIS_COMMAND_TIMEOUT_MS || '5000', 10);
    redisClient = new Redis({
      ...connection,
      connectTimeout: Number.isFinite(connectMs) ? connectMs : 5000,
      // Avoid hanging requests when Redis is wrong-host / blocked by firewall (production).
      commandTimeout: Number.isFinite(commandMs) ? commandMs : 5000,
    });
  } catch (e) {
    // No redis client available; leave undefined (DB-only mode).
    redisClient = null;
  }
  return redisClient;
}

function rbacUserMatrixKey(userId) {
  return `rbac:permissions:user:${userId}`;
}

async function redisGetJson(key) {
  const redis = getRedisClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (err) {
    // Safe fallback: treat as cache miss.
    rbacLogger.error('[RBAC][Redis] get failed; falling back to DB', {
      message: err && err.message ? err.message : err,
    });
    return null;
  }
}

async function redisSetJson(key, value, ttlSeconds) {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    const raw = JSON.stringify(value);
    // ioredis: set(key, value, 'EX', ttl)
    // node-redis v4: set(key, value, { EX: ttl })
    if (typeof redis.set === 'function') {
      try {
        await redis.set(key, raw, 'EX', ttlSeconds);
        return;
      } catch (e) {
        // try node-redis style
      }
      await redis.set(key, raw, { EX: ttlSeconds });
    }
  } catch (err) {
    rbacLogger.error('[RBAC][Redis] set failed; continuing without cache', {
      message: err && err.message ? err.message : err,
    });
  }
}

async function redisDel(key) {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    await redis.del(key);
  } catch (err) {
    rbacLogger.error('[RBAC][Redis] del failed; continuing', {
      message: err && err.message ? err.message : err,
    });
  }
}

// --- Permission matrix ------------------------------------------------------

async function fetchUserPermissionMatrixFromDb(userId) {
  const sql = `
    SELECT
      s.key AS section_key,
      BOOL_OR(rp.can_view)   AS can_view,
      BOOL_OR(rp.can_create) AS can_create,
      BOOL_OR(rp.can_edit)   AS can_edit,
      BOOL_OR(rp.can_delete) AS can_delete
    FROM user_roles ur
    INNER JOIN role_permissions rp ON rp.role_id = ur.role_id
    INNER JOIN sections s ON s.id = rp.section_id
    WHERE ur.user_id = $1
    GROUP BY s.key
  `;

  const { rows } = await pool.query(sql, [userId]);
  const matrix = {};
  for (const row of rows) {
    matrix[row.section_key] = {
      can_view: row.can_view === true,
      can_create: row.can_create === true,
      can_edit: row.can_edit === true,
      can_delete: row.can_delete === true,
    };
  }
  return matrix;
}

/**
 * Cache-aside permission matrix for a user.
 * Shape:
 * {
 *   leads: { can_view: true, can_create: false, ... },
 *   tasks: { ... }
 * }
 */
async function getUserPermissionMatrix(userId) {
  const key = rbacUserMatrixKey(userId);

  // Cache hit
  const cached = await redisGetJson(key);
  if (cached && typeof cached === 'object') {
    if (RBAC_CACHE_DEBUG) {
      rbacLogger.debug('[RBAC][Cache] HIT', { userId, key, sections: Object.keys(cached).length });
    }
    return cached;
  }

  // Cache miss: DB → cache
  if (RBAC_CACHE_DEBUG) {
    rbacLogger.debug('[RBAC][Cache] MISS', { userId, key });
  }
  const matrix = await fetchUserPermissionMatrixFromDb(userId);
  await redisSetJson(key, matrix, RBAC_CACHE_TTL_SECONDS);
  if (RBAC_CACHE_DEBUG) {
    rbacLogger.debug('[RBAC][Cache] SET', {
      userId,
      key,
      ttlSeconds: RBAC_CACHE_TTL_SECONDS,
      sections: Object.keys(matrix).length,
    });
  }
  return matrix;
}

async function checkUserPermission(userId, sectionKey, action) {
  if (!ALLOWED_ACTIONS.has(action)) {
    throw new Error(`Invalid RBAC action: ${action}`);
  }
  try {
    const matrix = await getUserPermissionMatrix(userId);
    return matrix?.[sectionKey]?.[action] === true;
  } catch (err) {
    // If something unexpected happens (including Redis), fall back to DB point check
    rbacLogger.error('[RBAC] matrix lookup failed; falling back to DB', {
      message: err && err.message ? err.message : err,
    });
    const sql = `
      SELECT EXISTS (
        SELECT 1
        FROM user_roles ur
        INNER JOIN role_permissions rp ON rp.role_id = ur.role_id
        INNER JOIN sections s ON s.id = rp.section_id
        WHERE ur.user_id = $1
          AND s.key = $2
          AND rp.${action} = TRUE
      ) AS has_permission
    `;
    const { rows } = await pool.query(sql, [userId, sectionKey]);
    return Boolean(rows[0] && rows[0].has_permission);
  }
}

async function checkRoleIdsPermission(roleIds, sectionKey, action) {
  if (!ALLOWED_ACTIONS.has(action)) {
    throw new Error(`Invalid RBAC action: ${action}`);
  }
  if (!Array.isArray(roleIds) || roleIds.length === 0) return false;

  const ids = normalizeIds(roleIds);
  if (ids.length === 0) return false;

  const sql = `
    SELECT EXISTS (
      SELECT 1
      FROM role_permissions rp
      INNER JOIN sections s ON s.id = rp.section_id
      WHERE rp.role_id = ANY($1::uuid[])
        AND s.key = $2
        AND rp.${action} = TRUE
    ) AS has_permission
  `;
  const { rows } = await pool.query(sql, [ids, sectionKey]);
  return Boolean(rows[0] && rows[0].has_permission);
}

function normalizeSectionKeys(sectionKeys) {
  if (!Array.isArray(sectionKeys)) return [];
  return [...new Set(sectionKeys.map((k) => String(k).trim()).filter(Boolean))];
}

/** True if the user has `action` on any of the given sections (OR). */
async function checkUserPermissionAny(userId, sectionKeys, action) {
  if (!ALLOWED_ACTIONS.has(action)) {
    throw new Error(`Invalid RBAC action: ${action}`);
  }
  const keys = normalizeSectionKeys(sectionKeys);
  if (keys.length === 0) return false;
  try {
    const matrix = await getUserPermissionMatrix(userId);
    for (const sectionKey of keys) {
      if (matrix?.[sectionKey]?.[action] === true) return true;
    }
    return false;
  } catch (err) {
    rbacLogger.error('[RBAC] matrix lookup failed; falling back to DB', {
      message: err && err.message ? err.message : err,
    });
    const sql = `
      SELECT EXISTS (
        SELECT 1
        FROM user_roles ur
        INNER JOIN role_permissions rp ON rp.role_id = ur.role_id
        INNER JOIN sections s ON s.id = rp.section_id
        WHERE ur.user_id = $1
          AND s.key = ANY($2::text[])
          AND rp.${action} = TRUE
      ) AS has_permission
    `;
    const { rows } = await pool.query(sql, [userId, keys]);
    return Boolean(rows[0] && rows[0].has_permission);
  }
}

/** True if any of the roles grants `action` on any of the given sections (OR). */
async function checkRoleIdsPermissionAny(roleIds, sectionKeys, action) {
  if (!ALLOWED_ACTIONS.has(action)) {
    throw new Error(`Invalid RBAC action: ${action}`);
  }
  if (!Array.isArray(roleIds) || roleIds.length === 0) return false;

  const ids = normalizeIds(roleIds);
  if (ids.length === 0) return false;

  const keys = normalizeSectionKeys(sectionKeys);
  if (keys.length === 0) return false;

  const sql = `
    SELECT EXISTS (
      SELECT 1
      FROM role_permissions rp
      INNER JOIN sections s ON s.id = rp.section_id
      WHERE rp.role_id = ANY($1::uuid[])
        AND s.key = ANY($2::text[])
        AND rp.${action} = TRUE
    ) AS has_permission
  `;
  const { rows } = await pool.query(sql, [ids, keys]);
  return Boolean(rows[0] && rows[0].has_permission);
}

// --- Cache invalidation utilities ------------------------------------------

async function clearUserCache(userId) {
  if (userId == null) return;
  await redisDel(rbacUserMatrixKey(userId));
}

async function clearRoleCache(roleId) {
  const id = normalizeId(roleId);
  if (!id || !isValidId(id)) return;

  const sql = `
    SELECT DISTINCT ur.user_id
    FROM user_roles ur
    WHERE ur.role_id = $1
  `;
  const { rows } = await pool.query(sql, [id]);
  if (!rows || rows.length === 0) return;

  const redis = getRedisClient();
  const keys = rows
    .map((r) => r.user_id)
    .filter((u) => u != null)
    .map((u) => rbacUserMatrixKey(u));
  if (keys.length === 0) return;

  // Best-effort: if Redis is unavailable, do nothing (DB remains correct).
  if (!redis) return;

  try {
    if (typeof redis.pipeline === 'function') {
      const pipe = redis.pipeline();
      keys.forEach((k) => pipe.del(k));
      await pipe.exec();
      return;
    }
    if (typeof redis.multi === 'function') {
      const m = redis.multi();
      keys.forEach((k) => m.del(k));
      await m.exec();
      return;
    }
    // Fallback: sequential deletes
    // eslint-disable-next-line no-restricted-syntax
    for (const k of keys) {
      // eslint-disable-next-line no-await-in-loop
      await redis.del(k);
    }
  } catch (err) {
    rbacLogger.error('[RBAC][Redis] clearRoleCache failed; continuing', {
      message: err && err.message ? err.message : err,
    });
  }
}

module.exports = {
  checkUserPermission,
  checkRoleIdsPermission,
  checkUserPermissionAny,
  checkRoleIdsPermissionAny,
  clearUserCache,
  clearRoleCache,
  ALLOWED_ACTIONS,
};
