-- Link legacy order-scoped tasks to their order service line when unambiguous.

UPDATE tasks t
SET order_service_id = sub.order_service_id
FROM (
  SELECT t2.id AS task_id, MIN(os.id) AS order_service_id, COUNT(os.id) AS svc_count
  FROM tasks t2
  INNER JOIN order_services os ON os.order_id = t2.order_id
    AND (os.is_active IS DISTINCT FROM false)
    AND os.status <> 'cancelled'
  WHERE t2.order_id IS NOT NULL
    AND t2.order_service_id IS NULL
  GROUP BY t2.id
  HAVING COUNT(os.id) = 1
) sub
WHERE t.id = sub.task_id;

COMMENT ON COLUMN tasks.order_service_id IS
  'Order line (order_services.id). Set on automation tasks and backfilled for single-line orders. Lodge→job_completed uses automation checklist tasks on this line.';
