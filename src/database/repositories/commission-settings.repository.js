const { normalizeId } = require('../../shared/utils/id.util.js');
const { normalizeSlabs } = require('../../modules/commission/commission-calculation.util');

const TABLE = 'commission_settings';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    eligibleDepartmentIds: Array.isArray(row.eligible_department_ids)
      ? row.eligible_department_ids.map((id) => normalizeId(id))
      : [],
    unitSlabs: normalizeSlabs(row.unit_slabs),
    slabAppliesRetroactively: row.slab_applies_retroactively !== false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function getSingleton(db) {
  const res = await db.query(`SELECT * FROM ${TABLE} ORDER BY created_at ASC LIMIT 1`);
  if (res.rows[0]) return toRow(res.rows[0]);

  const inserted = await db.query(
    `INSERT INTO ${TABLE} (eligible_department_ids) VALUES ('{}'::uuid[]) RETURNING *`
  );
  return toRow(inserted.rows[0]);
}

async function update(db, id, patch) {
  const sets = [];
  const vals = [];
  let i = 1;

  if (patch.eligibleDepartmentIds !== undefined) {
    sets.push(`eligible_department_ids = $${i++}`);
    vals.push(patch.eligibleDepartmentIds.map((d) => normalizeId(d)));
  }
  if (patch.unitSlabs !== undefined) {
    sets.push(`unit_slabs = $${i++}::jsonb`);
    vals.push(JSON.stringify(normalizeSlabs(patch.unitSlabs)));
  }
  if (patch.slabAppliesRetroactively !== undefined) {
    sets.push(`slab_applies_retroactively = $${i++}`);
    vals.push(patch.slabAppliesRetroactively === true);
  }

  if (!sets.length) return getSingleton(db);

  sets.push('updated_at = NOW()');
  vals.push(normalizeId(id));

  const res = await db.query(
    `UPDATE ${TABLE} SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`,
    vals
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  getSingleton,
  update,
  toRow,
};
