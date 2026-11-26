const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const groupRepo = require('../../database/repositories/email-campaign-group.repository');
const campaignRepo = require('../../database/repositories/email-campaign.repository');
const emailTemplateRepo = require('../../database/repositories/email-template.repository');
const userRepo = require('../../database/repositories/user.repository');
const outlookMailboxRepo = require('../../database/repositories/outlook-mailbox.repository');
const outlookMailboxService = require('../email/outlook-mailbox.service');
const outlookService = require('../../integrations/outlook/outlook.service');
const dropdownService = require('../dropdowns/dropdown.service');
const logger = require('../../infrastructure/logger/logger');

const MAX_LOG_SEND_ATTEMPTS = Math.max(1, parseInt(process.env.EMAIL_CAMPAIGN_MAX_LOG_RETRIES || '3', 10));
const STALE_SENDING_SECONDS = Math.max(60, parseInt(process.env.EMAIL_CAMPAIGN_STALE_SENDING_SEC || '900', 10));
const PROCESS_LOCK_STALE_MINUTES = Math.max(1, parseInt(process.env.EMAIL_CAMPAIGN_PROCESS_LOCK_STALE_MINUTES || '30', 10));
const ENQUEUE_BATCH_SIZE = Math.max(50, parseInt(process.env.EMAIL_CAMPAIGN_ENQUEUE_BATCH_SIZE || '500', 10));

/** 1×1 transparent GIF (same binary as common tracking pixels). */
const TRACKING_PIXEL_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

function getEmailCampaignPublicBaseUrl() {
  const raw = process.env.APP_PUBLIC_URL || '';
  return String(raw).trim().replace(/\/+$/, '') || null;
}

function encodeOpenTrackingToken(parts) {
  return Buffer.from(parts.map((p) => String(p ?? '')).join('|'), 'utf8').toString('base64url');
}

/** Normalize path param: strip `.gif`, decode URI escapes (some proxies double-encode). */
function normalizeOpenTrackingTokenParam(raw) {
  let t = String(raw || '').trim();
  if (/\.gif$/i.test(t)) {
    t = t.slice(0, -4);
  }
  try {
    t = decodeURIComponent(t);
  } catch {
    /* use t as-is */
  }
  return t;
}

function parseOpenTrackingPayload(normalizedToken) {
  if (!normalizedToken) {
    return { ok: false, error: 'empty_token' };
  }
  let raw;
  try {
    const buf = Buffer.from(normalizedToken, 'base64url');
    raw = buf.toString('utf8');
  } catch (e) {
    return { ok: false, error: `decode_failed:${e.message}` };
  }
  if (!raw || !raw.includes('|')) {
    return { ok: false, error: 'invalid_payload' };
  }
  const parts = raw.split('|');
  if (parts.length === 3) {
    const [campaignId, groupId, email] = parts;
    return { ok: true, mode: 'test', campaignId, groupId, logId: null, email };
  }
  if (parts.length === 4) {
    const [campaignId, groupId, logId, email] = parts;
    return { ok: true, mode: 'campaign', campaignId, groupId, logId, email };
  }
  return { ok: false, error: `unexpected_parts:${parts.length}` };
}

/**
 * Blocks prefetch proxies that are not user-driven opens; allows Gmail image proxy (real opens).
 */
function isBotOrProxyUserAgent(userAgent) {
  if (!userAgent) return false;
  const ua = String(userAgent).toLowerCase();
  const prefetchProxies = ['microsoft-office-outlook', 'apple-mail-proxy', 'outlookios'];
  if (prefetchProxies.some((kw) => ua.includes(kw))) return true;
  const botKeywords = ['bot', 'crawler', 'spider', 'slurp', 'baiduspider'];
  if (botKeywords.some((kw) => ua.includes(kw))) return true;
  return false;
}

function injectOpenTrackingPixelIntoHtml(html, htmlFlag, trackingUrl) {
  const pixelTag = `<img src="${trackingUrl}" width="1" height="1" style="border:0;margin:0;padding:0;" alt="" />`;
  if (htmlFlag) {
    const h = html != null ? String(html) : '';
    if (/<\/body>/i.test(h)) {
      return h.replace(/<\/body>/i, `${pixelTag}</body>`);
    }
    return h + pixelTag;
  }
  const bodyEscaped = html != null ? String(html) : '';
  return `<html><body><pre style="font-family:inherit;white-space:pre-wrap;">${bodyEscaped}</pre>${pixelTag}</body></html>`;
}

/**
 * @param {{ html: string, isHtml: boolean, campaignId: number, groupId: number, logId?: number|null, recipientEmail: string }} opts
 * logId omitted or null → 3-part token (send-test only; opens are not stored on email_campaign_logs).
 */
function buildMailBodyWithOpenTrackingPixel(opts) {
  const { html, isHtml, campaignId, groupId, logId, recipientEmail } = opts;
  const base = getEmailCampaignPublicBaseUrl();
  const to = normalizeEmail(recipientEmail);
  if (!base || !to) {
    if (!base) {
      logger.warn(
        'email campaign open tracking: set  APP_PUBLIC_URL to embed tracking pixels'
      );
    }
    return { body: html, isHtml };
  }
  const cid = normalizeId(campaignId);
  const gid = normalizeId(groupId);
  const lid = logId != null ? parseOptionalId(logId) : null;
  const token =
    lid && isValidId(lid)
      ? encodeOpenTrackingToken([cid, gid, lid, to])
      : encodeOpenTrackingToken([cid, gid, to]);
  const trackingUrl = `${base}/api/v1/email-campaigns/track/open/${token}.gif?cb=${Date.now()}`;
  logger.debug('Email campaign tracking URL generated', { campaignId: cid, groupId: gid, logId: lid });
  const finalBody = injectOpenTrackingPixelIntoHtml(html, isHtml !== false, trackingUrl);
  return { body: finalBody, isHtml: true };
}

/**
 * Decode tracking hit, apply bot/prefetch rules, optionally update email_campaign_logs.
 * @returns {Promise<{
 *   recorded: boolean,
 *   isProxy: boolean,
 *   campaignId: number|null,
 *   groupId: number|null,
 *   logId: number|null,
 *   email: string|null,
 *   mode: 'test'|'campaign'|null,
 *   parseError: string|null,
 *   dbError: string|null,
 *   reason: string|null
 * }>}
 */
async function tryRecordEmailOpen({ token, userAgent }) {
  const normalized = normalizeOpenTrackingTokenParam(token);
  const parsed = parseOpenTrackingPayload(normalized);
  const ua = userAgent || '';
  const isProxy = isBotOrProxyUserAgent(ua);

  const empty = {
    recorded: false,
    isProxy: isProxy,
    campaignId: null,
    groupId: null,
    logId: null,
    email: null,
    mode: null,
    parseError: null,
    dbError: null,
    reason: null,
  };

  if (!parsed.ok) {
    return { ...empty, parseError: parsed.error || 'parse_failed' };
  }

  const { mode, campaignId: cStr, groupId: gStr, logId: lStr, email: em } = parsed;
  const campaignId = parseOptionalId(cStr);
  const groupId = parseOptionalId(gStr);
  const logId = lStr != null && String(lStr).trim() !== '' ? parseOptionalId(lStr) : null;

  const baseOut = {
    ...empty,
    campaignId,
    groupId,
    logId,
    email: em ? String(em).trim() : null,
    mode,
    isProxy,
  };

  if (!campaignId) {
    return { ...baseOut, parseError: 'invalid_campaign_id' };
  }
  if (!groupId) {
    return { ...baseOut, parseError: 'invalid_group_id' };
  }
  if (!baseOut.email || !isValidEmail(baseOut.email)) {
    return { ...baseOut, parseError: 'invalid_recipient_email' };
  }

  if (isProxy) {
    return { ...baseOut, reason: 'skipped_prefetch_or_bot_user_agent' };
  }

  if (mode === 'test') {
    return {
      ...baseOut,
      recorded: false,
      reason: 'send_test_token_no_log_row',
    };
  }

  if (!logId || !isValidId(logId)) {
    return { ...baseOut, parseError: 'invalid_log_id' };
  }

  try {
    const updated = await campaignRepo.markLogOpenedIfSent(pool, {
      logId,
      campaignId,
      groupId,
      email: baseOut.email,
    });
    return { ...baseOut, recorded: !!updated };
  } catch (e) {
    logger.error('email campaign markLogOpenedIfSent failed', { message: e.message });
    return { ...baseOut, dbError: e.message || String(e) };
  }
}

function toEntityTypeSlug(raw) {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return s || null;
}

async function getEntityDefs() {
  try {
    const grouped = await dropdownService.getGroupedDropdowns();
    const opts = Array.isArray(grouped?.entity_type) ? grouped.entity_type : [];
    return opts
      .map((o) => ({
        id: o?.id ?? null,
        label: o?.label ?? null,
        entityType: toEntityTypeSlug(o?.label),
      }))
      .filter((o) => o.entityType);
  } catch (e) {
    logger.warn('email campaign entity_type dropdown fetch failed', {
      message: e.message,
    });
    return [];
  }
}

async function normalizeEntityType(raw, entityDefs) {
  const defs = Array.isArray(entityDefs) && entityDefs.length ? entityDefs : await getEntityDefs();
  if (raw == null) return null;
  if (typeof raw === 'number' || /^\d+$/.test(String(raw).trim())) {
    const rawId = String(raw).trim();
    const hit = defs.find((e) => String(e.id) === rawId);
    return hit ? hit.entityType : null;
  }
  const s = String(raw).trim().toLowerCase();
  if (defs.some((e) => e.entityType === s)) return s;
  return defs.some((e) => String(e.label || '').trim().toLowerCase() === s) ? toEntityTypeSlug(s) : null;
}

function normalizeEmail(email) {
  return String(email || '').trim();
}

function isValidEmail(email) {
  const e = normalizeEmail(email);
  if (!e) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

/** Require explicit UTC or offset so local "naive" strings are rejected. */
function parseScheduleAtUtc(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  const hasZ = /Z$/i.test(s);
  const hasOffset = /[+-]\d{2}:\d{2}$/.test(s) || /[+-]\d{4}$/.test(s);
  if (!hasZ && !hasOffset) {
    const err = new Error(
      'schedule_at must be ISO 8601 with UTC (Z) or explicit offset (e.g. 2026-03-12T15:00:00Z or 2026-03-12T16:00:00+01:00)'
    );
    err.statusCode = 400;
    throw err;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    const err = new Error('Invalid schedule_at');
    err.statusCode = 400;
    throw err;
  }
  return d;
}

function buildTemplateSnapshot(tpl, templateId) {
  const capturedAt = new Date().toISOString();
  return {
    subject: tpl.subject ?? '',
    body: tpl.html ?? '',
    isHtml: true,
    templateId: normalizeId(templateId),
    templateCode: tpl.templateCode ?? null,
    source: 'template',
    capturedAt,
  };
}

/** Compose-email flow: stored like a template snapshot so workers reuse the same send path. */
function buildCustomMailSnapshot(subject, body, isHtml = true) {
  const capturedAt = new Date().toISOString();
  return {
    subject: subject != null ? String(subject) : '',
    body: body != null ? String(body) : '',
    isHtml: isHtml !== false,
    templateId: null,
    templateCode: null,
    source: 'custom',
    capturedAt,
  };
}

function campaignHasUsableTemplateSnapshot(c) {
  const snap = c?.templateSnapshot;
  if (!snap || typeof snap !== 'object') return false;
  const subj = snap.subject != null ? String(snap.subject) : '';
  const body = snap.body != null ? String(snap.body) : '';
  return subj.length > 0 || body.length > 0;
}

/**
 * @returns {Promise<{ subject: string, body: string, isHtml: boolean } | null>}
 */
async function resolveTemplateContentForSend(c) {
  if (campaignHasUsableTemplateSnapshot(c)) {
    const snap = c.templateSnapshot;
    return {
      subject: snap.subject ?? '',
      body: snap.body ?? '',
      isHtml: snap.isHtml !== false,
    };
  }
  if (!c.templateId) return null;
  const tpl = await emailTemplateRepo.findById(pool, { id: c.templateId });
  if (!tpl) return null;
  return {
    subject: tpl.subject ?? '',
    body: tpl.html ?? '',
    isHtml: true,
  };
}

function classifySendError(err) {
  const status = err?.statusCode ?? err?.status;
  const msg = String(err?.message || err || '');
  const lower = msg.toLowerCase();
  const graphCode = err?.graphError?.code || err?.graphError?.innerError?.code;

  if (status === 429 || /rate limit|too many requests|throttl/i.test(lower) || graphCode === 'TooManyRequests') {
    return { code: 'RATE_LIMIT', message: msg };
  }
  if (
    status === 401 ||
    status === 403 ||
    /invalid_client|invalid_grant|access token|unauthori|forbidden|token has expired|lifetime validation failed/i.test(lower)
  ) {
    return { code: 'MAILBOX_ERROR', message: msg };
  }
  if (/invalid.*(mail|address|recipient)|bad recipient|mailbox.*not found/i.test(lower)) {
    return { code: 'INVALID_EMAIL', message: msg };
  }
  if (/econnreset|etimedout|enotfound|network|socket|fetch failed/i.test(lower)) {
    return { code: 'NETWORK_ERROR', message: msg };
  }
  return { code: 'MAILBOX_ERROR', message: msg };
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function renderMergeTemplate(template, vars) {
  if (template == null) return '';
  let s = String(template);
  const flat = { ...vars };
  for (const [k, v] of Object.entries(flat)) {
    const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\{\\{\\s*${esc}\\s*\\}}`, 'g');
    s = s.replace(re, v != null ? String(v) : '');
  }
  return s;
}

function buildMergeVarsFromSnapshot(row) {
  return {
    firstName: row.firstName ?? '',
    lastName: row.lastName ?? '',
    email: row.email ?? '',
    phone: row.phone ?? '',
    entityId: row.entityId != null ? String(row.entityId) : '',
  };
}

function phoneDisplayFromUser(u) {
  if (!u) return null;
  const code = u.phoneCountryCode != null ? String(u.phoneCountryCode).trim() : '';
  const num = u.phoneNumber != null ? String(u.phoneNumber).trim() : '';
  if (code && num) return `${code} ${num}`.trim();
  return num || code || null;
}

/** UUID from selected_entities[].id (lead/client/user/order snapshot row). */
function requireEntityIdFromItem(item, label = 'selected_entities.id') {
  const id = parseOptionalId(item?.id);
  if (!id) {
    const err = new Error(
      item?.id != null
        ? `${label} must be a valid UUID; got: ${item.id}`
        : `${label} is required on each selected entity`
    );
    err.statusCode = 400;
    throw err;
  }
  return id;
}

function snapshotRowFromItem(item) {
  const entityId = requireEntityIdFromItem(item);
  return {
    entityId,
    firstName: item.firstName ?? item.first_name ?? null,
    lastName: item.lastName ?? item.last_name ?? null,
    email: item.email ?? item.Email ?? null,
    phone: item.phone ?? item.phone_number ?? null,
    meta: item.meta && typeof item.meta === 'object' ? item.meta : {},
  };
}

/**
 * entity_type "user": selected_entities[].id must be users.id. Names/email/phone come from DB (source of truth).
 */
async function resolveUserSelectedEntities(dbClient, selected) {
  const list = Array.isArray(selected) ? selected : [];
  const orderedIds = [];
  const seen = new Set();
  for (const item of list) {
    if (!item || item.id == null) continue;
    const id = parseOptionalId(item.id);
    if (!id) {
      const err = new Error(`selected_entities.id must be a valid user UUID; got: ${item.id}`);
      err.statusCode = 400;
      throw err;
    }
    const key = idKey(id);
    if (seen.has(key)) continue;
    seen.add(key);
    orderedIds.push(id);
  }
  if (orderedIds.length === 0) {
    const err = new Error('selected_entities must include at least one user id');
    err.statusCode = 400;
    throw err;
  }
  const users = await userRepo.findByIdsWithClient(dbClient, orderedIds);
  const byId = new Map(users.map((u) => [idKey(u.id), u]).filter(([k]) => k));
  const missing = orderedIds.filter((id) => !byId.has(idKey(id)));
  if (missing.length) {
    const err = new Error(`No user found for id(s): ${missing.join(', ')}`);
    err.statusCode = 404;
    throw err;
  }

  const metaById = new Map();
  for (const item of list) {
    if (!item || item.id == null) continue;
    const iid = parseOptionalId(item.id);
    if (!iid) continue;
    const key = idKey(iid);
    if (!metaById.has(key) && item.meta && typeof item.meta === 'object') {
      metaById.set(key, item.meta);
    }
  }

  const expanded = orderedIds.map((id) => {
    const u = byId.get(idKey(id));
    const extra = metaById.get(idKey(id)) || {};
    return {
      id: u.id,
      firstName: u.first_name,
      lastName: u.last_name,
      email: u.email,
      phone: phoneDisplayFromUser(u),
      meta: { entityType: 'user', userId: u.id, ...extra },
    };
  });
  return dedupeSelectedEntities(expanded);
}

function dedupeSelectedEntities(selected) {
  const list = Array.isArray(selected) ? selected : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item || item.id == null) continue;
    const row = snapshotRowFromItem(item);
    const email = normalizeEmail(row.email);
    const key = email.toLowerCase();

    if (!isValidEmail(email)) {
      out.push({
        ...row,
        email: null,
        meta: {
          ...row.meta,
          skipReason: 'invalid_email',
          rawEmail: email || null,
        },
      });
      continue;
    }

    if (seen.has(key)) {
      out.push({
        ...row,
        email: null,
        meta: {
          ...row.meta,
          skipReason: 'duplicate_email',
          duplicateOfEmail: key,
        },
      });
      continue;
    }
    seen.add(key);
    out.push({
      ...row,
      email: key,
    });
  }
  return out;
}

async function getEntitiesMetadata() {
  const entities = await getEntityDefs();
  return {
    entities,
    note:
      'Fetch entity rows from your existing CRM APIs (e.g. leads list). Send selected rows as selected_entities when creating a group; snapshot is stored server-side.',
  };
}

async function createGroup({ createdByUserId, payload }) {
  const groupName = payload?.group_name ?? payload?.groupName;
  const description = payload?.description ?? null;
  const entityDefs = await getEntityDefs();
  let entityType = await normalizeEntityType(
    payload?.entity_type ?? payload?.entityType ?? payload?.entity_id ?? payload?.entityId,
    entityDefs
  );
  const rawEntityInput = payload?.entity_type ?? payload?.entityType ?? '';
  if (!entityType && toEntityTypeSlug(rawEntityInput) === 'user') {
    entityType = 'user';
  }
  const selected = payload?.selected_entities ?? payload?.selectedEntities ?? [];

  if (!groupName || !String(groupName).trim()) {
    const err = new Error('group_name is required');
    err.statusCode = 400;
    throw err;
  }
  if (!entityType) {
    const err = new Error('Invalid entity_type');
    err.statusCode = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rows =
      entityType === 'user'
        ? await resolveUserSelectedEntities(client, selected)
        : dedupeSelectedEntities(selected);
    const sendable = rows.filter((r) => r.email && isValidEmail(r.email));
    if (!sendable.length) {
      const err = new Error(
        'selected_entities must include at least one row with a valid unique email (others may be stored as skipped snapshots)'
      );
      err.statusCode = 400;
      throw err;
    }

    const group = await groupRepo.createGroup(client, {
      groupName: String(groupName).trim(),
      description,
      entityType,
      createdByUserId,
    });
    await groupRepo.insertGroupEntities(client, { groupId: group.id, rows });
    await client.query('COMMIT');
    const full = await groupRepo.findGroupById(pool, { id: group.id, userId: createdByUserId });
    return full;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function listGroups({ userId, page = 1, limit = 20 }) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const offset = (p - 1) * l;
  const { rows, total } = await groupRepo.listGroups(pool, { userId, limit: l, offset });
  return { rows, total, page: p, limit: l, totalPages: Math.max(Math.ceil(total / l), 1) };
}

function parseDateInput(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(s + 'T00:00:00.000Z');
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const ddmmyy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyy) {
    const day = parseInt(ddmmyy[1], 10);
    const month = parseInt(ddmmyy[2], 10) - 1;
    const year = parseInt(ddmmyy[3], 10);
    const d = new Date(year, month, day, 0, 0, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function resolvePeriodDateRange(period, startDateParam, endDateParam) {
  if (period == null || String(period).trim() === '') return { startDate: null, endDate: null };
  const p = String(period).toLowerCase().trim();
  const now = new Date();
  let startDate;
  let endDate;

  if (p === 'this_month') {
    startDate = startOfDay(new Date(now.getFullYear(), now.getMonth(), 1));
    endDate = endOfDay(now);
  } else if (p === 'this_year') {
    startDate = startOfDay(new Date(now.getFullYear(), 0, 1));
    endDate = endOfDay(now);
  } else if (p === 'custom' || p === 'custom_date') {
    startDate = parseDateInput(startDateParam);
    endDate = parseDateInput(endDateParam);
    if (!startDate || !endDate) {
      const err = new Error(
        'start_date and end_date are required when period=custom (e.g. YYYY-MM-DD or DD/MM/YYYY)'
      );
      err.statusCode = 400;
      throw err;
    }
    if (startDate > endDate) {
      const err = new Error('start_date must be before or equal to end_date');
      err.statusCode = 400;
      throw err;
    }
    startDate = startOfDay(startDate);
    endDate = endOfDay(endDate);
  } else {
    const err = new Error('period must be this_month, this_year, or custom');
    err.statusCode = 400;
    throw err;
  }
  return { startDate, endDate };
}

async function searchGroups({
  userId,
  q = null,
  period = null,
  startDate = null,
  endDate = null,
  page = 1,
  limit = 20,
}) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const offset = (p - 1) * l;
  const { startDate: createdFrom, endDate: createdTo } = resolvePeriodDateRange(
    period,
    startDate,
    endDate
  );
  const { rows, total } = await groupRepo.listGroups(pool, {
    userId,
    q,
    createdFrom,
    createdTo,
    limit: l,
    offset,
  });
  return { rows, total, page: p, limit: l, totalPages: Math.max(Math.ceil(total / l), 1) };
}

async function getGroupById({ userId, groupId }) {
  return groupRepo.findGroupById(pool, { id: groupId, userId });
}

async function updateGroupById({ userId, groupId, payload }) {
  const groupNameRaw = payload?.group_name ?? payload?.groupName;
  const hasGroupName = groupNameRaw !== undefined;
  const hasDescription = Object.prototype.hasOwnProperty.call(payload || {}, 'description');

  if (!hasGroupName && !hasDescription) {
    const err = new Error('At least one of group_name or description is required');
    err.statusCode = 400;
    throw err;
  }

  const existing = await groupRepo.findGroupById(pool, { id: groupId, userId });
  if (!existing) {
    const err = new Error('Group not found');
    err.statusCode = 404;
    throw err;
  }

  const nextGroupName = hasGroupName ? String(groupNameRaw || '').trim() : existing.groupName;
  if (!nextGroupName) {
    const err = new Error('group_name is required');
    err.statusCode = 400;
    throw err;
  }
  const nextDescription = hasDescription ? payload.description ?? null : existing.description ?? null;

  return groupRepo.updateGroupForUser(pool, {
    id: groupId,
    userId,
    groupName: nextGroupName,
    description: nextDescription,
  });
}

async function listGroupEntities({ userId, groupId, page = 1, limit = 50 }) {
  const g = await groupRepo.findGroupById(pool, { id: groupId, userId });
  if (!g) {
    const err = new Error('Group not found');
    err.statusCode = 404;
    throw err;
  }
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
  const offset = (p - 1) * l;
  const { rows, total } = await groupRepo.listGroupEntities(pool, { groupId, limit: l, offset });
  return {
    users: rows.map((r) => ({
      id: String(r.entityId),
      entitySnapshotId: r.id,
      firstName: r.firstName,
      lastName: r.lastName,
      email: r.email,
      phone: r.phone,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : null,
    })),
    meta: { total, page: p, limit: l, total_pages: Math.max(Math.ceil(total / l), 1) },
  };
}

async function createCampaignDraft({ userId, groupId, payload = {} }) {
  const g = await groupRepo.findGroupById(pool, { id: groupId, userId });
  if (!g) {
    const err = new Error('Group not found');
    err.statusCode = 404;
    throw err;
  }
  const campaignNameRaw = payload?.campaign_name ?? payload?.campaignName;
  const campaignName =
    campaignNameRaw == null ? null : String(campaignNameRaw).trim();
  if (campaignNameRaw != null && !campaignName) {
    const err = new Error('campaign_name cannot be empty');
    err.statusCode = 400;
    throw err;
  }
  return campaignRepo.createCampaignDraft(pool, {
    groupId,
    createdByUserId: userId,
    campaignName,
  });
}

async function getCampaignById({ userId, campaignId }) {
  const c = await campaignRepo.getCampaignById(pool, { id: campaignId, userId });
  if (!c) return null;
  return enrichCampaignForResponse(c, { includeExecutionLogs: true });
}

async function enrichCampaignForResponse(campaign, opts = {}) {
  const { includeExecutionLogs = false } = opts;
  const c = campaign;
  let templateName = null;
  if (c.templateSnapshot && typeof c.templateSnapshot === 'object' && c.templateSnapshot.source === 'custom') {
    templateName = 'Custom mail';
  } else if (c.templateId) {
    const tpl = await emailTemplateRepo.findById(pool, { id: c.templateId });
    templateName = tpl?.name ?? null;
  }

  let createdBy = null;
  if (c.createdByUserId) {
    const u = await userRepo.findById(c.createdByUserId);
    const fullName = [u?.first_name, u?.last_name].filter(Boolean).join(' ').trim();
    createdBy = fullName || u?.email || null;
  }

  let mailbox = null;
  if (c.mailboxId) {
    const m = await outlookMailboxRepo.findById(pool, c.mailboxId);
    mailbox = m
      ? {
          id: m.id,
          email: m.mailboxEmail ?? null,
          type: m.mailboxType ?? null,
        }
      : null;
  }

  const progress = await campaignRepo.getCampaignProgress(pool, c.id);
  const recipientExecutionLogs = includeExecutionLogs
    ? await campaignRepo.listExecutionLogsByCampaign(pool, c.id, 500)
    : undefined;
  return {
    ...c,
    templateName,
    createdBy,
    mailbox,
    progress,
    logCounts: progress.byStatus,
    ...(includeExecutionLogs
      ? {
          recipientExecutionLogs: {
            total: recipientExecutionLogs.length,
            rows: recipientExecutionLogs,
          },
        }
      : {}),
  };
}

async function listCampaignsByGroup({ userId, groupId, page = 1, limit = 20 }) {
  const g = await groupRepo.findGroupById(pool, { id: groupId, userId });
  if (!g) {
    const err = new Error('Group not found');
    err.statusCode = 404;
    throw err;
  }
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const offset = (p - 1) * l;
  const { rows, total } = await campaignRepo.listCampaignsByGroup(pool, { userId, groupId, limit: l, offset });
  const campaignsFull = await Promise.all(rows.map((r) => enrichCampaignForResponse(r)));
  const campaigns = campaignsFull.map((c) => ({
    id: c.id,
    campaignCode: c.campaignCode ?? null,
    campaignName: c.campaignName ?? null,
    groupId: c.groupId,
    status: c.status,
    scheduleAt: c.scheduleAt,
    startedAt: c.startedAt,
    completedAt: c.completedAt,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    lastError: c.lastError ?? null,
    templateId: c.templateId ?? null,
    templateName: c.templateName ?? null,
    createdBy: c.createdBy ?? null,
    mailbox: c.mailbox ?? null,
    progress: c.progress,
    logCounts: c.logCounts,
  }));
  return {
    rows: campaigns,
    total,
    page: p,
    limit: l,
    totalPages: Math.max(Math.ceil(total / l), 1),
  };
}

async function assertCampaignOwned(userId, campaignId) {
  const c = await campaignRepo.getCampaignById(pool, { id: campaignId, userId });
  if (!c) {
    const err = new Error('Campaign not found');
    err.statusCode = 404;
    throw err;
  }
  return c;
}

async function scheduleOrSendCampaign({
  userId,
  campaignId,
  templateId,
  mailboxId,
  scheduleAt,
  customSubject,
  customBody,
  isHtml,
}) {
  const c = await assertCampaignOwned(userId, campaignId);
  if (!['DRAFT', 'SCHEDULED'].includes(c.status)) {
    const err = new Error(
      `Cannot send or schedule: campaign is "${c.status}". Only DRAFT or SCHEDULED can be started.`
    );
    err.statusCode = 409;
    throw err;
  }
  const hasTemplate = templateId != null && templateId !== '' && !!parseOptionalId(templateId);
  const subj =
    customSubject != null && customSubject !== '' ? String(customSubject).trim() : '';
  const bod =
    customBody != null && customBody !== '' ? String(customBody).trim() : '';
  const hasCustom = subj.length > 0 && bod.length > 0;

  if (hasTemplate && hasCustom) {
    const err = new Error('Provide either template_id or subject and body for custom mail, not both');
    err.statusCode = 400;
    throw err;
  }
  if (!hasTemplate && !hasCustom) {
    const err = new Error(
      'Either template_id and mailbox_id (template flow), or subject, body, and mailbox_id (custom mail) are required'
    );
    err.statusCode = 400;
    throw err;
  }
  if (!mailboxId) {
    const err = new Error('mailbox_id is required');
    err.statusCode = 400;
    throw err;
  }

  const access = await outlookMailboxService.getDelegatedAccess(normalizeId(mailboxId), userId);
  if (!access) {
    const err = new Error('Mailbox not found or access denied');
    err.statusCode = 404;
    throw err;
  }

  const sched = scheduleAt != null && scheduleAt !== '' ? parseScheduleAtUtc(scheduleAt) : null;

  let templateSnapshot;
  let resolvedTemplateId;
  if (hasCustom) {
    templateSnapshot = buildCustomMailSnapshot(subj, bod, isHtml);
    resolvedTemplateId = null;
  } else {
    const tpl = await emailTemplateRepo.findById(pool, { id: normalizeId(templateId) });
    if (!tpl) {
      const err = new Error('Template not found');
      err.statusCode = 404;
      throw err;
    }
    templateSnapshot = buildTemplateSnapshot(tpl, templateId);
    resolvedTemplateId = normalizeId(templateId);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await campaignRepo.updateCampaignSendConfig(client, {
      campaignId,
      templateId: resolvedTemplateId,
      mailboxId: normalizeId(mailboxId),
      scheduleAt: sched,
      status: sched ? 'SCHEDULED' : undefined,
      templateSnapshot,
    });
    if (!sched) {
      const updated = await campaignRepo.markCampaignProcessing(client, {
        campaignId,
        startedAt: new Date(),
      });
      if (!updated) {
        await client.query('ROLLBACK');
        const err = new Error('Campaign cannot be started (wrong status?)');
        err.statusCode = 409;
        throw err;
      }
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }

  let queued = false;
  if (!sched) {
    try {
      const { enqueueProcessCampaign } = require('../../queues/email-campaign.queues');
      await enqueueProcessCampaign(campaignId);
      queued = true;
    } catch (e) {
      logger.error('email campaign enqueue failed (is Redis running?)', { campaignId, message: e.message });
      await pool.query(
        `UPDATE email_campaigns SET status = 'DRAFT', started_at = NULL, updated_at = CURRENT_TIMESTAMP, last_error = $2 WHERE id = $1`,
        [campaignId, 'Queue unavailable: ' + String(e.message).slice(0, 500)]
      );
      const err = new Error(
        'Failed to queue campaign. Ensure Redis is running and REDIS_URL (or REDIS_HOST/REDIS_PORT) is set.'
      );
      err.statusCode = 503;
      throw err;
    }
  }

  const fresh = await campaignRepo.getCampaignById(pool, { id: campaignId, userId });
  return { campaign: fresh, queued };
}

async function sendCampaignTest({
  userId,
  campaignId,
  templateId,
  mailboxId,
  testEmail,
  customSubject,
  customBody,
  isHtml,
}) {
  await assertCampaignOwned(userId, campaignId);
  const to = normalizeEmail(testEmail);
  if (!isValidEmail(to)) {
    const err = new Error('test_email is required and must be valid');
    err.statusCode = 400;
    throw err;
  }
  if (!mailboxId) {
    const err = new Error('mailbox_id is required');
    err.statusCode = 400;
    throw err;
  }
  const hasTemplate = templateId != null && templateId !== '' && !!parseOptionalId(templateId);
  const subj =
    customSubject != null && customSubject !== '' ? String(customSubject).trim() : '';
  const bod = customBody != null && customBody !== '' ? String(customBody).trim() : '';
  const hasCustom = subj.length > 0 && bod.length > 0;

  if (hasTemplate && hasCustom) {
    const err = new Error('Provide either template_id or subject and body for custom mail, not both');
    err.statusCode = 400;
    throw err;
  }
  if (!hasTemplate && !hasCustom) {
    const err = new Error(
      'Either template_id (template flow) or subject and body (custom mail) are required'
    );
    err.statusCode = 400;
    throw err;
  }

  const c = await campaignRepo.getCampaignById(pool, { id: campaignId, userId });
  const access = await outlookMailboxService.getDelegatedAccess(normalizeId(mailboxId), userId);
  if (!access) {
    const err = new Error('Mailbox not found or access denied');
    err.statusCode = 404;
    throw err;
  }

  const { rows } = await groupRepo.listGroupEntities(pool, { groupId: c.groupId, limit: 1, offset: 0 });
  const sample = rows[0];
  const vars = sample
    ? buildMergeVarsFromSnapshot({
        firstName: sample.firstName,
        lastName: sample.lastName,
        email: sample.email,
        phone: sample.phone,
        entityId: sample.entityId,
      })
    : { firstName: 'Test', lastName: 'User', email: to, phone: '', entityId: '' };

  let subject;
  let html;
  let htmlFlag = true;
  if (hasCustom) {
    subject = renderMergeTemplate(subj, vars);
    html = renderMergeTemplate(bod, vars);
    htmlFlag = isHtml !== false;
  } else {
    const tpl = await emailTemplateRepo.findById(pool, { id: normalizeId(templateId) });
    if (!tpl) {
      const err = new Error('Template not found');
      err.statusCode = 404;
      throw err;
    }
    subject = renderMergeTemplate(tpl.subject || '', vars);
    html = renderMergeTemplate(tpl.html || '', vars);
    htmlFlag = true;
  }

  const { body: mailBody, isHtml: mailIsHtml } = buildMailBodyWithOpenTrackingPixel({
    html,
    isHtml: htmlFlag,
    campaignId: normalizeId(campaignId),
    groupId: normalizeId(c.groupId),
    logId: null,
    recipientEmail: to,
  });

  await outlookService.sendMailWithTokenRich(access.accessToken, access.mailboxEmail, {
    to: to,
    subject,
    body: mailBody,
    isHtml: mailIsHtml,
    saveToSentItems: false,
  });

  return { success: true, sentTo: to };
}

async function acquireProcessCampaignLockTx(campaignId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await campaignRepo.deleteStaleProcessLocks(client, PROCESS_LOCK_STALE_MINUTES);
    const acquired = await campaignRepo.tryAcquireProcessLock(client, campaignId);
    await client.query('COMMIT');
    return acquired;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function releaseProcessCampaignLockSafe(campaignId) {
  try {
    await campaignRepo.releaseProcessLock(pool, campaignId);
  } catch (e) {
    logger.warn('releaseProcessLock failed', { campaignId, message: e.message });
  }
}

/**
 * BullMQ worker: fan out log rows + enqueue send jobs (one active process job per campaign via DB lock).
 */
async function runProcessCampaignJob(campaignId) {
  let lockHeld = false;
  try {
    const c0 = await campaignRepo.getCampaignByIdForJob(pool, campaignId);
    if (!c0) {
      logger.warn('process-campaign: campaign not found', { campaignId });
      return;
    }
    if (c0.status === 'CANCELLED') {
      logger.info('process-campaign: campaign cancelled', { campaignId });
      return;
    }
    if (c0.status !== 'PROCESSING') {
      logger.info('process-campaign: skip non-processing', { campaignId, status: c0.status });
      return;
    }

    const acquired = await acquireProcessCampaignLockTx(campaignId);
    if (!acquired) {
      logger.info('process-campaign: another worker holds lock', { campaignId });
      return;
    }
    lockHeld = true;

    const c = await campaignRepo.getCampaignByIdForJob(pool, campaignId);
    if (!c || c.status === 'CANCELLED' || c.status !== 'PROCESSING') {
      return;
    }

    if (!c.mailboxId || (!c.templateId && !campaignHasUsableTemplateSnapshot(c))) {
      await campaignRepo.markCampaignFailedProcessing(pool, {
        campaignId,
        lastError: 'Missing mailbox_id or template (no template_id and no template_snapshot)',
      });
      return;
    }

    if (!campaignHasUsableTemplateSnapshot(c)) {
      const tpl = await emailTemplateRepo.findById(pool, { id: c.templateId });
      if (!tpl) {
        await campaignRepo.markCampaignFailedProcessing(pool, { campaignId, lastError: 'Template not found' });
        return;
      }
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await campaignRepo.insertLogRows(client, { campaignId, groupId: c.groupId });
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      logger.error('process-campaign insert logs failed', { campaignId, message: e.message });
      await campaignRepo.markCampaignFailedProcessing(pool, { campaignId, lastError: e.message });
      return;
    } finally {
      client.release();
    }

    const { enqueueSendEmail, getSendThrottleMs } = require('../../queues/email-campaign.queues');
    const delayStep = getSendThrottleMs();
    let offset = 0;
    let idx = 0;
    try {
      while (true) {
        const batch = await campaignRepo.listPendingLogIds(pool, campaignId, ENQUEUE_BATCH_SIZE, offset);
        if (!batch.length) break;
        for (const logId of batch) {
          await enqueueSendEmail({ logId, campaignId }, idx * delayStep);
          idx += 1;
        }
        offset += batch.length;
      }
    } catch (e) {
      logger.error('process-campaign enqueue send jobs failed', { campaignId, message: e.message });
      await campaignRepo.markCampaignFailedProcessing(pool, { campaignId, lastError: e.message });
      return;
    }

    await updateCampaignStatus(campaignId);
  } catch (e) {
    logger.error('process-campaign fatal', { campaignId, message: e.message });
    await campaignRepo.markCampaignFailedProcessing(pool, { campaignId, lastError: e.message }).catch(() => {});
  } finally {
    if (lockHeld) await releaseProcessCampaignLockSafe(campaignId);
  }
}

/**
 * BullMQ worker: send one recipient (BCC only). Idempotent via PENDING→SENDING claim.
 */
async function runSendEmailJob({ logId, campaignId }, job) {
  await campaignRepo.reclaimStaleSendingLogById(pool, logId, STALE_SENDING_SECONDS);
  await campaignRepo.reclaimStaleSendingLogs(pool, campaignId, STALE_SENDING_SECONDS);

  const camp0 = await campaignRepo.getCampaignByIdForJob(pool, campaignId);
  if (!camp0) return;
  if (camp0.status === 'CANCELLED') {
    await updateCampaignStatus(campaignId);
    return;
  }

  const statusBefore = await campaignRepo.getLogSendStatus(pool, logId);
  if (statusBefore === 'SENT' || statusBefore === 'SKIPPED' || statusBefore === 'FAILED') {
    await updateCampaignStatus(campaignId);
    return;
  }

  const rowFull = await campaignRepo.getLogWithSnapshot(pool, logId);
  if (!rowFull || rowFull.campaignId !== campaignId) return;

  const maxAttempts = job.opts?.attempts || MAX_LOG_SEND_ATTEMPTS;

  const claimClient = await pool.connect();
  let claimed;
  try {
    await claimClient.query('BEGIN');
    claimed = await campaignRepo.claimLogForSending(claimClient, logId, MAX_LOG_SEND_ATTEMPTS);
    await claimClient.query('COMMIT');
  } catch (e) {
    await claimClient.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    claimClient.release();
  }

  if (!claimed) {
    const st = await campaignRepo.getLogSendStatus(pool, logId);
    if (st === 'SENT') return;
    await updateCampaignStatus(campaignId);
    return;
  }

  const c = await campaignRepo.getCampaignByIdForJob(pool, campaignId);
  if (!c) {
    await updateCampaignStatus(campaignId);
    return;
  }
  if (c.status === 'CANCELLED') {
    const cl = await pool.connect();
    try {
      await cl.query('BEGIN');
      await campaignRepo.markLogSkippedFromActive(cl, logId, 'Campaign cancelled', 'CAMPAIGN_CANCELLED');
      await cl.query('COMMIT');
    } finally {
      cl.release();
    }
    await updateCampaignStatus(campaignId);
    return;
  }

  const tplContent = await resolveTemplateContentForSend(c);
  if (!tplContent) {
    const cl = await pool.connect();
    try {
      await cl.query('BEGIN');
      await campaignRepo.markLogFailedFromActive(cl, logId, 'Template missing', 'TEMPLATE_MISSING');
      await cl.query('COMMIT');
    } finally {
      cl.release();
    }
    await updateCampaignStatus(campaignId);
    return;
  }

  let access = await outlookMailboxService.getDelegatedAccess(normalizeId(c.mailboxId), c.createdByUserId);
  if (!access) {
    const cl = await pool.connect();
    try {
      await cl.query('BEGIN');
      await campaignRepo.markLogFailedFromActive(cl, logId, 'Mailbox access denied', 'MAILBOX_ERROR');
      await cl.query('COMMIT');
    } finally {
      cl.release();
    }
    await updateCampaignStatus(campaignId);
    return;
  }

  const vars = buildMergeVarsFromSnapshot(rowFull);
  const subject = renderMergeTemplate(tplContent.subject || '', vars);
  const html = renderMergeTemplate(tplContent.body || '', vars);
  const isHtml = tplContent.isHtml !== false;

  const { body: bodyWithPixel, isHtml: isHtmlWithPixel } = buildMailBodyWithOpenTrackingPixel({
    html,
    isHtml,
    campaignId: normalizeId(campaignId),
    groupId: normalizeId(c.groupId),
    logId: normalizeId(logId),
    recipientEmail: rowFull.email,
  });

  const trySendOnce = async (token) =>
    outlookService.sendMailWithTokenRich(token, access.mailboxEmail, {
      bcc: rowFull.email,
      subject,
      body: bodyWithPixel,
      isHtml: isHtmlWithPixel,
    });

  try {
    await trySendOnce(access.accessToken);
    const cl = await pool.connect();
    try {
      await cl.query('BEGIN');
      await campaignRepo.markLogSent(cl, logId);
      await cl.query('COMMIT');
    } finally {
      cl.release();
    }
    logger.info('Email campaign recipient sent', {
      campaignId,
      logId,
      entityId: rowFull.entityId,
    });
  } catch (err) {
    let sendErr = err;
    const classified = classifySendError(sendErr);
    const retriableWithRefresh =
      classified.code === 'RATE_LIMIT' || classified.code === 'MAILBOX_ERROR';

    if (retriableWithRefresh && (job.attemptsMade || 0) === 0) {
      await delay(Math.min(5000, parseInt(process.env.EMAIL_CAMPAIGN_TOKEN_RETRY_DELAY_MS || '2000', 10) || 2000));
      const access2 = await outlookMailboxService.getDelegatedAccess(normalizeId(c.mailboxId), c.createdByUserId);
      if (access2?.accessToken) {
        access = access2;
        try {
          await trySendOnce(access.accessToken);
          const cl = await pool.connect();
          try {
            await cl.query('BEGIN');
            await campaignRepo.markLogSent(cl, logId);
            await cl.query('COMMIT');
          } finally {
            cl.release();
          }
          logger.info('Email campaign recipient sent', {
            campaignId,
            logId,
            entityId: rowFull.entityId,
            retriedAfterTokenRefresh: true,
          });
          await updateCampaignStatus(campaignId);
          return;
        } catch (err2) {
          sendErr = err2;
        }
      }
    }

    const finalClass = classifySendError(sendErr);
    const nextAttempt = (job.attemptsMade || 0) + 1;
    if (nextAttempt >= maxAttempts) {
      const cl = await pool.connect();
      try {
        await cl.query('BEGIN');
        await campaignRepo.markLogFailedFromActive(
          cl,
          logId,
          finalClass.message || sendErr.message || 'Send failed',
          finalClass.code
        );
        await cl.query('COMMIT');
      } finally {
        cl.release();
      }
      await updateCampaignStatus(campaignId);
      return;
    }
    const cl = await pool.connect();
    try {
      await cl.query('BEGIN');
      await campaignRepo.releaseLogSendingToPending(cl, logId);
      await cl.query('COMMIT');
    } finally {
      cl.release();
    }
    await updateCampaignStatus(campaignId);
    throw sendErr;
  }

  await updateCampaignStatus(campaignId);
}

/**
 * Aggregate log states → terminal campaign status (SENT / PARTIAL / FAILED). Safe to call often.
 */
async function updateCampaignStatus(campaignId) {
  const camp = await campaignRepo.getCampaignByIdForJob(pool, campaignId);
  if (!camp || camp.status === 'CANCELLED') return;

  await campaignRepo.reclaimStaleSendingLogs(pool, campaignId, STALE_SENDING_SECONDS);

  const counts = await campaignRepo.countLogsByStatus(pool, campaignId);
  const pending = counts.PENDING || 0;
  const sending = counts.SENDING || 0;
  if (pending > 0 || sending > 0) return;

  const sent = counts.SENT || 0;
  const failed = counts.FAILED || 0;
  const skipped = counts.SKIPPED || 0;
  const total = sent + failed + skipped;
  if (total === 0) {
    await campaignRepo.markCampaignFinal(pool, { campaignId, status: 'FAILED', lastError: 'No recipients' });
    return;
  }

  let status = 'SENT';
  if (sent === 0 && failed > 0) status = 'FAILED';
  else if (failed > 0) status = 'PARTIAL';
  else if (sent === 0 && skipped === total) status = 'FAILED';

  await campaignRepo.markCampaignFinal(pool, { campaignId, status, lastError: null });
}

/** @deprecated use updateCampaignStatus */
async function finalizeCampaignStatus(campaignId) {
  return updateCampaignStatus(campaignId);
}

async function cancelCampaign({ userId, campaignId }) {
  const existing = await campaignRepo.getCampaignById(pool, { id: campaignId, userId });
  if (!existing) {
    const err = new Error('Campaign not found');
    err.statusCode = 404;
    throw err;
  }
  if (['SENT', 'PARTIAL', 'FAILED', 'CANCELLED'].includes(existing.status)) {
    const err = new Error(`Campaign cannot be cancelled (status: ${existing.status})`);
    err.statusCode = 409;
    throw err;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await campaignRepo.cancelCampaignForUser(client, {
      campaignId,
      userId,
      reason: 'Cancelled by user',
    });
    await client.query('COMMIT');
    if (!updated) {
      const err = new Error('Campaign could not be cancelled');
      err.statusCode = 409;
      throw err;
    }
    return updated;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Admin-style DLQ recovery: reset FAILED logs to PENDING and re-enqueue send jobs.
 * Campaign must be terminal with failures (PARTIAL or FAILED), not PROCESSING.
 */
async function retryFailedRecipients({ userId, campaignId }) {
  const c = await assertCampaignOwned(userId, campaignId);
  if (['DRAFT', 'SCHEDULED', 'PROCESSING', 'CANCELLED'].includes(c.status)) {
    const err = new Error(
      `Cannot retry failed recipients while campaign status is "${c.status}". Wait until sending finishes or cancel first.`
    );
    err.statusCode = 409;
    throw err;
  }

  const client = await pool.connect();
  let logIds = [];
  try {
    await client.query('BEGIN');
    logIds = await campaignRepo.resetFailedLogsToPending(client, campaignId);
    if (!logIds.length) {
      await client.query('ROLLBACK');
      const err = new Error('No failed recipients to retry');
      err.statusCode = 400;
      throw err;
    }
    const reopened = await campaignRepo.markCampaignReopenForRetry(client, { campaignId, userId });
    if (!reopened) {
      await client.query('ROLLBACK');
      const err = new Error('Campaign cannot be reopened for retry (expected PARTIAL or FAILED status)');
      err.statusCode = 409;
      throw err;
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }

  const { enqueueSendEmail, getSendThrottleMs } = require('../../queues/email-campaign.queues');
  const delayStep = getSendThrottleMs();
  let idx = 0;
  for (const id of logIds) {
    await enqueueSendEmail({ logId: id, campaignId }, idx * delayStep);
    idx += 1;
  }

  await updateCampaignStatus(campaignId);

  return { retried: logIds.length, campaignId };
}

/** Cron: claim due scheduled campaigns and enqueue BullMQ jobs */
async function enqueueDueScheduledCampaigns() {
  const client = await pool.connect();
  let claimed = [];
  try {
    await client.query('BEGIN');
    claimed = await campaignRepo.claimScheduledCampaigns(client, { limit: 25 });
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  if (!claimed.length) return { enqueued: 0 };
  const { enqueueProcessCampaign } = require('../../queues/email-campaign.queues');
  let enqueued = 0;
  for (const c of claimed) {
    try {
      await enqueueProcessCampaign(c.id);
      enqueued += 1;
    } catch (e) {
      logger.error('enqueue scheduled campaign failed', { campaignId: c.id, message: e.message });
      await pool.query(
        `UPDATE email_campaigns SET status = 'SCHEDULED', started_at = NULL, updated_at = CURRENT_TIMESTAMP, last_error = $2 WHERE id = $1`,
        [c.id, 'Queue unavailable: ' + String(e.message).slice(0, 500)]
      );
    }
  }
  return { enqueued };
}

module.exports = {
  getEntitiesMetadata,
  createGroup,
  listGroups,
  searchGroups,
  getGroupById,
  updateGroupById,
  listGroupEntities,
  createCampaignDraft,
  listCampaignsByGroup,
  getCampaignById,
  scheduleOrSendCampaign,
  sendCampaignTest,
  cancelCampaign,
  retryFailedRecipients,
  runProcessCampaignJob,
  runSendEmailJob,
  updateCampaignStatus,
  finalizeCampaignStatus,
  enqueueDueScheduledCampaigns,
  tryRecordEmailOpen,
  getTrackingPixelGifBuffer: () => TRACKING_PIXEL_GIF,
};
