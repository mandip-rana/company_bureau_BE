const { parsePositiveInt, isValidId, normalizeId } = require('../../shared/utils/id.util.js');

function parseListQuery(q = {}) {
  const page = parsePositiveInt(q.page, 1);
  const limit = Math.min(parsePositiveInt(q.limit, 25), 100);

  const out = { page, limit };

  if (q.request_id || q.requestId) {
    out.requestId = normalizeId(q.request_id || q.requestId);
  }
  if (q.method) out.method = String(q.method).trim().toUpperCase();
  if (q.route) out.route = String(q.route).trim();
  if (q.actor_type || q.actorType) out.actorType = String(q.actor_type || q.actorType).trim();
  if (q.actor_id || q.actorId) {
    const aid = normalizeId(q.actor_id || q.actorId);
    if (aid && isValidId(aid)) out.actorId = aid;
  }
  if (q.portal) out.portal = String(q.portal).trim();
  if (q.action) out.action = String(q.action).trim();
  if (q.success === 'true' || q.success === true) out.success = true;
  if (q.success === 'false' || q.success === false) out.success = false;
  if (q.user_id || q.userId) {
    const uid = normalizeId(q.user_id || q.userId);
    if (uid && isValidId(uid)) out.userId = uid;
  }
  if (q.integration) out.integration = String(q.integration).trim();
  if (q.queue_name || q.queueName) out.queueName = String(q.queue_name || q.queueName).trim();
  if (q.job_id || q.jobId) out.jobId = String(q.job_id || q.jobId).trim();
  if (q.operation) out.operation = String(q.operation).trim();
  if (q.from || q.start_date || q.startDate) {
    out.from = new Date(q.from || q.start_date || q.startDate);
  }
  if (q.to || q.end_date || q.endDate) {
    out.to = new Date(q.to || q.end_date || q.endDate);
  }

  const status = q.status_code ?? q.statusCode ?? q.status;
  if (status === 'error' || status === 'errors') {
    out.statusMin = 400;
  } else if (status === '5xx') {
    out.statusMin = 500;
  } else if (status === '4xx') {
    out.statusMin = 400;
    out.statusMax = 499;
  } else if (status != null && String(status).trim() !== '') {
    const n = Number(status);
    if (Number.isFinite(n)) {
      out.statusMin = n;
      out.statusMax = n;
    }
  }

  return out;
}

module.exports = {
  parseListQuery,
};
