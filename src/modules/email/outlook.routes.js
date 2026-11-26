/**
 * Outlook OAuth + Mail module. Base path: /api/v1/outlook-mail
 * - GET  /connect, /callback (302 → FRONTEND_URL/email/inbox on success/error), /oauth-config (no auth)
 * - GET  /mailboxes, /mailboxes/:id/signature (auth)
 * - POST|PUT|DELETE /mailboxes/:id/signature — HTML email signature CRUD (auth)
 * - GET  /mailboxes/:id/messages/:messageId (auth; marks read by default; attachments[] when hasAttachments)
 * - GET  /mailboxes/:id/messages/:messageId/attachments/:attachmentId/download
 * - PATCH|POST /mailboxes/:id/messages/:messageId/read — mark read or unread
 * - DELETE /mailboxes/:id/messages/:messageId — soft delete (or permanent if already in Deleted Items)
 * - DELETE /mailboxes/:id/messages/:messageId/permanent — permanent delete (Deleted Items only)
 * - POST /mailboxes/:id/messages/:messageId/restore — restore to Inbox (Deleted Items only)
 * - DELETE /mailboxes/:mailboxId — disconnect (log out) this mailbox for the current user (auth)
 * - POST /mailboxes/:id/messages/:messageId/reply, /forward (auth)
 * - GET  /entities/by-email?entity_type=LEAD|CLIENT|ORDER&email_id= (auth)
 */

const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const outlookController = require('./outlook.controller');
const outlookMailController = require('./outlook-mail.controller');
const outlookOAuthService = require('./outlook-oauth.service');

const router = express.Router();

//For testing without auth
// router.get('/connect', outlookController.connect);

router.get(
  '/connect',
  authMiddleware,
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW),
  outlookController.connect
);
router.get('/callback', outlookController.callback);
router.get('/oauth-config', (req, res) => {
  const { config } = outlookOAuthService;
  const redirectUri = (config && config.redirectUri) || process.env.OUTLOOK_REDIRECT_URI || '';
  res.json({
    redirectUri: redirectUri || '(not set)',
    hint: 'Add this redirectUri in Azure AD under Web platform.',
  });
});

// ── Mail: mailbox list, disconnect, folder messages, get message, reply, forward (auth)
router.use(authMiddleware);
router.get(
  '/entities/by-email',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW),
  outlookMailController.listEntitiesByEmail
);
router.get(
  '/mailboxes',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW),
  outlookMailController.listMailboxes
);
router.get(
  '/mailboxes/:mailboxId/signature',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW),
  outlookMailController.getMailboxSignature
);
router.post(
  '/mailboxes/:mailboxId/signature',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT),
  outlookMailController.createMailboxSignature
);
router.put(
  '/mailboxes/:mailboxId/signature',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT),
  outlookMailController.updateMailboxSignature
);
router.delete(
  '/mailboxes/:mailboxId/signature',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT),
  outlookMailController.deleteMailboxSignature
);
router.delete(
  '/mailboxes/:mailboxId',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT),
  outlookMailController.disconnectMailbox
);
router.get(
  '/mailboxes/:mailboxId/folders/:folder/messages/search',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW),
  outlookMailController.searchFolderMessages
);
router.get(
  '/mailboxes/:mailboxId/folders/:folder/messages',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW),
  outlookMailController.listFolderMessages
);
router.get(
  '/mailboxes/:mailboxId/messages/:messageId',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW),
  outlookMailController.getMessage
);
router.get(
  '/mailboxes/:mailboxId/messages/:messageId/attachments/:attachmentId/download',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW),
  outlookMailController.downloadAttachment
);
const markMessageReadHandlers = [
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT),
  outlookMailController.updateMessageReadState,
];
router.patch('/mailboxes/:mailboxId/messages/:messageId/read', ...markMessageReadHandlers);
router.post('/mailboxes/:mailboxId/messages/:messageId/read', ...markMessageReadHandlers);
router.post(
  '/mailboxes/:mailboxId/messages/:messageId/restore',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT),
  outlookMailController.restoreMessage
);
router.delete(
  '/mailboxes/:mailboxId/messages/:messageId/permanent',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.DELETE),
  outlookMailController.permanentDeleteMessage
);
router.delete(
  '/mailboxes/:mailboxId/messages/:messageId',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.DELETE),
  outlookMailController.deleteMessage
);
router.post(
  '/mailboxes/:mailboxId/messages/:messageId/reply',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.CREATE),
  outlookMailController.reply
);
router.post(
  '/mailboxes/:mailboxId/messages/:messageId/forward',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.CREATE),
  outlookMailController.forward
);
router.post(
  '/mailboxes/:mailboxId/drafts',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.CREATE),
  outlookMailController.saveDraft
);
router.post(
  '/mailboxes/:mailboxId/send',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.CREATE),
  outlookMailController.sendMail
);

module.exports = router;
