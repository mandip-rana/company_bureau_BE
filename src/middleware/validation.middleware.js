const validationMiddleware = (schema) => (req, res, next) => {
  // Optional: use Joi/Zod to validate req.body/query against schema
  next();
};

module.exports = validationMiddleware;
