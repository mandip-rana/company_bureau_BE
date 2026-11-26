/**
 * Maps formation_company_data.directors / shareholders JSON into GET /clients/:id officers payload.
 */

function pickStr(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function isCorporateShareholder(s) {
  if (s == null || typeof s !== 'object') return false;
  if (s.is_corporate === true || s.isCorporate === true) return true;
  const typeStr = pickStr(s.type)?.toLowerCase();
  if (typeStr && typeStr !== 'individual') return true;
  const n = String(s.name || s.full_name || '').toLowerCase();
  return /\b(ltd|limited|plc|llp|inc\.?|corp|company)\b/i.test(n);
}

function displayDob(src) {
  const raw = src?.date_of_birth ?? src?.dateOfBirth ?? src?.dob;
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const [y, mo, d] = s.slice(0, 10).split('-').map(Number);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    }
  }
  return s;
}

function directorAddressParts(d) {
  const ra = d.residential_address && typeof d.residential_address === 'object' ? d.residential_address : {};
  return {
    address_line_1: pickStr(d.address_line_1) ?? pickStr(ra.street) ?? null,
    address_line_2: pickStr(d.address_line_2) ?? pickStr(ra.line2) ?? null,
    city: pickStr(d.address_town ?? d.address_city ?? d.city) ?? pickStr(ra.city) ?? null,
    state: pickStr(d.address_state ?? d.state ?? d.county) ?? pickStr(ra.state) ?? null,
    postal_code: pickStr(d.address_zip ?? d.address_eircode ?? d.postal_code ?? d.eircode) ?? pickStr(ra.zip) ?? null,
    country: pickStr(d.address_country) ?? pickStr(ra.country) ?? null,
  };
}

function shareholderAddressParts(s) {
  const addr = s.address && typeof s.address === 'object' ? s.address : {};
  return {
    address_line_1: pickStr(s.address_line_1) ?? pickStr(addr.street) ?? null,
    address_line_2: pickStr(s.address_line_2) ?? pickStr(addr.line2) ?? null,
    city: pickStr(s.address_city ?? s.city) ?? pickStr(addr.city) ?? null,
    state: pickStr(s.address_state ?? s.state) ?? pickStr(addr.state) ?? null,
    postal_code: pickStr(s.address_zip ?? s.postal_code ?? s.eircode) ?? pickStr(addr.zip) ?? null,
    country: pickStr(s.address_country) ?? pickStr(addr.country) ?? null,
  };
}

function directorName(d) {
  const parts = [d.forename, d.surname].filter(Boolean);
  if (parts.length) return parts.join(' ').trim();
  return pickStr(d.name);
}

function idDocNumber(row) {
  return pickStr(
    row.pps_number ??
      row.ppsn ??
      row.ipn ??
      row.rbo ??
      row.ppsn_number ??
      row.ipn_number ??
      row.rbo_number
  );
}

function mapDirector(d) {
  if (!d || typeof d !== 'object') return null;
  const addr = directorAddressParts(d);
  return {
    name: directorName(d) || null,
    date_of_birth: displayDob(d),
    ppsn_ipn: idDocNumber(d),
    nationality: pickStr(d.nationality ?? d.country),
    ...addr,
  };
}

function shareholderName(s) {
  if (isCorporateShareholder(s)) {
    return (
      pickStr(s.corporate_signing_person) ??
      pickStr(s.company_name) ??
      pickStr(s.full_name) ??
      pickStr(s.name)
    );
  }
  return pickStr(s.full_name) ?? pickStr(s.name) ?? pickStr(s.company_name);
}

function shareCount(s) {
  const raw =
    s?.number_of_shares ??
    s?.num_shares ??
    s?.shares ??
    s?.shares_held ??
    s?.no_of_shares ??
    s?.share_count ??
    s?.quantity;
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  if (Number.isFinite(n)) return String(n);
  return pickStr(raw);
}

function shareClass(s) {
  return pickStr(
    s.class_of_share ?? s.class_of_shares ?? s.share_class ?? s.shareClass ?? s.class ?? s.share_type
  );
}

function mapShareholder(s) {
  if (!s || typeof s !== 'object') return null;
  const addr = shareholderAddressParts(s);
  return {
    name: shareholderName(s),
    date_of_birth: displayDob(s),
    ppsn_ipn: idDocNumber(s),
    nationality: pickStr(s.nationality ?? s.country),
    ...addr,
    number_of_shares: shareCount(s),
    class_of_share: shareClass(s),
  };
}

function mapBeneficialOwner(bo) {
  if (!bo || typeof bo !== 'object') return null;
  const addr = shareholderAddressParts(bo);
  return {
    name: pickStr(bo.full_name) ?? pickStr(bo.name),
    date_of_birth: displayDob(bo),
    ppsn_ipn: idDocNumber(bo),
    nationality: pickStr(bo.nationality ?? bo.country),
    extent_of_control: pickStr(bo.extent_of_control_pct ?? bo.extent_of_control),
    nature_of_control: pickStr(bo.nature_of_control),
    ...addr,
  };
}

function yesLikeBeneficialOwnerFlag(v) {
  if (v == null || v === '') return false;
  const s = String(v).trim().toLowerCase();
  return ['yes', 'y', 'true', '1'].includes(s);
}

function mapFormationToOfficers(formation) {
  if (!formation) {
    return { directors: [], shareholders: [], beneficial_owners: [] };
  }
  const dirRaw = Array.isArray(formation.directors) ? formation.directors : [];
  const shRaw = Array.isArray(formation.shareholders) ? formation.shareholders : [];
  const boRaw = Array.isArray(formation.beneficialOwners)
    ? formation.beneficialOwners
    : Array.isArray(formation.beneficial_owners)
      ? formation.beneficial_owners
      : [];

  const directors = dirRaw.map(mapDirector).filter(Boolean);
  const shareholders = shRaw.map(mapShareholder).filter(Boolean);
  let beneficial_owners = boRaw.map(mapBeneficialOwner).filter(Boolean);
  if (!beneficial_owners.length) {
    beneficial_owners = shRaw
      .filter((s) => s && yesLikeBeneficialOwnerFlag(s.is_beneficial_owner))
      .map((s) => {
        const mapped = mapShareholder(s);
        if (!mapped) return null;
        const { number_of_shares: _n, class_of_share: _c, ...rest } = mapped;
        return {
          ...rest,
          extent_of_control: pickStr(s.shareholding_percent ?? s.extent_of_control_pct ?? s.extent_of_control),
          nature_of_control: pickStr(s.nature_of_control) ?? 'Shares',
        };
      })
      .filter(Boolean);
  }

  return { directors, shareholders, beneficial_owners };
}

module.exports = {
  mapFormationToOfficers,
};
