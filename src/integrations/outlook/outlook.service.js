/**
 * Outlook integration for lead flow: fetch emails from a single configured inbox.
 * Emails are treated as leads; structure is ready for future mapping to CRM lead creation.
 */

const client = require('./outlook.client');
const logger = require('../../infrastructure/logger/logger');
const outlookEmailConfig = require('../../config/outlook-email.config');

const { config } = client;

const LEAD_INBOX_EMAIL = (process.env.OUTLOOK_LEAD_INBOX_EMAIL || '').trim();

/** Graph $select for lead email list (basic fields only). */
const MESSAGE_SELECT = 'id,subject,from,receivedDateTime,bodyPreview';

/** Metadata-only sync: no body; enough for threading, attachments, and CRM previews. */
const MESSAGE_SELECT_SYNC =
  'id,subject,from,toRecipients,receivedDateTime,bodyPreview,conversationId,hasAttachments';

/** Legacy sync select including full body (OUTLOOK_EMAIL_METADATA_ONLY=false). */
const MESSAGE_SELECT_WITH_BODY =
  'id,subject,from,toRecipients,receivedDateTime,bodyPreview,body,conversationId,hasAttachments';

function getSyncMessageSelect() {
  return outlookEmailConfig.isMetadataOnlyStorage()
    ? MESSAGE_SELECT_SYNC
    : MESSAGE_SELECT_WITH_BODY;
}

/** Default number of messages to fetch per request. */
const DEFAULT_TOP = 50;

/**
 * Normalize a Graph message to a stable shape for the API and future lead mapping.
 * @param {object} msg - Raw message from Microsoft Graph
 * @returns {object} { id, subject, from, receivedDateTime, bodyPreview }
 */
function toLeadEmail(msg) {
  const from = msg.from?.emailAddress;
  return {
    id: msg.id,
    subject: msg.subject ?? null,
    from: from ? { name: from.name ?? null, address: from.address ?? null } : null,
    receivedDateTime: msg.receivedDateTime ?? null,
    bodyPreview: msg.bodyPreview ?? null,
  };
}

const getAuthStatus = async () => {
  const configured = !!(config.tenantId && config.clientId && config.clientSecret);
  if (!configured)
    return {
      authenticated: false,
      reason: 'Missing OUTLOOK_TENANT_ID, CLIENT_ID or CLIENT_SECRET',
    };
  try {
    await client.getToken();
    return { authenticated: true, tenantId: config.tenantId };
  } catch (err) {
    logger.error('Auth status check failed', err);
    return { authenticated: false, reason: err.message };
  }
};

const getPermissions = async () => {
  const configured = !!(config.tenantId && config.clientId && config.clientSecret);
  let tokenAcquired = false;
  if (configured) {
    try {
      await client.getToken();
      tokenAcquired = true;
    } catch (e) {
      logger.debug('Token not acquired', e.message);
    }
  }
  return {
    configured: !!configured,
    tokenAcquired: !!tokenAcquired,
    scope: config.scope,
    tenantId: config.tenantId || null,
    leadInbox: LEAD_INBOX_EMAIL,
    requiredApplicationPermissions: ['Mail.Read', 'User.Read.All'],
    note: 'Grant these application permissions in Azure AD and run Admin consent.',
  };
};

/**
 * Fetch list of emails from the configured lead inbox.
 * Returns basic fields only; structure is ready for future mapping to CRM leads.
 * @param {object} options - Optional: top (max messages to return)
 * @returns {Promise<{ emails: Array<{id, subject, from, receivedDateTime, bodyPreview}> }>}
 */
async function listLeadInboxEmails(options = {}) {
  const top = Math.min(Math.max(1, parseInt(options.top || DEFAULT_TOP, 10) || DEFAULT_TOP), 100);
  const path = `/users/${encodeURIComponent(LEAD_INBOX_EMAIL)}/messages`;
  const query = {
    $select: MESSAGE_SELECT,
    $top: top,
    $orderby: 'receivedDateTime desc',
  };
  const data = await client.get(path, query);
  const value = data.value || [];
  const emails = value.map(toLeadEmail);
  return { emails };
}

/**
 * Fetch emails received after sinceIso (ISO 8601). Uses default lead inbox if mailboxEmail omitted (backward compat).
 * @param {string} sinceIso - ISO 8601 datetime
 * @param {number} [top=50] - Max messages
 * @param {string} [mailboxEmail] - Optional; if provided, fetch from this mailbox
 * @returns {Promise<Array<{id, subject, from, receivedDateTime, bodyPreview, body, conversationId}>>}
 */
async function fetchEmailsSince(sinceIso, top = 50, mailboxEmail = null) {
  const limit = Math.min(Math.max(1, parseInt(top, 10) || 50), 100);
  const user = mailboxEmail && mailboxEmail.trim() ? mailboxEmail.trim() : LEAD_INBOX_EMAIL;
  if (!user) return [];
  const path = `/users/${encodeURIComponent(user)}/messages`;
  const query = {
    $select: getSyncMessageSelect(),
    $top: limit,
    $orderby: 'receivedDateTime asc',
    $filter: `receivedDateTime ge ${sinceIso}`,
  };
  const data = await client.get(path, query);
  const value = data.value || [];
  return value;
}

/**
 * Fetch attachments metadata for a message. GET /users/{id}/messages/{id}/attachments with $select.
 * @param {string} mailboxEmail - Mailbox user id or email
 * @param {string} messageId - Graph message id
 * @returns {Promise<Array<{id, name, contentType, size, isInline}>>}
 */
async function getMessageAttachments(mailboxEmail, messageId) {
  const path = `/users/${encodeURIComponent(mailboxEmail)}/messages/${encodeURIComponent(messageId)}/attachments`;
  const query = { $top: 100 };
  const data = await client.get(path, query);
  const value = data.value || [];
  return value.map(mapGraphAttachment);
}

/**
 * Fetch emails since a time using a specific access token (delegated, for staff mailbox cron).
 */
async function fetchEmailsSinceWithToken(accessToken, mailboxEmail, sinceIso, top = 50) {
  const path = `/users/${encodeURIComponent(mailboxEmail)}/messages`;
  const query = {
    $select: getSyncMessageSelect(),
    $top: Math.min(Math.max(1, parseInt(top, 10) || 50), 100),
    $orderby: 'receivedDateTime asc',
    $filter: `receivedDateTime ge ${sinceIso}`,
  };
  const data = await client.getWithToken(accessToken, path, query);
  const value = data.value || [];
  return value;
}

/**
 * Fetch attachment metadata for a message using a specific access token.
 */
async function getMessageAttachmentsWithToken(accessToken, mailboxEmail, messageId) {
  const path = `/users/${encodeURIComponent(mailboxEmail)}/messages/${encodeURIComponent(messageId)}/attachments`;
  const query = { $top: 100 };
  const data = await client.getWithToken(accessToken, path, query);
  const value = data.value || [];
  return value.map(mapGraphAttachment);
}

function mapGraphAttachment(a) {
  return {
    id: a.id,
    name: a.name ?? null,
    contentType: a.contentType ?? null,
    size: a.size ?? null,
    isInline: a.isInline === true,
    contentId: a.contentId ?? null,
  };
}

/**
 * Get attachment content as stream/buffer. GET .../attachments/{id}/$value
 * @param {string} mailboxEmail - Mailbox user id or email
 * @param {string} messageId - Graph message id
 * @param {string} attachmentId - Graph attachment id
 * @returns {Promise<{ stream, contentType }>} - Node stream and optional content type
 */
async function getAttachmentContent(mailboxEmail, messageId, attachmentId) {
  const path = `/users/${encodeURIComponent(mailboxEmail)}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/$value`;
  const res = await client.requestStream('GET', path);
  return res;
}

async function getAttachmentContentWithToken(accessToken, mailboxEmail, messageId, attachmentId) {
  const path = `/users/${encodeURIComponent(mailboxEmail)}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/$value`;
  return client.requestStreamWithToken(accessToken, 'GET', path);
}

/**
 * Reply to a message (Graph reply). Preserves conversationId. Requires Mail.Send.
 * @param {string} messageId - Graph message id (to reply to)
 * @param {string} comment - Reply body (plain text)
 * @returns {Promise<void>}
 */
async function replyToMessage(messageId, comment) {
  const path = `/users/${encodeURIComponent(LEAD_INBOX_EMAIL)}/messages/${encodeURIComponent(messageId)}/reply`;
  await client.request('POST', path, { body: { comment: comment || '' } });
}

/** Well-known folder names for Graph mailFolders (lowercase). */
const FOLDER_KEYS = ['inbox', 'sentitems', 'drafts', 'deleteditems', 'junkemail', 'archive'];

/**
 * Order messages newest-first in a way that matches folder semantics (Graph $orderby).
 * @param {string} folderKey - Lowercased well-known folder name
 */
function folderMessagesOrderBy(folderKey) {
  if (folderKey === 'sentitems') return 'sentDateTime desc';
  if (folderKey === 'deleteditems') return 'lastModifiedDateTime desc';
  return 'receivedDateTime desc';
}

const FOLDER_MESSAGE_SELECT =
  'id,subject,from,receivedDateTime,bodyPreview,conversationId,isRead';

function mapFolderListMessage(msg) {
  return {
    id: msg.id,
    subject: msg.subject ?? null,
    from: msg.from?.emailAddress
      ? { name: msg.from.emailAddress.name ?? null, address: msg.from.emailAddress.address ?? null }
      : null,
    receivedDateTime: msg.receivedDateTime ?? null,
    bodyPreview: msg.bodyPreview ?? null,
    conversationId: msg.conversationId ?? null,
    isRead: msg.isRead === true,
  };
}

/**
 * Total and unread item counts for a well-known mail folder (Graph mailFolder).
 * @param {string} accessToken
 * @param {string} mailboxEmail
 * @param {string} folderKey - Same well-known names as listFolderMessagesWithToken
 * @returns {Promise<{ totalItemCount: number, unreadItemCount: number }>}
 */
async function getMailFolderCountsWithToken(accessToken, mailboxEmail, folderKey) {
  const key = (folderKey || 'inbox').toLowerCase();
  if (!FOLDER_KEYS.includes(key)) {
    throw Object.assign(new Error(`Invalid folder. Use one of: ${FOLDER_KEYS.join(', ')}`), {
      statusCode: 400,
    });
  }
  const path = `/users/${encodeURIComponent(mailboxEmail)}/mailFolders/${key}`;
  const folder = await client.getWithToken(accessToken, path, {
    $select: 'totalItemCount,unreadItemCount',
  });
  const total = folder && folder.totalItemCount;
  const unread = folder && folder.unreadItemCount;
  return {
    totalItemCount: typeof total === 'number' && total >= 0 ? total : 0,
    unreadItemCount: typeof unread === 'number' && unread >= 0 ? unread : 0,
  };
}

/**
 * List messages in a folder using delegated token (per-mailbox).
 * @param {string} accessToken - Delegated access token
 * @param {string} mailboxEmail - Mailbox userPrincipalName
 * @param {string} folderKey - One of: inbox, sentitems, drafts, deleteditems, junkemail, archive
 * @param {{ top?: number, skip?: number }} options - top (default 50, max 100), skip for pagination ($skip)
 * @returns {Promise<{ messages: Array<{ id, subject, from, receivedDateTime, bodyPreview, conversationId }>, nextLink: string|null }>}
 */
async function listFolderMessagesWithToken(accessToken, mailboxEmail, folderKey, options = {}) {
  const key = (folderKey || 'inbox').toLowerCase();
  if (!FOLDER_KEYS.includes(key)) {
    throw Object.assign(new Error(`Invalid folder. Use one of: ${FOLDER_KEYS.join(', ')}`), {
      statusCode: 400,
    });
  }
  const top = Math.min(Math.max(1, parseInt(options.top || 50, 10) || 50), 100);
  const skip = Math.max(0, parseInt(options.skip, 10) || 0);
  const path = `/users/${encodeURIComponent(mailboxEmail)}/mailFolders/${key}/messages`;
  const query = {
    $select: FOLDER_MESSAGE_SELECT,
    $top: top,
    $orderby: folderMessagesOrderBy(key),
  };
  if (skip > 0) query.$skip = skip;
  const data = await client.getWithToken(accessToken, path, query);
  const value = data.value || [];
  const messages = value.map((msg) => mapFolderListMessage(msg));
  return {
    messages,
    nextLink: data['@odata.nextLink'] || null,
  };
}

/**
 * Sanitize user text for display / empty checks (not the raw KQL sent to Graph).
 * @param {string} raw
 * @returns {string}
 */
function sanitizeFolderSearchQuery(raw) {
  const s = String(raw || '')
    .trim()
    .replace(/"/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  return s;
}

const SEARCH_KQL_MAX_LENGTH = 1800;
const SEARCH_MAX_TOKENS = 12;
const SEARCH_MAX_TOKEN_LEN = 80;

/**
 * Normalize a single search token for KQL property:value (no quote after colon — Graph rejects subject:"…").
 * Leading @ is stripped (KQL treats @ specially); spaces in a token become + for a single KQL term.
 * @param {string} token
 * @returns {string|null}
 */
function kqlTokenValue(token) {
  let t = String(token || '')
    .trim()
    .replace(/"/g, '')
    .replace(/\\/g, '')
    .replace(/^@+/, '')
    .replace(/\s+/g, '+')
    .replace(/[^a-zA-Z0-9_.@+-]/g, '')
    .slice(0, SEARCH_MAX_TOKEN_LEN);
  if (!t) return null;
  return t;
}

/**
 * Wrap inner KQL for OData $search= "…" (Graph message search expects the whole expression in one quoted string).
 * @param {string} inner - Unquoted KQL body
 */
function wrapODataSearchClause(inner) {
  if (!inner) return '';
  const escaped = String(inner).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}

/**
 * Build Exchange KQL for Graph $search on messages: each token must match in at least one of
 * subject, body, from, to, cc, bcc (see Graph docs — use subject:term not subject:"term").
 * Multiple words are ANDed. Entire clause is OData-quoted for the $search parameter.
 * @param {string} raw - User input
 * @returns {string} Value for $search (including outer quotes) or ''
 */
function buildMessageMultiFieldSearchKql(raw) {
  const base = String(raw || '')
    .trim()
    .replace(/"/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
  if (!base) return '';
  const tokens = base.split(' ').filter(Boolean).slice(0, SEARCH_MAX_TOKENS);
  const groups = [];
  for (const token of tokens) {
    const t = kqlTokenValue(token);
    if (!t) continue;
    groups.push(
      `(subject:${t} OR body:${t} OR from:${t} OR to:${t} OR cc:${t} OR bcc:${t})`
    );
  }
  if (groups.length === 0) return '';
  let inner = groups.join(' AND ');
  if (inner.length > SEARCH_KQL_MAX_LENGTH - 4) {
    inner = inner.slice(0, SEARCH_KQL_MAX_LENGTH - 4);
    const lastAnd = inner.lastIndexOf(' AND ');
    if (lastAnd > 20) inner = inner.slice(0, lastAnd);
  }
  return wrapODataSearchClause(inner);
}

const SEARCH_PAGE_BATCH = 50;

/**
 * Search in a mail folder via Graph $search + KQL: subject, body, sender (from), recipients (to/cc/bcc).
 * Exchange applies linguistic / proximity behaviour on top of property rules. $orderby is not used with $search.
 * $skip cannot be combined with $search — we page by following @odata.nextLink until the requested window.
 * @param {string} accessToken
 * @param {string} mailboxEmail
 * @param {string} folderKey
 * @param {{ search: string, top: number, skip: number }} options - top=page size, skip=(page-1)*top
 * @returns {Promise<{ messages: Array<object>, hasNextPage: boolean, searchQuery: string }>}
 */
async function searchFolderMessagesWithToken(accessToken, mailboxEmail, folderKey, options = {}) {
  const key = (folderKey || 'inbox').toLowerCase();
  if (!FOLDER_KEYS.includes(key)) {
    throw Object.assign(new Error(`Invalid folder. Use one of: ${FOLDER_KEYS.join(', ')}`), {
      statusCode: 400,
    });
  }
  const searchQuery = sanitizeFolderSearchQuery(options.search);
  if (!searchQuery) {
    throw Object.assign(new Error('Search query (q) is required and cannot be empty'), {
      statusCode: 400,
    });
  }
  const searchKql = buildMessageMultiFieldSearchKql(options.search);
  if (!searchKql) {
    throw Object.assign(new Error('Search query (q) is required and cannot be empty'), {
      statusCode: 400,
    });
  }
  const limit = Math.min(Math.max(1, parseInt(options.top || 20, 10) || 20), 100);
  const skip = Math.max(0, parseInt(options.skip, 10) || 0);
  const endExclusive = skip + limit;

  const path = `/users/${encodeURIComponent(mailboxEmail)}/mailFolders/${key}/messages`;
  const graphHeaders = { ConsistencyLevel: 'eventual' };

  let globalIdx = 0;
  const messages = [];
  let nextLink = null;
  let isFirstRequest = true;

  for (;;) {
    const data = isFirstRequest
      ? await client.requestWithToken(accessToken, 'GET', path, {
          query: {
            $select: FOLDER_MESSAGE_SELECT,
            $search: searchKql,
            $top: SEARCH_PAGE_BATCH,
          },
          headers: graphHeaders,
        })
      : await client.requestWithToken(accessToken, 'GET', nextLink, { headers: graphHeaders });

    isFirstRequest = false;
    const batch = data.value || [];
    const odataNext = data['@odata.nextLink'] || null;

    for (let i = 0; i < batch.length; i += 1) {
      if (globalIdx >= skip && globalIdx < endExclusive) {
        messages.push(mapFolderListMessage(batch[i]));
        if (messages.length >= limit) {
          const hasMoreInBatch = i + 1 < batch.length;
          const hasNextPage = hasMoreInBatch || Boolean(odataNext);
          return { messages, hasNextPage, searchQuery };
        }
      }
      globalIdx += 1;
    }

    if (!odataNext) {
      return { messages, hasNextPage: false, searchQuery };
    }
    nextLink = odataNext;
  }
}

/**
 * Get a single message by id (full body) with delegated token.
 * @param {string} accessToken - Delegated access token
 * @param {string} mailboxEmail - Mailbox userPrincipalName
 * @param {string} messageId - Graph message id
 */
function mapMessageDetail(msg) {
  return {
    id: msg.id,
    subject: msg.subject ?? null,
    hasAttachments: msg.hasAttachments === true,
    isRead: msg.isRead === true,
    from: msg.from?.emailAddress
      ? { name: msg.from.emailAddress.name ?? null, address: msg.from.emailAddress.address ?? null }
      : null,
    toRecipients: (msg.toRecipients || []).map((r) => ({
      name: r.emailAddress?.name ?? null,
      address: r.emailAddress?.address ?? null,
    })),
    receivedDateTime: msg.receivedDateTime ?? null,
    sentDateTime: msg.sentDateTime ?? null,
    body: msg.body ?? null,
    bodyPreview: msg.bodyPreview ?? null,
    conversationId: msg.conversationId ?? null,
  };
}

const MESSAGE_SELECT_ON_DEMAND =
  'id,subject,from,toRecipients,receivedDateTime,sentDateTime,body,bodyPreview,conversationId,hasAttachments,isRead';

const MESSAGE_SELECT_METADATA =
  'id,subject,from,toRecipients,receivedDateTime,sentDateTime,bodyPreview,conversationId,hasAttachments,isRead';

async function getMessageWithToken(accessToken, mailboxEmail, messageId) {
  const path = `/users/${encodeURIComponent(mailboxEmail)}/messages/${encodeURIComponent(messageId)}`;
  const query = { $select: MESSAGE_SELECT_ON_DEMAND };
  const msg = await client.getWithToken(accessToken, path, query);
  return mapMessageDetail(msg);
}

/** Fetch message metadata only (webhook/sync persist without body). */
async function getMessageMetadataWithToken(accessToken, mailboxEmail, messageId) {
  const path = `/users/${encodeURIComponent(mailboxEmail)}/messages/${encodeURIComponent(messageId)}`;
  const query = { $select: MESSAGE_SELECT_METADATA };
  const msg = await client.getWithToken(accessToken, path, query);
  return mapMessageDetail(msg);
}

function escapeODataString(value) {
  return String(value || '').replace(/'/g, "''");
}

function pickConversationMessage(messages, opts = {}) {
  const list = Array.isArray(messages) ? messages : [];
  if (!list.length) return null;
  if (opts.receivedAtOnly && opts.receivedAt) {
    const target = new Date(opts.receivedAt).getTime();
    const sorted = [...list].sort((a, b) => {
      const ta = new Date(a.sentDateTime || a.receivedDateTime || 0).getTime();
      const tb = new Date(b.sentDateTime || b.receivedDateTime || 0).getTime();
      return Math.abs(ta - target) - Math.abs(tb - target);
    });
    return sorted[0];
  }
  let candidates = list;
  const subject = opts.subject != null ? String(opts.subject) : null;
  if (subject) {
    const bySubject = list.filter((m) => m.subject === subject);
    if (bySubject.length) candidates = bySubject;
  }
  if (opts.receivedAt) {
    const target = new Date(opts.receivedAt).getTime();
    candidates = [...candidates].sort((a, b) => {
      const ta = new Date(a.sentDateTime || a.receivedDateTime || 0).getTime();
      const tb = new Date(b.sentDateTime || b.receivedDateTime || 0).getTime();
      return Math.abs(ta - target) - Math.abs(tb - target);
    });
    return candidates[0];
  }
  candidates = [...candidates].sort((a, b) => {
    const ta = new Date(a.sentDateTime || a.receivedDateTime || 0).getTime();
    const tb = new Date(b.sentDateTime || b.receivedDateTime || 0).getTime();
    return tb - ta;
  });
  return candidates[0];
}

/**
 * Resolve a message in a conversation (e.g. after send, draft id is stale).
 * @param {{ subject?: string, receivedAt?: string|Date, fullBody?: boolean }} [opts]
 */
async function findMessageInConversationWithToken(
  accessToken,
  mailboxEmail,
  conversationId,
  opts = {}
) {
  if (!conversationId) return null;
  try {
    const path = `/users/${encodeURIComponent(mailboxEmail)}/messages`;
    const select = opts.fullBody !== false ? MESSAGE_SELECT_ON_DEMAND : MESSAGE_SELECT_METADATA;
    const data = await client.getWithToken(accessToken, path, {
      $filter: `conversationId eq '${escapeODataString(conversationId)}'`,
      $select: select,
      $top: 25,
    });
    const picked = pickConversationMessage(data?.value || [], opts);
    return picked ? mapMessageDetail(picked) : null;
  } catch (err) {
    logger.warn('findMessageInConversationWithToken failed', {
      mailboxEmail,
      conversationId,
      error: err.message,
    });
    return null;
  }
}

/**
 * Set read / unread on a message (Graph PATCH isRead).
 * @returns {Promise<{ messageId: string, isRead: boolean }>}
 */
async function setMessageReadStateWithToken(accessToken, mailboxEmail, messageId, isRead) {
  const path = `/users/${encodeURIComponent(mailboxEmail)}/messages/${encodeURIComponent(messageId)}`;
  const updated = await client.requestWithToken(accessToken, 'PATCH', path, {
    body: { isRead: isRead === true },
  });
  return {
    messageId: updated?.id || messageId,
    isRead: updated?.isRead === true,
  };
}

async function getDeletedItemsFolderId(accessToken, userPath) {
  const deletedFolder = await client.getWithToken(accessToken, `${userPath}/mailFolders/deleteditems`, {
    $select: 'id',
  });
  return deletedFolder?.id ?? null;
}

function buildMoveResult(moved, previousMessageId, folder) {
  const messageId = moved?.id || previousMessageId;
  return {
    messageId,
    folder,
    ...(messageId !== previousMessageId ? { previousMessageId } : {}),
  };
}

/**
 * Outlook-like delete: soft-delete (move to Deleted Items) from other folders; permanent delete
 * when the message is already in Deleted Items.
 * @returns {Promise<{ messageId: string, previousMessageId?: string, permanent: boolean, action: string }>}
 */
async function deleteMessageWithToken(accessToken, mailboxEmail, messageId) {
  const userPath = `/users/${encodeURIComponent(mailboxEmail)}`;
  const msgPath = `${userPath}/messages/${encodeURIComponent(messageId)}`;

  const meta = await client.getWithToken(accessToken, msgPath, { $select: 'parentFolderId' });
  const deletedFolderId = await getDeletedItemsFolderId(accessToken, userPath);

  if (meta?.parentFolderId && deletedFolderId && meta.parentFolderId === deletedFolderId) {
    await client.requestWithToken(accessToken, 'POST', `${msgPath}/permanentDelete`);
    return { messageId, permanent: true, action: 'permanent_delete' };
  }

  const moved = await client.requestWithToken(accessToken, 'POST', `${msgPath}/move`, {
    body: { destinationId: 'deleteditems' },
  });
  const result = buildMoveResult(moved, messageId, 'deleteditems');
  return {
    ...result,
    permanent: false,
    action: 'soft_delete',
  };
}

/**
 * Restore a message from Deleted Items to Inbox (Graph move).
 * @returns {Promise<{ messageId: string, previousMessageId?: string, folder: string }>}
 */
async function restoreMessageWithToken(accessToken, mailboxEmail, messageId) {
  const userPath = `/users/${encodeURIComponent(mailboxEmail)}`;
  const msgPath = `${userPath}/messages/${encodeURIComponent(messageId)}`;

  const meta = await client.getWithToken(accessToken, msgPath, { $select: 'parentFolderId' });
  const deletedFolderId = await getDeletedItemsFolderId(accessToken, userPath);

  if (!meta?.parentFolderId || !deletedFolderId || meta.parentFolderId !== deletedFolderId) {
    throw Object.assign(new Error('Only messages in Deleted Items can be restored'), {
      statusCode: 400,
    });
  }

  const moved = await client.requestWithToken(accessToken, 'POST', `${msgPath}/move`, {
    body: { destinationId: 'inbox' },
  });
  return buildMoveResult(moved, messageId, 'inbox');
}

/**
 * Permanently delete a message (must be in Deleted Items). Explicit API for Deleted Items UI.
 */
async function permanentDeleteMessageWithToken(accessToken, mailboxEmail, messageId) {
  const userPath = `/users/${encodeURIComponent(mailboxEmail)}`;
  const msgPath = `${userPath}/messages/${encodeURIComponent(messageId)}`;

  const meta = await client.getWithToken(accessToken, msgPath, { $select: 'parentFolderId' });
  const deletedFolderId = await getDeletedItemsFolderId(accessToken, userPath);

  if (!meta?.parentFolderId || !deletedFolderId || meta.parentFolderId !== deletedFolderId) {
    throw Object.assign(new Error('Only messages in Deleted Items can be permanently deleted'), {
      statusCode: 400,
    });
  }

  await client.requestWithToken(accessToken, 'POST', `${msgPath}/permanentDelete`);
  return { messageId, action: 'permanent_delete' };
}

/**
 * Reply to a message using delegated token.
 * @param {string} accessToken - Delegated access token
 * @param {string} mailboxEmail - Mailbox userPrincipalName
 * @param {string} messageId - Graph message id
 * @param {string} comment - Reply body (plain text or HTML)
 */
async function replyToMessageWithToken(accessToken, mailboxEmail, messageId, comment) {
  const path = `/users/${encodeURIComponent(mailboxEmail)}/messages/${encodeURIComponent(messageId)}/reply`;
  await client.requestWithToken(accessToken, 'POST', path, { body: { comment: comment || '' } });
}

/**
 * Reply to a message using delegated token, with optional CC, BCC and file attachments.
 * Falls back to a simple reply when no extra options are provided.
 * @param {string} accessToken - Delegated access token
 * @param {string} mailboxEmail - Mailbox userPrincipalName
 * @param {string} messageId - Graph message id
 * @param {{ comment?: string, cc?: Array<string|{ address: string, name?: string }>, bcc?: Array<string|{ address: string, name?: string }>, attachments?: Array<{ name?: string, fileName?: string, contentType?: string, contentBytes?: string, content_base64?: string }> }} options
 */
async function replyToMessageWithTokenRich(accessToken, mailboxEmail, messageId, options = {}) {
  const comment = options.comment || '';
  const cc = Array.isArray(options.cc) ? options.cc : [];
  const bcc = Array.isArray(options.bcc) ? options.bcc : [];
  const attachments = Array.isArray(options.attachments) ? options.attachments : [];

  const hasExtras = cc.length > 0 || bcc.length > 0 || attachments.length > 0;

  // Preserve existing behaviour when no CC/BCC/attachments are supplied.
  if (!hasExtras) {
    return replyToMessageWithToken(accessToken, mailboxEmail, messageId, comment);
  }

  const mapRecipients = (list) =>
    list
      .map((r) => {
        if (!r) return null;
        if (typeof r === 'string') {
          const addr = r.trim();
          if (!addr) return null;
          return { emailAddress: { address: addr } };
        }
        const addr = (r.address || r.email || '').trim();
        if (!addr) return null;
        return {
          emailAddress: {
            address: addr,
            name: r.name || undefined,
          },
        };
      })
      .filter(Boolean);

  const toRecipients = undefined; // let Graph keep originals
  const ccRecipients = mapRecipients(cc);
  const bccRecipients = mapRecipients(bcc);

  const fileAttachments = attachments
    .map((a) => {
      const content = a.contentBytes || a.content_base64 || a.content || a.data || null;
      const name = a.name || a.fileName || 'attachment';
      if (!content) return null;
      return {
        '@odata.type': '#microsoft.graph.fileAttachment',
        name,
        contentType: a.contentType || 'application/octet-stream',
        contentBytes: content,
      };
    })
    .filter(Boolean);

  const path = `/users/${encodeURIComponent(mailboxEmail)}/messages/${encodeURIComponent(
    messageId
  )}/createReply`;

  const body = {
    comment,
    message: {
      // preserve original To by omitting toRecipients when undefined
      ...(toRecipients ? { toRecipients } : {}),
      ...(ccRecipients.length ? { ccRecipients } : {}),
      ...(bccRecipients.length ? { bccRecipients } : {}),
      ...(fileAttachments.length ? { attachments: fileAttachments } : {}),
    },
  };

  const draft = await client.requestWithToken(accessToken, 'POST', path, { body });
  if (!draft || !draft.id) throw new Error('Reply draft not created');
  const sendPath = `/users/${encodeURIComponent(mailboxEmail)}/messages/${draft.id}/send`;
  await client.requestWithToken(accessToken, 'POST', sendPath, {});
}

/**
 * Forward a message using delegated token. Creates draft forward then sends.
 * @param {string} accessToken - Delegated access token
 * @param {string} mailboxEmail - Mailbox userPrincipalName
 * @param {string} messageId - Graph message id
 * @param {{ toRecipients: Array<{ emailAddress: { address: string, name?: string } }>, comment?: string }} payload
 */
async function forwardMessageWithToken(accessToken, mailboxEmail, messageId, payload) {
  const path = `/users/${encodeURIComponent(mailboxEmail)}/messages/${encodeURIComponent(messageId)}/createForward`;
  const body = {
    comment: payload.comment || '',
    toRecipients: (payload.toRecipients || []).map((r) => ({
      emailAddress: {
        address: r.emailAddress?.address || r.address,
        name: r.emailAddress?.name ?? r.name ?? undefined,
      },
    })),
  };
  const draft = await client.requestWithToken(accessToken, 'POST', path, { body });
  if (!draft || !draft.id) throw new Error('Forward draft not created');
  const sendPath = `/users/${encodeURIComponent(mailboxEmail)}/messages/${draft.id}/send`;
  await client.requestWithToken(accessToken, 'POST', sendPath, {});
}

/**
 * Send a new email using delegated token (signed-in Outlook user).
 * @param {string} accessToken - Delegated access token
 * @param {string} mailboxEmail - Mailbox userPrincipalName (from address)
 * @param {{ to: string, subject: string, body: string }} payload - to (single email), subject, body (plain text)
 */
async function sendMailWithToken(accessToken, mailboxEmail, payload) {
  const path = `/users/${encodeURIComponent(mailboxEmail)}/sendMail`;
  const body = {
    message: {
      subject: payload.subject || '',
      body: {
        contentType: 'Text',
        content: payload.body || '',
      },
      toRecipients: [
        {
          emailAddress: {
            address: payload.to,
          },
        },
      ],
    },
    saveToSentItems: true,
  };
  await client.requestWithToken(accessToken, 'POST', path, { body });
}

/**
 * Send a new email using delegated token, supporting multiple recipients, CC/BCC and attachments.
 * Does not affect existing sendMailWithToken consumers.
 * @param {string} accessToken
 * @param {string} mailboxEmail
 * @param {{ to?: string|string[]|Array<{address?:string,email?:string,name?:string}>, cc?: string|string[]|Array<{address?:string,email?:string,name?:string}>, bcc?: string|string[]|Array<{address?:string,email?:string,name?:string}>, subject?: string, body?: string, attachments?: Array<{ name?: string, fileName?: string, contentType?: string, contentBytes?: string, content_base64?: string, content?: string, data?: string }> }} payload
 */
async function sendMailWithTokenRich(accessToken, mailboxEmail, payload = {}) {
  const normalizeRecipients = (value) => {
    if (!value) return [];
    const list = Array.isArray(value) ? value : String(value).split(',');
    return list
      .map((v) => {
        if (!v) return null;
        if (typeof v === 'string') {
          const addr = v.trim();
          if (!addr) return null;
          return { emailAddress: { address: addr } };
        }
        if (typeof v === 'object') {
          const addr = (v.address || v.email || '').trim();
          if (!addr) return null;
          return {
            emailAddress: {
              address: addr,
              name: v.name || undefined,
            },
          };
        }
        return null;
      })
      .filter(Boolean);
  };

  const toRecipients = normalizeRecipients(payload.to);
  const ccRecipients = normalizeRecipients(payload.cc);
  const bccRecipients = normalizeRecipients(payload.bcc);

  const attachments = Array.isArray(payload.attachments)
    ? payload.attachments
        .map((a) => {
          if (!a) return null;
          const content = a.contentBytes || a.content_base64 || a.content || a.data || null;
          if (!content) return null;
          return {
            '@odata.type': '#microsoft.graph.fileAttachment',
            name: a.name || a.fileName || 'attachment',
            contentType: a.contentType || 'application/octet-stream',
            contentBytes: content,
          };
        })
        .filter(Boolean)
    : [];

  const path = `/users/${encodeURIComponent(mailboxEmail)}/sendMail`;
  const isHtml =
    payload.isHtml === true || String(payload.contentType || '').toUpperCase() === 'HTML';
  const body = {
    message: {
      subject: payload.subject || '',
      body: {
        contentType: isHtml ? 'HTML' : 'Text',
        content: payload.body || '',
      },
      ...(toRecipients.length ? { toRecipients } : {}),
      ...(ccRecipients.length ? { ccRecipients } : {}),
      ...(bccRecipients.length ? { bccRecipients } : {}),
      ...(attachments.length ? { attachments } : {}),
    },
    saveToSentItems: payload.saveToSentItems !== undefined ? payload.saveToSentItems : true,
  };

  await client.requestWithToken(accessToken, 'POST', path, { body });
}

/**
 * Create draft → send → fetch message (conversationId + body) for CRM thread persistence.
 * Same recipient/attachment rules as sendMailWithTokenRich (to required).
 */
async function createDraftSendAndFetchWithToken(accessToken, mailboxEmail, payload = {}) {
  const normalizeRecipients = (value) => {
    if (!value) return [];
    const list = Array.isArray(value) ? value : String(value).split(',');
    return list
      .map((v) => {
        if (!v) return null;
        if (typeof v === 'string') {
          const addr = v.trim();
          if (!addr) return null;
          return { emailAddress: { address: addr } };
        }
        if (typeof v === 'object') {
          const addr = (v.address || v.email || '').trim();
          if (!addr) return null;
          return {
            emailAddress: {
              address: addr,
              name: v.name || undefined,
            },
          };
        }
        return null;
      })
      .filter(Boolean);
  };

  const toRecipients = normalizeRecipients(payload.to);
  if (!toRecipients.length) {
    const err = new Error('At least one "to" recipient is required');
    err.statusCode = 400;
    throw err;
  }

  const attachments = Array.isArray(payload.attachments)
    ? payload.attachments
        .map((a) => {
          if (!a) return null;
          const content = a.contentBytes || a.content_base64 || a.content || a.data || null;
          if (!content) return null;
          return {
            '@odata.type': '#microsoft.graph.fileAttachment',
            name: a.name || a.fileName || 'attachment',
            contentType: a.contentType || 'application/octet-stream',
            contentBytes: content,
          };
        })
        .filter(Boolean)
    : [];

  const createPath = `/users/${encodeURIComponent(mailboxEmail)}/mailFolders/drafts/messages`;
  const isHtml =
    payload.isHtml === true || String(payload.contentType || '').toUpperCase() === 'HTML';
  const msgBody = {
    subject: payload.subject || '',
    body: {
      contentType: isHtml ? 'HTML' : 'Text',
      content: payload.body || '',
    },
    toRecipients,
    ...(attachments.length ? { attachments } : {}),
  };

  const draft = await client.requestWithToken(accessToken, 'POST', createPath, { body: msgBody });
  if (!draft || !draft.id) {
    throw new Error('Failed to create draft message');
  }
  const sendPath = `/users/${encodeURIComponent(mailboxEmail)}/messages/${encodeURIComponent(
    draft.id
  )}/send`;
  await client.requestWithToken(accessToken, 'POST', sendPath, {});
  const conversationId = draft.conversationId || null;
  if (conversationId) {
    const sent = await findMessageInConversationWithToken(accessToken, mailboxEmail, conversationId, {
      subject: payload.subject || draft.subject,
      fullBody: true,
    });
    if (sent) return sent;
  }
  try {
    const byDraftId = await getMessageWithToken(accessToken, mailboxEmail, draft.id);
    if (byDraftId) return byDraftId;
  } catch (_) {
    // Draft id is often stale immediately after send.
  }

  const sentAt = new Date().toISOString();
  logger.warn('Using sent-message fallback after draft send (Graph fetch unavailable)', {
    mailboxEmail,
    conversationId,
    draftId: draft.id,
  });
  return mapMessageDetail({
    id: draft.id,
    conversationId,
    subject: payload.subject || draft.subject || '',
    from: { emailAddress: { address: mailboxEmail } },
    toRecipients,
    body: {
      contentType: isHtml ? 'HTML' : 'Text',
      content: payload.body || '',
    },
    bodyPreview: String(payload.body || '').slice(0, 255) || null,
    sentDateTime: sentAt,
    receivedDateTime: sentAt,
  });
}

/**
 * Create a draft email in the Drafts folder using delegated token.
 * The draft will appear in the mailbox Drafts folder (listed via folder=drafts).
 * @param {string} accessToken - Delegated access token
 * @param {string} mailboxEmail - Mailbox userPrincipalName (from address)
 * @param {{ to?: string|string[], cc?: string|string[], bcc?: string|string[], subject?: string, body?: string, attachments?: Array<{ name?: string, fileName?: string, contentType?: string, contentBytes?: string, content_base64?: string, content?: string, data?: string }> }} payload
 * @returns {Promise<{ id: string }>} - Created draft basic info
 */
async function createDraftWithToken(accessToken, mailboxEmail, payload = {}) {
  const normalizeEmails = (value) => {
    if (!value) return [];
    const list = Array.isArray(value) ? value : String(value).split(',');
    return list
      .map((v) => {
        if (!v) return null;
        if (typeof v === 'string') {
          const addr = v.trim();
          if (!addr) return null;
          return {
            emailAddress: { address: addr },
          };
        }
        if (typeof v === 'object') {
          const addr = (v.address || v.email || '').trim();
          if (!addr) return null;
          return {
            emailAddress: {
              address: addr,
              name: v.name || undefined,
            },
          };
        }
        return null;
      })
      .filter(Boolean);
  };

  const toRecipients = normalizeEmails(payload.to);
  const ccRecipients = normalizeEmails(payload.cc);
  const bccRecipients = normalizeEmails(payload.bcc);

  const attachments = Array.isArray(payload.attachments)
    ? payload.attachments
        .map((a) => {
          if (!a) return null;
          const content = a.contentBytes || a.content_base64 || a.content || a.data || null;
          if (!content) return null;
          return {
            '@odata.type': '#microsoft.graph.fileAttachment',
            name: a.name || a.fileName || 'attachment',
            contentType: a.contentType || 'application/octet-stream',
            contentBytes: content,
          };
        })
        .filter(Boolean)
    : [];

  const path = `/users/${encodeURIComponent(mailboxEmail)}/mailFolders/drafts/messages`;
  const body = {
    subject: payload.subject || '',
    body: {
      contentType: 'Text',
      content: payload.body || '',
    },
    ...(toRecipients.length ? { toRecipients } : {}),
    ...(ccRecipients.length ? { ccRecipients } : {}),
    ...(bccRecipients.length ? { bccRecipients } : {}),
    ...(attachments.length ? { attachments } : {}),
  };

  const draft = await client.requestWithToken(accessToken, 'POST', path, { body });
  return { id: draft && draft.id ? draft.id : null };
}

/**
 * Create Graph change notification subscription (delegated token).
 * @param {string} accessToken
 * @param {object} body - subscription payload
 */
async function createSubscriptionWithToken(accessToken, body) {
  return client.requestWithToken(accessToken, 'POST', '/subscriptions', { body });
}

module.exports = {
  getAuthStatus,
  getPermissions,
  createSubscriptionWithToken,
  listLeadInboxEmails,
  fetchEmailsSince,
  fetchEmailsSinceWithToken,
  replyToMessage,
  listFolderMessagesWithToken,
  searchFolderMessagesWithToken,
  getMailFolderCountsWithToken,
  getMessageWithToken,
  getMessageMetadataWithToken,
  findMessageInConversationWithToken,
  getSyncMessageSelect,
  MESSAGE_SELECT_SYNC,
  setMessageReadStateWithToken,
  deleteMessageWithToken,
  restoreMessageWithToken,
  permanentDeleteMessageWithToken,
  replyToMessageWithToken,
  replyToMessageWithTokenRich,
  forwardMessageWithToken,
  sendMailWithToken,
  sendMailWithTokenRich,
  createDraftSendAndFetchWithToken,
  createDraftWithToken,
  getMessageAttachments,
  getMessageAttachmentsWithToken,
  getAttachmentContent,
  getAttachmentContentWithToken,
  config: { ...config, leadInboxEmail: LEAD_INBOX_EMAIL },
};
