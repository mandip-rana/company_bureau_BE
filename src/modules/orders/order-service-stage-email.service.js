const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const fetch = require('node-fetch');
const { pool } = require('../../config/database');
const logger = require('../../infrastructure/logger/logger');
const constants = require('../../shared/constants');
const clientRepo = require('../../database/repositories/client.repository');
const leadRepo = require('../../database/repositories/lead.repository');
const emailMailBodyRepo = require('../../database/repositories/email-mail-body.repository');
const stageActionRepo = require('../../database/repositories/stage-action.repository');
const stageActionDocumentRepo = require('../../database/repositories/stage-action-document.repository');
const stageActionGeneratedDocumentRepo = require('../../database/repositories/stage-action-generated-document.repository');
const generatedDocumentRepo = require('../../database/repositories/generated-document.repository');
const orderServiceDocumentRepo = require('../../database/repositories/order-service-document.repository');
const orderServiceStageReminderRepo = require('../../database/repositories/order-service-stage-reminder.repository');
const clientActivityService = require('../clients/services/client-activity.service');
const { assertOrderServiceStageScope } = require('./order-service-document.service');
const { computeNextReminderRunAtUtc } = require('./order-service-stage-reminder.service');
const { sendOutlookMailAndPersistClientThread } = require('../threads/services/persist-outlook-client-email.service');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const orderServiceMain = require('./order.service');
const taskAutomationService = require('../tasks/task-automation.service');

function str(v) {
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

/** Remove client-supplied “who performed” fields; actor must come from JWT in the controller only. */
function sanitizeStageEmailRequestBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return {};
  const out = { ...body };
  for (const k of [
    'performedByUserId',
    'performed_by_user_id',
    'userId',
    'user_id',
    'actorUserId',
    'actor_user_id',
  ]) {
    delete out[k];
  }
  return out;
}

/** Optional: omit, null, or [] — no attachments linked to the stage action. */
function parseDocumentIdsArray(body) {
  const raw = body?.document_ids ?? body?.documentIds;
  if (raw == null || raw === '') return [];
  const arr = Array.isArray(raw) ? raw : [raw];
  return [...new Set(normalizeIds(arr))];
}

/** Optional: omit, null, or [] — no generated_documents links (must be final + PDF for this order/service). */
function parseGeneratedDocumentIdsArray(body) {
  const raw = body?.generated_document_ids ?? body?.generatedDocumentIds;
  if (raw == null || raw === '') return [];
  const arr = Array.isArray(raw) ? raw : [raw];
  return [...new Set(normalizeIds(arr))];
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Append a "Documents" section with links so selected files are visible in the HTML body as well as attachments. */
function appendSelectedDocumentsToHtmlBody(html, orderDocs, generatedDocs) {
  const hasOrder = Array.isArray(orderDocs) && orderDocs.length > 0;
  const hasGen = Array.isArray(generatedDocs) && generatedDocs.length > 0;
  if (!hasOrder && !hasGen) return html || '';

  const items = [];
  if (hasOrder) {
    for (const d of orderDocs) {
      const url = escapeHtml(d.fileUrl || '');
      const label = escapeHtml(d.title || d.fileNameOriginal || 'Document');
      items.push(`<li style="margin:6px 0;"><a href="${url}">${label}</a></li>`);
    }
  }
  if (hasGen) {
    for (const g of generatedDocs) {
      const url = escapeHtml(g.pdfUrl || '');
      const label = escapeHtml(
        g.documentType ? `${g.documentType} (generated)` : `Generated document ${g.id}`
      );
      items.push(`<li style="margin:6px 0;"><a href="${url}">${label}</a></li>`);
    }
  }

  const block = `<div style="margin-top:20px;font-family:system-ui,sans-serif;">
  <p style="font-weight:600;color:#222;">Documents</p>
  <ul style="padding-left:18px;">${items.join('')}</ul>
</div>`;
  return `${html || ''}<hr style="border:none;border-top:1px solid #ddd;margin:16px 0;" />${block}`;
}

function basenameSafe(name, fallback) {
  const s = String(name || '').trim();
  if (!s) return fallback;
  const parts = s.split(/[/\\]/);
  return parts[parts.length - 1] || fallback;
}

/** Microsoft Graph fileAttachment payload (contentBytes = base64). */
async function downloadUrlToGraphAttachment(url, preferredName, mimeType) {
  const u = String(url || '').trim();
  if (!u) {
    const err = new Error('Document has no file URL');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const res = await fetch(u, { redirect: 'follow' });
  if (!res.ok) {
    const err = new Error(`Could not download document for attachment (HTTP ${res.status})`);
    err.statusCode = constants.HTTP_STATUS.BAD_GATEWAY;
    throw err;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) {
    const err = new Error('Downloaded document is empty');
    err.statusCode = constants.HTTP_STATUS.BAD_GATEWAY;
    throw err;
  }
  const ct =
    mimeType ||
    res.headers.get('content-type')?.split(';')[0]?.trim() ||
    'application/octet-stream';
  let name = basenameSafe(preferredName, 'attachment');
  if (!/\./.test(name)) {
    const ext =
      ct === 'application/pdf'
        ? '.pdf'
        : ct.includes('wordprocessingml')
          ? '.docx'
          : ct.includes('spreadsheetml')
            ? '.xlsx'
            : '';
    if (ext) name += ext;
  }
  return {
    name,
    contentType: ct,
    contentBytes: buf.toString('base64'),
  };
}

/**
 * Build Graph attachments + unique filenames; preserves order: order docs first, then generated PDFs.
 */
async function buildStageEmailAttachments(orderDocs, generatedDocs) {
  const used = new Set();
  const out = [];

  const uniqueName = (base) => {
    let n = String(base || 'attachment').trim() || 'attachment';
    if (!used.has(n)) {
      used.add(n);
      return n;
    }
    const dot = n.lastIndexOf('.');
    const stem = dot > 0 ? n.slice(0, dot) : n;
    const ext = dot > 0 ? n.slice(dot) : '';
    for (let i = 2; i < 1000; i++) {
      const cand = `${stem} (${i})${ext}`;
      if (!used.has(cand)) {
        used.add(cand);
        return cand;
      }
    }
    used.add(n);
    return n;
  };

  for (const d of orderDocs) {
    const rawName = d.fileNameOriginal || d.title || `document-${d.id}`;
    const att = await downloadUrlToGraphAttachment(d.fileUrl, rawName, d.mimeType);
    att.name = uniqueName(att.name || rawName);
    out.push(att);
  }

  for (const g of generatedDocs) {
    const stem = String(g.documentType || `generated-${g.id}`)
      .replace(/[^\w\s.-]+/g, '')
      .trim()
      .slice(0, 80);
    const pdfName = `${stem || 'document'}-v${g.version ?? 1}.pdf`;
    const att = await downloadUrlToGraphAttachment(g.pdfUrl, pdfName, 'application/pdf');
    att.name = uniqueName(att.name || pdfName);
    out.push(att);
  }

  return out;
}

function normalizeStageReminderSchedule(body) {
  if (!body || typeof body !== 'object') return null;
  const schedule = body.schedule_reminder === true || body.scheduleReminder === true;
  if (!schedule) return null;
  const intervalDays = Number(body.reminder_interval_days ?? body.reminderIntervalDays);
  if (!Number.isFinite(intervalDays) || intervalDays < 1 || intervalDays > 365) {
    const err = new Error('When schedule_reminder is true, reminder_interval_days must be from 1 to 365');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  return { intervalDays };
}

/**
 * POST .../orders/.../stages/.../email-send — stage workflow email (not AML-specific).
 * Body: subject, message_body, action_type, mailbox_id required; email_body_id, document_ids (order_service_documents), and generated_document_ids (generated_documents, final + PDF) optional.
 * On success, the stage row is moved to status "active" (same workflow as manual activate).
 * @param {number|null} authUserId - CRM user from JWT only (passed by controller); never read from body.
 */
async function sendOrderServiceStageEmail(orderId, serviceId, stageId, body = {}, authUserId = null) {
  const scope = await assertOrderServiceStageScope(orderId, serviceId, stageId);
  const { order, stage, orderId: oid, serviceId: sid, stageId: stid } = scope;
  let clientId = order.clientId != null ? normalizeId(order.clientId) : null;
  if (!clientId && order.leadId) {
    const lead = await leadRepo.findById(pool, order.leadId);
    clientId = lead?.clientId != null ? normalizeId(lead.clientId) : null;
  }
  if (!clientId) {
    const err = new Error('Order has no client; cannot send email');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const payload = sanitizeStageEmailRequestBody(body);

  const dbClient = await pool.connect();
  try {
    const clientRow = await clientRepo.findById(dbClient, clientId);
    const emailTo = str(clientRow?.email);
    if (!emailTo) {
      const err = new Error('Client has no email address');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    const subject = str(payload.subject);
    const messageBodyRaw = payload.message_body ?? payload.messageBody;
    const messageBody =
      messageBodyRaw !== undefined && messageBodyRaw !== null ? String(messageBodyRaw) : '';
    const actionType = str(payload.action_type ?? payload.actionType);
    if (!subject) {
      const err = new Error('subject is required');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    if (!messageBody.trim()) {
      const err = new Error('message_body is required');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    if (!actionType) {
      const err = new Error('action_type is required');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    /** Optional template reference; omit or null to store NULL on stage_actions. */
    let emailBodyId = payload.email_body_id ?? payload.emailBodyId;
    if (
      emailBodyId === '' ||
      emailBodyId === undefined ||
      emailBodyId === null ||
      emailBodyId === false
    ) {
      emailBodyId = null;
    } else {
      emailBodyId = normalizeId(emailBodyId);
      if (!emailBodyId || !isValidId(emailBodyId)) {
        const err = new Error('email_body_id must be a valid id when provided');
        err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
        throw err;
      }
      const mailRow = await emailMailBodyRepo.findById(dbClient, { id: emailBodyId });
      if (!mailRow) {
        const err = new Error('email_body_id not found');
        err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
        throw err;
      }
    }

    const documentIds = parseDocumentIdsArray(payload);
    if (documentIds.length) {
      const { count, expected } = await orderServiceDocumentRepo.countDocumentsForOrderAndService(
        oid,
        sid,
        documentIds
      );
      if (count !== expected) {
        const err = new Error(
          'One or more document_ids are invalid for this order and service (documents must belong to this order service)'
        );
        err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
        throw err;
      }
    }

    const generatedDocumentIds = parseGeneratedDocumentIdsArray(payload);
    if (generatedDocumentIds.length) {
      const { count, expected } = await generatedDocumentRepo.countFinalWithPdfForOrderAndService(
        oid,
        sid,
        generatedDocumentIds
      );
      if (count !== expected) {
        const err = new Error(
          'One or more generated_document_ids are invalid for this order and service (each must be a final generated document with a PDF for this order service)'
        );
        err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
        throw err;
      }
    }

    const reminderSchedule = normalizeStageReminderSchedule(payload);

    const mailboxIdRaw = payload.mailbox_id ?? payload.mailboxId;
    const mailboxId =
      mailboxIdRaw !== undefined && mailboxIdRaw !== null && mailboxIdRaw !== ''
        ? normalizeId(mailboxIdRaw)
        : null;
    if (!mailboxId || !isValidId(mailboxId)) {
      const err = new Error('mailbox_id is required (signed-in Outlook mailbox)');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    if (!authUserId) {
      const err = new Error('Unauthorized');
      err.statusCode = constants.HTTP_STATUS.UNAUTHORIZED;
      throw err;
    }

    const orderDocRows =
      documentIds.length > 0
        ? await orderServiceDocumentRepo.findByIdsForOrderAndService(oid, sid, documentIds)
        : [];
    const generatedDocRows =
      generatedDocumentIds.length > 0
        ? await generatedDocumentRepo.findFinalWithPdfByIdsForOrderAndService(
            oid,
            sid,
            generatedDocumentIds
          )
        : [];

    const messageBodyForSend =
      orderDocRows.length > 0 || generatedDocRows.length > 0
        ? appendSelectedDocumentsToHtmlBody(messageBody, orderDocRows, generatedDocRows)
        : messageBody;

    const graphAttachments = await buildStageEmailAttachments(orderDocRows, generatedDocRows);

    const emailThread = await sendOutlookMailAndPersistClientThread(dbClient, {
      clientId,
      mailboxId,
      userId: authUserId,
      toEmail: emailTo,
      subject,
      body: messageBodyForSend,
      isHtml: true,
      attachments: graphAttachments,
    });

    const sentAt = new Date().toISOString();
    const meta = {
      subject,
      message_body: messageBody,
      action_type: actionType,
      email_body_id: emailBodyId,
      document_ids: documentIds,
      generated_document_ids: generatedDocumentIds,
      to: emailTo,
      sent_at: sentAt,
      order_id: oid,
      service_id: sid,
      stage_id: stid,
      stage_key: stage.stageKey ?? null,
      stage_name: stage.stageName ?? null,
      email_thread: emailThread,
    };

    const stageWasAlreadyActive = String(stage.status || '').trim().toLowerCase() === 'active';

    await dbClient.query('BEGIN');
    try {
      const stageAction = await stageActionRepo.create(
        {
          stageId: stid,
          actionType,
          emailBodyId,
          meta,
        },
        dbClient
      );

      for (const docId of documentIds) {
        await stageActionDocumentRepo.createLink(stageAction.id, docId, dbClient);
      }

      for (const genId of generatedDocumentIds) {
        await stageActionGeneratedDocumentRepo.createLink(stageAction.id, genId, dbClient);
      }

      let reminder = null;
      if (reminderSchedule) {
        const nextRemindAt = computeNextReminderRunAtUtc(reminderSchedule.intervalDays);
        reminder = await orderServiceStageReminderRepo.upsertReminder(
          {
            orderId: oid,
            stageId: stid,
            stageActionId: stageAction.id,
            reminderIntervalDays: reminderSchedule.intervalDays,
            nextRemindAt,
          },
          dbClient
        );
      }

      try {
        await clientActivityService.logClientActivity(
          clientId,
          {
            activityType: 'order_service_stage_email',
            itemKind: 'system',
            referenceCode: order.orderCode ? String(order.orderCode) : 'ORDER',
            title: 'Order service stage email sent',
            description: `Stage "${stage.stageName || stid}" — emailed to ${emailTo}`,
            performedBy: authUserId ?? null,
            activityTag: 'MANUAL',
            activityStatus: 'COMPLETED',
            metadata: {
              orderId: oid,
              orderCode: order.orderCode ?? null,
              serviceId: sid,
              stageId: stid,
              stageActionId: stageAction.id,
              actionType,
              subject,
            },
          },
          dbClient
        );
      } catch (metaErr) {
        logger.error('Order service stage email: activity log failed', {
          clientId,
          err: metaErr?.message || metaErr,
        });
      }

      await orderServiceMain.activateOrderServiceStageInTransaction(dbClient, sid, stid, authUserId);

      await dbClient.query('COMMIT');

      if (!stageWasAlreadyActive) {
        taskAutomationService.scheduleStageChangeAutomation({
          orderServiceId: sid,
          orderServiceStageId: stid,
          performedByUserId: authUserId ?? null,
        });
      }

      const stageRow = await orderServiceStageRepo.findById(dbClient, stid);

      return {
        sent: true,
        to: emailTo,
        subject,
        order_id: oid,
        service_id: sid,
        stage_id: stid,
        stage_status: stageRow?.status ?? null,
        stage_action_id: stageAction.id,
        document_ids: documentIds,
        generated_document_ids: generatedDocumentIds,
        email_thread: emailThread,
        ...(reminder
          ? {
              reminder: {
                reminder_id: reminder.id,
                order_id: reminder.order_id,
                stage_id: reminder.stage_id,
                next_remind_at: reminder.next_remind_at,
                reminder_interval_days: reminderSchedule.intervalDays,
              },
            }
          : {}),
      };
    } catch (persistErr) {
      await dbClient.query('ROLLBACK').catch(() => {});
      throw persistErr;
    }
  } finally {
    dbClient.release();
  }
}

module.exports = {
  sendOrderServiceStageEmail,
};
