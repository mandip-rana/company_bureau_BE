const constants = require('../../shared/constants');
const authValidation = require('../auth/auth.validation');
const paPortalAuthService = require('./pa-portal-auth.service');
const paPortalForgotPasswordService = require('./pa-portal-forgot-password.service');
const paPortalService = require('./pa-portal.service');
const paPortalOrderService = require('./pa-portal-order.service');
const paPortalNotificationService = require('./pa-portal-notification.service');
const paPortalNotificationSocket = require('./pa-portal-notification.socket');
const paPortalNotesService = require('./pa-portal-notes.service');
const orderFormService = require('../order-form/order-form.service');
const dropdownService = require('../dropdowns/dropdown.service');
const { uploadFileToSpaces, UPLOAD_FOLDER_CLIENT_DOCUMENT } = require('../uploads/upload.service');
const { recordAuthAuditEvent } = require('../../infrastructure/request-context/auth-audit.util');
const { hashForLogs } = require('../../infrastructure/request-context/ip-hash.util');

function forgotPasswordBody(body = {}) {
  return {
    email: body.email,
    otp: body.otp,
    resetToken: body.reset_token ?? body.resetToken,
    newPassword: body.new_password ?? body.newPassword,
  };
}

async function login(req, res, handleResponse) {
  try {
    const email = String(req.body?.email || '').trim();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'email and password are required',
        null
      );
    }
    const data = await paPortalAuthService.login(email, password);
    await recordAuthAuditEvent(
      {
        portal: 'pa',
        paClientId: String(data.paClient.id),
        action: 'login_success',
        success: true,
      },
      req
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Login successful', data);
  } catch (err) {
    await recordAuthAuditEvent(
      {
        portal: 'pa',
        action: 'login_failed',
        success: false,
        failureReason: err.message,
        metadata: { emailHash: hashForLogs(req.body?.email) },
      },
      req
    );
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function changePassword(req, res, handleResponse) {
  try {
    const currentPassword = String(req.body?.current_password ?? req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.new_password ?? req.body?.newPassword ?? '');
    if (!currentPassword || !newPassword) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'current_password and new_password are required',
        null
      );
    }
    const data = await paPortalAuthService.changePassword(
      req.paClient.paClientId,
      currentPassword,
      newPassword
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Password changed successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function forgotPasswordRequestOtp(req, res, handleResponse) {
  const errors = authValidation.validateForgotPasswordEmail(req.body || {});
  if (errors.length) {
    return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
  }
  try {
    const data = await paPortalForgotPasswordService.requestOtp(req.body.email);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      paPortalForgotPasswordService.OTP_SENT_MESSAGE,
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function forgotPasswordResendOtp(req, res, handleResponse) {
  const errors = authValidation.validateForgotPasswordEmail(req.body || {});
  if (errors.length) {
    return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
  }
  try {
    const data = await paPortalForgotPasswordService.resendOtp(req.body.email);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      paPortalForgotPasswordService.OTP_SENT_MESSAGE,
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function forgotPasswordVerifyOtp(req, res, handleResponse) {
  const errors = authValidation.validateForgotPasswordOtp(req.body || {});
  if (errors.length) {
    return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
  }
  try {
    const data = await paPortalForgotPasswordService.verifyOtp(req.body.email, req.body.otp);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Verification successful', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function forgotPasswordReset(req, res, handleResponse) {
  const payload = forgotPasswordBody(req.body || {});
  const errors = authValidation.validateForgotPasswordReset({
    resetToken: payload.resetToken,
    newPassword: payload.newPassword,
  });
  if (errors.length) {
    return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
  }
  try {
    await paPortalForgotPasswordService.resetPassword(payload.resetToken, payload.newPassword);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Password reset successfully. You can now sign in.',
      null
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function getProfile(req, res, handleResponse) {
  try {
    const data = await paPortalService.getProfile(req.paClient.paClientId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Profile retrieved successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function getOverview(req, res, handleResponse) {
  try {
    const data = await paPortalService.getOverview(req.paClient.paClientId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Overview retrieved successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function listManagedClients(req, res, handleResponse) {
  try {
    const data = await paPortalService.listManagedClients(req.paClient.paClientId, {
      page: req.query.page,
      limit: req.query.limit,
    });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Managed clients retrieved successfully',
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function getManagedClientDetail(req, res, handleResponse) {
  try {
    const data = await paPortalService.getManagedClientDetail(
      req.paClient.paClientId,
      req.params.managed_client_id
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Managed client retrieved successfully',
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function listOrders(req, res, handleResponse) {
  try {
    const currentOnly = String(req.query.scope || 'current').toLowerCase() !== 'past';
    const data = await paPortalService.listOrders(req.paClient.paClientId, {
      currentOnly,
      page: req.query.page,
      limit: req.query.limit,
      managedClientId: req.query.managed_client_id ?? req.query.managedClientId,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Orders retrieved successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function getOrderDetail(req, res, handleResponse) {
  try {
    const data = await paPortalService.getOrderDetail(req.paClient.paClientId, req.params.order_id);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Order retrieved successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function listOrderServices(req, res, handleResponse) {
  try {
    const data = await paPortalService.listOrderServices(
      req.paClient.paClientId,
      req.params.order_id
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Order services retrieved successfully',
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function getOrderServiceStages(req, res, handleResponse) {
  try {
    const data = await paPortalService.getOrderServiceStages(
      req.paClient.paClientId,
      req.params.order_id,
      req.params.service_id
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Service stages retrieved successfully',
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function listRecurringServices(req, res, handleResponse) {
  try {
    const data = await paPortalService.listRecurringServices(
      req.paClient.paClientId,
      req.query || {}
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Recurring services retrieved successfully',
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function listNotifications(req, res, handleResponse) {
  try {
    const paClientId = req.paClient.paClientId;
    const filters = {
      isRead:
        req.query.is_read === 'true' ? true : req.query.is_read === 'false' ? false : undefined,
      unreadOnly:
        String(req.query.unread_only || req.query.unreadOnly || '').toLowerCase() === 'true',
      entityType: req.query.entity_type || req.query.entityType || undefined,
      referenceType: req.query.reference_type || req.query.referenceType || undefined,
      type: req.query.type || undefined,
      sort: req.query.sort === 'oldest_first' ? 'oldest_first' : 'newest_first',
      limit: req.query.limit,
      offset: req.query.offset,
      page: req.query.page,
    };
    const result = await paPortalNotificationService.list(paClientId, filters);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Notifications retrieved successfully', {
      notifications: result.notifications,
      items: result.notifications,
      meta: result.meta,
    });
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function getNotificationsUnreadCount(req, res, handleResponse) {
  try {
    const count = await paPortalNotificationService.getUnreadCount(req.paClient.paClientId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Unread count retrieved successfully', {
      count,
    });
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function markNotificationRead(req, res, handleResponse) {
  try {
    const notification = await paPortalNotificationService.markAsRead(
      req.params.notification_id,
      req.paClient.paClientId
    );
    if (!notification) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.NOT_FOUND,
        'Notification not found or already read',
        null
      );
    }
    paPortalNotificationSocket.emitUnreadCount(req.paClient.paClientId).catch(() => {});
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Notification marked as read',
      notification
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function markAllNotificationsRead(req, res, handleResponse) {
  try {
    const updatedCount = await paPortalNotificationService.markAllAsRead(req.paClient.paClientId);
    paPortalNotificationSocket.emitUnreadCount(req.paClient.paClientId).catch(() => {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'All notifications marked as read', {
      updatedCount,
      updated: true,
    });
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function dismissNotification(req, res, handleResponse) {
  try {
    const notification = await paPortalNotificationService.dismiss(
      req.params.notification_id,
      req.paClient.paClientId
    );
    if (!notification) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.NOT_FOUND,
        'Notification not found or already dismissed',
        null
      );
    }
    paPortalNotificationSocket.emitUnreadCount(req.paClient.paClientId).catch(() => {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Notification dismissed', notification);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function listOrderForms(req, res, handleResponse) {
  try {
    const forms = await orderFormService.listAll();
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Order forms retrieved successfully',
      forms
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function createOrderFormRequest(req, res, handleResponse) {
  try {
    const data = await paPortalOrderService.createPaPortalOrderFormRequest(
      req.paClient.paClientId,
      req.body || {}
    );
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Order form request created', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function listDocuments(req, res, handleResponse) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const clientId = req.query.client_id ?? req.query.clientId ?? null;
    const data = await paPortalService.listDocuments(
      req.paClient.paClientId,
      { page, limit },
      {
        clientId,
      }
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Documents retrieved successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

function getUploadedMultipartFile(req) {
  if (req.file?.buffer) return req.file;
  const f = req.files?.file?.[0];
  const a = req.files?.attachment?.[0];
  return f || a || null;
}

async function createDocument(req, res, handleResponse) {
  try {
    const uploadedFile = getUploadedMultipartFile(req);
    if (!uploadedFile?.buffer) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'No file uploaded (use multipart field file or attachment)',
        null
      );
    }
    const { key, url } = await uploadFileToSpaces({
      buffer: uploadedFile.buffer,
      originalName: uploadedFile.originalname,
      mimeType: uploadedFile.mimetype,
      folder: UPLOAD_FOLDER_CLIENT_DOCUMENT,
    });
    const clientId = req.body?.client_id ?? req.body?.clientId ?? req.query?.client_id ?? null;
    const data = await paPortalService.createDocument(req.paClient.paClientId, {
      body: req.body,
      clientId,
      uploaded: {
        key,
        url,
        originalName: uploadedFile.originalname || 'document',
        mimeType: uploadedFile.mimetype || null,
        sizeBytes: uploadedFile.size ?? uploadedFile.buffer.length,
      },
    });
    return handleResponse(
      res,
      constants.HTTP_STATUS.CREATED,
      'Document uploaded successfully',
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function searchDocuments(req, res, handleResponse) {
  try {
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const clientId = req.query.client_id ?? req.query.clientId ?? null;
    const data = await paPortalService.searchDocuments(
      req.paClient.paClientId,
      q,
      { page, limit },
      { clientId }
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Documents search completed successfully',
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function listContacts(req, res, handleResponse) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const clientId = req.query.client_id ?? req.query.clientId ?? null;
    const data = await paPortalService.listContacts(
      req.paClient.paClientId,
      { page, limit },
      {
        clientId,
      }
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Contacts retrieved successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function createContact(req, res, handleResponse) {
  try {
    const clientId = req.body?.client_id ?? req.body?.clientId ?? req.query?.client_id ?? null;
    const data = await paPortalService.createContact(req.paClient.paClientId, {
      body: req.body,
      clientId,
    });
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Contact created successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function searchContacts(req, res, handleResponse) {
  try {
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const clientId = req.query.client_id ?? req.query.clientId ?? null;
    const data = await paPortalService.searchContacts(
      req.paClient.paClientId,
      q,
      { page, limit },
      { clientId }
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Contacts search completed successfully',
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function getContact(req, res, handleResponse) {
  try {
    const contactId = req.params.contact_id;
    const clientId = req.query.client_id ?? req.query.clientId ?? null;
    const data = await paPortalService.getContact(req.paClient.paClientId, contactId, {
      clientId,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Contact retrieved successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function updateContact(req, res, handleResponse) {
  try {
    const contactId = req.params.contact_id;
    const clientId = req.body?.client_id ?? req.body?.clientId ?? req.query?.client_id ?? null;
    const data = await paPortalService.updateContact(req.paClient.paClientId, contactId, {
      body: req.body,
      clientId,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Contact updated successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function deleteContact(req, res, handleResponse) {
  try {
    const contactId = req.params.contact_id;
    const clientId = req.query.client_id ?? req.query.clientId ?? null;
    const data = await paPortalService.deleteContact(req.paClient.paClientId, contactId, {
      clientId,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Contact deleted successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

/** Same response shape as CRM GET /dropdowns/document_type */
async function getDocumentTypeDropdown(req, res) {
  try {
    const data = await dropdownService.getDropdown('document_type');
    if (data === null) {
      return res.status(404).json({ success: false, data: { message: 'Dropdown not found' } });
    }
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res.status(500).json({
      success: false,
      data: { message: err.message || 'Internal server error' },
    });
  }
}

async function getManagedClientNotes(req, res, handleResponse) {
  try {
    const managedClientId = req.params.managed_client_id;
    const page = req.query.page != null ? req.query.page : null;
    const limit = req.query.limit != null ? req.query.limit : null;
    const pagination =
      page != null || limit != null ? { page: page || 1, limit: limit || 20 } : null;
    const result = await paPortalNotesService.getNotesForManagedClient(
      req.paClient.paClientId,
      managedClientId,
      pagination
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Notes retrieved successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function searchManagedClientNotes(req, res, handleResponse) {
  try {
    const managedClientId = req.params.managed_client_id;
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const result = await paPortalNotesService.searchNotesForManagedClient(
      req.paClient.paClientId,
      managedClientId,
      q,
      { page, limit }
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Notes search completed successfully',
      result
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function createManagedClientNote(req, res, handleResponse) {
  try {
    const managedClientId = req.params.managed_client_id;
    const note = typeof req.body?.note === 'string' ? req.body.note : '';
    const result = await paPortalNotesService.createManagedClientNote(
      req.paClient.paClientId,
      managedClientId,
      note,
      req.paClient.paClientId
    );
    if (!result.success) {
      const status = result.statusCode || constants.HTTP_STATUS.BAD_REQUEST;
      return handleResponse(res, status, result.error || 'Failed', null);
    }
    const notesResult = await paPortalNotesService.getNotesForManagedClient(
      req.paClient.paClientId,
      managedClientId,
      null
    );
    const noteList = Array.isArray(notesResult) ? notesResult : notesResult.notes;
    const created = noteList.find((n) => n.id === result.note.id) || {
      id: result.note.id,
      note: result.note.note,
      created_at: result.note.createdAt,
      display_name: 'PA Client',
      is_system_generated: false,
      managed_client_id: managedClientId,
    };
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Note created successfully', created);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

async function uploadRelianceLetter(req, res, handleResponse) {
  try {
    const uploadedFile = req.file?.buffer
      ? req.file
      : req.files?.file?.[0] || req.files?.attachment?.[0] || null;
    const fileUrl = req.body?.file_url ?? req.body?.fileUrl;
    const fileName = req.body?.file_name ?? req.body?.fileName;
    const data = await paPortalService.uploadRelianceLetter(req.paClient.paClientId, {
      fileUrl,
      fileName,
      uploadedFile,
    });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Reliance letter uploaded successfully',
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message, null);
  }
}

module.exports = {
  login,
  forgotPasswordRequestOtp,
  forgotPasswordResendOtp,
  forgotPasswordVerifyOtp,
  forgotPasswordReset,
  changePassword,
  getProfile,
  getOverview,
  listManagedClients,
  getManagedClientDetail,
  listOrders,
  getOrderDetail,
  listOrderServices,
  getOrderServiceStages,
  listRecurringServices,
  listNotifications,
  getNotificationsUnreadCount,
  markNotificationRead,
  markAllNotificationsRead,
  dismissNotification,
  createOrderFormRequest,
  listOrderForms,
  listDocuments,
  createDocument,
  searchDocuments,
  listContacts,
  createContact,
  searchContacts,
  getContact,
  updateContact,
  deleteContact,
  getDocumentTypeDropdown,
  uploadRelianceLetter,
  getManagedClientNotes,
  searchManagedClientNotes,
  createManagedClientNote,
};
