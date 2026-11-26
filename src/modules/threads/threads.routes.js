/**
 * Email thread module (common for Lead, Client, and more). Mounted at /api/v1/threads.
 * - GET /threads/lead/:lead_id         — list threads for a lead
 * - GET /threads/client/:client_id/search?q=&page=&limit= — search emails in client + order threads
 * - GET /threads/client/:client_id    — list threads for client + orders under client (CLIENT & ORDER); clientCode / orderCode on each
 * - GET /threads/order/:order_id/search?q=&page=&limit= — search emails in ORDER threads for this order
 * - GET /threads/order/:order_id      — list threads for one order (ORDER rows + client inbox + message-tagged ORDER); same shape as client list
 * - GET /threads/:thread_id/messages  — messages in a thread
 * - GET /threads/:thread_id/attachments — list attachments for the thread
 * - GET /threads/:thread_id/attachments/:attachment_id/download — download one attachment
 * - POST /threads/:thread_id/reply    — reply in thread
 */

const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const threadController = require('./thread.controller');

/** Thread detail/reply: user may access if they have permission on clients, leads, or orders (OR). */
const THREAD_RBAC_SECTIONS = [
  RBAC_SECTIONS.CLIENTS,
  RBAC_SECTIONS.LEADS,
  RBAC_SECTIONS.ORDERS,
];

const router = express.Router();

const handleResponse = (res, status, message, data = null) => {
  res.status(status).json({
    status,
    message,
    data,
  });
};

router.use(authMiddleware);

router.get(
  '/lead/:lead_id/search',
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW),
  (req, res) => threadController.searchLeadEmails(req, res, handleResponse)
);
router.get(
  '/lead/:lead_id',
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW),
  (req, res) => threadController.listThreads(req, res, handleResponse)
);
router.get(
  '/client/:client_id/search',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  (req, res) => threadController.searchClientEmails(req, res, handleResponse)
);
router.get(
  '/client/:client_id',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  (req, res) => threadController.listThreadsForClient(req, res, handleResponse)
);
router.get(
  '/order/:order_id/search',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  (req, res) => threadController.searchOrderEmails(req, res, handleResponse)
);
router.get(
  '/order/:order_id',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  (req, res) => threadController.listThreadsForOrder(req, res, handleResponse)
);
router.get(
  '/:thread_id/messages',
  requirePermission(THREAD_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  (req, res) => threadController.getThreadMessages(req, res, handleResponse)
);
router.get(
  '/:thread_id/messages/:email_id/full-body',
  requirePermission(THREAD_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  (req, res) => threadController.getMessageFullBody(req, res, handleResponse)
);
router.get(
  '/:thread_id/attachments',
  requirePermission(THREAD_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  (req, res) => threadController.listThreadAttachments(req, res, handleResponse)
);
router.get(
  '/:thread_id/attachments/:attachment_id/download',
  requirePermission(THREAD_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  (req, res) => threadController.downloadThreadAttachment(req, res, handleResponse)
);
router.post(
  '/:thread_id/reply',
  requirePermission(THREAD_RBAC_SECTIONS, RBAC_ACTIONS.CREATE),
  (req, res) => threadController.replyToThread(req, res, handleResponse)
);

module.exports = router;
