const express = require('express');
const dropdownController = require('./dropdown.controller');

const router = express.Router();

router.get('/list', (req, res) => dropdownController.getGroupedDropdowns(req, res));
router.get('/sub-services', (req, res) => dropdownController.getAllSubServices(req, res));
router.get('/:key', (req, res) => dropdownController.getDropdownByKey(req, res));

module.exports = router;
