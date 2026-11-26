const express = require('express');
const router = express.Router();
const authMiddleware = require('../../middleware/auth.middleware');
router.use(authMiddleware);
router.get('/invoices', (req, res) => res.json({ message: 'Xero integration – stub', value: [] }));
router.get('/invoices/:id', (req, res) => res.status(501).json({ error: 'Not implemented' }));
router.post('/invoices/sync', (req, res) => res.status(501).json({ error: 'Not implemented' }));
module.exports = router;
