/**
 * Maps order-form `aml_pep` (PA / reliance letter flows) to AML HQ client questionnaire API bodies.
 */

function str(v) {
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

function yesNoFromOrderForm(v) {
  if (v == null || v === '') return 'No';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  const s = String(v).trim().toLowerCase();
  if (['yes', 'y', 'true', '1'].includes(s)) return 'Yes';
  return 'No';
}

function normalizeClientSourceOfFunds(raw) {
  const s = str(raw);
  if (!s) return 'Business';
  const lower = s.toLowerCase();
  if (lower === 'saving' || lower === 'savings') return 'Savings';
  if (lower === 'business') return 'Business';
  if (lower === 'employment' || lower === 'salary') return 'Employment';
  if (lower === 'investment' || lower === 'investments') return 'Investment';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function commentFromOrderForm(raw, fallback = 'NA') {
  const s = str(raw);
  return s || fallback;
}

/**
 * Order-form AML PEP answers for PA reliance auto-fill (top-level or formation derived_flags).
 * @param {object|null|undefined} metaJson
 * @param {object|null|undefined} [extracted]
 */
function resolveAmlPepFromOrderFormMeta(metaJson, extracted) {
  const meta = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const pepTop = meta.aml_pep;
  if (pepTop && typeof pepTop === 'object' && Object.keys(pepTop).length > 0) {
    return pepTop;
  }
  const fromMetaDerived =
    meta.derived_flags && typeof meta.derived_flags === 'object' ? meta.derived_flags.aml_pep : null;
  if (fromMetaDerived && typeof fromMetaDerived === 'object' && Object.keys(fromMetaDerived).length > 0) {
    return fromMetaDerived;
  }
  const ext = extracted && typeof extracted === 'object' ? extracted : {};
  const fromExtracted =
    ext.derivedFlags && typeof ext.derivedFlags === 'object' ? ext.derivedFlags.aml_pep : null;
  if (
    fromExtracted &&
    typeof fromExtracted === 'object' &&
    Object.keys(fromExtracted).length > 0
  ) {
    return fromExtracted;
  }
  return pepTop && typeof pepTop === 'object' ? pepTop : {};
}

function parseServicesProvidedEnv() {
  const raw = str(process.env.AML_CLIENT_SERVICES_PROVIDED) || 'income_tax';
  if (raw.includes(',')) {
    return raw
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return [raw];
}

/**
 * POST …/assessments/{id}/{accessToken}/submit
 * @param {object|null|undefined} amlPep
 */
function buildPaRelianceQuestionnaireSubmitBody(amlPep) {
  const pep = amlPep && typeof amlPep === 'object' ? amlPep : {};
  const clientSourceOfFunds = normalizeClientSourceOfFunds(pep.source_of_funds);
  return {
    client_is_pep: yesNoFromOrderForm(pep.any_officer_is_pep),
    client_high_net_worth_individual: 'No',
    client_criminal_convictions: yesNoFromOrderForm(pep.criminal_offences_or_bankrupt),
    client_high_risk_jurisdiction_association: 'No',
    client_source_of_funds: clientSourceOfFunds,
    'client_is_pep-Comment': commentFromOrderForm(),
    'client_high_net_worth_individual-Comment': commentFromOrderForm(),
    'client_criminal_convictions-Comment': commentFromOrderForm(pep.criminal_bankruptcy_details),
    'client_high_risk_jurisdiction_association-Comment': commentFromOrderForm(
      pep.geographical_trading_areas
    ),
    risk_score: 0,
    risk_level: 'moderate',
  };
}

/**
 * PUT …/assessments/{id}/answers — extended template fields from order-form `aml_pep`.
 * @param {object} submitBody — from buildPaRelianceQuestionnaireSubmitBody
 * @param {object|null|undefined} amlPep
 * @param {object|null|undefined} metaJson — optional, for business_activity fallback
 */
function buildPaRelianceQuestionnaireAnswersBody(submitBody, amlPep, metaJson) {
  const pep = amlPep && typeof amlPep === 'object' ? amlPep : {};
  const meta = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const businessActivity =
    str(pep.rationale_for_incorporation) ||
    str(meta.company_objects) ||
    str(process.env.AML_CLIENT_BUSINESS_ACTIVITY) ||
    'NA';
  const sector = str(process.env.AML_CLIENT_SECTOR) || 'Industry';
  const hasSourceOfFunds = Boolean(str(pep.source_of_funds));

  return {
    client_is_pep: submitBody.client_is_pep,
    client_high_net_worth_individual: submitBody.client_high_net_worth_individual,
    client_criminal_convictions: submitBody.client_criminal_convictions,
    client_high_risk_jurisdiction_association: submitBody.client_high_risk_jurisdiction_association,
    'client_is_pep-Comment': submitBody['client_is_pep-Comment'],
    'client_high_net_worth_individual-Comment': submitBody['client_high_net_worth_individual-Comment'],
    'client_criminal_convictions-Comment': submitBody['client_criminal_convictions-Comment'],
    'client_high_risk_jurisdiction_association-Comment':
      submitBody['client_high_risk_jurisdiction_association-Comment'],
    client_type: 'privateindividual',
    is_pep: submitBody.client_is_pep,
    high_net_worth_individual: submitBody.client_high_net_worth_individual,
    source_of_funds: hasSourceOfFunds ? 'Yes' : 'No',
    criminal_convictions: submitBody.client_criminal_convictions,
    proof_of_identification: 'Yes',
    uncooperative_client: 'No',
    close_proximity: 'Yes',
    outside_jurisdiction: 'No',
    sanctioned_jurisdictions: 'No',
    high_risk_jurisdiction_association: submitBody.client_high_risk_jurisdiction_association,
    logical_practicable_relationship: 'Yes',
    referral: 'Yes',
    face_to_face: 'Yes',
    risk_level_final: submitBody.risk_level,
    risk_score: submitBody.risk_score,
    risk_level: submitBody.risk_level,
    client_source_of_funds: submitBody.client_source_of_funds,
    services_provided: parseServicesProvidedEnv(),
    sector,
    business_activity: businessActivity,
  };
}

module.exports = {
  buildPaRelianceQuestionnaireSubmitBody,
  buildPaRelianceQuestionnaireAnswersBody,
  normalizeClientSourceOfFunds,
  resolveAmlPepFromOrderFormMeta,
};
