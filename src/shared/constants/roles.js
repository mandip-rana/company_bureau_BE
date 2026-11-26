// Default role names used for backwards compatibility (dynamic roles are stored in DB).
// These should match role.name values in the roles table when used.
const ROLES = {
  ADMIN: 'admin',
  AGENT: 'agent',
  CUSTOMER: 'customer',
};

const ALL_ROLES = Object.values(ROLES);

const isAdmin = (role) => role === ROLES.ADMIN;
const isAgent = (role) => role === ROLES.AGENT;
const isCustomer = (role) => role === ROLES.CUSTOMER;

module.exports = {
  ROLES,
  ALL_ROLES,
  isAdmin,
  isAgent,
  isCustomer,
};
