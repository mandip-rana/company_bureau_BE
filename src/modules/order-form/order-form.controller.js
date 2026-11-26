const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const orderFormService = require('./order-form.service');
const orderFormValidation = require('./order-form.validation');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({
    status,
    message,
    data,
  });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err.message || 'Internal server error';
  handleResponse(res, status, message, null);
}

async function createOrderForm(req, res) {
  try {
    const errors = orderFormValidation.validateCreateOrderForm(req.body);
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const form = await orderFormService.create({
      name: req.body.name,
      link: req.body.link,
    });
    handleResponse(res, constants.HTTP_STATUS.CREATED, 'Order form created successfully', form);
  } catch (err) {
    sendError(res, err);
  }
}

async function getAllOrderForms(req, res) {
  try {
    const forms = await orderFormService.listAll();
    handleResponse(res, constants.HTTP_STATUS.OK, 'Order forms retrieved successfully', forms);
  } catch (err) {
    sendError(res, err);
  }
}

async function getOrderFormById(req, res) {
  try {
    const formId = parseRouteId(req.params.form_id, 'form_id');

    const form = await orderFormService.getById(formId);
    if (!form) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Order form not found', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Order form retrieved successfully', form);
  } catch (err) {
    sendError(res, err);
  }
}

module.exports = {
  createOrderForm,
  getAllOrderForms,
  getOrderFormById,
};
