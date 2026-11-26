const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { query } = require('../index');

const TABLE = 'stage_action_documents';

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id == null ? null : normalizeId(row.id),
    stageActionId: row.stage_action_id == null ? null : normalizeId(row.stage_action_id),
    documentId: row.document_id == null ? null : normalizeId(row.document_id),
    createdAt: row.created_at,
  };
}

async function createLink(stageActionId, documentId, dbClient = null) {
  const run = dbClient && typeof dbClient.query === 'function' ? dbClient.query.bind(dbClient) : query;
  const res = await run(
    `INSERT INTO ${TABLE} (stage_action_id, document_id)
     SELECT $1, $2
     WHERE NOT EXISTS (
       SELECT 1 FROM ${TABLE}
       WHERE stage_action_id = $1 AND document_id = $2
     )
     RETURNING *`,
    [stageActionId, documentId]
  );
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

async function listByStageActionId(stageActionId) {
  const res = await query(
    `SELECT * FROM ${TABLE} WHERE stage_action_id = $1 ORDER BY id ASC`,
    [stageActionId]
  );
  return res.rows.map(mapRow);
}

/** Linked order_service_documents (id, title, file_url) for dynamic reminder bodies. */
async function listLinkedDocumentsWithUrls(stageActionId) {
  const res = await query(
    `SELECT osd.id, osd.title, osd.file_url
     FROM ${TABLE} sad
     INNER JOIN order_service_documents osd ON osd.id = sad.document_id
     WHERE sad.stage_action_id = $1
     ORDER BY sad.id ASC`,
    [stageActionId]
  );
  return res.rows.map((r) => ({
    id: r.id,
    title: r.title,
    fileUrl: r.file_url,
  }));
}

async function deleteByStageActionId(stageActionId, dbClient = null) {
  const run = dbClient && typeof dbClient.query === 'function' ? dbClient.query.bind(dbClient) : query;
  await run(`DELETE FROM ${TABLE} WHERE stage_action_id = $1`, [stageActionId]);
}

/**
 * Replace all document links for a stage action with the given document ids (transaction not used; caller may wrap).
 */
async function replaceDocumentLinks(stageActionId, documentIds, dbClient = null) {
  await deleteByStageActionId(stageActionId, dbClient);
  const raw = Array.isArray(documentIds) ? normalizeIds(documentIds) : [];
  const ids = [...new Set(raw)];
  const created = [];
  for (const documentId of ids) {
    const row = await createLink(stageActionId, documentId, dbClient);
    if (row) created.push(row);
  }
  return created;
}

module.exports = {
  createLink,
  listByStageActionId,
  listLinkedDocumentsWithUrls,
  deleteByStageActionId,
  replaceDocumentLinks,
  mapRow,
};
