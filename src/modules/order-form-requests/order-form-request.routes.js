const express = require('express');
const controller = require('./order-form-request.controller');

const router = express.Router();

// Public endpoint used by Gravity Form submission webhook (token in body/Bearer, or token-less).
router.post('/submit', controller.submitOrderForm);

module.exports = router;
