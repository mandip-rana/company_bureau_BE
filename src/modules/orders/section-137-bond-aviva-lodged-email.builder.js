const APPLICATION_LODGED_WITH_AVIVA_STAGE_KEY =
  'application_lodge_with_aviva_section_137_bond_aos';

const SECTION_137_BOND_AVIVA_LODGED_EMAIL_SUBJECT =
  'Non-EEA Director Bond Application Submitted to Aviva';

function resolveSection137BondAvivaSentToContact() {
  const name = String(process.env.SECTION_137_BOND_AVIVA_SENT_TO_NAME || 'Dylan Roche').trim();
  const email = String(
    process.env.SECTION_137_BOND_AVIVA_SENT_TO_EMAIL || 'dylan.roche@aviva.com'
  ).trim();
  const display = [name, email].filter(Boolean).join(' - ');
  return {
    sent_to_name: name || null,
    sent_to_email: email || null,
    sent_to: display || null,
  };
}

function escapeHtmlAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildSection137BondAvivaLodgedEmailBody(clientName) {
  const name = clientName != null && String(clientName).trim() ? String(clientName).trim() : 'Client';

  const text = `Dear ${name},

We confirm that your Non-EEA Director Bond application has now been submitted to Aviva for processing.

We will monitor the application and keep you informed of any updates. Once the bond has been issued, we will proceed with the necessary CRO filing and provide you with confirmation.

Please note that processing times are subject to Aviva's review and approval procedures.

If you have any questions, please do not hesitate to contact us.

Kind regards,
Company Bureau - COSEC Team`;

  const html = `Dear ${escapeHtmlAttr(name)},<br><br>
We confirm that your Non-EEA Director Bond application has now been submitted to Aviva for processing.<br><br>
We will monitor the application and keep you informed of any updates. Once the bond has been issued, we will proceed with the necessary CRO filing and provide you with confirmation.<br><br>
Please note that processing times are subject to Aviva's review and approval procedures.<br><br>
If you have any questions, please do not hesitate to contact us.<br><br>
Kind regards,<br>
Company Bureau - COSEC Team`;

  return { text, html };
}

function composeSection137BondAvivaLodgedEmailPackage(clientName) {
  const { text, html } = buildSection137BondAvivaLodgedEmailBody(clientName);
  const sentTo = resolveSection137BondAvivaSentToContact();

  return {
    subject: SECTION_137_BOND_AVIVA_LODGED_EMAIL_SUBJECT,
    message: text,
    message_body: html,
    message_text: text,
    ...sentTo,
  };
}

module.exports = {
  APPLICATION_LODGED_WITH_AVIVA_STAGE_KEY,
  SECTION_137_BOND_AVIVA_LODGED_EMAIL_SUBJECT,
  resolveSection137BondAvivaSentToContact,
  buildSection137BondAvivaLodgedEmailBody,
  composeSection137BondAvivaLodgedEmailPackage,
};
