/**
 * Maps formation_company_data.derived_flags (order-form JSON) into GET /clients/:id address payload.
 */

function pickStr(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function yesLike(v) {
  if (v == null || v === '') return false;
  const s = String(v).trim().toLowerCase();
  return ['yes', 'y', 'true', '1'].includes(s);
}

function mapStreetAddressObject(addr) {
  if (!addr || typeof addr !== 'object') {
    return {
      address_line_1: null,
      address_line_2: null,
      city: null,
      state: null,
      postal_code: null,
      country: null,
    };
  }
  return {
    address_line_1: pickStr(addr.street) ?? pickStr(addr.address_line_1) ?? pickStr(addr.addressLine1) ?? null,
    address_line_2: pickStr(addr.line2) ?? pickStr(addr.address_line_2) ?? pickStr(addr.addressLine2) ?? null,
    city: pickStr(addr.city) ?? null,
    state: pickStr(addr.state) ?? null,
    postal_code: pickStr(addr.zip) ?? pickStr(addr.eircode) ?? pickStr(addr.postal_code) ?? null,
    country: pickStr(addr.country) ?? null,
  };
}

function registeredOfficeAddressFromDerived(registeredOffice) {
  if (!registeredOffice || typeof registeredOffice !== 'object') return null;
  const direct = registeredOffice.address && typeof registeredOffice.address === 'object'
    ? registeredOffice.address
    : null;
  if (direct && Object.values(mapStreetAddressObject(direct)).some(Boolean)) {
    return mapStreetAddressObject(direct);
  }
  const mf =
    registeredOffice.mail_forwarding_to && typeof registeredOffice.mail_forwarding_to === 'object'
      ? registeredOffice.mail_forwarding_to
      : null;
  if (mf) return mapStreetAddressObject(mf);
  return null;
}

function mapConditionalFormationAddress(block, sameAsRegistered) {
  if (sameAsRegistered) {
    return {
      same_as_registered_address: true,
      address_line_1: null,
      address_line_2: null,
      city: null,
      state: null,
      postal_code: null,
      country: null,
    };
  }
  const addr =
    block?.address && typeof block.address === 'object'
      ? block.address
      : block && typeof block === 'object'
        ? block
        : null;
  return {
    same_as_registered_address: false,
    ...mapStreetAddressObject(addr),
  };
}

/**
 * @param {object|null} formation formation_company_data row (toRow shape)
 * @param {object|null} clientAddress flat client address from clients table (optional fallback)
 */
function mapFormationAddresses(formation, clientAddress = null) {
  const derived =
    formation?.derivedFlags && typeof formation.derivedFlags === 'object' ? formation.derivedFlags : {};
  const registeredOffice = derived.registered_office ?? null;
  const tradingBlock = derived.trading_address ?? null;
  const centralBlock = derived.central_admin_address ?? null;

  const registeredFromFormation = registeredOfficeAddressFromDerived(registeredOffice);
  const registered_address = registeredFromFormation || (clientAddress
    ? {
        address_line_1: pickStr(clientAddress.address_line_1) ?? null,
        address_line_2: pickStr(clientAddress.address_line_2) ?? null,
        city: pickStr(clientAddress.city) ?? null,
        state: pickStr(clientAddress.state) ?? null,
        postal_code: pickStr(clientAddress.postal_code) ?? null,
        country: pickStr(clientAddress.country) ?? null,
      }
    : {
        address_line_1: null,
        address_line_2: null,
        city: null,
        state: null,
        postal_code: null,
        country: null,
      });

  const tradingSameAs = yesLike(tradingBlock?.same_as_registered_office);
  const centralSameAs = yesLike(centralBlock?.same_as_registered_office);

  return {
    registered_address,
    trading_address: mapConditionalFormationAddress(tradingBlock, tradingSameAs),
    central_admin_address: mapConditionalFormationAddress(centralBlock, centralSameAs),
    registered_office_provider: pickStr(registeredOffice?.provider) ?? null,
    company_objects: pickStr(derived.company_objects) ?? null,
  };
}

module.exports = {
  mapFormationAddresses,
  mapStreetAddressObject,
};
