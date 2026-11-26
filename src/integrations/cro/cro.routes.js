const express = require('express');
const router = express.Router();
const authMiddleware = require('../../middleware/auth.middleware');
router.use(authMiddleware);
router.post('/company/search', (req, res) => res.status(501).json({ error: 'Not implemented' }));
router.get('/company/:id', (req, res) => res.status(501).json({ error: 'Not implemented' }));
router.get('/director/:id', (req, res) => res.status(501).json({ error: 'Not implemented' }));
module.exports = router;
