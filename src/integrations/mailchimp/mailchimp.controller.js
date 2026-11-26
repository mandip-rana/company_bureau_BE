const mailchimp = require('@mailchimp/mailchimp_marketing');
const logger = require('../../infrastructure/logger/logger');
const constants = require('../../shared/constants');
const mailchimpCampaignRepo = require('../../database/repositories/mailchimp-campaign.repository');

function resolveMailchimpServerPrefix(apiUrl, apiKey) {
  if (apiUrl) {
    const match = apiUrl.match(/https?:\/\/([a-z0-9]+)\.admin\.mailchimp\.com/i);
    if (match) return match[1];
  }

  if (apiKey && apiKey.includes('-')) {
    return apiKey.split('-').pop();
  }

  return null;
}

/**
 * POST /broadcast
 * Creates a Mailchimp regular campaign, injects HTML, and sends it to the configured audience.
 *
 * Body: { subjectLine, previewText, fromName, htmlBody, replyToEmail? }
 *
 * Env: MAILCHIMP_API_KEY, MAILCHIMP_API_URL, MAILCHIMP_LIST_ID
 * Optional env: MAILCHIMP_FROM_EMAIL (must be verified in Mailchimp; do not use noreply/SMTP sender)
 */
async function sendBroadcast(req, res) {
  const {
    subjectLine,
    previewText,
    fromName,
    htmlBody,
    replyToEmail,
    targetType,
    target_type: targetTypeSnake,
  } = req.body || {};

  if (!subjectLine || !fromName || !htmlBody) {
    return res.status(constants.HTTP_STATUS.BAD_REQUEST).json({
      error: 'subjectLine, fromName, and htmlBody are required.',
    });
  }

  const apiKey = process.env.MAILCHIMP_API_KEY;
  const apiUrl = process.env.MAILCHIMP_API_URL;
  const listId = process.env.MAILCHIMP_LIST_ID;
  const server = resolveMailchimpServerPrefix(apiUrl, apiKey);
  const replyTo = replyToEmail || process.env.MAILCHIMP_FROM_EMAIL;
  const resolvedTargetType = targetType || targetTypeSnake || 'subscribed';

  if (!apiKey || !server || !listId || !replyTo) {
    logger.error('Mailchimp broadcast: missing required environment variables', {
      hasApiKey: Boolean(apiKey),
      hasServer: Boolean(server),
      hasListId: Boolean(listId),
      hasReplyTo: Boolean(replyTo),
    });
    return res.status(constants.HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      error:
        'Mailchimp is not configured on the server. Set MAILCHIMP_FROM_EMAIL to a verified Mailchimp sender address.',
    });
  }

  let dbRecordId = null;
  let mailchimpCampaignId = null;

  try {
    const dbRecord = await mailchimpCampaignRepo.create({
      subjectLine,
      previewText: previewText || null,
      fromName,
      htmlBody,
      targetType: resolvedTargetType,
      status: 'sending',
    });
    dbRecordId = dbRecord.id;

    // Step A: Initialize the Mailchimp client
    mailchimp.setConfig({
      apiKey,
      server,
    });

    // Step B: Create the campaign draft
    const campaign = await mailchimp.campaigns.create({
      type: 'regular',
      recipients: {
        list_id: listId,
      },
      settings: {
        subject_line: subjectLine,
        preview_text: previewText || '',
        title: subjectLine,
        from_name: fromName,
        reply_to: replyTo,
      },
    });

    const campaignId = campaign.id;
    mailchimpCampaignId = campaignId;

    // Step C: Inject HTML content into the draft
    await mailchimp.campaigns.setContent(campaignId, {
      html: htmlBody,
    });

    // Step D: Dispatch the campaign
    await mailchimp.campaigns.send(campaignId);

    await mailchimpCampaignRepo.markSent(dbRecordId, { mailchimpCampaignId: campaignId });

    return res.status(constants.HTTP_STATUS.OK).json({
      message: 'Mailchimp broadcast sent successfully.',
      campaignId,
      dbCampaignId: dbRecordId,
    });
  } catch (error) {
    if (dbRecordId) {
      await mailchimpCampaignRepo
        .markFailed(dbRecordId, {
          mailchimpCampaignId: mailchimpCampaignId || undefined,
        })
        .catch((updateErr) => {
          logger.error('Failed to mark Mailchimp campaign record as failed', {
            dbRecordId,
            message: updateErr.message,
          });
        });
    }

    const mailchimpBody = error.response && error.response.body;

    if (mailchimpBody) {
      logger.error('Mailchimp broadcast failed', { body: mailchimpBody, dbRecordId });
    } else {
      logger.error('Mailchimp broadcast failed', { message: error.message, dbRecordId });
    }

    const detail =
      mailchimpBody && (mailchimpBody.detail || mailchimpBody.title || mailchimpBody.message);

    return res.status(constants.HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      error: detail || 'Failed to send Mailchimp broadcast. Please try again or contact support.',
      dbCampaignId: dbRecordId,
    });
  }
}

module.exports = {
  sendBroadcast,
};
