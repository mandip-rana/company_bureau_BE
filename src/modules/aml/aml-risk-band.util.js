const AML_RISK_LOW = 'low';
const AML_RISK_MEDIUM = 'medium';
const AML_RISK_HIGH = 'high';

/**
 * Map AML HQ client payload to low | medium | high (same rules as order incorporation sync).
 */
function detectAmlRiskBand(remoteClient) {
  const rc = remoteClient && typeof remoteClient === 'object' ? remoteClient : {};
  const lvlRaw =
    rc.riskLevel ??
    rc.risk_level ??
    rc.client?.riskLevel ??
    rc.client?.risk_level ??
    rc.risk?.level ??
    null;
  const lvl = String(lvlRaw || '')
    .trim()
    .toLowerCase();
  if (lvl.includes('high')) return AML_RISK_HIGH;
  if (lvl.includes('low')) return AML_RISK_LOW;
  if (lvl.includes('med')) return AML_RISK_MEDIUM;

  const scoreRaw =
    rc.riskScore ??
    rc.risk_score ??
    rc.client?.riskScore ??
    rc.client?.risk_score ??
    rc.risk?.score ??
    null;
  if (scoreRaw != null && scoreRaw !== '') {
    const s = String(scoreRaw).trim().toLowerCase();
    if (s === 'high' || s === 'h') return AML_RISK_HIGH;
    if (s === 'low' || s === 'l') return AML_RISK_LOW;
    if (s === 'medium' || s === 'med' || s === 'm') return AML_RISK_MEDIUM;
    const n = Number(s);
    if (Number.isFinite(n)) {
      if (n >= 70) return AML_RISK_HIGH;
      if (n <= 30) return AML_RISK_LOW;
      return AML_RISK_MEDIUM;
    }
  }
  return AML_RISK_MEDIUM;
}

module.exports = {
  AML_RISK_LOW,
  AML_RISK_MEDIUM,
  AML_RISK_HIGH,
  detectAmlRiskBand,
};
