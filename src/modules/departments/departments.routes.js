const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const departmentsController = require('./departments.controller');

const router = express.Router();

const handleResponse = (res, status, message, data = null) => {
  res.status(status).json({ status, message, data });
};

router.use(authMiddleware);

router.get('/list', (req, res) => departmentsController.listDepartments(req, res, handleResponse));
router.get('/agents', (req, res) => departmentsController.listAllAgents(req, res, handleResponse));
router.get('/:department_id/agents', (req, res) =>
  departmentsController.getAgentsByDepartmentId(req, res, handleResponse)
);

module.exports = router;
