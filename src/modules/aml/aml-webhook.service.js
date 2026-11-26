const {
  normalizeId,
  normalizeAmlHqNumericId,
  parseOptionalId,
  parseRouteId,
  requireId,
  isValidId,
} = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const logger = require('../../infrastructure/logger/logger');
const amlService = require('../../integrations/aml/aml.service');
const amlWebhookEventRepo = require('../../database/repositories/aml-webhook-event.repository');
const amlIdvSessionRepo = require('../../database/repositories/aml-idv-session.repository');
const amlAssessmentRepo = require('../../database/repositories/aml-assessment.repository');
const {
  recomputeProfileStatusThenMaybeSyncOrders,
  ensureRiskAssessmentIfEligible,
  buildPaRelianceEnsureOptionsForProfile,
} = require('./aml-orchestration.service');
const { redactForStorage } = require('./aml-payload-redact');
const { withAmlRetry } = require('./aml-api-retry');
const { mapRemoteIdvStatusToLocal } = require('./aml-idv-status-map');

function normEvent(payload) {
  const eventId = payload.Id ?? payload.id ?? payload.EventId ?? payload.event_id;
  const eventType = payload.EventType ?? payload.eventType ?? payload.type ?? 'unknown';
  const idvSessionId = payload.IdvSessionId ?? payload.idvSessionId ?? payload.idv_session_id;
  const assessmentId =
    payload.AssessmentId ?? payload.assessmentId ?? payload.assessment_id ?? payload.AssessmentID;
  return {
    eventId: eventId != null ? normalizeAmlHqNumericId(eventId) : null,
    eventType: String(eventType),
    idvSessionId: idvSessionId != null ? normalizeAmlHqNumericId(idvSessionId) : null,
    assessmentId: assessmentId != null ? normalizeAmlHqNumericId(assessmentId) : null,
  };
}

async function processIncomingWebhook(payload) {
  const norm = normEvent(payload || {});
  if (norm.eventId == null) {
    logger.warn('AML webhook missing event Id', { eventType: norm.eventType });
    return { processed: false, reason: 'missing_event_id' };
  }

  const dbClient = await pool.connect();
  try {
    const existing = await amlWebhookEventRepo.findByEventId(dbClient, norm.eventId);
    if (existing) {
      return { processed: true, duplicate: true, eventId: norm.eventId };
    }

    const row = await amlWebhookEventRepo.create(dbClient, {
      eventId: norm.eventId,
      eventType: norm.eventType,
      payload: redactForStorage(payload),
      processed: false,
    });

    try {
      const et = norm.eventType.toLowerCase();

      if (
        (et === 'idv_session_finished' || et === 'idv_session_completed') &&
        norm.idvSessionId
      ) {
        const sessionRow = await amlIdvSessionRepo.findByExternalSessionId(dbClient, norm.idvSessionId);
        if (sessionRow) {
          let result = null;
          let localStatus = 'completed';
          try {
            const remote = await withAmlRetry(
              () => amlService.getIdvSession(norm.idvSessionId),
              { label: 'webhook_getIdvSession', retries: 3 }
            );
            const inner = remote?.idvSession || remote?.IdvSession || remote;
            if (inner?.result != null) result = String(inner.result);
            const innerSt = inner?.status ?? inner?.Status;
            if (innerSt) localStatus = mapRemoteIdvStatusToLocal(innerSt);
            if (localStatus === 'completed' && !result) result = 'pass';
          } catch (pollErr) {
            logger.warn('AML IDV poll after webhook failed', {
              idvSessionId: norm.idvSessionId,
              err: pollErr?.message,
            });
          }
          await amlIdvSessionRepo.updateStatus(dbClient, sessionRow.id, {
            status: localStatus,
            result: result || (localStatus === 'completed' ? 'completed' : null),
            webhookLastEventAt: new Date(),
          });
          const party = await dbClient.query(`SELECT aml_profile_id FROM aml_parties WHERE id = $1`, [
            sessionRow.amlPartyId,
          ]);
          const profileId = party.rows[0]?.aml_profile_id;
          if (profileId) {
            await recomputeProfileStatusThenMaybeSyncOrders(dbClient, profileId);
            try {
              const paOpts = await buildPaRelianceEnsureOptionsForProfile(dbClient, profileId);
              await ensureRiskAssessmentIfEligible(dbClient, profileId, paOpts);
            } catch (assessErr) {
              logger.error('AML auto assessment after IDV webhook failed', {
                profileId,
                err: assessErr?.message || assessErr,
              });
            }
          }
        }
      }

      if (
        (et === 'idv_session_cancelled' || et === 'idv_session_canceled') &&
        norm.idvSessionId
      ) {
        const sessionRow = await amlIdvSessionRepo.findByExternalSessionId(dbClient, norm.idvSessionId);
        if (sessionRow) {
          await amlIdvSessionRepo.updateStatus(dbClient, sessionRow.id, {
            status: 'failed',
            result: 'cancelled',
            webhookLastEventAt: new Date(),
          });
          const party = await dbClient.query(`SELECT aml_profile_id FROM aml_parties WHERE id = $1`, [
            sessionRow.amlPartyId,
          ]);
          const profileId = party.rows[0]?.aml_profile_id;
          if (profileId) await recomputeProfileStatusThenMaybeSyncOrders(dbClient, profileId);
        }
      }

      const assessmentSubmittedByClient =
        norm.assessmentId &&
        (et === 'assessment_submitted' ||
          et === 'client_assessment_submitted' ||
          (et.includes('assessment') && et.includes('submit')));

      if (assessmentSubmittedByClient) {
        const asm = await amlAssessmentRepo.findByExternalId(dbClient, norm.assessmentId);
        if (asm && String(asm.status).toLowerCase() !== 'completed') {
          await amlAssessmentRepo.updateStatus(dbClient, asm.id, 'pending_review');
          await recomputeProfileStatusThenMaybeSyncOrders(dbClient, asm.amlProfileId);
        }
      }

      const assessmentComplete =
        norm.assessmentId &&
        (et === 'assessment_completed' ||
          et === 'risk_assessment_completed' ||
          (et.includes('assessment') && (et.includes('complete') || et.includes('finished'))));

      if (assessmentComplete) {
        const asm = await amlAssessmentRepo.findByExternalId(dbClient, norm.assessmentId);
        if (asm) {
          await amlAssessmentRepo.updateStatus(dbClient, asm.id, 'completed');
          await recomputeProfileStatusThenMaybeSyncOrders(dbClient, asm.amlProfileId);
        }
      }

      if (
        norm.assessmentId &&
        et.includes('assessment') &&
        (et.includes('pending_review') || et.includes('pending review'))
      ) {
        const asm = await amlAssessmentRepo.findByExternalId(dbClient, norm.assessmentId);
        if (asm && String(asm.status).toLowerCase() !== 'completed') {
          await amlAssessmentRepo.updateStatus(dbClient, asm.id, 'pending_review');
          await recomputeProfileStatusThenMaybeSyncOrders(dbClient, asm.amlProfileId);
        }
      }

      await amlWebhookEventRepo.markProcessed(dbClient, row.id, null);
      return { processed: true, eventId: norm.eventId, eventType: norm.eventType };
    } catch (handlerErr) {
      logger.error('AML webhook handler error', { err: handlerErr?.message, norm });
      await amlWebhookEventRepo.markProcessed(dbClient, row.id, String(handlerErr?.message || handlerErr));
      return { processed: false, eventId: norm.eventId, error: String(handlerErr?.message || handlerErr) };
    }
  } finally {
    dbClient.release();
  }
}

module.exports = {
  processIncomingWebhook,
  normEvent,
};
