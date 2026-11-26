/**
 * Builds a flat Handlebars context for document templates from CRM entities + order form meta.
 * Field names align with typical template placeholders (company_name, director_list, etc.).
 */

const Handlebars = require('handlebars');

function pickStr(v) {
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

function formatLines(parts) {
  return parts.map((p) => pickStr(p)).filter(Boolean).join(', ');
}

function addressFromClient(client) {
  if (!client?.address || typeof client.address !== 'object') return '';
  const a = client.address;
  return formatLines([
    a.addressLine1,
    a.addressLine2,
    a.city,
    a.state,
    a.postalCode,
    a.country,
  ]);
}

/** Registered office string from order-form meta (several historical shapes). */
function registeredOfficeFromMeta(meta) {
  if (!meta || typeof meta !== 'object') return '';
  const ro = meta.registered_office || meta.registeredOffice;
  if (!ro || typeof ro !== 'object') return '';
  const a = ro.address || ro;
  if (typeof a !== 'object') return pickStr(ro);
  return formatLines([
    a.street,
    a.line1,
    a.line2,
    a.city,
    a.state,
    a.zip,
    a.postal_code,
    a.postcode,
    a.country,
  ]);
}

function directorDisplayName(d) {
  if (!d || typeof d !== 'object') return '';
  const fromParts = [pickStr(d.forename), pickStr(d.surname)].filter(Boolean).join(' ').trim();
  if (fromParts) return fromParts;
  return pickStr(d.name) || pickStr(d.full_name) || pickStr(d.director_name);
}

function directorsFromMeta(meta) {
  if (!meta || typeof meta !== 'object') return [];
  const raw = meta.directors || meta.company?.directors;
  return Array.isArray(raw) ? raw : [];
}

function proposedCompanyNameFromMeta(meta, client) {
  if (!meta || typeof meta !== 'object') {
    return pickStr(client?.companyName);
  }
  const nc = meta.new_company || meta.newCompany || {};
  return (
    pickStr(nc.first_choice_name) ||
    pickStr(nc.firstChoiceName) ||
    pickStr(nc.second_choice_name) ||
    pickStr(nc.secondChoiceName) ||
    pickStr(meta.company_name) ||
    pickStr(meta.companyName) ||
    pickStr(client?.companyName)
  );
}

function companyNameFromMeta(meta, client) {
  if (!meta || typeof meta !== 'object') {
    return pickStr(client?.companyName);
  }
  const nc = meta.new_company || meta.newCompany || {};
  return (
    pickStr(meta.company_name) ||
    pickStr(meta.companyName) ||
    pickStr(nc.first_choice_name) ||
    pickStr(nc.firstChoiceName) ||
    pickStr(client?.companyName)
  );
}

function groupCompaniesFromMeta(meta, client, service) {
  const raw = meta?.group_companies || meta?.groupCompanies;
  if (Array.isArray(raw) && raw.length) {
    return raw.map((row) => {
      if (!row || typeof row !== 'object') return { name: '', number: '' };
      return {
        name: pickStr(row.name) || pickStr(row.company_name),
        number: pickStr(row.number) || pickStr(row.company_number) || pickStr(row.registration_number),
      };
    });
  }
  const name = pickStr(client?.companyName);
  const number = pickStr(service?.companyNo);
  if (name || number) {
    return [{ name, number }];
  }
  return [];
}

function formatPreviewDate() {
  try {
    return new Intl.DateTimeFormat('en-IE', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * @param {object|null} order - orderRepo.toRow
 * @param {object|null} service - orderServiceRepo.toRow
 * @param {object|null} client - clientRepo.toRow
 * @param {object|null|undefined} meta - parsed meta_json_snapshot
 */
function buildDocumentTemplateContext(order, service, client, meta) {
  const directors = directorsFromMeta(meta);
  const directorNames = directors.map(directorDisplayName).filter(Boolean);
  const directorName = directorNames[0] || pickStr(client?.primaryContactName) || pickStr(client?.contactName) || '';
  const directorList = directorNames.length ? directorNames.join(', ') : directorName;

  const registeredOffice =
    registeredOfficeFromMeta(meta) || addressFromClient(client) || '—';

  const companyName = companyNameFromMeta(meta, client) || pickStr(client?.companyName) || '—';
  const proposedCompanyName = proposedCompanyNameFromMeta(meta, client) || companyName;
  const companyNumber = pickStr(service?.companyNo) || pickStr(meta?.company_number) || pickStr(meta?.companyNumber) || '—';

  return {
    company_name: companyName,
    registered_office: registeredOffice,
    company_number: companyNumber,
    director_list: directorList,
    director_name: directorName,
    proposed_company_name: proposedCompanyName,
    group_companies: groupCompaniesFromMeta(meta, client, service),
    date: formatPreviewDate(),
    order_code: pickStr(order?.orderCode),
    client_code: pickStr(client?.clientCode),
    service_name: pickStr(service?.serviceName),
  };
}

/**
 * @param {string} html
 * @param {Record<string, unknown>} context
 * @returns {string}
 */
function renderTemplateHtml(html, context) {
  const source = html == null ? '' : String(html);
  if (!source.trim()) return '';
  try {
    const compiled = Handlebars.compile(source, { strict: false, noEscape: false });
    return compiled(context || {});
  } catch (err) {
    return source;
  }
}

module.exports = {
  buildDocumentTemplateContext,
  renderTemplateHtml,
};
