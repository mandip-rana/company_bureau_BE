const { query } = require('../index');

const TABLE = 'mailchimp_campaigns';

const VALID_STATUSES = ['draft', 'sending', 'sent', 'failed'];

const SORT_COLUMNS = {
  created_at: 'created_at',
  updated_at: 'updated_at',
  sent_at: 'sent_at',
  subject_line: 'subject_line',
  from_name: 'from_name',
  status: 'status',
};

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    subjectLine: row.subject_line,
    previewText: row.preview_text ?? null,
    fromName: row.from_name,
    htmlBody: row.html_body,
    targetType: row.target_type,
    status: row.status,
    mailchimpCampaignId: row.mailchimp_campaign_id ?? null,
    sentAt: row.sent_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapListRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    subjectLine: row.subject_line,
    previewText: row.preview_text ?? null,
    fromName: row.from_name,
    targetType: row.target_type,
    status: row.status,
    mailchimpCampaignId: row.mailchimp_campaign_id ?? null,
    sentAt: row.sent_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const RETURNING_COLUMNS = `
  id, subject_line, preview_text, from_name, html_body, target_type,
  status, mailchimp_campaign_id, sent_at, created_at, updated_at
`;

async function create(data) {
  const res = await query(
    `INSERT INTO ${TABLE}
      (subject_line, preview_text, from_name, html_body, target_type, status, mailchimp_campaign_id, sent_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING ${RETURNING_COLUMNS}`,
    [
      data.subjectLine,
      data.previewText ?? null,
      data.fromName,
      data.htmlBody,
      data.targetType || 'subscribed',
      data.status || 'draft',
      data.mailchimpCampaignId ?? null,
      data.sentAt ?? null,
    ]
  );
  return mapRow(res.rows[0]);
}

async function list({
  page = 1,
  limit = 20,
  search = null,
  status = null,
  targetType = null,
  createdFrom = null,
  createdTo = null,
  sentFrom = null,
  sentTo = null,
  sortBy = 'created_at',
  sortOrder = 'DESC',
} = {}) {
  const iPage = Math.max(1, Number(page) || 1);
  const iLimit = Math.min(Math.max(1, Number(limit) || 20), 100);
  const offset = (iPage - 1) * iLimit;

  const validSort = SORT_COLUMNS[sortBy] || SORT_COLUMNS.created_at;
  const order = String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const where = [];
  const params = [];
  let idx = 1;

  if (search && String(search).trim()) {
    where.push(
      `(subject_line ILIKE $${idx} OR preview_text ILIKE $${idx} OR from_name ILIKE $${idx})`
    );
    params.push(`%${String(search).trim()}%`);
    idx++;
  }

  if (status && String(status).trim()) {
    where.push(`status = $${idx}`);
    params.push(String(status).trim());
    idx++;
  }

  if (targetType && String(targetType).trim()) {
    where.push(`target_type = $${idx}`);
    params.push(String(targetType).trim());
    idx++;
  }

  if (createdFrom instanceof Date && !Number.isNaN(createdFrom.getTime())) {
    where.push(`created_at >= $${idx}`);
    params.push(createdFrom);
    idx++;
  }

  if (createdTo instanceof Date && !Number.isNaN(createdTo.getTime())) {
    where.push(`created_at <= $${idx}`);
    params.push(createdTo);
    idx++;
  }

  if (sentFrom instanceof Date && !Number.isNaN(sentFrom.getTime())) {
    where.push(`sent_at >= $${idx}`);
    params.push(sentFrom);
    idx++;
  }

  if (sentTo instanceof Date && !Number.isNaN(sentTo.getTime())) {
    where.push(`sent_at <= $${idx}`);
    params.push(sentTo);
    idx++;
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const countRes = await query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} ${whereSql}`,
    params
  );

  const res = await query(
    `SELECT ${RETURNING_COLUMNS}
     FROM ${TABLE}
     ${whereSql}
     ORDER BY ${validSort} ${order}, id DESC
     LIMIT $${idx} OFFSET $${idx + 1}`,
    [...params, iLimit, offset]
  );

  return {
    rows: res.rows.map(mapListRow).filter(Boolean),
    total: countRes.rows[0]?.total ?? 0,
    page: iPage,
    limit: iLimit,
    totalPages: Math.max(Math.ceil((countRes.rows[0]?.total ?? 0) / iLimit), 1),
  };
}

async function findById(id) {
  const res = await query(
    `SELECT ${RETURNING_COLUMNS}
     FROM ${TABLE}
     WHERE id = $1`,
    [id]
  );
  return mapRow(res.rows[0]);
}

async function updateById(id, data) {
  const fields = [];
  const params = [id];
  let idx = 2;

  if (data.subjectLine !== undefined) {
    fields.push(`subject_line = $${idx++}`);
    params.push(data.subjectLine);
  }
  if (data.previewText !== undefined) {
    fields.push(`preview_text = $${idx++}`);
    params.push(data.previewText);
  }
  if (data.fromName !== undefined) {
    fields.push(`from_name = $${idx++}`);
    params.push(data.fromName);
  }
  if (data.htmlBody !== undefined) {
    fields.push(`html_body = $${idx++}`);
    params.push(data.htmlBody);
  }
  if (data.targetType !== undefined) {
    fields.push(`target_type = $${idx++}`);
    params.push(data.targetType);
  }
  if (data.status !== undefined) {
    fields.push(`status = $${idx++}`);
    params.push(data.status);
  }
  if (data.mailchimpCampaignId !== undefined) {
    fields.push(`mailchimp_campaign_id = $${idx++}`);
    params.push(data.mailchimpCampaignId);
  }
  if (data.sentAt !== undefined) {
    fields.push(`sent_at = $${idx++}`);
    params.push(data.sentAt);
  }

  if (!fields.length) {
    return findById(id);
  }

  fields.push('updated_at = NOW()');

  const res = await query(
    `UPDATE ${TABLE}
     SET ${fields.join(', ')}
     WHERE id = $1
     RETURNING ${RETURNING_COLUMNS}`,
    params
  );
  return mapRow(res.rows[0]);
}

async function deleteById(id) {
  const res = await query(
    `DELETE FROM ${TABLE}
     WHERE id = $1
     RETURNING id`,
    [id]
  );
  return res.rows[0] ?? null;
}

async function markSent(id, { mailchimpCampaignId }) {
  return updateById(id, {
    status: 'sent',
    mailchimpCampaignId,
    sentAt: new Date(),
  });
}

async function markFailed(id, { mailchimpCampaignId = undefined } = {}) {
  const patch = { status: 'failed' };
  if (mailchimpCampaignId !== undefined) {
    patch.mailchimpCampaignId = mailchimpCampaignId;
  }
  return updateById(id, patch);
}

module.exports = {
  VALID_STATUSES,
  SORT_COLUMNS,
  create,
  list,
  findById,
  updateById,
  deleteById,
  markSent,
  markFailed,
};
