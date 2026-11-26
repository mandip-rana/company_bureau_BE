const TABLE = 'order_service_assignments';

async function create(client, data) {
  await client.query(
    `INSERT INTO ${TABLE} (order_service_id, assigned_to_user_id, assigned_by)
     VALUES ($1, $2, $3)`,
    [data.orderServiceId, data.assignedToUserId ?? null, data.assignedBy ?? null]
  );
}

module.exports = {
  create,
};
