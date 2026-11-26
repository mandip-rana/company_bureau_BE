const health = (req, res) => {
  res.json({
    status: "ok",
    service: "company-bureau",
    timestamp: new Date().toISOString(),
  });
};

module.exports = { health };
