const { parseRouteId, parsePositiveInt } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const mailchimpCampaignRepo = require('../../database/repositories/mailchimp-campaign.repository');

const VALID_SORT_BY = Object.keys(mailchimpCampaignRepo.SORT_COLUMNS);

function parseId(param) {
  try {
    return parseRouteId(param, 'id');
  } catch {
    return null;
  }
}

function pickCampaignPayload(body = {}) {
  return {
    subjectLine: body.subjectLine ?? body.subject_line,
    previewText: body.previewText ?? body.preview_text,
    fromName: body.fromName ?? body.from_name,
    htmlBody: body.htmlBody ?? body.html_body,
    targetType: body.targetType ?? body.target_type,
    status: body.status,
    mailchimpCampaignId: body.mailchimpCampaignId ?? body.mailchimp_campaign_id,
    sentAt: body.sentAt ?? body.sent_at,
  };
}

function validateCreatePayload(payload) {
  if (!payload.subjectLine || !payload.fromName || !payload.htmlBody) {
    return 'subjectLine, fromName, and htmlBody are required.';
  }
  return null;
}

function parseDateInput(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00.000Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseEndOfDay(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T23:59:59.999Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return parseDateInput(val);
}

function parseListQuery(query = {}) {
  const search = query.search ?? query.q ?? null;
  const status = query.status ?? null;
  const targetType = query.targetType ?? query.target_type ?? null;
  const sortByRaw = query.sortBy ?? query.sort_by ?? 'created_at';
  const sortBy = VALID_SORT_BY.includes(sortByRaw) ? sortByRaw : 'created_at';
  const sortOrder =
    String(query.sortOrder ?? query.sort_order ?? 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

  return {
    page: parsePositiveInt(query.page, 1),
    limit: Math.min(parsePositiveInt(query.limit, 20), 100),
    search: search != null ? String(search) : null,
    status: status != null ? String(status).trim() : null,
    targetType: targetType != null ? String(targetType).trim() : null,
    createdFrom: parseDateInput(query.createdFrom ?? query.created_from ?? query.startDate ?? query.start_date),
    createdTo: parseEndOfDay(query.createdTo ?? query.created_to ?? query.endDate ?? query.end_date),
    sentFrom: parseDateInput(query.sentFrom ?? query.sent_from),
    sentTo: parseEndOfDay(query.sentTo ?? query.sent_to),
    sortBy,
    sortOrder,
  };
}

async function createCampaign(req, res) {
  const payload = pickCampaignPayload(req.body);
  const validationError = validateCreatePayload(payload);
  if (validationError) {
    return res.status(constants.HTTP_STATUS.BAD_REQUEST).json({ error: validationError });
  }

  try {
    const created = await mailchimpCampaignRepo.create({
      ...payload,
      status: payload.status || 'draft',
    });
    return res.status(constants.HTTP_STATUS.CREATED).json({
      message: 'Mailchimp campaign record created successfully.',
      campaign: created,
    });
  } catch (error) {
    return res.status(constants.HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      error: error.message || 'Failed to create Mailchimp campaign record.',
    });
  }
}

async function getAllCampaigns(req, res) {
  const listQuery = parseListQuery(req.query);

  if (listQuery.status && !mailchimpCampaignRepo.VALID_STATUSES.includes(listQuery.status)) {
    return res.status(constants.HTTP_STATUS.BAD_REQUEST).json({
      error: `Invalid status. Allowed: ${mailchimpCampaignRepo.VALID_STATUSES.join(', ')}.`,
    });
  }

  try {
    const result = await mailchimpCampaignRepo.list(listQuery);
    return res.status(constants.HTTP_STATUS.OK).json({
      message: 'Mailchimp campaigns retrieved successfully.',
      campaigns: result.rows,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: result.totalPages,
      },
    });
  } catch (error) {
    return res.status(constants.HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      error: error.message || 'Failed to retrieve Mailchimp campaigns.',
    });
  }
}

async function getCampaignById(req, res) {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(constants.HTTP_STATUS.BAD_REQUEST).json({ error: 'Invalid campaign id.' });
  }

  try {
    const campaign = await mailchimpCampaignRepo.findById(id);
    if (!campaign) {
      return res.status(constants.HTTP_STATUS.NOT_FOUND).json({ error: 'Campaign not found.' });
    }
    return res.status(constants.HTTP_STATUS.OK).json({
      message: 'Mailchimp campaign retrieved successfully.',
      campaign,
    });
  } catch (error) {
    return res.status(constants.HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      error: error.message || 'Failed to retrieve Mailchimp campaign.',
    });
  }
}

async function updateCampaign(req, res) {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(constants.HTTP_STATUS.BAD_REQUEST).json({ error: 'Invalid campaign id.' });
  }

  const payload = pickCampaignPayload(req.body);
  const hasUpdates = Object.values(payload).some((value) => value !== undefined);
  if (!hasUpdates) {
    return res.status(constants.HTTP_STATUS.BAD_REQUEST).json({
      error: 'At least one field is required to update.',
    });
  }

  try {
    const existing = await mailchimpCampaignRepo.findById(id);
    if (!existing) {
      return res.status(constants.HTTP_STATUS.NOT_FOUND).json({ error: 'Campaign not found.' });
    }

    const updated = await mailchimpCampaignRepo.updateById(id, payload);
    return res.status(constants.HTTP_STATUS.OK).json({
      message: 'Mailchimp campaign updated successfully.',
      campaign: updated,
    });
  } catch (error) {
    return res.status(constants.HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      error: error.message || 'Failed to update Mailchimp campaign.',
    });
  }
}

async function deleteCampaign(req, res) {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(constants.HTTP_STATUS.BAD_REQUEST).json({ error: 'Invalid campaign id.' });
  }

  try {
    const deleted = await mailchimpCampaignRepo.deleteById(id);
    if (!deleted) {
      return res.status(constants.HTTP_STATUS.NOT_FOUND).json({ error: 'Campaign not found.' });
    }
    return res.status(constants.HTTP_STATUS.OK).json({
      message: 'Mailchimp campaign deleted successfully.',
      id: deleted.id,
    });
  } catch (error) {
    return res.status(constants.HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      error: error.message || 'Failed to delete Mailchimp campaign.',
    });
  }
}

module.exports = {
  createCampaign,
  getAllCampaigns,
  getCampaignById,
  updateCampaign,
  deleteCampaign,
};
