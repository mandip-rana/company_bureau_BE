const {
  ALL_READYMADE_COMPANY_STATUSES,
  normalizeReadymadeCompanyStatus,
} = require('./readymade-company-status.constants');

function parseDateOnly(val) {
  if (val == null || val === '') return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString().slice(0, 10);
}

function validateCreate(body) {
  const errors = [];
  const name = String(body.company_name ?? body.companyName ?? '').trim();
  if (!name) errors.push('company_name is required');
  const status = normalizeReadymadeCompanyStatus(body.company_status ?? body.companyStatus);
  if (!status) {
    errors.push(
      `company_status must be one of: ${ALL_READYMADE_COMPANY_STATUSES.join(', ')}`
    );
  }
  const directorId = body.director_id ?? body.directorId;
  const inc = parseDateOnly(body.incorporation_date ?? body.incorporationDate);
  if (inc === undefined) errors.push('incorporation_date is invalid');
  const sold = parseDateOnly(body.date_sold ?? body.dateSold);
  if (sold === undefined) errors.push('date_sold is invalid');
  return {
    errors,
    data: {
      companyName: name,
      companyStatus: status,
      incorporationDate: inc === undefined ? null : inc,
      companyNumber:
        body.company_number != null || body.companyNumber != null
          ? String(body.company_number ?? body.companyNumber).trim() || null
          : null,
      companyType:
        body.company_type != null || body.companyType != null
          ? String(body.company_type ?? body.companyType).trim() || null
          : null,
      notes: body.notes != null ? String(body.notes) : null,
      directorId: directorId != null && directorId !== '' ? String(directorId) : null,
      shareholder: body.shareholder != null ? String(body.shareholder) : null,
      rbo: body.rbo != null ? String(body.rbo) : null,
      dateSold: sold === undefined ? null : sold,
    },
  };
}

function validateUpdate(body) {
  const errors = [];
  const patch = {};
  if (body.company_name !== undefined || body.companyName !== undefined) {
    const v = String(body.company_name ?? body.companyName ?? '').trim();
    if (!v) errors.push('company_name cannot be empty');
    else patch.companyName = v;
  }
  if (body.company_status !== undefined || body.companyStatus !== undefined) {
    const status = normalizeReadymadeCompanyStatus(body.company_status ?? body.companyStatus);
    if (!status) {
      errors.push(
        `company_status must be one of: ${ALL_READYMADE_COMPANY_STATUSES.join(', ')}`
      );
    } else {
      patch.companyStatus = status;
    }
  }
  const incKey = body.incorporation_date !== undefined || body.incorporationDate !== undefined;
  if (incKey) {
    const inc = parseDateOnly(body.incorporation_date ?? body.incorporationDate);
    if (inc === undefined) errors.push('incorporation_date is invalid');
    else patch.incorporationDate = inc;
  }
  const numKey = body.company_number !== undefined || body.companyNumber !== undefined;
  if (numKey) {
    patch.companyNumber = String(body.company_number ?? body.companyNumber ?? '').trim() || null;
  }
  const typeKey = body.company_type !== undefined || body.companyType !== undefined;
  if (typeKey) {
    patch.companyType = String(body.company_type ?? body.companyType ?? '').trim() || null;
  }
  if (body.notes !== undefined) patch.notes = body.notes == null ? null : String(body.notes);
  if (body.director_id !== undefined || body.directorId !== undefined) {
    const v = body.director_id ?? body.directorId;
    patch.directorId = v != null && v !== '' ? String(v) : null;
  }
  if (body.shareholder !== undefined) patch.shareholder = body.shareholder == null ? null : String(body.shareholder);
  if (body.rbo !== undefined) patch.rbo = body.rbo == null ? null : String(body.rbo);
  const soldKey = body.date_sold !== undefined || body.dateSold !== undefined;
  if (soldKey) {
    const sold = parseDateOnly(body.date_sold ?? body.dateSold);
    if (sold === undefined) errors.push('date_sold is invalid');
    else patch.dateSold = sold;
  }
  return { errors, patch };
}

module.exports = { validateCreate, validateUpdate };
