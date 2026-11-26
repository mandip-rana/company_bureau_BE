const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ALLOWED_CLIENT_TYPES = ['Standard Client', 'One-off Client', 'Ongoing Client', 'PA Client'];

function validateCreateClient(body) {
  const errors = [];
  if (!body.company_name || typeof body.company_name !== 'string' || !body.company_name.trim()) {
    errors.push('company_name is required');
  }
  if (!body.company_type || typeof body.company_type !== 'string' || !body.company_type.trim()) {
    errors.push('company_type is required');
  }
  if (!body.client_type || typeof body.client_type !== 'string') {
    errors.push('client_type is required');
  } else if (!ALLOWED_CLIENT_TYPES.includes(body.client_type.trim())) {
    errors.push(`client_type must be one of: ${ALLOWED_CLIENT_TYPES.join(', ')}`);
  }
  const contactName = body.contact?.name ?? body.contact_name;
  const contactEmail = body.contact?.email ?? body.email;

  if (!contactName || typeof contactName !== 'string' || !contactName.trim()) {
    errors.push('contact_name is required');
  }
  if (!contactEmail || typeof contactEmail !== 'string' || !contactEmail.trim()) {
    errors.push('email is required');
  } else if (!EMAIL_REGEX.test(contactEmail.trim())) {
    errors.push('email must be a valid email address');
  }
  return errors;
}

function validateUpdateClient(body) {
  const errors = [];
  const b = body && typeof body === 'object' ? body : {};
  if (
    b.client_type !== undefined &&
    !ALLOWED_CLIENT_TYPES.includes(String(b.client_type).trim())
  ) {
    errors.push(`client_type must be one of: ${ALLOWED_CLIENT_TYPES.join(', ')}`);
  }
  const contactEmail =
    b.contact?.email ?? b.business_email ?? b.businessEmail ?? b.email;
  if (contactEmail !== undefined && contactEmail !== null && String(contactEmail).trim()) {
    if (!EMAIL_REGEX.test(String(contactEmail).trim())) {
      errors.push('business_email must be a valid email address');
    }
  }
  const incorporationRaw =
    b.incorporation_date ?? b.incorporationDate ?? b.date_of_incorporation ?? b.dateOfIncorporation;
  if (
    incorporationRaw !== undefined &&
    incorporationRaw !== null &&
    String(incorporationRaw).trim() !== '' &&
    !/^\d{4}-\d{2}-\d{2}$/.test(String(incorporationRaw).trim()) &&
    !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(String(incorporationRaw).trim())
  ) {
    const d = new Date(String(incorporationRaw).trim());
    if (Number.isNaN(d.getTime())) {
      errors.push('incorporation_date must be a valid date (YYYY-MM-DD or DD/MM/YYYY)');
    }
  }
  return errors;
}

function validateRegisteredCompanyName(body) {
  const errors = [];
  const b = body && typeof body === 'object' ? body : {};
  const raw =
    b.registered_company_name ??
    b.company_name ??
    b.registeredCompanyName ??
    b.companyName;
  if (raw == null || typeof raw !== 'string' || !String(raw).trim()) {
    errors.push('registered_company_name (or company_name) is required');
  }
  return errors;
}

function validateUpdatePaClientProfile(body) {
  const errors = [];
  const b = body && typeof body === 'object' ? body : {};

  const lockedFields = [
    ['client_type', 'clientType'],
    ['business_email', 'businessEmail'],
    ['email'],
    ['client_since', 'clientSince'],
  ];
  for (const keys of lockedFields) {
    if (keys.some((k) => Object.prototype.hasOwnProperty.call(b, k))) {
      errors.push(`${keys[0]} cannot be updated via PA client profile`);
    }
  }
  if (b.contact && Object.prototype.hasOwnProperty.call(b.contact, 'email')) {
    errors.push('business_email cannot be updated via PA client profile');
  }

  const statusRaw = b.client_status ?? b.clientStatus;
  if (statusRaw !== undefined && statusRaw !== null && String(statusRaw).trim() !== '') {
    const s = String(statusRaw).trim().toLowerCase();
    if (s !== 'active' && s !== 'inactive') {
      errors.push('client_status must be Active or Inactive');
    }
  }

  return errors;
}

function resolveUpdateClientValidation(body) {
  const b = body && typeof body === 'object' ? body : {};
  const { isPaClientProfilePayloadShape } = require('../pa-clients/pa-onboarding-client.mapper');
  if (isPaClientProfilePayloadShape(b)) {
    return validateUpdatePaClientProfile(b);
  }
  return validateUpdateClient(b);
}

module.exports = {
  validateCreateClient,
  validateUpdateClient,
  validateUpdatePaClientProfile,
  resolveUpdateClientValidation,
  validateRegisteredCompanyName,
  ALLOWED_CLIENT_TYPES,
};
