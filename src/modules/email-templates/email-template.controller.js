const { parseRouteId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const emailTemplateService = require('./email-template.service');

function sendError(res, handleResponse, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err.message || 'Internal server error';
  handleResponse(res, status, message, null);
}

function parseId(paramName, req) {
  try {
    return parseRouteId(req.params[paramName], paramName);
  } catch {
    return null;
  }
}

async function createEmailTemplate(req, res, handleResponse) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);

    const body = req.body || {};
    const payload = {
      name: body.name,
      subject: body.subject ?? null,
      design: body.design_json ?? body.design,
      layoutJson: body.layout_json ?? body.layoutJson ?? null,
      html: body.html,
      variables: body.variables ?? body.template_variables ?? [],
      isActive: body.is_active ?? body.isActive,
    };

    const created = await emailTemplateService.createEmailTemplate({
      createdByUserId: userId,
      payload,
    });

    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Email template created successfully', created);
  } catch (err) {
    return sendError(res, handleResponse, err);
  }
}

async function listEmailTemplates(req, res, handleResponse) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const search = req.query.search ?? req.query.q ?? '';
    const sortBy = req.query.sort_by ?? req.query.sortBy ?? 'created_at';
    const sortOrder = req.query.sort_order ?? req.query.sortOrder ?? 'desc';

    const result = await emailTemplateService.listEmailTemplates({
      page,
      limit,
      search,
      sortBy,
      sortOrder,
    });

    return handleResponse(res, constants.HTTP_STATUS.OK, 'Email templates retrieved successfully', result);
  } catch (err) {
    return sendError(res, handleResponse, err);
  }
}

async function getEmailTemplateById(req, res, handleResponse) {
  try {
    const id = parseId('template_id', req);
    if (!id) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid template_id', null);

    const template = await emailTemplateService.getEmailTemplateById({ id });
    if (!template) return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Email template not found', null);

    return handleResponse(res, constants.HTTP_STATUS.OK, 'Email template retrieved successfully', template);
  } catch (err) {
    return sendError(res, handleResponse, err);
  }
}

async function updateEmailTemplate(req, res, handleResponse) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);

    const id = parseId('template_id', req);
    if (!id) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid template_id', null);

    const body = req.body || {};
    const payload = {
      name: body.name,
      subject: body.subject,
      design: body.design_json ?? body.design,
      layoutJson: body.layout_json ?? body.layoutJson,
      html: body.html,
      variables: body.variables ?? body.template_variables,
      isActive: body.is_active ?? body.isActive,
    };

    const updated = await emailTemplateService.updateEmailTemplate({
      id,
      updatedByUserId: userId,
      payload,
    });

    if (!updated) return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Email template not found', null);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Email template updated successfully', updated);
  } catch (err) {
    return sendError(res, handleResponse, err);
  }
}

async function deleteEmailTemplate(req, res, handleResponse) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);

    const id = parseId('template_id', req);
    if (!id) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid template_id', null);

    const ok = await emailTemplateService.softDeleteEmailTemplate({
      id,
      deletedByUserId: userId,
    });
    if (!ok) return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Email template not found', null);

    return handleResponse(res, constants.HTTP_STATUS.OK, 'Email template deleted successfully', null);
  } catch (err) {
    return sendError(res, handleResponse, err);
  }
}

module.exports = {
  createEmailTemplate,
  listEmailTemplates,
  getEmailTemplateById,
  updateEmailTemplate,
  deleteEmailTemplate,
};

