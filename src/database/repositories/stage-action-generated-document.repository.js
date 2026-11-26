const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { query } = require('../index');

const TABLE = 'stage_action_generated_documents';

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id == null ? null : normalizeId(row.id),
    stageActionId: row.stage_action_id == null ? null : normalizeId(row.stage_action_id),
    generatedDocumentId: row.generated_document_id == null ? null : normalizeId(row.generated_document_id),
    createdAt: row.created_at,
  };
}

async function createLink(stageActionId, generatedDocumentId, dbClient = null) {
  const run = dbClient && typeof dbClient.query === 'function' ? dbClient.query.bind(dbClient) : query;
  const res = await run(
    `INSERT INTO ${TABLE} (stage_action_id, generated_document_id)
     SELECT $1, $2
     WHERE NOT EXISTS (
       SELECT 1 FROM ${TABLE}
       WHERE stage_action_id = $1 AND generated_document_id = $2
     )
     RETURNING *`,
    [stageActionId, generatedDocumentId]
  );
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

/** Same shape as stage_action_documents listLinkedDocumentsWithUrls: { id, title, fileUrl } for reminder HTML. */
async function listLinkedGeneratedDocumentsWithUrls(stageActionId) {
  const res = await query(
    `SELECT gd.id,
            COALESCE(
              NULLIF(TRIM(dt.name), ''),
              NULLIF(TRIM(REPLACE(gd.document_type, '_', ' ')), ''),
              'Generated document'
            ) AS title,
            gd.pdf_url AS file_url
     FROM ${TABLE} sagd
     INNER JOIN generated_documents gd ON gd.id = sagd.generated_document_id
     LEFT JOIN document_templates dt ON dt.id = gd.template_id
     WHERE sagd.stage_action_id = $1
     ORDER BY sagd.id ASC`,
    [stageActionId]
  );
  return res.rows.map((r) => ({
    id: r.id,
    title: r.title,
    fileUrl: r.file_url,
  }));
}

module.exports = {
  createLink,
  listLinkedGeneratedDocumentsWithUrls,
  mapRow,
};
