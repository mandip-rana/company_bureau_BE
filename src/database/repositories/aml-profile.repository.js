const TABLE = 'aml_profiles';
const { normalizeId, normalizeIds, idKey, isValidId } = require('../../shared/utils/id.util.js');

/** Plain JSON for last_onboarding_idv_payload (JSONB); avoids driver / serialization edge cases. */
function sanitizeLastOnboardingIdvPayload(payload) {
  if (!Array.isArray(payload)) return [];
  return payload.map((item) => {
    const o = item && typeof item === 'object' ? item : {};
    return {
      label: o.label != null ? String(o.label) : '',
      url: o.url != null && o.url !== '' ? String(o.url) : null,
      externalSessionId:
        o.externalSessionId != null && o.externalSessionId !== ''
          ? Number(o.externalSessionId)
          : null,
    };
  });
}

const ALLOWED_STATUS = new Set([
  'pending_sync',
  'synced',
  'idv_pending',
  'idv_complete',
  'risk_pending',
  'completed',
  'failed',
]);

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    clientId: row.client_id ?? null,
    amlHqId: row.aml_hq_id ?? null,
    externalClientId: row.external_client_id != null ? Number(row.external_client_id) : null,
    externalClientAccessToken: row.external_client_access_token ?? null,
    identityVerificationRequired: row.identity_verification_required ?? null,
    riskAssessmentCompleted: row.risk_assessment_completed ?? null,
    status: row.status ?? 'pending_sync',
    jurisdiction: row.jurisdiction ?? null,
    engagementType: row.engagement_type ?? null,
    dueDiligenceLevel: row.due_diligence_level ?? null,
    lastError: row.last_error ?? null,
    lastSyncedAt: row.last_synced_at ?? null,
    requiresVif: row.requires_vif === true,
    requiresCorporateShareholderLetter: row.requires_corporate_shareholder_letter === true,
    onboardingEmailSentAt: row.onboarding_email_sent_at ?? null,
    onboardingEmailMailBodyId: row.onboarding_email_mail_body_id != null ? Number(row.onboarding_email_mail_body_id) : null,
    lastOnboardingIdvPayload: row.last_onboarding_idv_payload ?? null,
    lastOnboardingAssessmentUrl: row.last_onboarding_assessment_url ?? null,
    lastOnboardingVifUrl: row.last_onboarding_vif_url ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? null,
  };
}

async function findByClientId(client, clientId) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE client_id = $1 ORDER BY id ASC LIMIT 1`, [
    clientId,
  ]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * First aml_profiles row per client_id (for order list/search AML status batching).
 * @returns {Map<string, object>}
 */
async function findByClientIds(client, clientIds) {
  const ids = [
    ...new Set((clientIds || []).map((x) => normalizeId(x)).filter((id) => isValidId(id))),
  ];
  const out = new Map();
  if (!ids.length) return out;

  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE client_id = ANY($1::uuid[]) ORDER BY client_id, id ASC`,
    [ids]
  );
  for (const row of res.rows) {
    const cid = idKey(row.client_id);
    if (!cid || out.has(cid)) continue;
    out.set(cid, toRow(row));
  }
  return out;
}

async function findById(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (client_id, status, jurisdiction, engagement_type, due_diligence_level)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [
      data.clientId,
      ALLOWED_STATUS.has(data.status) ? data.status : 'pending_sync',
      data.jurisdiction ?? null,
      data.engagementType ?? null,
      data.dueDiligenceLevel ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

async function updateExternalClient(client, id, { externalClientId, externalClientAccessToken, jurisdiction }) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET external_client_id = COALESCE($2, external_client_id),
         external_client_access_token = COALESCE($3, external_client_access_token),
         jurisdiction = COALESCE($4, jurisdiction),
         last_synced_at = NOW(),
         last_error = NULL,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, externalClientId ?? null, externalClientAccessToken ?? null, jurisdiction ?? null]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function updateStatus(client, id, status, lastError = null) {
  if (!ALLOWED_STATUS.has(status)) return findById(client, id);
  const res = await client.query(
    `UPDATE ${TABLE}
     SET status = $2,
         last_error = $3,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, status, lastError]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function touchLastSyncedAt(client, id) {
  const res = await client.query(
    `UPDATE ${TABLE} SET last_synced_at = NOW(), updated_at = NOW() WHERE id = $1 RETURNING *`,
    [id]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Atomically set onboarding_email_sent_at = NOW() only when still NULL.
 * Used to claim the single CRM onboarding send before email dispatch so retries cannot double-send.
 */
async function claimOnboardingEmailSentIfUnset(client, id) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET onboarding_email_sent_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND onboarding_email_sent_at IS NULL
     RETURNING *`,
    [id]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function updateOnboardingCompliance(client, id, patch = {}) {
  const fields = [];
  const params = [];
  let i = 1;
  const push = (col, val) => {
    fields.push(`${col} = $${i}`);
    params.push(val);
    i += 1;
  };
  if (patch.requiresVif !== undefined) push('requires_vif', patch.requiresVif === true);
  if (patch.requiresCorporateShareholderLetter !== undefined) {
    push('requires_corporate_shareholder_letter', patch.requiresCorporateShareholderLetter === true);
  }
  if (patch.onboardingEmailSentAt !== undefined) push('onboarding_email_sent_at', patch.onboardingEmailSentAt);
  if (patch.onboardingEmailMailBodyId !== undefined)
    push('onboarding_email_mail_body_id', patch.onboardingEmailMailBodyId ?? null);
  if (patch.lastOnboardingIdvPayload !== undefined) {
    const v = patch.lastOnboardingIdvPayload;
    if (v == null) {
      fields.push(`last_onboarding_idv_payload = $${i}`);
      params.push(null);
    } else {
      fields.push(`last_onboarding_idv_payload = $${i}::jsonb`);
      params.push(JSON.stringify(sanitizeLastOnboardingIdvPayload(v)));
    }
    i += 1;
  }
  if (patch.lastOnboardingAssessmentUrl !== undefined)
    push('last_onboarding_assessment_url', patch.lastOnboardingAssessmentUrl ?? null);
  if (patch.lastOnboardingVifUrl !== undefined) push('last_onboarding_vif_url', patch.lastOnboardingVifUrl ?? null);
  if (fields.length === 0) return findById(client, id);
  params.push(id);
  const res = await client.query(
    `UPDATE ${TABLE} SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${i} RETURNING *`,
    params
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  toRow,
  findByClientId,
  findByClientIds,
  findById,
  create,
  updateExternalClient,
  updateStatus,
  touchLastSyncedAt,
  claimOnboardingEmailSentIfUnset,
  updateOnboardingCompliance,
};
