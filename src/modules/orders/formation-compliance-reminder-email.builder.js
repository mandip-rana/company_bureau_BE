/**
 * Client-facing formation compliance reminder emails (cron, SES).
 */

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function websiteBase() {
  const raw =
    process.env.FORMATION_REMINDER_WEBSITE_URL ||
    process.env.FRONTEND_URL ||
    'https://www.companybureau.ie';
  return String(raw).trim().replace(/\/+$/, '');
}

function rboOrderUrl() {
  return process.env.FORMATION_REMINDER_RBO_ORDER_URL;
}

function firstAnnualReturnOrderUrl() {
  return process.env.FORMATION_REMINDER_FIRST_AR_ORDER_URL;
}

function cosecServiceOrderUrl() {
  return process.env.FORMATION_REMINDER_COSEC_ORDER_URL;
}

function rboBlogUrl() {
  return process.env.FORMATION_REMINDER_RBO_BLOG_URL;
}

function buildRboFilingReminderHtml({ clientName, companyName }) {
  const name = escapeHtml(clientName || '');
  const company = escapeHtml(companyName || 'your company');
  const orderUrl = escapeHtml(rboOrderUrl());
  const blogUrl = escapeHtml(rboBlogUrl());

  return `<!DOCTYPE html>
<html>
  <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
    <p>Dear ${name || 'Client'},</p>
    <p>This is a courtesy email regarding the company &lsquo;${company}&rsquo; which we incorporated for you 3 months ago.</p>
    <p>As you may be aware, all Irish companies are legally obliged to file their beneficial owner/s details with the Central Register of Beneficial Ownership (RBO) within 5 months of incorporation. This statutory requirement was brought in as part of the 4th EU Anti-Money Laundering Directive (AML4D).</p>
    <p>If you have already taken the necessary steps, please disregard this email. But should you require assistance, Company Bureau can make this submission on your company&rsquo;s behalf for a discounted fee of &euro;110+VAT. Order this service on our website and enter the coupon code &lsquo;rbo40&rsquo;. <a href="${orderUrl}">Click here to order</a>.</p>
    <p>If you have not yet taken action, we strongly recommend that you do not delay in making this submission in advance of the deadline, as failure to file this on time may result in large fines or even prosecution. If you are opening a bank account, the bank will require this filing to be done before they will on-board you as a client.</p>
    <p>More information on how to identify beneficial owners can be found in our blog post <a href="${blogUrl}">here</a>.</p>
    <p>If you would like assistance with any of the above, or if you have any questions please do not hesitate to contact us.</p>
    <p>Best regards,<br/>The Company Secretarial Team</p>
  </body>
</html>`;
}

function buildFirstAnnualReturnReminderHtml({ clientName, companyName }) {
  const name = escapeHtml(clientName || '');
  const company = escapeHtml(companyName || 'your company');
  const arUrl = escapeHtml(firstAnnualReturnOrderUrl());
  const cosecUrl = escapeHtml(cosecServiceOrderUrl());

  return `<!DOCTYPE html>
<html>
  <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
    <p>Dear ${name || 'Client'},</p>
    <p>I am mailing you regarding the company &lsquo;${company}&rsquo; which we incorporated for you almost 6 months ago.</p>
    <p>Please note your company is now legally obliged to file an Annual Return with the Companies Registration Office (CRO) which is due exactly 6 months after the date of incorporation (56 days to file from this date) regardless of whether the company has begun to trade or not. Failure to make this return on time will result in substantial Penalty Fees from the CRO which start at &euro;100.00 and accrue at &euro;3.00 a day for every day that it is late.</p>
    <p>Company Bureau can assist you with this statutory requirement. Our fee for the preparation and filing of the Annual Return is only &euro;110+VAT (&euro;155.30 including VAT and filing fee). <a href="${arUrl}">Order Now</a></p>
    <p>Company Bureau also offers an Annual Company Secretarial and Compliance Service which we would highly recommend. This package takes care of the following:</p>
    <ul>
      <li>Looking after all Company Secretarial matters* e.g. miscellaneous changes in directors, registered office, shareholders, increase in share capital</li>
      <li>Notification, Preparation &amp; Filing of the Companies Registration Office (CRO) Annual Return every year</li>
      <li>Holding, updating and maintaining the 7 statutory registers and minute book.</li>
      <li>Preparation of AGM Proxy Forms and minutes</li>
      <li>Keeping of AGM, EGM and Directors minutes with register</li>
      <li>Safe-keeping of Company Seal (if required)</li>
      <li>2.5 hours of company secretary time included</li>
      <li>Monitoring of company on CORE system (protects against fraud)</li>
    </ul>
    <p>Ensuring the company secretarial duties of a company are followed correctly is vital for good Corporate Governance. Our professional fee for this service is only &euro;450+VAT per Annum (&euro;595+VAT to include corporate company secretary). This package will help ensure that you meet your obligations as a Company Director and avoid running into penalties, and also leave you free to concentrate on growing and running your business. <a href="${cosecUrl}">Order Now</a></p>
    <p>If you have already signed to our annual company secretarial service, we will be taking care of this annual return requirement for you automatically.</p>
    <p>If you would like assistance with any of the above, or if you have any questions please do not hesitate to contact me.</p>
    <p>Best regards,<br/>The Company Secretarial Team</p>
  </body>
</html>`;
}

function rboFilingReminderSubject(companyName) {
  const c = String(companyName || 'your company').trim();
  return `RBO filing reminder — ${c}`;
}

function firstAnnualReturnReminderSubject(companyName) {
  const c = String(companyName || 'your company').trim();
  return `First annual return filing reminder — ${c}`;
}

function htmlToPlain(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&rsquo;/g, "'")
    .replace(/&lsquo;/g, "'")
    .replace(/&euro;/g, '€')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

module.exports = {
  buildRboFilingReminderHtml,
  buildFirstAnnualReturnReminderHtml,
  rboFilingReminderSubject,
  firstAnnualReturnReminderSubject,
  htmlToPlain,
};
