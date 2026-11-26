const RELIANCE_LETTER_STATUS_LABELS = {
  pending: 'Pending',
  submitted: 'Submitted',
  under_review: 'In Review',
  approved: 'Approved',
  rejected: 'Rejected',
};

function mapRelianceLetterStatusLabel(status) {
  if (status == null || String(status).trim() === '') return null;
  const key = String(status).trim().toLowerCase();
  return RELIANCE_LETTER_STATUS_LABELS[key] ?? String(status).trim();
}

/** CRM client profile: submitted onboarding forms show as In Review (not Submitted). */
function mapOnboardingFormStatusLabel(status) {
  if (status == null || String(status).trim() === '') return null;
  const key = String(status).trim().toLowerCase();
  if (key === 'submitted') return 'In Review';
  return mapRelianceLetterStatusLabel(status);
}

module.exports = {
  RELIANCE_LETTER_STATUS_LABELS,
  mapRelianceLetterStatusLabel,
  mapOnboardingFormStatusLabel,
};
