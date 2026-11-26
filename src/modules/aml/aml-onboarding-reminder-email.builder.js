/**
 * HTML reminder for scheduled manual AML onboarding follow-ups (cron only).
 */

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildReminderEmailHtml({ clientName, flags }) {
  const name = escapeHtml(clientName || 'Client');
  const { aml, asm, vif, corp, rel } = flags || {};
  const corporateShareholder = corp === true;
  const bullets = [];
  if (aml) {
    bullets.push(
      '<p>• Complete your AML verification using the secure link provided.</p>'
    );
  }
  if (asm) {
    bullets.push('<p>• Complete the client risk assessment questionnaire.</p>');
  }
  if (vif) {
    bullets.push('<p>• Fill out the Verification Information Form (VIF).</p>');
  }
  if (corporateShareholder) {
    bullets.push('<p>• Provide the Corporate Shareholder Letter documentation.</p>');
  }
  if (rel) {
    bullets.push('<p>• Review and sign the Reliance Letter template.</p>');
  }
  const dynamicBlock = bullets.length ? `\n    ${bullets.join('\n    ')}\n` : '\n';

  return `<!DOCTYPE html>
<html>
  <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
    
    <p>Hi ${name},</p>

    <p>This is a friendly reminder to complete your pending onboarding steps.</p>

    <p>
      To proceed with your request, please ensure that all required verification
      and documentation steps are completed at your earliest convenience.
    </p>

    <!-- Dynamic sections -->${dynamicBlock}
    <p>
      If you have already completed these steps, please disregard this message.
    </p>

    <p>
      If you need any assistance, feel free to reach out to us.
    </p>

    <p>Kind regards,<br/>Formation Team</p>

  </body>
</html>`;
}

function reminderSubjectLine() {
  return 'Reminder: Complete your pending onboarding steps';
}

function htmlToPlainReminder(clientName, flags) {
  const parts = [buildReminderEmailHtml({ clientName, flags }).replace(/<[^>]+>/g, ' ')];
  return parts[0].replace(/\s+/g, ' ').trim();
}

module.exports = {
  buildReminderEmailHtml,
  reminderSubjectLine,
  htmlToPlainReminder,
};
