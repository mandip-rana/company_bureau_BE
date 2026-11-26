const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const controller = require('./permissions.controller');

const router = express.Router();

router.use(authMiddleware);

// GET /api/v1/permissions/me
router.get('/me', controller.me);

module.exports = router;

