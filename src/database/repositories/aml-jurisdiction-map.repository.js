const TABLE = 'aml_jurisdiction_map';

async function resolveAmlCode(client, crmCode) {
  if (!crmCode || typeof crmCode !== 'string') return null;
  const key = crmCode.trim().toUpperCase();
  const res = await client.query(`SELECT aml_code FROM ${TABLE} WHERE UPPER(crm_code) = $1 LIMIT 1`, [key]);
  return res.rows[0]?.aml_code ?? null;
}

module.exports = {
  resolveAmlCode,
};
