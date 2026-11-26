const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const controller = require('./shelf-director.controller');

const router = express.Router();
router.use(authMiddleware);

router.post('/add', controller.create);
router.get('/list', controller.list);
router.get('/search', controller.search);
router.get('/for-select', controller.listForSelect);
router.get('/:id', controller.getById);
router.put('/:id', controller.update);

module.exports = router;
