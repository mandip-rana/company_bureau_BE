const brochureFileRepo = require('../../database/repositories/brochure-file.repository');

const IPN_APPLICATION_AOS_KEY = 'ipn_application_aos';
const VIF_FORM_SENT_STAGE_KEY = 'vif_form_sent_ipn_application_aos';
const VIF_FORM_BROCHURE_FOLDER = 'aml-documents';
const VIF_FORM_PREFERRED_FILE_NAME = 'VIF Form.pdf';

const IPN_APPLICATION_VIF_FORM_SENT_EMAIL_SUBJECT = 'VIF Form – IPN Application';

/**
 * Resolve the public VIF form PDF from `brochure_files` (same folder as AML document uploads).
 */
async function resolveVifFormBrochureFile(dbClient) {
  const rows = await brochureFileRepo.listByFolder(dbClient, VIF_FORM_BROCHURE_FOLDER);
  if (!rows?.length) return null;

  const exact = rows.find((r) => String(r.fileName || '').trim() === VIF_FORM_PREFERRED_FILE_NAME);
  if (exact?.fileUrl) return exact;

  const vifNamed = rows.find((r) => /\bvif\b/i.test(String(r.fileName || '')));
  const pick = vifNamed || rows[0];
  return pick?.fileUrl ? pick : null;
}

function buildIpnApplicationVifFormSentEmailBody(clientName, vifFormUrl, vifFormFileName) {
  const name = clientName != null && String(clientName).trim() ? String(clientName).trim() : 'Client';
  const link =
    vifFormUrl != null && String(vifFormUrl).trim() ? String(vifFormUrl).trim() : '';
  const fileName =
    vifFormFileName != null && String(vifFormFileName).trim()
      ? String(vifFormFileName).trim()
      : VIF_FORM_PREFERRED_FILE_NAME;
  const vifFormLine = link
    ? `VIF Form: <a href="${link}" target="_blank" rel="noopener noreferrer">${fileName}</a>`
    : `VIF Form: ${fileName}`;

  return `Dear ${name},

Please find the VIF form at the link below. It needs to be completed in order to obtain your Identified Person Number (IPN). To proceed, please arrange for it to be completed and certified.

${vifFormLine}

To avoid delays, please follow the below instructions carefully:

Please complete Part A ensuring your details match your official ID and your date of birth is in DD/MM/YYYY format.
The form must be signed in wet ink (handwritten signature only).
The form must be witnessed at the time of signing, and you must present your ID to the witness.

Certification requirement:
The witness must complete either Part B OR Part C, depending on where you are signing:

Part B – if signed in Ireland (witnessed by a solicitor, commissioner for oaths, peace commissioner, or notary public)
Part C – if signed outside Ireland (must be witnessed and stamped by a notary public)

Please ensure the witness applies their official stamp/seal to the form.

Please return a scanned copy once completed so we can proceed with filing it with the CRO and obtaining the IPN.

If you have any questions, just let me know.

Kind regards,
Company Bureau – Formation Team`;
}

module.exports = {
  IPN_APPLICATION_AOS_KEY,
  VIF_FORM_SENT_STAGE_KEY,
  IPN_APPLICATION_VIF_FORM_SENT_EMAIL_SUBJECT,
  resolveVifFormBrochureFile,
  buildIpnApplicationVifFormSentEmailBody,
};
