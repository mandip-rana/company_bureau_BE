const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const controller = require('./readymade-company.controller');

const router = express.Router();
router.use(authMiddleware);

router.post('/create', controller.create);
router.get('/list', controller.list);
router.get('/search', controller.search);
router.get('/:id/director-history', controller.getDirectorHistory);
router.delete('/:id', controller.softDelete);
router.get('/:id', controller.getById);
router.put('/:id', controller.update);

module.exports = router;
