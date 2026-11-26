/**
 * Discover director / shareholder / UBO arrays from any normalized order-form meta shape.
 * Used by AML orchestration and formation extract — eligibility is DB-driven (`requires_aml`);
 * this module only resolves party data location in meta.
 */

const DIRECTOR_KEYS = ['directors'];
const SHAREHOLDER_KEYS = ['shareholders'];
const BENEFICIAL_OWNER_KEYS = ['beneficial_owners', 'beneficialOwners'];

const DOTTED_PARTY_PATHS = {
  directors: ['directors', 'company.directors'],
  shareholders: ['shareholders', 'company.shareholders'],
  beneficialOwners: [
    'beneficial_owners',
    'beneficialOwners',
    'company.beneficial_owners',
  ],
};

function getPathValue(obj, paths) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const path of paths) {
    const parts = String(path).split('.');
    let cur = obj;
    let ok = true;
    for (const p of parts) {
      if (cur == null || !Object.prototype.hasOwnProperty.call(cur, p)) {
        ok = false;
        break;
      }
      cur = cur[p];
    }
    if (ok && cur !== undefined) return cur;
  }
  return undefined;
}

function pickFirstNonEmptyPartyArray(...candidates) {
  for (const c of candidates) {
    if (Array.isArray(c) && c.length > 0) return c;
  }
  return [];
}

function isPlainObject(v) {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Depth-first scan for party arrays under any nested object (service blocks, legacy shapes).
 */
function scanNestedPartyArrays(meta, result, depth, maxDepth) {
  if (!isPlainObject(meta) || depth > maxDepth) return;
  for (const [key, value] of Object.entries(meta)) {
    if (key === 'directors' && Array.isArray(value) && value.length && !result.directors.length) {
      result.directors = value;
    } else if (
      key === 'shareholders' &&
      Array.isArray(value) &&
      value.length &&
      !result.shareholders.length
    ) {
      result.shareholders = value;
    } else if (
      (key === 'beneficial_owners' || key === 'beneficialOwners') &&
      Array.isArray(value) &&
      value.length &&
      !result.beneficialOwners.length
    ) {
      result.beneficialOwners = value;
    } else if (isPlainObject(value)) {
      scanNestedPartyArrays(value, result, depth + 1, maxDepth);
    }
  }
}

/**
 * @param {object|null|undefined} meta — normalized order-form meta_json
 * @param {{ maxDepth?: number }} [options]
 * @returns {{ directors: object[], shareholders: object[], beneficialOwners: object[] }}
 */
function collectPartyArraysFromOrderFormMeta(meta, options = {}) {
  const maxDepth = Number.isFinite(options.maxDepth) ? options.maxDepth : 4;
  const result = { directors: [], shareholders: [], beneficialOwners: [] };
  if (!isPlainObject(meta)) return result;

  for (const path of DOTTED_PARTY_PATHS.directors) {
    const val = getPathValue(meta, [path]);
    if (Array.isArray(val) && val.length > 0) {
      result.directors = val;
      break;
    }
  }
  for (const path of DOTTED_PARTY_PATHS.shareholders) {
    const val = getPathValue(meta, [path]);
    if (Array.isArray(val) && val.length > 0) {
      result.shareholders = val;
      break;
    }
  }
  for (const path of DOTTED_PARTY_PATHS.beneficialOwners) {
    const val = getPathValue(meta, [path]);
    if (Array.isArray(val) && val.length > 0) {
      result.beneficialOwners = val;
      break;
    }
  }

  scanNestedPartyArrays(meta, result, 0, maxDepth);
  return result;
}

/**
 * @param {object|null|undefined} extracted — `extractCompanyData` / formation persist payload
 */
function collectPartyArraysFromAmlExtracted(extracted) {
  const ex = extracted && typeof extracted === 'object' ? extracted : {};
  return {
    directors: pickFirstNonEmptyPartyArray(ex.directors),
    shareholders: pickFirstNonEmptyPartyArray(ex.shareholders),
    beneficialOwners: pickFirstNonEmptyPartyArray(ex.beneficialOwners, ex.beneficial_owners),
  };
}

/**
 * Merge revision + stored meta; keep non-empty party arrays from whichever side has data.
 */
function mergeOrderFormMetaPreservingPartyArrays(storedMeta, incomingMeta) {
  const stored = isPlainObject(storedMeta) ? storedMeta : {};
  const incoming = isPlainObject(incomingMeta) ? incomingMeta : {};
  const merged = { ...stored, ...incoming };

  const storedParties = collectPartyArraysFromOrderFormMeta(stored);
  const incomingParties = collectPartyArraysFromOrderFormMeta(incoming);

  const directors = pickFirstNonEmptyPartyArray(incomingParties.directors, storedParties.directors);
  const shareholders = pickFirstNonEmptyPartyArray(
    incomingParties.shareholders,
    storedParties.shareholders
  );
  const beneficialOwners = pickFirstNonEmptyPartyArray(
    incomingParties.beneficialOwners,
    storedParties.beneficialOwners
  );

  if (directors.length) merged.directors = directors;
  if (shareholders.length) merged.shareholders = shareholders;
  if (beneficialOwners.length) merged.beneficial_owners = beneficialOwners;

  return merged;
}

module.exports = {
  collectPartyArraysFromOrderFormMeta,
  collectPartyArraysFromAmlExtracted,
  mergeOrderFormMetaPreservingPartyArrays,
  pickFirstNonEmptyPartyArray,
  getPathValue,
};
