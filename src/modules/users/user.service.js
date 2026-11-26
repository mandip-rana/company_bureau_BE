const userRepository = require('./user.repository');
const roleRepo = require('../../database/repositories/role.repository');
const departmentRepo = require('../../database/repositories/department.repository');
const constants = require('../../shared/constants');

function parseDateInput(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(s + 'T00:00:00.000Z');
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const ddmmyy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyy) {
    const day = parseInt(ddmmyy[1], 10);
    const month = parseInt(ddmmyy[2], 10) - 1;
    const year = parseInt(ddmmyy[3], 10);
    const d = new Date(year, month, day, 0, 0, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

/** Align with email-campaign period query (this_month, this_year, custom / custom_date). */
function resolveUserSearchPeriod(period, startDateParam, endDateParam) {
  const p = String(period || '').toLowerCase().trim();
  if (!p) return { startDate: null, endDate: null, error: null };
  const now = new Date();
  let startDate;
  let endDate;
  if (p === 'this_month') {
    startDate = startOfDay(new Date(now.getFullYear(), now.getMonth(), 1));
    endDate = endOfDay(now);
  } else if (p === 'this_year') {
    startDate = startOfDay(new Date(now.getFullYear(), 0, 1));
    endDate = endOfDay(now);
  } else if (p === 'custom' || p === 'custom_date') {
    startDate = parseDateInput(startDateParam);
    endDate = parseDateInput(endDateParam);
    if (!startDate || !endDate) {
      return {
        startDate: null,
        endDate: null,
        error:
          'start_date and end_date are required when period=custom (e.g. YYYY-MM-DD or DD/MM/YYYY)',
      };
    }
    if (startDate > endDate) {
      return { startDate: null, endDate: null, error: 'start_date must be before or equal to end_date' };
    }
    startDate = startOfDay(startDate);
    endDate = endOfDay(endDate);
  } else {
    return {
      startDate: null,
      endDate: null,
      error: 'period must be this_month, this_year, or custom',
    };
  }
  return { startDate, endDate, error: null };
}

async function getById(id) {
  const row = await userRepository.findById(id);
  if (!row) throw Object.assign(new Error('User not found'), { statusCode: constants.HTTP_STATUS.NOT_FOUND });
  const user = userRepository.toUser(row);
  const roleIds = await roleRepo.getRoleIdsByUserId(id);
  user.roles = roleIds.length
    ? (await Promise.all(roleIds.map((rid) => roleRepo.findById(rid)))).filter(Boolean).map((r) => ({ id: r.id, name: r.name }))
    : [];
  user.departmentName = row.department_id ? (await departmentRepo.findById(row.department_id))?.name ?? null : null;
  return user;
}

async function list() {
  return userRepository.list();
}

/** List users for management UI with filters (department_id, role_id / role_ids, status, search). */
async function listForManagement(filters) {
  return userRepository.listForManagement(filters || {});
}

async function searchUsers(filters = {}, pagination = {}) {
  return userRepository.searchUsers(filters, pagination);
}

module.exports = {
  getById,
  list,
  listForManagement,
  searchUsers,
  resolveUserSearchPeriod,
};
