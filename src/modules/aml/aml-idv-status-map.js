/**
 * Map AML HQ party / IDV session status strings to aml_idv_sessions.status values.
 */
function mapRemoteIdvStatusToLocal(amlStatusRaw) {
  const s = String(amlStatusRaw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
  if (!s) return 'in_progress';
  if (['completed', 'complete'].includes(s)) return 'completed';
  if (['failed', 'cancelled', 'canceled', 'rejected', 'fail'].includes(s)) return 'failed';
  if (['awaiting_review', 'pending_review', 'in_review'].includes(s)) return 'awaiting_review';
  if (['inprogress', 'in_progress', 'started'].includes(s)) return 'in_progress';
  if (s === 'pending') return 'pending';
  return 'in_progress';
}

function pickPartyIdvSessionStatus(remoteParty) {
  if (!remoteParty || typeof remoteParty !== 'object') return '';
  const v =
    remoteParty.idvSessionStatus ??
    remoteParty.IdvSessionStatus ??
    remoteParty.idVSessionStatus ??
    '';
  return v != null ? String(v) : '';
}

function pickPartyIdvSessionResult(remoteParty) {
  if (!remoteParty || typeof remoteParty !== 'object') return null;
  const v = remoteParty.idvSessionResult ?? remoteParty.IdvSessionResult ?? remoteParty.idVSessionResult;
  if (v == null || v === '') return null;
  return String(v);
}

function pickPartyIdvSessionId(remoteParty) {
  if (!remoteParty || typeof remoteParty !== 'object') return null;
  const v = remoteParty.idvSessionId ?? remoteParty.IdvSessionId ?? remoteParty.idVSessionId;
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

module.exports = {
  mapRemoteIdvStatusToLocal,
  pickPartyIdvSessionStatus,
  pickPartyIdvSessionResult,
  pickPartyIdvSessionId,
};
