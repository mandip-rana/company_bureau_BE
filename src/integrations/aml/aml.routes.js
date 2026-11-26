const express = require('express');
const rateLimit = require('express-rate-limit');
const amlService = require('./aml.service');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const amlWebhookService = require('../../modules/aml/aml-webhook.service');

/** AML integration: allow users with either Clients or Orders section permissions (OR). */
const AML_RBAC_SECTIONS = [RBAC_SECTIONS.CLIENTS, RBAC_SECTIONS.ORDERS];

const router = express.Router();

const amlToken = (req) => req.headers['x-aml-access-token'];

const amlWebhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: parseInt(process.env.AML_WEBHOOK_RATE_LIMIT_MAX || '180', 10),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many webhook requests' },
});

function amlWebhookGuard(req, res, next) {
  const secret = process.env.AML_WEBHOOK_SECRET;
  if (!secret || !String(secret).trim()) return next();
  const sent =
    req.headers['x-aml-webhook-secret'] ||
    req.headers['x-webhook-secret'] ||
    req.headers['x-amlhq-webhook-secret'];
  if (sent !== secret) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return next();
}

// Public
router.post('/authenticate', async (req, res, next) => {
  try {
    const data = await amlService.authenticate();
    res.json(data);
  } catch (err) { next(err); }
});
router.post(
  '/webhooks',
  amlWebhookLimiter,
  amlWebhookGuard,
  async (req, res, next) => {
    try {
      const data = await amlWebhookService.processIncomingWebhook(req.body || {});
      res.json(data);
    } catch (err) { next(err); }
  }
);

// Protected (JWT) — clients and/or orders section
router.use(authMiddleware);

router.get(
  '/referencedata',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  async (req, res, next) => {
  try {
    const data = await amlService.getReferenceData(amlToken(req));
    res.json(data);
          } catch (err) { next(err); }
}
);
router.get(
  '/referencedata/jurisdictions',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  async (req, res, next) => {
  try {
    const data = await amlService.getJurisdictions(amlToken(req));
    res.json(data);
  } catch (err) { next(err); }
}
);

router.get(
  '/search/company',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  async (req, res, next) => {
  try {
    const { jurisdiction, name, number, register } = req.query;
    if (!jurisdiction) return res.status(400).json({ error: 'Jurisdiction is required' });
    if (!name && !number) return res.status(400).json({ error: 'Either name or number is required' });
    const data = number
      ? await amlService.searchCompany(jurisdiction, null, number, register)
      : await amlService.searchCompany(jurisdiction, name, null, register);
    res.json(data);
  } catch (err) { next(err); }
}
);

router.post(
  '/clients',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.CREATE),
  async (req, res, next) => {
  try {
    const data = await amlService.createClient(req.body, amlToken(req));
    res.status(201).json(data);
  } catch (err) { next(err); }
}
);
router.get(
  '/clients/:id',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  async (req, res, next) => {
  try {
    const data = await amlService.getClient(req.params.id, amlToken(req));
    res.json(data);
  } catch (err) { next(err); }
}
);
router.put(
  '/clients/:id',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.EDIT),
  async (req, res, next) => {
  try {
    const data = await amlService.updateClient(req.params.id, req.body, amlToken(req));
    res.json(data);
  } catch (err) { next(err); }
}
);

router.post(
  '/clients/:id/parties',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.CREATE),
  async (req, res, next) => {
  try {
    const data = await amlService.createClientParty(req.params.id, req.body, amlToken(req));
    res.status(201).json(data);
  } catch (err) { next(err); }
}
);
router.get(
  '/clients/:id/parties/:partyId',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  async (req, res, next) => {
  try {
    const data = await amlService.getClientParty(req.params.id, req.params.partyId, amlToken(req));
    res.json(data);
  } catch (err) { next(err); }
}
);
router.put(
  '/clients/:id/parties/:partyId',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.EDIT),
  async (req, res, next) => {
  try {
    const data = await amlService.updateClientParty(req.params.id, req.params.partyId, req.body, amlToken(req));
    res.json(data);
  } catch (err) { next(err); }
}
);

router.post(
  '/idvsessions',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.CREATE),
  async (req, res, next) => {
  try {
    const session = await amlService.createIdvSession(req.body, amlToken(req));
    if (session.accessToken) session.sessionUrl = amlService.getSessionUrl(session.id, session.accessToken);
    res.status(201).json(session);
  } catch (err) { next(err); }
}
);
router.get(
  '/idvsessions/:id',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  async (req, res, next) => {
  try {
    const session = await amlService.getIdvSession(req.params.id, amlToken(req));
    if (session.idvSession?.accessToken) session.idvSession.sessionUrl = amlService.getSessionUrl(session.idvSession.id, session.idvSession.accessToken);
    res.json(session);
  } catch (err) { next(err); }
}
);
router.post(
  '/idvsessions/:id/complete',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.EDIT),
  async (req, res, next) => {
  try {
    const { result, resultComment } = req.query;
    const data = await amlService.completeIdvSession(req.params.id, result, resultComment, amlToken(req));
    res.json(data);
  } catch (err) { next(err); }
}
);
router.get(
  '/idvsessions/:id/certificate',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  async (req, res, next) => {
  try {
    const options = {};
    if (req.query.generateVanillaCertificate !== undefined) options.generateVanillaCertificate = req.query.generateVanillaCertificate === 'true';
    if (req.query.clientPartyId) options.clientPartyId = parseInt(req.query.clientPartyId, 10);
    const certificate = await amlService.getCertificate(req.params.id, options, amlToken(req));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=IDV_Session_Certificate_${req.params.id}.pdf`);
    res.send(certificate);
  } catch (err) { next(err); }
}
);
router.post(
  '/idvsessions/:id/cancel',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.EDIT),
  async (req, res, next) => {
  try {
    const data = await amlService.cancelIdvSession(req.params.id, amlToken(req));
    res.json(data);
  } catch (err) { next(err); }
}
);

router.get(
  '/assessments/templates/system',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  async (req, res, next) => {
  try {
    const data = await amlService.getSystemTemplates(amlToken(req));
    res.json(data);
  } catch (err) { next(err); }
}
);
router.get(
  '/assessments/templates/published',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  async (req, res, next) => {
  try {
    const data = await amlService.getPublishedAssessmentTemplates(amlToken(req));
    res.json(data);
  } catch (err) {
    next(err);
  }
}
);
router.post(
  '/assessments',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.CREATE),
  async (req, res, next) => {
  try {
    const data = await amlService.createAssignment(req.body, amlToken(req));
    res.status(201).json(data);
  } catch (err) { next(err); }
}
);
router.get(
  '/assessments/:id/:accessToken/questions',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  async (req, res, next) => {
  try {
    const data = await amlService.getAssessmentQuestions(req.params.id, req.params.accessToken, amlToken(req));
    res.json(data);
  } catch (err) { next(err); }
}
);
router.get(
  '/assessments/:id/:accessToken',
  requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  async (req, res, next) => {
  try {
    const data = await amlService.getAssignment(req.params.id, req.params.accessToken, amlToken(req));
    res.json(data);
  } catch (err) { next(err); }
}
);

module.exports = router;
