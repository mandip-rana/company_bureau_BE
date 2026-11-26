const { normalizeId, requireId } = require('../../shared/utils/id.util');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const paManagedClientRepo = require('../../database/repositories/pa-managed-client.repository');
const clientRepo = require('../../database/repositories/client.repository');
const paActivityLogRepo = require('../../database/repositories/pa-activity-log.repository');
const paNotificationRepo = require('../../database/repositories/pa-notification.repository');
const { generateManagedClientCode } = require('../pa-clients/pa-managed-client-code.generator');
const { normalizeEmailForClientDedupe } = require('../clients/client-aml-identity.helper');

function isUniqueViolation(err) {
  return err && err.code === '23505';
}

function getPathValue(obj, paths) {
  if (!obj || typeof obj !== 'object') return null;
  for (const p of paths) {
    const parts = String(p).split('.');
    let cur = obj;
    for (const part of parts) {
      if (cur == null || typeof cur !== 'object') {
        cur = undefined;
        break;
      }
      cur = cur[part];
    }
    if (cur != null && String(cur).trim() !== '') return cur;
  }
  return null;
}

function extractManagedClientFromMeta(metaJson) {
  const companyName =
    getPathValue(metaJson, [
      'company_name',
      'name',
      'company_details.company_name',
      'customer_details.company_name',
      'client_details.company_name',
      'new_company.company_name',
    ]) || null;
  const contactName =
    getPathValue(metaJson, [
      'contact_name',
      'customer_details.name',
      'client_details.name',
      'director_name',
    ]) || null;
  const email =
    getPathValue(metaJson, [
      'email',
      'client_details.email',
      'customer_details.email',
      'company_details.email',
    ]) || null;
  const phone =
    getPathValue(metaJson, ['phone', 'customer_details.phone', 'client_details.phone']) || null;
  const displayName =
    (companyName && String(companyName).trim()) ||
    (contactName && String(contactName).trim()) ||
    (email && String(email).trim()) ||
    'Managed Client';
  return {
    displayName: String(displayName).trim(),
    companyName: companyName != null ? String(companyName).trim() : null,
    email: email != null ? String(email).trim() : null,
    phone: phone != null ? String(phone).trim() : null,
    contactName: contactName != null ? String(contactName).trim() : null,
  };
}

function resolveManagedClientContactName(metaJson, displayName, companyName) {
  const meta = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const contact = getPathValue(meta, [
    'contact_name',
    'customer_details.name',
    'client_details.name',
    'your_details.name',
  ]);
  if (contact && String(contact).trim()) return String(contact).trim();
  const dn = displayName && String(displayName).trim();
  const cn = companyName && String(companyName).trim();
  if (dn && cn && dn !== cn) return dn;
  return null;
}

/** CRM order list/search client_* fields for PA orders linked to a managed client. */
function resolveManagedClientOrderListDisplay(managedClient) {
  const mc = managedClient || {};
  const profile = extractManagedClientFromMeta(mc.metaJson || {});
  const companyName =
    (mc.companyName && String(mc.companyName).trim()) ||
    (mc.displayName && String(mc.displayName).trim()) ||
    profile.companyName ||
    null;
  return {
    clientCode: mc.clientCode ?? null,
    clientCompanyName: companyName,
    clientEmail: mc.email ?? profile.email ?? null,
    clientPhone: mc.phone ?? profile.phone ?? null,
    clientContactName:
      profile.contactName ||
      resolveManagedClientContactName(mc.metaJson, mc.displayName, mc.companyName),
  };
}

function isPaPortalOrderRequest(request) {
  return request?.source === 'pa_portal' && request?.paClientId != null;
}

async function resolvePaFirmClientRow(client, request) {
  const paClient = await paClientRepo.findById(client, request.paClientId);
  if (!paClient) {
    const err = new Error('PA client account not found for this order');
    err.statusCode = 400;
    throw err;
  }
  if (!paClient.clientId) {
    const err = new Error('PA firm CRM client is not linked');
    err.statusCode = 400;
    throw err;
  }
  const clientRow = await clientRepo.findById(client, paClient.clientId);
  if (!clientRow) {
    const err = new Error('PA firm CRM client not found');
    err.statusCode = 400;
    throw err;
  }
  return { paClient, clientRow };
}

async function resolveOrCreateManagedClient(
  client,
  { paClientId, requestManagedClientId, metaJson, submissionId }
) {
  const pid = requireId(paClientId, 'pa_client_id');
  if (requestManagedClientId) {
    const mid = requireId(requestManagedClientId, 'managed_client_id');
    const existing = await paManagedClientRepo.findByIdForPaClient(client, mid, pid);
    if (!existing) {
      const err = new Error('Managed client not found');
      err.statusCode = 404;
      throw err;
    }
    const profile = extractManagedClientFromMeta(metaJson);
    const updated = await paManagedClientRepo.updateProfile(client, mid, {
      ...profile,
      metaJson,
    });
    return { managedClient: updated, created: false };
  }

  const profile = extractManagedClientFromMeta(metaJson);
  const emailKey = normalizeEmailForClientDedupe(profile.email);

  if (emailKey) {
    const byEmail = await paManagedClientRepo.findByPaClientAndEmailNormalized(
      client,
      pid,
      profile.email
    );
    if (byEmail) {
      const updated = await paManagedClientRepo.updateProfile(client, byEmail.id, {
        ...profile,
        metaJson,
      });
      return { managedClient: updated, created: false };
    }
  }

  const clientCode = await generateManagedClientCode(client);
  try {
    const created = await paManagedClientRepo.create(client, {
      paClientId: pid,
      clientCode,
      status: 'active',
      ...profile,
      orderFormSubmissionId: submissionId ?? null,
      metaJson,
    });
    return { managedClient: created, created: true };
  } catch (err) {
    if (isUniqueViolation(err) && emailKey) {
      const existing = await paManagedClientRepo.findByPaClientAndEmailNormalized(
        client,
        pid,
        profile.email
      );
      if (existing) {
        const updated = await paManagedClientRepo.updateProfile(client, existing.id, {
          ...profile,
          metaJson,
        });
        return { managedClient: updated, created: false };
      }
    }
    throw err;
  }
}

async function linkOrdersToPaPortalContext(
  client,
  { orderIds, paClientId, managedClientId, performedByPaClientId }
) {
  const pid = requireId(paClientId, 'pa_client_id');
  const mid = requireId(managedClientId, 'managed_client_id');
  const ids = (orderIds || []).map((id) => normalizeId(id)).filter(Boolean);
  if (!ids.length) return;

  await client.query(
    `UPDATE orders
     SET pa_client_id = $1::uuid,
         managed_client_id = $2::uuid,
         ownership_type = 'pa',
         updated_at = NOW()
     WHERE id = ANY($3::uuid[])`,
    [pid, mid, ids]
  );

  for (const orderId of ids) {
    await paActivityLogRepo.create(client, {
      paClientId: pid,
      managedClientId: mid,
      orderId,
      action: 'order_created',
      newValue: 'pa_portal',
      performedByPaClientId: performedByPaClientId ?? null,
    });
  }

  await paNotificationRepo.create(client, {
    paClientId: pid,
    title: 'Order created',
    message: 'A new order has been created for your managed client.',
    type: 'order_created',
    referenceType: 'order',
    referenceId: ids[0],
  });
}

async function linkSubmissionToPaPortalContext(
  client,
  submissionId,
  { paClientId, managedClientId }
) {
  await client.query(
    `UPDATE order_form_submissions
     SET pa_client_id = $1::uuid, managed_client_id = $2::uuid
     WHERE id = $3::uuid`,
    [
      requireId(paClientId, 'pa_client_id'),
      requireId(managedClientId, 'managed_client_id'),
      requireId(submissionId, 'submission_id'),
    ]
  );
}

module.exports = {
  extractManagedClientFromMeta,
  isPaPortalOrderRequest,
  resolvePaFirmClientRow,
  resolveOrCreateManagedClient,
  linkOrdersToPaPortalContext,
  linkSubmissionToPaPortalContext,
  getPathValue,
  resolveManagedClientContactName,
  resolveManagedClientOrderListDisplay,
};
