const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
/**
 * Resolve CRM entities (LEAD / CLIENT / ORDER) by email for Outlook-mail assignment UX.
 * email_id: plain email address, or numeric incoming_emails.id (uses that row's from_email).
 *
 * Matching is **exact** on the mailbox string (LOWER + TRIM + fix URL +→space). Gmail +tags like
 * jaksnblack+349@ and jaksnblack+479@ are **different** identities here — we do **not** collapse +aliases
 * (that was causing cross-matches between +349 / +479 / base address).
 * ORDER: enquiry email, order client, or client from the order's lead — same exact rule on each.
 * Each entity in the response includes email_id, company_name, person_name (display context).
 */

const { pool } = require('../../config/database');
const incomingEmailRepo = require('../../database/repositories/incoming-email.repository');

const ENTITY_TYPES = ['LEAD', 'CLIENT', 'ORDER'];
const MAX_RESULTS = 100;

/**
 * Query strings often decode '+' as space; restore pluses in the local part before @.
 * @param {string} s
 */
function fixPlusDecodedAsSpace(s) {
  const t = String(s || '').trim();
  const at = t.indexOf('@');
  if (at <= 0) return t;
  const local = t.slice(0, at).replace(/\s+/g, '+');
  return `${local}${t.slice(at)}`;
}

/**
 * Single key used for DB equality: trim, fix +/space, lowercase (full local-part including +tags).
 * @param {string} email
 */
function normalizeMatchEmailKey(email) {
  return fixPlusDecodedAsSpace(String(email || '').trim()).toLowerCase();
}

/**
 * @param {*} dbClient
 * @param {string|number} emailIdParam
 * @returns {Promise<{ matchKey: string }|null>}
 */
async function buildEmailLookupKeys(dbClient, emailIdParam) {
  const raw = emailIdParam != null ? String(emailIdParam).trim() : '';
  if (!raw) return null;
  let str;
  if (/^\d+$/.test(raw)) {
    const row = await incomingEmailRepo.findById(dbClient, parseInt(raw, 10));
    if (!row || !row.fromEmail || !String(row.fromEmail).trim()) return null;
    str = String(row.fromEmail).trim();
  } else {
    str = raw;
  }
  const matchKey = normalizeMatchEmailKey(str);
  if (!matchKey) return null;
  return { matchKey };
}

/** SQL: exact match on stored email (trim + lower only — no +alias collapse). */
const SQL_EMAIL_EXACT_MATCH = (col) => `LOWER(TRIM(${col})) = $1`;

/**
 * @param {string} entityType - LEAD | CLIENT | ORDER
 * @param {string|number} emailIdParam - Query email_id
 * @returns {Promise<{ entities: Array<object> }>} Each entity includes entityType, entityId, entityCode,
 *   email_id (primary mailbox for that row), company_name, person_name (nullable).
 */
async function listByEntityTypeAndEmail(entityType, emailIdParam) {
  const type = String(entityType || '')
    .trim()
    .toUpperCase();
  if (!ENTITY_TYPES.includes(type)) {
    throw Object.assign(new Error('entity_type must be LEAD, CLIENT, or ORDER'), { statusCode: 400 });
  }

  const db = await pool.connect();
  try {
    const keys = await buildEmailLookupKeys(db, emailIdParam);
    if (!keys) {
      throw Object.assign(
        new Error(
          'email_id is required: pass an email address (use %2B for + in URLs if + becomes a space), or a numeric incoming_emails id whose from_email is set'
        ),
        { statusCode: 400 }
      );
    }
    const { matchKey } = keys;

    let rows;
    if (type === 'LEAD') {
      const res = await db.query(
        `SELECT l.id, l.lead_code,
            TRIM(e.email) AS email_id,
            NULLIF(TRIM(e.company_name), '') AS company_name,
            NULLIF(TRIM(CONCAT_WS(' ', NULLIF(TRIM(e.first_name), ''), NULLIF(TRIM(e.last_name), ''))), '') AS person_name
         FROM leads l
         INNER JOIN enquiries e ON e.id = l.enquiry_id
         WHERE e.email IS NOT NULL AND TRIM(e.email) <> ''
           AND ${SQL_EMAIL_EXACT_MATCH('e.email')}
         ORDER BY l.created_at DESC NULLS LAST, l.id DESC
         LIMIT $2`,
        [matchKey, MAX_RESULTS]
      );
      rows = res.rows;
    } else if (type === 'CLIENT') {
      const res = await db.query(
        `SELECT id, client_code,
            TRIM(email) AS email_id,
            NULLIF(TRIM(company_name), '') AS company_name,
            NULLIF(TRIM(COALESCE(NULLIF(TRIM(contact_name), ''), NULLIF(TRIM(primary_contact_name), ''))), '') AS person_name
         FROM clients
         WHERE email IS NOT NULL AND TRIM(email) <> ''
           AND ${SQL_EMAIL_EXACT_MATCH('clients.email')}
         ORDER BY created_at DESC NULLS LAST, id DESC
         LIMIT $2`,
        [matchKey, MAX_RESULTS]
      );
      rows = res.rows;
    } else {
      const emailMatch = (alias) =>
        `${alias}.email IS NOT NULL AND TRIM(${alias}.email) <> '' AND ${SQL_EMAIL_EXACT_MATCH(`${alias}.email`)}`;
      const res = await db.query(
        `SELECT DISTINCT ON (o.id)
            o.id,
            o.order_code,
            COALESCE(
              NULLIF(TRIM(c_order.email), ''),
              NULLIF(TRIM(e.email), ''),
              NULLIF(TRIM(c_lead.email), '')
            ) AS email_id,
            COALESCE(
              NULLIF(TRIM(c_order.company_name), ''),
              NULLIF(TRIM(c_lead.company_name), '')
            ) AS company_name,
            COALESCE(
              NULLIF(TRIM(CONCAT_WS(' ', NULLIF(TRIM(e.first_name), ''), NULLIF(TRIM(e.last_name), ''))), ''),
              NULLIF(TRIM(COALESCE(NULLIF(TRIM(c_order.contact_name), ''), NULLIF(TRIM(c_order.primary_contact_name), ''))), ''),
              NULLIF(TRIM(COALESCE(NULLIF(TRIM(c_lead.contact_name), ''), NULLIF(TRIM(c_lead.primary_contact_name), ''))), '')
            ) AS person_name
         FROM orders o
         LEFT JOIN clients c_order ON c_order.id = o.client_id
         LEFT JOIN leads l ON l.id = o.lead_id
         LEFT JOIN enquiries e ON e.id = l.enquiry_id
         LEFT JOIN clients c_lead ON c_lead.id = l.client_id
         WHERE o.id IN (
           SELECT o2.id
           FROM orders o2
           LEFT JOIN clients c_order2 ON c_order2.id = o2.client_id
           LEFT JOIN leads l2 ON l2.id = o2.lead_id
           LEFT JOIN enquiries e2 ON e2.id = l2.enquiry_id
           LEFT JOIN clients c_lead2 ON c_lead2.id = l2.client_id
           WHERE (${emailMatch('c_order2')})
              OR (${emailMatch('e2')})
              OR (${emailMatch('c_lead2')})
         )
         ORDER BY o.id DESC, o.created_at DESC NULLS LAST
         LIMIT $2`,
        [matchKey, MAX_RESULTS]
      );
      rows = res.rows;
    }

    const entities = rows.map((r) => {
      const code = type === 'LEAD' ? r.lead_code : type === 'CLIENT' ? r.client_code : r.order_code;
      return {
        entityType: type,
        entityId: normalizeId(r.id),
        entityCode: code != null ? String(code) : null,
        email_id: r.email_id != null ? String(r.email_id).trim() : null,
        company_name: r.company_name != null ? String(r.company_name) : null,
        person_name: r.person_name != null ? String(r.person_name) : null,
      };
    });

    return { entities };
  } finally {
    db.release();
  }
}

module.exports = {
  listByEntityTypeAndEmail,
  buildEmailLookupKeys,
  normalizeMatchEmailKey,
  ENTITY_TYPES,
};
