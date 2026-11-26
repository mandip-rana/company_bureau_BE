/**
 * Resolve email thread assignments to display codes (lead_code, client_code, order_code) for UI badges.
 * One conversation can be linked to multiple entities (lead, client, order) via email_threads.
 * Use getAssignmentBadgesBulk for folder lists to avoid exhausting the DB connection pool.
 */

const { pool } = require('../../config/database');
const { normalizeId } = require('../../shared/utils/id.util.js');
const threadRepo = require('../../database/repositories/thread.repository');
const leadRepo = require('../../database/repositories/lead.repository');
const clientRepo = require('../../database/repositories/client.repository');
const orderRepo = require('../../database/repositories/order.repository');

function resolveOrderDisplayCode(orderId, orderCodeById) {
  const key = normalizeId(orderId);
  if (!key) return null;
  return orderCodeById.get(key) || null;
}

function mapThreadsToBadges(threads, leadMap, clientMap, orderCodeById) {
  return threads
    .filter((t) => t.entityType && t.entityId != null)
    .map((t) => {
      let displayCode = null;
      if (t.entityType === 'LEAD') displayCode = leadMap.get(t.entityId) || `LD-${t.entityId}`;
      else if (t.entityType === 'CLIENT') displayCode = clientMap.get(t.entityId) || `CUST-${t.entityId}`;
      else if (t.entityType === 'ORDER') displayCode = resolveOrderDisplayCode(t.entityId, orderCodeById);
      return displayCode ? { entityType: t.entityType, entityId: t.entityId, displayCode } : null;
    })
    .filter(Boolean);
}

/**
 * Get assignment badges for a conversation in a mailbox (single conversation; uses one connection).
 * @param {string} conversationId - Graph conversationId
 * @param {string} mailboxEmail - Mailbox email
 * @returns {Promise<Array<{ entityType, entityId, displayCode }>>}
 */
async function getAssignmentBadges(conversationId, mailboxEmail) {
  if (!conversationId || !mailboxEmail) return [];
  const client = await pool.connect();
  try {
    const threads = await threadRepo.findByConversationAndMailbox(client, conversationId, mailboxEmail);
    const leadIds = [];
    const clientIds = [];
    const orderIds = [];
    for (const t of threads) {
      if (t.entityType === 'LEAD' && t.entityId != null) leadIds.push(t.entityId);
      else if (t.entityType === 'CLIENT' && t.entityId != null) clientIds.push(t.entityId);
      else if (t.entityType === 'ORDER' && t.entityId != null) orderIds.push(t.entityId);
    }
    const [leads, clients, orderCodeById] = await Promise.all([
      leadIds.length ? leadRepo.findByIds(client, [...new Set(leadIds)]) : [],
      clientIds.length ? clientRepo.findByIds(client, [...new Set(clientIds)]) : [],
      orderIds.length ? orderRepo.findOrderCodesByIds(client, [...new Set(orderIds.map(normalizeId))]) : new Map(),
    ]);
    const leadMap = new Map(leads.map((l) => [l.id, l.leadCode]));
    const clientMap = new Map(clients.map((c) => [c.id, c.clientCode]));
    return mapThreadsToBadges(threads, leadMap, clientMap, orderCodeById);
  } finally {
    client.release();
  }
}

/**
 * Get assignment badges for a list of messages in one DB connection (batch). Use for folder list to avoid pool exhaustion.
 * @param {Array<{ conversationId }>} messages - Messages with at least conversationId
 * @param {string} mailboxEmail - Mailbox email (same for all)
 * @returns {Promise<Map<string, Array<{ entityType, entityId, displayCode }>>>} Key = conversationId (or conversationId\0mailboxEmail)
 */
async function getAssignmentBadgesBulk(messages, mailboxEmail) {
  const result = new Map();
  if (!messages || messages.length === 0 || !mailboxEmail) return result;
  const uniquePairs = [];
  const seen = new Set();
  for (const msg of messages) {
    const c = msg.conversationId || '';
    const key = `${c}\0${mailboxEmail}`;
    if (!c || seen.has(key)) continue;
    seen.add(key);
    uniquePairs.push({ conversationId: c, mailboxEmail });
  }
  if (uniquePairs.length === 0) return result;
  const client = await pool.connect();
  try {
    const allThreads = await threadRepo.findByConversationMailboxPairs(client, uniquePairs);
    const leadIds = [];
    const clientIds = [];
    const orderIds = [];
    const byKey = new Map();
    for (const t of allThreads) {
      const key = `${t.conversationId || ''}\0${t.mailboxEmail || ''}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(t);
      if (t.entityType === 'LEAD' && t.entityId != null) leadIds.push(t.entityId);
      else if (t.entityType === 'CLIENT' && t.entityId != null) clientIds.push(t.entityId);
      else if (t.entityType === 'ORDER' && t.entityId != null) orderIds.push(t.entityId);
    }
    const [leads, clients, orderCodeById] = await Promise.all([
      leadIds.length ? leadRepo.findByIds(client, [...new Set(leadIds)]) : [],
      clientIds.length ? clientRepo.findByIds(client, [...new Set(clientIds)]) : [],
      orderIds.length ? orderRepo.findOrderCodesByIds(client, [...new Set(orderIds.map(normalizeId))]) : new Map(),
    ]);
    const leadMap = new Map(leads.map((l) => [l.id, l.leadCode]));
    const clientMap = new Map(clients.map((c) => [c.id, c.clientCode]));
    for (const [key, threads] of byKey) {
      result.set(key, mapThreadsToBadges(threads, leadMap, clientMap, orderCodeById));
    }
    return result;
  } finally {
    client.release();
  }
}

/**
 * Get assignment badges for multiple conversations (batch). Returns Map keyed by "conversationId\0mailboxEmail".
 * Prefer getAssignmentBadgesBulk(messages, mailboxEmail) for folder lists.
 */
async function getAssignmentBadgesBatch(pairs) {
  const result = new Map();
  if (!pairs || pairs.length === 0) return result;
  const client = await pool.connect();
  try {
    const allThreads = await threadRepo.findByConversationMailboxPairs(client, pairs);
    const leadIds = [];
    const clientIds = [];
    const orderIds = [];
    const byKey = new Map();
    for (const t of allThreads) {
      const key = `${t.conversationId || ''}\0${t.mailboxEmail || ''}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(t);
      if (t.entityType === 'LEAD' && t.entityId != null) leadIds.push(t.entityId);
      else if (t.entityType === 'CLIENT' && t.entityId != null) clientIds.push(t.entityId);
      else if (t.entityType === 'ORDER' && t.entityId != null) orderIds.push(t.entityId);
    }
    const [leads, clients, orderCodeById] = await Promise.all([
      leadIds.length ? leadRepo.findByIds(client, [...new Set(leadIds)]) : [],
      clientIds.length ? clientRepo.findByIds(client, [...new Set(clientIds)]) : [],
      orderIds.length ? orderRepo.findOrderCodesByIds(client, [...new Set(orderIds.map(normalizeId))]) : new Map(),
    ]);
    const leadMap = new Map(leads.map((l) => [l.id, l.leadCode]));
    const clientMap = new Map(clients.map((c) => [c.id, c.clientCode]));
    for (const [key, threads] of byKey) {
      result.set(key, mapThreadsToBadges(threads, leadMap, clientMap, orderCodeById));
    }
    return result;
  } finally {
    client.release();
  }
}

module.exports = {
  getAssignmentBadges,
  getAssignmentBadgesBulk,
  getAssignmentBadgesBatch,
};
