const { pool } = require('../../config/database');
const servicePortfolioRepo = require('../../database/repositories/service-portfolio.repository');
const portfolioActivityRepo = require('../../database/repositories/portfolio-activity.repository');
const { isValidId, normalizeId } = require('../../shared/utils/id.util');
const {
  shouldCreatePortfolioForAdditionalOneOffAosServiceKey,
  getAdditionalOneOffAosDisplayName,
} = require('../order-form-requests/additional-one-off-aos.util');

async function listPortfolios(filters, pagination) {
  const client = await pool.connect();
  try {
    const result = await servicePortfolioRepo.listPaginated(client, filters, pagination);
    const totalPages = Math.max(1, Math.ceil(result.total / result.limit));
    return {
      portfolios: result.rows,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        total_pages: totalPages,
      },
    };
  } finally {
    client.release();
  }
}

async function getPortfolioById(portfolioId) {
  const id = normalizeId(portfolioId);
  if (!isValidId(id)) {
    const err = new Error('Invalid portfolio id');
    err.statusCode = 400;
    throw err;
  }
  const client = await pool.connect();
  try {
    return servicePortfolioRepo.findById(client, id);
  } finally {
    client.release();
  }
}

async function listPortfolioActivities(portfolioId, filters, pagination) {
  const id = normalizeId(portfolioId);
  if (!isValidId(id)) {
    const err = new Error('Invalid portfolio id');
    err.statusCode = 400;
    throw err;
  }
  const client = await pool.connect();
  try {
    const portfolio = await servicePortfolioRepo.findById(client, id);
    if (!portfolio) {
      const err = new Error('Portfolio not found');
      err.statusCode = 404;
      throw err;
    }
    const result = await portfolioActivityRepo.listPaginated(
      client,
      { ...filters, portfolioId: id },
      pagination
    );
    const totalPages = Math.max(1, Math.ceil(result.total / result.limit));
    return {
      portfolioId: id,
      activities: result.rows,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        total_pages: totalPages,
      },
    };
  } finally {
    client.release();
  }
}

async function getPortfolioKpis(filters) {
  const client = await pool.connect();
  try {
    const counts = await servicePortfolioRepo.getAosKpiCounts(client, {
      createdFrom: filters.createdFrom,
      createdTo: filters.createdTo,
      portfolioTypes: filters.portfolioTypes,
      serviceKeys: filters.serviceKeys,
      clientId: filters.clientId,
      assignedOwnerUserId: filters.assignedOwnerUserId,
    });
    const startMs = new Date(`${filters.startDate}T00:00:00.000Z`).getTime();
    const endMs = new Date(`${filters.endDate}T00:00:00.000Z`).getTime();
    const dayMs = 24 * 60 * 60 * 1000;
    const numberOfDays =
      Number.isFinite(startMs) && Number.isFinite(endMs)
        ? Math.max(1, Math.round((endMs - startMs) / dayMs) + 1)
        : null;
    return {
      period: filters.period,
      startDate: filters.startDate,
      endDate: filters.endDate,
      numberOfDays,
      totalPortfolios: counts.totalPortfolios,
      activePortfolios: counts.activePortfolios,
      paidPortfolios: counts.paidPortfolios,
      latePortfolios: counts.latePortfolios,
    };
  } finally {
    client.release();
  }
}

/**
 * Active additional one-off (`*_aos`) services that use `service_portfolios`, with workflow stages.
 */
async function listAdditionalOneOffPortfolioServices() {
  const client = await pool.connect();
  try {
    const templatesRes = await client.query(
      `SELECT DISTINCT ON (t.service_key)
              t.id AS template_id,
              t.service_key,
              t.name AS template_name
       FROM service_stage_templates t
       WHERE t.is_active = true
         AND t.service_key LIKE '%\_aos' ESCAPE '\'
       ORDER BY t.service_key, t.id DESC`
    );

    const eligible = templatesRes.rows.filter((row) =>
      shouldCreatePortfolioForAdditionalOneOffAosServiceKey(row.service_key)
    );
    if (!eligible.length) {
      return { services: [] };
    }

    const templateIds = eligible.map((row) => row.template_id);
    const stepsRes = await client.query(
      `SELECT template_id, stage_key, stage_name, sequence_no
       FROM service_stage_template_steps
       WHERE template_id = ANY($1::uuid[])
       ORDER BY template_id, sequence_no ASC, id ASC`,
      [templateIds]
    );

    const stagesByTemplateId = new Map();
    for (const row of stepsRes.rows) {
      const templateId = String(row.template_id);
      if (!stagesByTemplateId.has(templateId)) stagesByTemplateId.set(templateId, []);
      stagesByTemplateId.get(templateId).push({
        stageKey: row.stage_key,
        stageName: row.stage_name,
        sequenceNo: row.sequence_no,
      });
    }

    const services = eligible
      .map((row) => {
        const templateId = String(row.template_id);
        const templateName =
          row.template_name != null && String(row.template_name).trim()
            ? String(row.template_name).trim()
            : null;
        return {
          serviceKey: row.service_key,
          serviceName:
            templateName ||
            getAdditionalOneOffAosDisplayName(row.service_key) ||
            row.service_key,
          stages: stagesByTemplateId.get(templateId) || [],
        };
      })
      .sort((a, b) =>
        a.serviceName.localeCompare(b.serviceName, undefined, { sensitivity: 'base' })
      );

    return { services };
  } finally {
    client.release();
  }
}

module.exports = {
  listPortfolios,
  getPortfolioById,
  listPortfolioActivities,
  getPortfolioKpis,
  listAdditionalOneOffPortfolioServices,
};
