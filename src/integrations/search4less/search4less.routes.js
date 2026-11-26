const express = require('express');
const router = express.Router();
const authMiddleware = require('../../middleware/auth.middleware');
router.use(authMiddleware);
router.all('*', (req, res) => res.status(501).json({ error: 'Search4Less integration – not implemented' }));
module.exports = router;
