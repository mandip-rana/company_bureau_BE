/**
 * Outlook email storage: metadata + Graph refs only (no body/preview/snapshot in DB).
 */

function parseEnvBool(raw) {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(s)) return false;
  return null;
}

function isMetadataOnlyStorage() {
  const explicit = parseEnvBool(process.env.OUTLOOK_EMAIL_METADATA_ONLY);
  if (explicit !== null) return explicit;
  return process.env.NODE_ENV === 'production';
}

module.exports = {
  isMetadataOnlyStorage,
};
