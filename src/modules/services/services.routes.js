const express = require('express');
const router = express.Router();
const authMiddleware = require('../../middleware/auth.middleware');
const servicesController = require('./services.controller');

router.use(authMiddleware);
router.get('/subservices', servicesController.getSubservices);
router.get(
  '/:service_key/client-document-requirements',
  servicesController.getClientDocumentRequirementsByServiceKey
);
router.get('/:service_key/stages', servicesController.getStagesByServiceKey);

module.exports = router;
