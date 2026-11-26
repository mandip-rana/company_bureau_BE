const { pool } = require('../../config/database');
const { normalizeId, parseRouteId, isValidId } = require('../../shared/utils/id.util.js');
const { checkRoleIdsPermissionAny, checkUserPermissionAny } = require('../../rbac/rbac.service');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const commissionSettingsRepo = require('../../database/repositories/commission-settings.repository');
const commissionSettingsHistoryRepo = require('../../database/repositories/commission-settings-history.repository');
const commissionParticipantRepo = require('../../database/repositories/commission-participant.repository');
const commissionLineItemRepo = require('../../database/repositories/commission-line-item.repository');
const commissionMonthlySummaryRepo = require('../../database/repositories/commission-monthly-summary.repository');
const {
  parseMonthKey,
  normalizeSlabs,
  resolveSlabForUnits,
  aggregateLineItems,
  computeMonthlyCommission,
} = require('./commission-calculation.util');
const { recomputeMonthlySummaryForUser } = require('./commission-line-sync.service');
const {
  diffSlabSettings,
  pickSettingsSnapshot,
  mapHistoryRowToResponse,
} = require('./commission-settings-history.util');

function validationError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

async function hasPermission(user, sectionKey, action) {
  if (!user?.userId) return false;
  if (user.role === 'admin') return true;
  if (Array.isArray(user.roles) && user.roles.length) {
    return checkRoleIdsPermissionAny(user.roles, [sectionKey], action);
  }
  return checkUserPermissionAny(user.userId, [sectionKey], action);
}

async function canAccessMyCommission(user, client = null) {
  if (!user?.userId) return false;

  const db = client || (await pool.connect());
  const shouldRelease = !client;
  try {
    const settings = await commissionSettingsRepo.getSingleton(db);
    const profile = await loadUserProfile(db, user.userId);
    if (!profile?.departmentId) return false;
    return isDepartmentEligible(settings, profile.departmentId);
  } finally {
    if (shouldRelease) db.release();
  }
}

async function canAccessAdminCommission(user) {
  return hasPermission(user, RBAC_SECTIONS.COMMISSION_ADMIN, RBAC_ACTIONS.VIEW);
}

function isDepartmentEligible(settings, departmentId) {
  const ids = settings?.eligibleDepartmentIds || [];
  if (!ids.length) return false;
  if (!departmentId) return false;
  return ids.some((id) => String(id) === String(departmentId));
}

async function loadUserProfile(db, userId) {
  const res = await db.query(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.department_id,
            d.name AS department_name
     FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.id = $1`,
    [normalizeId(userId)]
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    departmentId: row.department_id != null ? normalizeId(row.department_id) : null,
    departmentName: row.department_name ?? null,
  };
}

async function loadDepartmentDetails(db, departmentIds = []) {
  if (!departmentIds.length) return [];
  const res = await db.query(
    `SELECT id, name FROM departments WHERE id = ANY($1::uuid[]) ORDER BY name ASC`,
    [departmentIds.map((id) => normalizeId(id))]
  );
  return res.rows.map((r) => ({
    id: normalizeId(r.id),
    name: r.name,
  }));
}

async function getAccess(user) {
  const adminCommission = await canAccessAdminCommission(user);

  const client = await pool.connect();
  try {
    const settings = await commissionSettingsRepo.getSingleton(client);
    const departmentsSelected = (settings.eligibleDepartmentIds || []).length > 0;
    const myCommission = await canAccessMyCommission(user, client);

    let departmentConfigured = false;
    if (adminCommission) {
      departmentConfigured = true;
    } else if (myCommission) {
      departmentConfigured = false;
    } else {
      departmentConfigured = departmentsSelected;
    }

    return {
      myCommission,
      adminCommission,
      departmentConfigured,
    };
  } finally {
    client.release();
  }
}

function mapLineItemForOverview(row) {
  const completedAt = row.completedAt ? new Date(row.completedAt) : null;
  return {
    id: row.id,
    date: completedAt ? completedAt.toISOString().slice(0, 10) : null,
    orderId: row.orderId,
    orderCode: row.orderCode ?? null,
    product: row.serviceName ?? row.serviceKey ?? null,
    code: row.productCode ?? null,
    saleAmount: row.saleAmount,
    vat: row.vatAmount,
    outlay: row.outlay,
    netAmount: row.netAmount,
    eligible: row.isCommissionEligible === true,
    countsAsUnit: row.countsAsUnit === true,
  };
}

/**
 * Shared overview payload for My Commission and Admin salesperson view.
 */
async function buildCommissionOverview(targetUserId, monthInput, { viewMode = 'self' } = {}) {
  const monthKey = parseMonthKey(monthInput);
  const client = await pool.connect();
  try {
    const subjectUser = await loadUserProfile(client, targetUserId);
    if (!subjectUser) throw validationError('User not found', 404);

    const settings = await commissionSettingsRepo.getSingleton(client);
    let summary = await commissionMonthlySummaryRepo.findByUserMonth(
      client,
      targetUserId,
      monthKey
    );

    const lineItems = await commissionLineItemRepo.listBySalespersonMonth(
      client,
      targetUserId,
      monthKey
    );

    if (!summary && lineItems.length) {
      summary = await recomputeMonthlySummaryForUser(client, targetUserId, monthKey);
    }

    const totals = summary
      ? {
          totalUnits: summary.totalUnits,
          grossSales: summary.grossSales,
          vatTotal: summary.vatTotal,
          outlayTotal: summary.outlayTotal,
          netSales: summary.netSales,
        }
      : aggregateLineItems(lineItems);

    const { commissionRatePercent, commissionEarned, currentSlab } = computeMonthlyCommission(
      totals,
      settings.unitSlabs
    );

    return {
      month: monthKey,
      viewMode,
      subjectUser: {
        id: subjectUser.id,
        firstName: subjectUser.firstName,
        lastName: subjectUser.lastName,
        email: subjectUser.email,
        departmentId: subjectUser.departmentId,
        departmentName: subjectUser.departmentName,
      },
      overview: {
        commissionEarned: summary?.commissionEarned ?? commissionEarned,
        grossSales: totals.grossSales,
        netSales: totals.netSales,
        totalUnits: totals.totalUnits,
        vatTotal: totals.vatTotal,
        outlayTotal: totals.outlayTotal,
        commissionRatePercent: summary?.commissionRatePercent ?? commissionRatePercent,
      },
      slabs: normalizeSlabs(settings.unitSlabs),
      currentSlab: currentSlab || resolveSlabForUnits(totals.totalUnits, settings.unitSlabs),
      lineItems: lineItems.map(mapLineItemForOverview),
      settings: {
        slabAppliesRetroactively: settings.slabAppliesRetroactively,
      },
    };
  } finally {
    client.release();
  }
}

async function assertMyCommissionAccess(user) {
  const allowed = await canAccessMyCommission(user);
  if (!allowed) {
    throw validationError(
      'Forbidden: My Commission is only available for users in commission-eligible departments',
      403
    );
  }
}

async function assertAdminCommissionAccess(user) {
  const allowed = await canAccessAdminCommission(user);
  if (!allowed) {
    throw validationError('Forbidden: Admin Commission access not enabled', 403);
  }
}

/** Token-based: no user id in request. */
async function getMyCommission(user, query = {}) {
  await assertMyCommissionAccess(user);
  return buildCommissionOverview(user.userId, query.month, { viewMode: 'self' });
}

/** Admin view — identical overview shape as My Commission. */
async function getAdminSalespersonCommission(user, targetUserId, query = {}) {
  await assertAdminCommissionAccess(user);
  const id = parseRouteId(targetUserId);
  if (!id || !isValidId(id)) throw validationError('Invalid salesperson id');
  return buildCommissionOverview(id, query.month, { viewMode: 'admin_view' });
}

/** Token-based admin management list (salesperson table + team totals). */
async function getAdminManagement(user, query = {}) {
  await assertAdminCommissionAccess(user);
  const monthKey = parseMonthKey(query.month);
  const search = query.search != null ? String(query.search).trim().toLowerCase() : '';

  const client = await pool.connect();
  try {
    const settings = await commissionSettingsRepo.getSingleton(client);
    const eligibleDeptIds = settings.eligibleDepartmentIds || [];
    const departmentConfigured = eligibleDeptIds.length > 0;
    const selectedDepartments = await loadDepartmentDetails(client, eligibleDeptIds);

    if (!departmentConfigured) {
      return {
        month: monthKey,
        departmentConfigured: false,
        selectedDepartments: [],
        teamSummary: {
          totalUnits: 0,
          totalNetSales: 0,
          totalCommissionPayable: 0,
        },
        salespersons: [],
      };
    }

    const rows = await client.query(
      `SELECT u.id AS user_id, u.email, u.first_name, u.last_name, u.department_id, d.name AS department_name
       FROM users u
       LEFT JOIN departments d ON d.id = u.department_id
       WHERE u.is_active = true
         AND u.department_id = ANY($1::uuid[])
       ORDER BY u.last_name ASC, u.first_name ASC`,
      [eligibleDeptIds.map((id) => normalizeId(id))]
    );

    const summaries = await commissionMonthlySummaryRepo.listByMonth(client, monthKey);
    const summaryByUser = Object.fromEntries(
      summaries.map((r) => [normalizeId(r.salesperson_user_id), r])
    );

    let salespersons = rows.rows.map((r) => {
      const userId = normalizeId(r.user_id);
      const summary = summaryByUser[userId];
      return {
        userId,
        firstName: r.first_name,
        lastName: r.last_name,
        email: r.email,
        departmentId: r.department_id != null ? normalizeId(r.department_id) : null,
        departmentName: r.department_name ?? null,
        unitsSold: summary ? Number(summary.total_units) || 0 : 0,
        grossSales: summary ? Number(summary.gross_sales) || 0 : 0,
        netSales: summary ? Number(summary.net_sales) || 0 : 0,
        commissionRatePercent: summary ? Number(summary.commission_rate_percent) || 0 : 0,
        totalCommission: summary ? Number(summary.commission_earned) || 0 : 0,
      };
    });

    if (search) {
      salespersons = salespersons.filter((s) => {
        const hay = `${s.firstName || ''} ${s.lastName || ''} ${s.email || ''}`.toLowerCase();
        return hay.includes(search);
      });
    }

    const teamSummary = salespersons.reduce(
      (acc, s) => {
        acc.totalUnits += s.unitsSold;
        acc.totalNetSales += s.netSales;
        acc.totalCommissionPayable += s.totalCommission;
        return acc;
      },
      { totalUnits: 0, totalNetSales: 0, totalCommissionPayable: 0 }
    );

    return {
      month: monthKey,
      departmentConfigured: true,
      selectedDepartments,
      teamSummary,
      salespersons,
    };
  } finally {
    client.release();
  }
}

async function getCommissionDepartments(user) {
  await assertAdminCommissionAccess(user);
  const client = await pool.connect();
  try {
    const settings = await commissionSettingsRepo.getSingleton(client);
    const allRes = await client.query(
      `SELECT id, name FROM departments ORDER BY name ASC`
    );
    const selected = await loadDepartmentDetails(client, settings.eligibleDepartmentIds || []);

    return {
      selectedDepartmentIds: (settings.eligibleDepartmentIds || []).map((id) => normalizeId(id)),
      selectedDepartments: selected,
      departments: allRes.rows.map((r) => ({
        id: normalizeId(r.id),
        name: r.name,
      })),
    };
  } finally {
    client.release();
  }
}

async function setCommissionDepartments(user, body = {}) {
  await assertAdminCommissionAccess(user);
  const canEdit = await hasPermission(user, RBAC_SECTIONS.COMMISSION_ADMIN, RBAC_ACTIONS.EDIT);
  if (!canEdit) {
    throw validationError('Forbidden: cannot update commission departments', 403);
  }

  const { validateSetDepartments } = require('./commission.validation');
  const { data, errors } = validateSetDepartments(body);
  if (errors.length) throw validationError(errors.join('; '));

  const client = await pool.connect();
  try {
    const current = await commissionSettingsRepo.getSingleton(client);
    const updated = await commissionSettingsRepo.update(client, current.id, {
      eligibleDepartmentIds: data.departmentIds,
    });
    const selectedDepartments = await loadDepartmentDetails(
      client,
      updated.eligibleDepartmentIds || []
    );

    return {
      selectedDepartmentIds: (updated.eligibleDepartmentIds || []).map((id) => normalizeId(id)),
      selectedDepartments,
      departmentConfigured: (updated.eligibleDepartmentIds || []).length > 0,
    };
  } finally {
    client.release();
  }
}

async function getAdminSettings(user) {
  await assertAdminCommissionAccess(user);
  const client = await pool.connect();
  try {
    const settings = await commissionSettingsRepo.getSingleton(client);
    return {
      unitSlabs: settings.unitSlabs,
      slabAppliesRetroactively: settings.slabAppliesRetroactively,
    };
  } finally {
    client.release();
  }
}

async function updateAdminSettings(user, body = {}) {
  await assertAdminCommissionAccess(user);
  const canEdit = await hasPermission(user, RBAC_SECTIONS.COMMISSION_ADMIN, RBAC_ACTIONS.EDIT);
  if (!canEdit) {
    throw validationError('Forbidden: cannot update commission settings', 403);
  }

  const { validateUpdateSettings } = require('./commission.validation');
  const { data, errors } = validateUpdateSettings(body);
  if (errors.length) throw validationError(errors.join('; '));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await commissionSettingsRepo.getSingleton(client);
    const beforeSnapshot = pickSettingsSnapshot(current);
    const updated = await commissionSettingsRepo.update(client, current.id, data);
    const afterSnapshot = pickSettingsSnapshot(updated);
    const changes = diffSlabSettings(beforeSnapshot, afterSnapshot);

    if (changes.length) {
      await commissionSettingsHistoryRepo.archiveApplied(client, current.id);
      await commissionSettingsHistoryRepo.create(client, {
        commissionSettingsId: current.id,
        status: 'applied',
        changes,
        oldValue: beforeSnapshot,
        newValue: afterSnapshot,
        changedByUserId: user.userId,
      });
    }

    await client.query('COMMIT');
    return {
      unitSlabs: updated.unitSlabs,
      slabAppliesRetroactively: updated.slabAppliesRetroactively,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function getAdminSettingsHistory(user, query = {}) {
  await assertAdminCommissionAccess(user);
  const client = await pool.connect();
  try {
    const settings = await commissionSettingsRepo.getSingleton(client);
    const rows = await commissionSettingsHistoryRepo.listBySettingsId(client, settings.id, {
      limit: query.limit,
    });
    return {
      items: rows.map(mapHistoryRowToResponse),
    };
  } finally {
    client.release();
  }
}

async function listParticipants(user) {
  await assertAdminCommissionAccess(user);
  const client = await pool.connect();
  try {
    const settings = await commissionSettingsRepo.getSingleton(client);
    const eligibleDeptIds = settings.eligibleDepartmentIds || [];
    if (!eligibleDeptIds.length) {
      return { items: [] };
    }

    const rows = await commissionParticipantRepo.listUsersInEligibleDepartments(
      client,
      eligibleDeptIds
    );
    return {
      items: rows.map((r) => ({
        userId: normalizeId(r.user_id),
        firstName: r.first_name,
        lastName: r.last_name,
        email: r.email,
        departmentId: r.department_id != null ? normalizeId(r.department_id) : null,
        departmentName: r.department_name ?? null,
        participatesInCommission: r.participates_in_commission === true,
      })),
    };
  } finally {
    client.release();
  }
}

async function addParticipant(user, body = {}) {
  await assertAdminCommissionAccess(user);
  const canEdit = await hasPermission(user, RBAC_SECTIONS.COMMISSION_ADMIN, RBAC_ACTIONS.EDIT);
  if (!canEdit) throw validationError('Forbidden: cannot manage participants', 403);

  const userId = parseRouteId(body.user_id ?? body.userId);
  if (!userId || !isValidId(userId)) throw validationError('user_id is required');

  const client = await pool.connect();
  try {
    const settings = await commissionSettingsRepo.getSingleton(client);
    const profile = await loadUserProfile(client, userId);
    if (!profile) throw validationError('User not found', 404);
    if (!isDepartmentEligible(settings, profile.departmentId)) {
      throw validationError(
        'User must belong to a commission-eligible department before enrollment',
        400
      );
    }

    const row = await commissionParticipantRepo.upsertActive(client, userId, user.userId);
    return {
      userId: row.userId,
      isActive: row.isActive,
    };
  } finally {
    client.release();
  }
}

async function removeParticipant(user, targetUserId) {
  await assertAdminCommissionAccess(user);
  const canEdit = await hasPermission(user, RBAC_SECTIONS.COMMISSION_ADMIN, RBAC_ACTIONS.EDIT);
  if (!canEdit) throw validationError('Forbidden: cannot manage participants', 403);

  const client = await pool.connect();
  try {
    const row = await commissionParticipantRepo.deactivate(client, parseRouteId(targetUserId));
    return { userId: row.userId, isActive: row.isActive };
  } finally {
    client.release();
  }
}

module.exports = {
  getAccess,
  getMyCommission,
  getAdminSalespersonCommission,
  getAdminManagement,
  getCommissionDepartments,
  setCommissionDepartments,
  getAdminSettings,
  updateAdminSettings,
  getAdminSettingsHistory,
  listParticipants,
  addParticipant,
  removeParticipant,
};
