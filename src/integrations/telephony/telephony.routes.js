const express = require('express');
const router = express.Router();
const authMiddleware = require('../../middleware/auth.middleware');
router.use(authMiddleware);
router.get('/calls', (req, res) => res.json({ message: 'Telephony integration – stub', value: [] }));
router.get('/calls/:id', (req, res) => res.status(501).json({ error: 'Not implemented' }));
router.post('/calls/initiate', (req, res) => res.status(501).json({ error: 'Not implemented' }));
module.exports = router;
