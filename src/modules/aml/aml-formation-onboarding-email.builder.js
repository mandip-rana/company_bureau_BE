/**
 * Plain-text and HTML bodies for unified CRM formation onboarding email.
 * Copy structure follows "EMAIL TEMPLATES FOR FORMATIONS PROCESS" (Company Bureau).
 * HTML uses descriptive link text; plain text keeps full URLs for non-HTML clients.
 */

function str(v) {
  return v == null ? '' : String(v);
}

function directorIdNumberPresent(d) {
  const n = str(
    d?.ppsn ?? d?.pps_number ?? d?.ppsn_number ?? d?.ipn ?? d?.ipn_number ?? d?.rbo ?? d?.rbo_number
  );
  return Boolean(n && n.trim());
}

/**
 * PDF: remove §1 for directors who already have PPSN / RBO / IPN in the order data.
 * Any director without a stored identifier needs the IPN / VIF step.
 * @param {object} d director row
 * @returns {boolean}
 */
function directorDeclaredNoPpsIpnRbo(d) {
  const raw = d?.has_pps_ipn_rbo ?? d?.has_ppsn ?? d?.hasPpsn ?? d?.has_ppsn_number;
  if (raw == null || raw === '') return false;
  const s = String(raw).trim().toLowerCase();
  return ['no', 'n', 'false', '0'].includes(s);
}

function directorNeedsPpsIpnRboStep(d) {
  if (!d || typeof d !== 'object') return false;
  if (directorDeclaredNoPpsIpnRbo(d)) return true;
  return !directorIdNumberPresent(d);
}

/**
 * True if §1 (IPN / VIF) should appear — any director lacks PPSN/RBO/IPN, or legacy order-level flag with no director rows.
 * @param {object|null|undefined} extracted
 * @returns {boolean}
 */
function anyDirectorNeedsPpsIpnRboStep(extracted) {
  if (!extracted) return false;
  const dirs = Array.isArray(extracted.directors) ? extracted.directors : [];
  if (dirs.length === 0) {
    return extracted.ppsnProvided === false;
  }
  return dirs.some((d) => directorNeedsPpsIpnRboStep(d));
}

/**
 * Corporate shareholder (≥25% or unknown %) per PDF §4 trigger.
 * @param {object|null|undefined} extracted
 * @returns {boolean}
 */
function hasCorporateShareholderOver25Percent(extracted) {
  const shs = Array.isArray(extracted?.shareholders) ? extracted.shareholders : [];
  for (const sh of shs) {
    if (!guessCorporateShareholder(sh)) continue;
    const pct = shareholderCorporateHoldingPct(sh);
    if (pct == null) return true;
    if (pct >= 25) return true;
  }
  return false;
}

function displayDirectorName(d) {
  if (!d || typeof d !== 'object') return 'Director';
  const parts = [d.forename, d.surname].filter(Boolean);
  if (parts.length) return parts.join(' ').trim();
  return String(d.full_name || d.name || 'Director').trim() || 'Director';
}

function guessCorporateShareholder(sh) {
  if (sh == null || typeof sh !== 'object') return false;
  if (sh.is_corporate === true || sh.isCorporate === true) return true;
  const n = String(sh.name || '').toLowerCase();
  return /\b(ltd|limited|plc|llp|inc\.?|corp|company)\b/i.test(n);
}

function shareholderCorporateHoldingPct(sh) {
  const raw =
    sh?.percentage_holding ??
    sh?.percentageHolding ??
    sh?.share_percentage ??
    sh?.sharePercentage ??
    sh?.shares_held ??
    sh?.holding_pct ??
    sh?.holding;
  if (raw == null || raw === '') return null;
  const s = String(raw).replace(/%/g, '').trim();
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Collect piped Gravity-style labels from order form meta for service detection.
 * @param {object|null|undefined} meta
 * @returns {string[]}
 */
function collectOrderFormServiceLabelStrings(meta) {
  if (!meta || typeof meta !== 'object') return [];
  const out = [];
  const pushStr = (v) => {
    if (v == null || v === '') return;
    if (typeof v === 'string') out.push(v);
  };
  const pushArr = (a) => {
    if (!Array.isArray(a)) return;
    for (const x of a) {
      if (typeof x === 'string') pushStr(x);
      else if (x && typeof x === 'object' && x.label != null) pushStr(String(x.label));
    }
  };

  pushArr(meta.tax_registration);
  pushArr(meta.vat_registration);
  pushArr(meta.bank_account);
  pushArr(meta.annual_cosec);
  pushStr(meta.formation_service);

  const addl = meta.additional_services;
  if (addl && typeof addl === 'object') {
    for (const k of Object.keys(addl)) {
      pushArr(addl[k]);
    }
  }

  const sec = meta.secretary;
  if (sec && typeof sec === 'object') {
    pushStr(sec.cosec_option);
  }

  pushStr(meta.company_type);
  if (meta.new_company && typeof meta.new_company === 'object') {
    pushStr(meta.new_company.company_type);
  }

  return out;
}

/**
 * @param {object|null|undefined} metaJson
 * @param {boolean} requiresVif
 * @returns {'none'|'filing_only'|'notarisation'|'pps_only'}
 */
function resolveVifServiceVariant(metaJson, requiresVif) {
  if (!requiresVif) return 'none';
  const labels = collectOrderFormServiceLabelStrings(metaJson);
  const blob = labels.join(' ').toLowerCase();
  if (/\bnotar/i.test(blob) || /notarity/.test(blob)) return 'notarisation';
  if (
    /\bvif\b/i.test(blob) ||
    /verification\s+of\s+identity/i.test(blob) ||
    /\bipn\b/i.test(blob)
  ) {
    return 'filing_only';
  }
  // Bundled formation products where CRO VIF lodge / IPN is part of the service (portal formation_service / company_type).
  // e.g. "Digital Package + Company Seal", "Express Service with Premium Pack", "Standard (A1) Service with Premium Pack".
  if (/\bdigital\s+package\b/i.test(blob) || /\bpremium\s*pack\b/i.test(blob)) {
    return 'filing_only';
  }
  return 'pps_only';
}

/**
 * Human-readable list of directors implied to need an IPN / VIF step (for paragraph copy).
 * @param {object|null|undefined} extracted
 * @returns {string}
 */
function formatDirectorsNeedingIpnNames(extracted) {
  const dirs = Array.isArray(extracted?.directors) ? extracted.directors : [];
  const names = [];
  for (const d of dirs) {
    if (directorNeedsPpsIpnRboStep(d)) {
      names.push(displayDirectorName(d));
    }
  }
  if (names.length === 0 && dirs.length === 0 && extracted?.ppsnProvided === false) {
    return 'one or more directors';
  }
  if (names.length === 0) return 'the relevant director(s)';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

/**
 * @param {object|null|undefined} extracted
 * @returns {boolean|null} true Ireland, false non-IE, null unknown
 */
function resolveCorporateShareholderIrelandRegion(extracted) {
  const shs = Array.isArray(extracted?.shareholders) ? extracted.shareholders : [];
  for (const sh of shs) {
    if (!guessCorporateShareholder(sh)) continue;
    const pct = shareholderCorporateHoldingPct(sh);
    if (pct != null && pct < 25) continue;
    const country = str(sh?.address_country || sh?.address?.country || sh?.country)
      .toLowerCase()
      .trim();
    if (!country) return null;
    if (
      country === 'ireland' ||
      country === 'ie' ||
      country === 'republic of ireland' ||
      country.includes('ireland')
    ) {
      return true;
    }
    return false;
  }
  return null;
}

const DEFAULT_NOTARITY_URL = 'https://app.notarity.com/#/book/company-bureau/';

/** "A and B do not" vs "A does not" for §1 opening line. */
function directorsPpsHoldWording(directorsPhrase) {
  const s = String(directorsPhrase || '').trim();
  if (!s) return 'one or more directors do';
  const multi =
    /\band\b/i.test(s) ||
    (s.includes(',') && s.split(',').filter((x) => String(x).trim()).length >= 2);
  if (multi) return `${s} do`;
  return `${s} does`;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function nlToBrEscaped(text) {
  return String(text || '')
    .split('\n')
    .map((ln) => escapeHtml(ln))
    .join('<br/>\n');
}

function isHttpUrl(s) {
  const t = String(s || '').trim();
  return /^https?:\/\//i.test(t);
}

/** @param {boolean|null} corpIe true = Irish only, false = non-Irish only, null = both */
function buildCorporateShareholderLetterBlock(corpIe) {
  const lines = [
    'CORPORATE SHAREHOLDER LETTER:',
    '',
    'As the company has a Corporate Shareholder (i.e. another company as shareholder) owning more than 25%:',
    '',
  ];
  if (corpIe === true || corpIe == null) {
    lines.push(
      '(a) Irish-incorporated corporate shareholder',
      '',
      'Identify the Ultimate Beneficial Owner (UBO)',
      '',
      'Confirm ownership using relevant CRO documentation',
      '',
      'Obtain due diligence for the UBO as outlined above',
      ''
    );
  }
  if (corpIe === false || corpIe == null) {
    lines.push(
      '(b) Non-Irish corporate shareholder',
      '',
      'A letter on company letterhead confirming, for each:',
      '',
      'Shareholder and UBO: name, date of birth, nationality, residential address and shareholding percentage',
      '',
      'The letter must be signed and dated by a Company Director, Accountant or Internal/External Legal Counsel and stamped.',
      '',
      'Where the ownership structure is complex:',
      '',
      'Provide a signed, dated and certified group structure chart',
      '',
      'Include ownership percentages, full legal entity names, countries of incorporation and company registration numbers',
      ''
    );
  }
  return lines.join('\n').trimEnd();
}

function buildRelianceLetterTemplateBlock() {
  return [
    'RELIANCE LETTER TEMPLATE',
    '',
    'Attached is the reliance letter, which we are required to obtain in line with recent recommendations from the Department of Justice.',
    '',
    "Please print the reliance letter on your firm's headed paper, arrange for it to be signed by an authorised signatory, and scan and return a copy to us at your convenience.",
    '',
    "Once signed, this letter allows us to rely on your firm's due diligence, meaning you will not be required to provide due diligence documentation for each order placed with us.",
  ].join('\n');
}

function isCorporateShareholderLetterFlagActive(flags) {
  const f = flags || {};
  return f.corporate_shareholder_letter === true;
}

/**
 * @param {object} opts
 * @param {string} opts.firstName
 * @param {string} opts.questionnaireUrl
 * @param {{ aml_ongoing_verification?: boolean, assessment_link?: boolean, vif_form?: boolean, corporate_shareholder_letter?: boolean, reliance_letter_template?: boolean }} opts.flags
 * @param {boolean} opts.paReliance
 * @param {boolean} opts.requiresVif
 * @param {'none'|'filing_only'|'notarisation'|'pps_only'} opts.vifVariant
 * @param {string} opts.vifFormUrl
 * @param {string} [opts.notarityUrl]
 * @param {string} [opts.croInfoUrl]
 * @param {string} opts.directorsNeedingIpnDescription
 * @param {Array<{ label?: string, url?: string|null }>} opts.idvPayload
 * @param {boolean} opts.corporateSection
 * @param {boolean} opts.relianceLetterSection
 * @param {boolean|null} opts.corporateShareholderInIreland
 * @param {boolean} [opts.skipQuestionnairePaRelianceOneOff] PA + reliance + one-off formation → omit questionnaire (PDF §2)
 * @returns {{ text: string, html: string }}
 */
function buildFormationOnboardingEmailBodies(opts) {
  const firstName = str(opts.firstName).trim() || 'there';
  const flags = opts.flags || {};
  const paReliance = opts.paReliance === true;
  const skipQuestionnairePaRelianceOneOff = opts.skipQuestionnairePaRelianceOneOff === true;
  const requiresVif = opts.requiresVif === true;
  const vifVariant = opts.vifVariant || 'none';
  const vifFormUrl = str(opts.vifFormUrl);
  const notarityUrl = str(
    opts.notarityUrl || process.env.AML_NOTARITY_BOOKING_URL || DEFAULT_NOTARITY_URL
  );
  const croInfoUrl = str(opts.croInfoUrl || process.env.AML_VIF_CRO_INFO_URL || '');
  const directorsPhrase = str(opts.directorsNeedingIpnDescription) || 'the relevant director(s)';
  const idvPayload = Array.isArray(opts.idvPayload) ? opts.idvPayload : [];
  const corporateSection = opts.corporateSection === true;
  const relianceLetterSection = opts.relianceLetterSection === true;
  const corpIe = opts.corporateShareholderInIreland;

  let n = 0;
  const next = () => {
    n += 1;
    return n;
  };

  const plainParts = [];
  const htmlParts = [];

  const pushPair = (plain, htmlFragment) => {
    plainParts.push(plain);
    htmlParts.push(htmlFragment == null ? nlToBrEscaped(plain) : htmlFragment);
  };

  pushPair(`Dear ${firstName},`, null);
  pushPair('', null);
  pushPair(
    'Welcome to the first step in incorporating your company. To get started, we will need those involved to provide some customer diligence documents for identification purposes and the below items. Once our compliance team has reviewed and approved these documents, we can move on to the next step which is signing the incorporation documents.',
    null
  );
  pushPair('', null);

  if (requiresVif && vifVariant !== 'none') {
    const num = next();
    const block = [];
    const hLines = [];
    const addLine = (p, h) => {
      block.push(p);
      hLines.push(h == null ? escapeHtml(p) : h);
    };

    const holdPhrase = directorsPpsHoldWording(directorsPhrase);
    addLine(
      `Please note that, as you have indicated that ${holdPhrase} not hold a PPS/RBO/IPN number, an additional step is required as part of the company incorporation process. All directors without this number must first obtain an Identified Person Number (IPN), which is a legal requirement introduced under Irish law in June 2023.`,
      `Please note that, as you have indicated that <strong>${escapeHtml(holdPhrase)}</strong> not hold a <strong>PPS/RBO/IPN number</strong>, an additional step is required as part of the company incorporation process. All directors without this number must first obtain an <strong>Identified Person Number (IPN)</strong>, which is a legal requirement introduced under Irish law in June 2023.`
    );
    addLine('');
    addLine(
      'An IPN is issued by the Companies Registration Office (CRO) and is obtained by submitting a notarised Verification of Identity Form (VIF). Once issued, the IPN can be reused for any future company formations or statutory filings for this individual with the CRO.',
      'An IPN is issued by the Companies Registration Office (CRO) and is obtained by submitting a <strong>notarised Verification of Identity Form (VIF)</strong>. Once issued, the IPN can be reused for any future company formations or statutory filings for this individual with the CRO.'
    );
    addLine('');

    if (vifVariant === 'filing_only') {
      addLine(
        'Please find the VIF attached to this email where your email client supports attachments; if you do not see an attachment, please use the download link below. We include the below and attached VIF instructions as required:'
      );
      addLine('');
      addLine(
        'We can assist with submitting the VIF to the CRO on your behalf. To proceed, please arrange for the attached VIF to be completed and notarised:'
      );
      addLine('• Part A to be completed by the individual');
      addLine('• Part B if notarised in Ireland, or Part C if notarised outside Ireland');
      addLine('');
      addLine(
        'Once returned to us, we will submit the form to the CRO. Registration typically takes up to three working days, after which the CRO will issue the IPN and we will forward it to you.'
      );
      addLine('');
      addLine(
        'Please note that assessment and approval of the VIF rests entirely with the CRO. Once the IPN is issued, we can proceed with the incorporation of the company.'
      );
      if (croInfoUrl) {
        addLine(
          `More information can be found here: ${croInfoUrl}`,
          `More information can be found <a href="${escapeAttr(croInfoUrl)}">on the Company Formations blog (director PPS / IPN)</a>.`
        );
      } else {
        addLine('More information can be found here (see the CRO website).');
      }
      if (vifFormUrl) {
        addLine('');
        addLine(
          `VIF form (download link): ${vifFormUrl}`,
          `<a href="${escapeAttr(vifFormUrl)}">Download the Verification of Identity (VIF) form</a>`
        );
      }
    } else if (vifVariant === 'notarisation') {
      addLine(
        'Please find the VIF attached to this email where your email client supports attachments; if you do not see an attachment, please use the download link below.'
      );
      addLine('');
      addLine(
        'In order to have the VIF form notarised, you will need to schedule an online notary appointment. This can be done via the following link:'
      );
      addLine(
        notarityUrl,
        `<a href="${escapeAttr(notarityUrl)}">Book an online notary appointment</a>`
      );
      addLine('');
      addLine('To ensure the document is accepted by the CRO, please prepare it as follows:');
      addLine('1. Complete Part A digitally on the computer');
      addLine('2. Print Parts A and C');
      addLine('3. Sign Part C (signature of declarant) with a wet-ink signature');
      addLine('4. Scan all printed pages and upload them when submitting the appointment request');
      addLine(
        '5. Please leave the place and date field empty - the notary will complete this during the appointment.'
      );
      addLine('');
      addLine(
        'We have availability with our notaries from 07:00 am to 09:00 pm Dublin time every working day, and the document is ready for download immediately after.'
      );
      addLine('');
      addLine(
        'At the scheduled time, the signatory will need to join the online notary appointment via the platform.'
      );
      if (vifFormUrl) {
        addLine('');
        addLine(
          `VIF form (download link): ${vifFormUrl}`,
          `<a href="${escapeAttr(vifFormUrl)}">Download the Verification of Identity (VIF) form</a>`
        );
      }
    } else {
      addLine(
        'Please provide the director’s PPSN, RBO number, or IPN, as this is required to proceed with the company incorporation. If you need any assistance obtaining this number, please let us know and we’ll be happy to help.'
      );
    }

    block[0] = `${num}. ${block[0]}`;
    hLines[0] = `${num}. ${hLines[0]}`;
    pushPair(block.join('\n'), hLines.join('<br/>\n'));
    pushPair('', null);
  }

  const includeQuestionnaire =
    !paReliance && flags.assessment_link !== false && !skipQuestionnairePaRelianceOneOff;

  if (includeQuestionnaire) {
    const num = next();
    const qLine = str(opts.questionnaireUrl) || '(assessment link unavailable)';
    const asmTitle = '[Company Bureau] Ongoing Client Risk Assessment - Client Declaration';
    pushPair(
      `${num}. Please complete our Customer Due Diligence form via the following link:`,
      null
    );
    pushPair('', null);
    if (isHttpUrl(qLine)) {
      pushPair(
        `${asmTitle}\n${qLine}`,
        `<a href="${escapeAttr(qLine)}">${escapeHtml(asmTitle)}</a>`
      );
    } else {
      pushPair(`${asmTitle}\n${qLine}`, null);
    }
    pushPair('', null);
  }

  if (!paReliance && flags.aml_ongoing_verification === true) {
    const num = next();
    const withUrl = idvPayload.filter((p) => p && (p.url || p.label));
    const dirRows = withUrl.filter((p) => /director/i.test(p.label || ''));
    const otherRows = withUrl.filter((p) => !/director/i.test(p.label || ''));
    const directorCountNatural = Array.isArray(opts.extracted?.directors)
      ? opts.extracted.directors.length
      : 0;
    const idvIntro =
      dirRows.length >= 2 || directorCountNatural >= 2
        ? 'Please complete Identity verification via below links for at least two directors and anyone else with 25% or more of the beneficial ownership/issued shares of the company:'
        : 'Please complete Identity verification via the below links for the following directors and anyone else with 25% or more of the beneficial ownership/issued shares of the company:';

    const linesPlain = [
      `${num}. We will also need the following customer due diligence (CDD) documentation under EU anti-money laundering requirements:`,
      '',
      idvIntro,
      '',
    ];
    const linesHtml = [
      escapeHtml(
        `${num}. We will also need the following customer due diligence (CDD) documentation under EU anti-money laundering requirements:`
      ),
      '',
      escapeHtml(idvIntro),
      '',
    ];

    let di = 0;
    for (const p of dirRows) {
      di += 1;
      const name =
        String(p.label || '')
          .replace(/^Director\s*[–-]\s*/i, '')
          .trim() || 'Name';
      const url = p.url ? str(p.url) : '';
      linesPlain.push(`o For Director ${di} (${name}): ${url || '(link unavailable)'}`);
      linesHtml.push(
        url && isHttpUrl(url)
          ? `o For Director ${di} (${escapeHtml(name)}): <a href="${escapeAttr(url)}">Open identity verification</a>`
          : `o For Director ${di} (${escapeHtml(name)}): ${escapeHtml(url || '(link unavailable)')}`
      );
    }

    let bo = 0;
    for (const p of otherRows) {
      bo += 1;
      const name =
        String(p.label || '')
          .replace(/^Shareholder\s*[–-]\s*/i, '')
          .trim() || 'Name';
      const url = p.url ? str(p.url) : '';
      linesPlain.push(`o For beneficial owner ${bo} (${name}): ${url || '(link unavailable)'}`);
      linesHtml.push(
        url && isHttpUrl(url)
          ? `o For beneficial owner ${bo} (${escapeHtml(name)}): <a href="${escapeAttr(url)}">Open identity verification</a>`
          : `o For beneficial owner ${bo} (${escapeHtml(name)}): ${escapeHtml(url || '(link unavailable)')}`
      );
    }

    if (withUrl.length === 0) {
      const fallback =
        'o Identity verification links are being prepared. If you do not receive separate instructions shortly, please contact us.';
      linesPlain.push(fallback);
      linesHtml.push(escapeHtml(fallback));
    }

    const tailPlain = [
      '',
      'To complete this process, you will need:',
      '1. Printed copy of a utility bill issued that shows your address:',
      '• Must be utility bill, government/council bill or bank/credit card statement',
      '• Must be dated within the last 6 months although we highly recommend within the last 3 months',
      '• Must have the individuals full name and full address',
      '• Address should preferably be in top left corner as per a standard letter, or clearly identifiable',
      '• No pen markings or any corrections on the documents permitted',
      '2. Current form of identification, either a passport, driving licence or national identity card.',
      '3. A camera on your smartphone or PC.',
      '',
      'We can accept the following documents as valid proof of address:',
      '• Government-issued letters or notices (with full name and address)',
      '• Council bills',
      '• Bank or credit card statements',
      '• Utility bills (e.g. gas, electricity, internet, water, waste)',
      '',
      'Unfortunately, we cannot accept the following as proof of address:',
      '• Mobile phone bills',
      '• Rental or sub-rental contracts',
      '• Motor or vehicle tax documents',
      '• Health cards or insurance documents',
      '• Payslips or prescription claims',
      '• Letters of recommendation',
      '• Postal service correspondence',
      '• Mortgage/ Loan statement',
      '',
    ];
    linesPlain.push(...tailPlain);
    linesHtml.push(...tailPlain.map((ln) => (ln === '' ? '' : escapeHtml(ln))));

    pushPair(linesPlain.join('\n'), linesHtml.join('<br/>\n'));
  }

  if (corporateSection) {
    const num = next();
    const corpBody = buildCorporateShareholderLetterBlock(corpIe);
    const corpPlain = `${num}. ${corpBody}`;
    pushPair(corpPlain, nlToBrEscaped(`${num}. ${corpBody}`));
    pushPair('', null);
  }

  if (relianceLetterSection) {
    const num = next();
    const relBody = buildRelianceLetterTemplateBlock();
    const relPlain = `${num}. ${relBody}`;
    pushPair(relPlain, nlToBrEscaped(`${num}. ${relBody}`));
    pushPair('', null);
  }

  pushPair(
    'Once we have received all of the above, we will be in a position to move to the next step of the process.',
    null
  );
  pushPair('', null);
  pushPair(
    'If you have any questions or require assistance, please feel free to contact us.',
    null
  );
  pushPair('', null);
  pushPair('Kind regards,', null);
  pushPair('Formation Team', null);

  return {
    text: plainParts.join('\n'),
    html: htmlParts.join('<br/>\n'),
  };
}

/**
 * Plain-text only (full URLs). Prefer {@link buildFormationOnboardingEmailBodies} when HTML is needed.
 * @param {object} opts
 * @returns {string}
 */
function buildFormationOnboardingPlainBody(opts) {
  return buildFormationOnboardingEmailBodies(opts).text;
}

module.exports = {
  buildFormationOnboardingPlainBody,
  buildFormationOnboardingEmailBodies,
  buildCorporateShareholderLetterBlock,
  buildRelianceLetterTemplateBlock,
  isCorporateShareholderLetterFlagActive,
  resolveVifServiceVariant,
  formatDirectorsNeedingIpnNames,
  resolveCorporateShareholderIrelandRegion,
  collectOrderFormServiceLabelStrings,
  anyDirectorNeedsPpsIpnRboStep,
  hasCorporateShareholderOver25Percent,
  directorNeedsPpsIpnRboStep,
};
