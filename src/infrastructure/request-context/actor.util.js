/**
 * Resolve actor for observability from Express request (after auth middlewares may have run).
 * @param {import('express').Request} req
 */
function resolveActorFromRequest(req) {
  if (req?.user?.userId) {
    return { actorType: 'crm_user', actorId: String(req.user.userId) };
  }
  if (req?.paClient?.paClientId) {
    return { actorType: 'pa_user', actorId: String(req.paClient.paClientId) };
  }
  if (req?.apiKeyActor) {
    return {
      actorType: 'api_key',
      actorId: req.apiKeyActor.id != null ? String(req.apiKeyActor.id) : null,
    };
  }
  return { actorType: 'anonymous', actorId: null };
}

module.exports = {
  resolveActorFromRequest,
};
