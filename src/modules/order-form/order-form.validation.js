function validateCreateOrderForm(body) {
  const errors = [];
  if (!body.name || typeof body.name !== 'string' || !body.name.trim()) {
    errors.push('name is required');
  }
  if (!body.link || typeof body.link !== 'string' || !body.link.trim()) {
    errors.push('link is required');
  }
  return errors;
}

module.exports = { validateCreateOrderForm };
