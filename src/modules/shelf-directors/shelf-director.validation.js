function validateCreate(body) {
  const errors = [];
  const first =
    (body.first_name != null ? String(body.first_name) : body.firstName != null ? String(body.firstName) : '').trim();
  const last =
    (body.last_name != null ? String(body.last_name) : body.lastName != null ? String(body.lastName) : '').trim();
  if (!first) errors.push('first_name is required');
  if (!last) errors.push('last_name is required');
  const maxRaw = body.directorship_count ?? body.max_directorships ?? body.maxDirectorships;
  if (maxRaw !== undefined && maxRaw !== null && maxRaw !== '') {
    const n = Number(maxRaw);
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
      errors.push('directorship_count must be a non-negative integer');
    }
  }
  return { errors, firstName: first, lastName: last };
}

function validateUpdate(body) {
  const errors = [];
  const patch = {};
  if (body.first_name !== undefined || body.firstName !== undefined) {
    const v = String(body.first_name ?? body.firstName ?? '').trim();
    if (!v) errors.push('first_name cannot be empty');
    else patch.firstName = v;
  }
  if (body.last_name !== undefined || body.lastName !== undefined) {
    const v = String(body.last_name ?? body.lastName ?? '').trim();
    if (!v) errors.push('last_name cannot be empty');
    else patch.lastName = v;
  }
  const maxRaw = body.directorship_count ?? body.max_directorships ?? body.maxDirectorships;
  if (maxRaw !== undefined) {
    const n = Number(maxRaw);
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
      errors.push('directorship_count must be a non-negative integer');
    } else {
      patch.maxDirectorships = n;
    }
  }
  if (body.is_active !== undefined || body.isActive !== undefined) {
    const v = body.is_active ?? body.isActive;
    patch.isActive = v === true || v === 'true' || v === 1 || v === '1';
  }
  return { errors, patch };
}

module.exports = { validateCreate, validateUpdate };
