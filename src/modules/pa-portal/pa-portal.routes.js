const express = require('express');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const paPortalAuthMiddleware = require('../../middleware/pa-portal-auth.middleware');
const paPortalController = require('./pa-portal.controller');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: parseInt(process.env.FORGOT_PASSWORD_RATE_LIMIT_MAX || '20', 10),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      status: 429,
      message: 'Too many password reset attempts. Please try again later.',
      data: null,
    });
  },
});

const handleResponse = (res, status, message, data = null) => {
  res.status(status).json({ status, message, data });
};

router.post('/auth/login', (req, res) => paPortalController.login(req, res, handleResponse));

router.post('/auth/forgot-password/request-otp', forgotPasswordLimiter, (req, res) =>
  paPortalController.forgotPasswordRequestOtp(req, res, handleResponse)
);
router.post('/auth/forgot-password/resend-otp', forgotPasswordLimiter, (req, res) =>
  paPortalController.forgotPasswordResendOtp(req, res, handleResponse)
);
router.post('/auth/forgot-password/verify-otp', forgotPasswordLimiter, (req, res) =>
  paPortalController.forgotPasswordVerifyOtp(req, res, handleResponse)
);
router.post('/auth/forgot-password/reset-password', forgotPasswordLimiter, (req, res) =>
  paPortalController.forgotPasswordReset(req, res, handleResponse)
);

router.use(paPortalAuthMiddleware);

router.post('/auth/change-password', (req, res) =>
  paPortalController.changePassword(req, res, handleResponse)
);
router.get('/me', (req, res) => paPortalController.getProfile(req, res, handleResponse));
router.get('/overview', (req, res) => paPortalController.getOverview(req, res, handleResponse));
router.get('/managed-clients', (req, res) =>
  paPortalController.listManagedClients(req, res, handleResponse)
);
router.get('/managed-clients/:managed_client_id', (req, res) =>
  paPortalController.getManagedClientDetail(req, res, handleResponse)
);
router.get('/managed-clients/:managed_client_id/notes/search', (req, res) =>
  paPortalController.searchManagedClientNotes(req, res, handleResponse)
);
router.get('/managed-clients/:managed_client_id/notes', (req, res) =>
  paPortalController.getManagedClientNotes(req, res, handleResponse)
);
router.post('/managed-clients/:managed_client_id/notes', (req, res) =>
  paPortalController.createManagedClientNote(req, res, handleResponse)
);
router.get('/orders', (req, res) => paPortalController.listOrders(req, res, handleResponse));
router.get('/orders/:order_id', (req, res) =>
  paPortalController.getOrderDetail(req, res, handleResponse)
);
router.get('/orders/:order_id/services', (req, res) =>
  paPortalController.listOrderServices(req, res, handleResponse)
);
router.get('/orders/:order_id/services/:service_id/stages', (req, res) =>
  paPortalController.getOrderServiceStages(req, res, handleResponse)
);
router.post('/order-form-requests', (req, res) =>
  paPortalController.createOrderFormRequest(req, res, handleResponse)
);
router.get('/order-forms/list', (req, res) =>
  paPortalController.listOrderForms(req, res, handleResponse)
);
router.get('/recurring-services', (req, res) =>
  paPortalController.listRecurringServices(req, res, handleResponse)
);
router.get('/documents/search', (req, res) =>
  paPortalController.searchDocuments(req, res, handleResponse)
);
router.get('/documents', (req, res) =>
  paPortalController.listDocuments(req, res, handleResponse)
);
router.post(
  '/documents',
  upload.fields([
    { name: 'file', maxCount: 1 },
    { name: 'attachment', maxCount: 1 },
  ]),
  (req, res) => paPortalController.createDocument(req, res, handleResponse)
);
router.get('/contacts/search', (req, res) =>
  paPortalController.searchContacts(req, res, handleResponse)
);
router.get('/contacts', (req, res) =>
  paPortalController.listContacts(req, res, handleResponse)
);
router.post('/contacts', (req, res) =>
  paPortalController.createContact(req, res, handleResponse)
);
router.get('/contacts/:contact_id', (req, res) =>
  paPortalController.getContact(req, res, handleResponse)
);
router.put('/contacts/:contact_id', (req, res) =>
  paPortalController.updateContact(req, res, handleResponse)
);
router.delete('/contacts/:contact_id', (req, res) =>
  paPortalController.deleteContact(req, res, handleResponse)
);
router.get('/dropdowns/document_type', (req, res) =>
  paPortalController.getDocumentTypeDropdown(req, res)
);

router.get('/notifications/unread-count', (req, res) =>
  paPortalController.getNotificationsUnreadCount(req, res, handleResponse)
);
router.get('/notifications/list', (req, res) =>
  paPortalController.listNotifications(req, res, handleResponse)
);
router.patch('/notifications/:notification_id/read', (req, res) =>
  paPortalController.markNotificationRead(req, res, handleResponse)
);
router.post('/notifications/mark-all-read', (req, res) =>
  paPortalController.markAllNotificationsRead(req, res, handleResponse)
);
router.delete('/notifications/:notification_id', (req, res) =>
  paPortalController.dismissNotification(req, res, handleResponse)
);
router.post('/reliance-letter/upload', upload.fields([
  { name: 'file', maxCount: 1 },
  { name: 'attachment', maxCount: 1 },
]), (req, res) =>
  paPortalController.uploadRelianceLetter(req, res, handleResponse)
);

module.exports = router;
