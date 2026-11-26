const dropdownService = require('./dropdown.service');

function send(res, success, data, statusCode = 200) {
  res.status(statusCode).json({ success: !!success, data });
}

/**
 * GET /dropdowns → grouped dropdowns { key: [{ label, value }, ...] }
 */
async function getGroupedDropdowns(req, res) {
  try {
    const data = await dropdownService.getGroupedDropdowns();
    send(res, true, data);
  } catch (err) {
    send(res, false, { message: err.message || 'Internal server error' }, 500);
  }
}

/**
 * GET /dropdowns/:key → options for one dropdown [{ label, value }, ...]
 */
async function getDropdownByKey(req, res) {
  try {
    const key = req.params.key;
    if (!key) {
      return send(res, false, { message: 'Key is required' }, 400);
    }
    const data = await dropdownService.getDropdown(key);
    if (data === null) {
      return send(res, false, { message: 'Dropdown not found' }, 404);
    }
    send(res, true, data);
  } catch (err) {
    send(res, false, { message: err.message || 'Internal server error' }, 500);
  }
}

/**
 * GET /dropdowns/sub-services → merged list from all keys containing "sub_service".
 */
async function getAllSubServices(req, res) {
  try {
    const subServices = await dropdownService.getAllSubServices();
    send(res, true, { sub_services: subServices });
  } catch (err) {
    send(res, false, { message: err.message || 'Internal server error' }, 500);
  }
}

module.exports = {
  getGroupedDropdowns,
  getDropdownByKey,
  getAllSubServices,
};
