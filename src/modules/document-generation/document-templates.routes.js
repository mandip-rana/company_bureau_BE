const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const documentGenerationController = require('./document-generation.controller');

const router = express.Router();
router.use(authMiddleware);

router.post('/create', documentGenerationController.createTemplate);
router.get('/list', documentGenerationController.listTemplates);

module.exports = router;
