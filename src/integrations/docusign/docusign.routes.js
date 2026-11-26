const express = require('express');
const router = express.Router();
const authMiddleware = require('../../middleware/auth.middleware');
router.use(authMiddleware);
router.post('/envelopes', (req, res) => res.status(501).json({ error: 'Not implemented' }));
router.get('/envelopes/:id', (req, res) => res.status(501).json({ error: 'Not implemented' }));
router.post('/webhook', (req, res) => res.status(202).end());
module.exports = router;
