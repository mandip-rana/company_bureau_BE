/**
 * Map CRM client row → Gravity / order-form "Your Details" prefill shapes.
 */

function splitContactName(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return { forename: null, surname: null };
  if (parts.length === 1) return { forename: parts[0], surname: null };
  return { forename: parts[0], surname: parts.slice(1).join(' ') };
}

function buildAddressBlock(clientRow) {
  const addr = clientRow?.address && typeof clientRow.address === 'object' ? clientRow.address : {};
  return {
    street: addr.addressLine1 ?? null,
    line2: addr.addressLine2 ?? null,
    city: addr.city ?? null,
    state: addr.state ?? null,
    zip: addr.postalCode ?? null,
    country: addr.country ?? null,
  };
}

/**
 * @param {object|null} clientRow - row from client.repository `toRow`
 */
function buildOrderFormPrefillFromClient(clientRow) {
  if (!clientRow) return null;

  const name = clientRow.contactName ?? null;
  const companyName = clientRow.companyName ?? null;
  const email = clientRow.email ?? null;
  const phone = clientRow.phone ?? null;
  const address = buildAddressBlock(clientRow);
  const { forename, surname } = splitContactName(name);

  const flat = {
    name,
    company_name: companyName,
    email,
    phone,
    address: address.street,
    address_line_1: address.street,
    address_line_2: address.line2,
    city: address.city,
    county: address.state,
    eircode: address.zip,
    postal_code: address.zip,
    country: address.country,
  };

  const detailsBlock = {
    name,
    forename,
    surname,
    email,
    phone,
    company_name: companyName,
    address,
  };

  return {
    client_id: clientRow.id,
    prefill: flat,
    your_details: detailsBlock,
    client_details: detailsBlock,
  };
}

module.exports = {
  buildOrderFormPrefillFromClient,
};
