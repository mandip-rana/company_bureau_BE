const system = require('./system');
const auth = require('./auth');
const permissions = require('./permissions');
const leads = require('./leads');
const clients = require('./clients');
const orders = require('./orders');
const tasks = require('./tasks');
const orderForms = require('./order-forms');
const communications = require('./communications');
const admin = require('./admin');
const integrations = require('./integrations');
const servicePortfolios = require('./service-portfolios');

/** Flatten modules that export a single defineModule or an array. */
function flattenModules(exportsList) {
  const out = [];
  for (const item of exportsList) {
    if (Array.isArray(item)) out.push(...item);
    else out.push(item);
  }
  return out;
}

const allModules = flattenModules([
  system,
  auth,
  permissions,
  leads,
  clients,
  orders,
  tasks,
  orderForms,
  communications,
  admin,
  integrations,
  servicePortfolios,
]);

module.exports = { allModules };
