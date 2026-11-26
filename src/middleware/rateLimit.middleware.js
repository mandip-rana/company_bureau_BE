// App-level rate limit is in app.js via express-rate-limit. This file can hold per-route overrides if needed.
module.exports = (req, res, next) => next();
