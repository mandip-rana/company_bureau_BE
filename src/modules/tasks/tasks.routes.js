const express = require('express');
const multer = require('multer');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const taskController = require('./task.controller');
const taskAutomationController = require('./task-automation.controller');
const taskCommentController = require('./task-comment.controller');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

const handleResponse = (res, status, message, data = null) => {
  res.status(status).json({
    status,
    message,
    data,
  });
};

router.use(authMiddleware);

router.post(
  '/create',
  requirePermission(
    [RBAC_SECTIONS.TASKS, RBAC_SECTIONS.LEADS, RBAC_SECTIONS.CLIENTS, RBAC_SECTIONS.ORDERS],
    RBAC_ACTIONS.CREATE
  ),
  (req, res) => taskController.createTask(req, res, handleResponse)
);
router.post(
  '/create-global',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.CREATE),
  upload.fields([
    { name: 'attachments', maxCount: 20 },
    { name: 'attachments[]', maxCount: 20 },
  ]),
  (req, res) => taskController.createGlobalTask(req, res, handleResponse)
);
router.get('/list', requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.VIEW), (req, res) =>
  taskController.listTasks(req, res, handleResponse)
);
router.get('/search', requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.VIEW), (req, res) =>
  taskController.searchTasks(req, res, handleResponse)
);
router.get('/search-leads', requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.VIEW), (req, res) =>
  taskController.searchLeadsForTask(req, res, handleResponse)
);
router.get('/search-clients', requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.VIEW), (req, res) =>
  taskController.searchClientsForTask(req, res, handleResponse)
);
router.get(
  '/search-orders/:client_id',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.VIEW),
  (req, res) =>
  taskController.listOrdersByClientForTask(req, res, handleResponse)
);
router.get('/kpi', requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.VIEW), (req, res) =>
  taskController.getTaskKpis(req, res, handleResponse)
);

router.get(
  '/automation/rules',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.VIEW),
  (req, res) => taskAutomationController.listRules(req, res)
);
router.get(
  '/automation/rules/:id',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.VIEW),
  (req, res) => taskAutomationController.getRuleById(req, res)
);
router.post(
  '/automation/rules',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.CREATE),
  (req, res) => taskAutomationController.createRule(req, res)
);
router.patch(
  '/automation/rules/:id',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.EDIT),
  (req, res) => taskAutomationController.updateRule(req, res)
);
router.delete(
  '/automation/rules/:id',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.DELETE),
  (req, res) => taskAutomationController.deleteRule(req, res)
);
router.get(
  '/automation/template-suggestion',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.VIEW),
  (req, res) => taskAutomationController.getTemplateSuggestion(req, res)
);
/** Task comments + @mentions (list before :id routes to avoid shadowing). */
router.get(
  '/comments/mentions',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.VIEW),
  (req, res) =>
  taskCommentController.searchMentions(req, res, handleResponse)
);
router.get('/:taskId/comments', requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.VIEW), (req, res) =>
  taskCommentController.listComments(req, res, handleResponse)
);
router.post('/:taskId/comments', requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.CREATE), (req, res) =>
  taskCommentController.addComment(req, res, handleResponse)
);
router.patch('/:taskId/comments/:commentId', requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.EDIT), (req, res) =>
  taskCommentController.updateComment(req, res, handleResponse)
);
router.delete(
  '/:taskId/comments/:commentId',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.DELETE),
  (req, res) =>
  taskCommentController.deleteComment(req, res, handleResponse)
);

router.post('/:id/checklist', requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.EDIT), (req, res) =>
  taskController.addChecklistItem(req, res, handleResponse)
);
router.patch(
  '/:id/checklist/:itemId',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.EDIT),
  (req, res) => taskController.updateChecklistItem(req, res, handleResponse)
);
router.delete(
  '/:id/checklist/:itemId',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.DELETE),
  (req, res) => taskController.deleteChecklistItem(req, res, handleResponse)
);
router.delete(
  '/:id/attachments/:attachmentId',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.DELETE),
  (req, res) => taskController.deleteTaskAttachment(req, res, handleResponse)
);

// Task by id (numeric only so it doesn't shadow other routes like /create-global)
router.get('/:id', requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.VIEW), (req, res) =>
  taskController.getTaskById(req, res, handleResponse)
);
router.patch(
  '/:id',
  requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.EDIT),
  upload.fields([
    { name: 'attachments', maxCount: 20 },
    { name: 'attachments[]', maxCount: 20 },
  ]),
  (req, res) => taskController.updateTask(req, res, handleResponse)
);

router.patch('/:id/status', requirePermission(RBAC_SECTIONS.TASKS, RBAC_ACTIONS.EDIT), (req, res) =>
  taskController.updateTaskStatus(req, res, handleResponse)
);

module.exports = router;
