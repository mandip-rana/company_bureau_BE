const { normalizeIds } = require('../../shared/utils/id.util.js');
const { normalizeSlabs } = require('./commission-calculation.util');

function validateSetDepartments(body = {}) {
  const errors = [];
  const src = body && typeof body === 'object' ? body : {};
  const raw = src.department_ids ?? src.departmentIds ?? src.eligible_department_ids;

  if (raw === undefined) {
    errors.push('department_ids is required');
    return { data: {}, errors };
  }
  if (!Array.isArray(raw)) {
    errors.push('department_ids must be an array');
    return { data: {}, errors };
  }
  if (!raw.length) {
    errors.push('At least one department must be selected');
    return { data: {}, errors };
  }

  return { data: { departmentIds: normalizeIds(raw) }, errors };
}

function validateUpdateSettings(body = {}) {
  const errors = [];
  const src = body && typeof body === 'object' ? body : {};
  const data = {};

  const slabs = src.unit_slabs ?? src.unitSlabs;
  if (slabs !== undefined) {
    if (!Array.isArray(slabs)) {
      errors.push('unit_slabs must be an array');
    } else {
      data.unitSlabs = normalizeSlabs(slabs);
    }
  }

  const retro = src.slab_applies_retroactively ?? src.slabAppliesRetroactively;
  if (retro !== undefined) {
    data.slabAppliesRetroactively =
      retro === true || String(retro).toLowerCase() === 'true';
  }

  return { data, errors };
}

module.exports = {
  validateSetDepartments,
  validateUpdateSettings,
};
