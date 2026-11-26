const { pool } = require('../../config/database');
const { normalizeId, requireId } = require('../../shared/utils/id.util.js');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const additionalOneOffSnapshotRepo = require('../../database/repositories/additional-one-off-service-snapshot.repository');
const servicePortfolioRepo = require('../../database/repositories/service-portfolio.repository');
const { IPN_APPLICATION_AOS_KEY } = require('./ipn-application-vif-form-email.builder');

function parseVifCroSubmissionDateInput(body) {
  const b = body && typeof body === 'object' ? body : {};
  for (const key of [
    'vif_cro_submission_date',
    'vifCroSubmissionDate',
    'submission_date',
    'submissionDate',
    'cro_submission_date',
    'croSubmissionDate',
  ]) {
    const raw = b[key];
    if (raw == null || String(raw).trim() === '') continue;
    const normalized = servicePortfolioRepo.normalizeArdDateInput(raw);
    if (normalized) return normalized;
  }
  return null;
}

function normalizeIpnNumber(raw) {
  const v = String(raw ?? '').trim();
  return v || null;
}

function parseIpnNumberInput(body) {
  const b = body && typeof body === 'object' ? body : {};
  return normalizeIpnNumber(b.ipn_number ?? b.ipnNumber ?? b.ipn);
}

function parseIndividualIndexInput(body, individuals) {
  const b = body && typeof body === 'object' ? body : {};
  const raw = b.individual_index ?? b.individualIndex ?? b.index;
  if (raw != null && String(raw).trim() !== '') {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return n;
  }
  if (Array.isArray(individuals) && individuals.length === 1) {
    const only = individuals[0];
    const idx = Number(only?.index);
    return Number.isFinite(idx) && idx > 0 ? idx : 1;
  }
  return null;
}

function individualRowIndex(row, arrayIndex) {
  const idx = Number(row?.index);
  return Number.isFinite(idx) && idx > 0 ? idx : arrayIndex + 1;
}

function findIndividualByIndex(individuals, individualIndex) {
  if (!Array.isArray(individuals)) return null;
  return (
    individuals.find((row, i) => individualRowIndex(row, i) === individualIndex) ?? null
  );
}

function patchIndividualIpnNumber(individuals, individualIndex, ipnNumber) {
  let found = false;
  const next = (Array.isArray(individuals) ? individuals : []).map((row, i) => {
    if (individualRowIndex(row, i) !== individualIndex) return row;
    found = true;
    return { ...row, ipn_number: ipnNumber, ipn: ipnNumber };
  });
  if (!found) {
    const err = new Error(`Individual index ${individualIndex} was not found on this order`);
    err.statusCode = 404;
    throw err;
  }
  return next;
}

async function assertIpnApplicationOrderService(client, orderId, serviceId) {
  const oid = requireId(orderId, 'order_id');
  const sid = requireId(serviceId, 'service_id');
  const order = await orderRepo.findById(client, oid);
  if (!order) {
    const err = new Error('Order not found');
    err.statusCode = 404;
    throw err;
  }
  const orderService = await orderServiceRepo.findById(client, sid);
  if (!orderService || normalizeId(orderService.orderId) !== oid) {
    const err = new Error('Order service not found for this order');
    err.statusCode = 404;
    throw err;
  }
  if (orderService.isActive === false) {
    const err = new Error('Order service is not active');
    err.statusCode = 404;
    throw err;
  }
  const serviceKey = String(orderService.serviceKey || '').trim().toLowerCase();
  if (serviceKey !== IPN_APPLICATION_AOS_KEY) {
    const err = new Error('This endpoint is only for IPN Application (ipn_application_aos)');
    err.statusCode = 400;
    throw err;
  }
  return { order, orderService };
}

async function findDuplicateIpnUsage(client, ipnNumber, excludeOrderServiceId, excludeIndividualIndex) {
  const norm = normalizeIpnNumber(ipnNumber);
  if (!norm) return null;
  const sid = normalizeId(excludeOrderServiceId);

  const osRes = await client.query(
    `SELECT os.id AS order_service_id,
            os.order_id,
            o.order_code,
            NULL::int AS individual_index,
            NULL::text AS individual_name,
            'order_service' AS source
       FROM public.order_services os
       INNER JOIN public.orders o ON o.id = os.order_id
      WHERE LOWER(TRIM(os.ipn)) = LOWER($1)
        AND os.id <> $2::uuid
      LIMIT 1`,
    [norm, sid]
  );
  if (osRes.rows[0]) return osRes.rows[0];

  const snapRes = await client.query(
    `SELECT s.order_service_id,
            s.order_id,
            o.order_code,
            COALESCE(NULLIF(TRIM(elem->>'index'), '')::int, ord::int) AS individual_index,
            COALESCE(NULLIF(TRIM(elem->>'full_name'), ''), NULLIF(TRIM(elem->>'name'), '')) AS individual_name,
            'ipn_application_snapshot' AS source
       FROM public.additional_one_off_service_snapshots s
       INNER JOIN public.orders o ON o.id = s.order_id
       CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s.individuals_json, '[]'::jsonb))
         WITH ORDINALITY AS t(elem, ord)
      WHERE LOWER(TRIM(COALESCE(elem->>'ipn_number', elem->>'ipn', ''))) = LOWER($1)
        AND NOT (
          s.order_service_id = $2::uuid
          AND COALESCE(NULLIF(TRIM(elem->>'index'), '')::int, ord::int) = COALESCE($3::int, -1)
        )
      LIMIT 1`,
    [norm, sid, excludeIndividualIndex]
  );
  return snapRes.rows[0] ?? null;
}

function formatDuplicateIpnWarning(duplicate, ipnNumber) {
  const orderRef = duplicate?.order_code
    ? `order ${duplicate.order_code}`
    : 'another order';
  const person = duplicate?.individual_name
    ? ` (${duplicate.individual_name})`
    : '';
  return `This IPN number (${ipnNumber}) is already recorded on ${orderRef}${person}.`;
}

function formatIpnApplicationSnapshotResponse(snapshot, order, orderService, extra = {}) {
  return {
    order_id: normalizeId(order.id),
    order_code: order.orderCode ?? null,
    order_service_id: normalizeId(orderService.id),
    service_key: orderService.serviceKey ?? null,
    snapshot_id: snapshot?.id ?? null,
    vif_cro_submission_date: snapshot?.vifCroSubmissionDate ?? null,
    individuals: snapshot?.individualsJson ?? [],
    ...extra,
  };
}

async function saveIpnApplicationVifCroSubmissionDate(orderId, serviceId, body) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { order, orderService } = await assertIpnApplicationOrderService(
      client,
      orderId,
      serviceId
    );

    const submissionDate = parseVifCroSubmissionDateInput(body);
    if (!submissionDate) {
      const err = new Error(
        'vif_cro_submission_date is required (use YYYY-MM-DD — submission date of VIF to the CRO)'
      );
      err.statusCode = 400;
      throw err;
    }

    const existing = await additionalOneOffSnapshotRepo.findByOrderServiceId(client, serviceId);
    if (!existing) {
      const err = new Error('Order form snapshot not found for this IPN Application order service');
      err.statusCode = 404;
      throw err;
    }

    const snapshot = await additionalOneOffSnapshotRepo.updateIpnApplicationVifCroSubmissionDate(
      client,
      serviceId,
      submissionDate
    );
    if (!snapshot) {
      const err = new Error('Failed to save VIF CRO submission date');
      err.statusCode = 500;
      throw err;
    }

    await client.query('COMMIT');
    return formatIpnApplicationSnapshotResponse(snapshot, order, orderService, {
      saved: true,
      vif_cro_submission_date: submissionDate,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function saveIpnApplicationIpnNumber(orderId, serviceId, body) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { order, orderService } = await assertIpnApplicationOrderService(
      client,
      orderId,
      serviceId
    );

    const ipnNumber = parseIpnNumberInput(body);
    if (!ipnNumber) {
      const err = new Error('ipn_number is required');
      err.statusCode = 400;
      throw err;
    }

    const snapshot = await additionalOneOffSnapshotRepo.findByOrderServiceId(client, serviceId);
    if (!snapshot) {
      const err = new Error('Order form snapshot not found for this IPN Application order service');
      err.statusCode = 404;
      throw err;
    }

    const individuals = Array.isArray(snapshot.individualsJson) ? snapshot.individualsJson : [];
    const individualIndex = parseIndividualIndexInput(body, individuals);
    if (!individualIndex) {
      const err = new Error('individual_index is required when the order has multiple individuals');
      err.statusCode = 400;
      throw err;
    }

    const current = findIndividualByIndex(individuals, individualIndex);
    if (!current) {
      const err = new Error(`Individual index ${individualIndex} was not found on this order`);
      err.statusCode = 404;
      throw err;
    }

    const currentIpn = normalizeIpnNumber(current.ipn_number ?? current.ipn);
    if (currentIpn && currentIpn.toLowerCase() === ipnNumber.toLowerCase()) {
      await client.query('COMMIT');
      return formatIpnApplicationSnapshotResponse(snapshot, order, orderService, {
        saved: true,
        ipn_number: currentIpn,
        individual_index: individualIndex,
        individual_name: current.full_name ?? current.name ?? null,
        warning: null,
      });
    }

    const duplicate = await findDuplicateIpnUsage(
      client,
      ipnNumber,
      serviceId,
      individualIndex
    );
    if (duplicate) {
      await client.query('ROLLBACK');
      const warning = formatDuplicateIpnWarning(duplicate, ipnNumber);
      const err = new Error(warning);
      err.statusCode = 409;
      err.code = 'IPN_ALREADY_EXISTS';
      err.data = {
        saved: false,
        warning,
        ipn_number: ipnNumber,
        individual_index: individualIndex,
        duplicate: {
          order_id: duplicate.order_id ?? null,
          order_code: duplicate.order_code ?? null,
          order_service_id: duplicate.order_service_id ?? null,
          individual_index: duplicate.individual_index ?? null,
          individual_name: duplicate.individual_name ?? null,
          source: duplicate.source ?? null,
        },
      };
      throw err;
    }

    const nextIndividuals = patchIndividualIpnNumber(individuals, individualIndex, ipnNumber);
    const updated = await additionalOneOffSnapshotRepo.updateIpnApplicationIndividuals(
      client,
      serviceId,
      nextIndividuals
    );
    if (!updated) {
      const err = new Error('Failed to save IPN number');
      err.statusCode = 500;
      throw err;
    }

    const savedIndividual = findIndividualByIndex(updated.individualsJson, individualIndex);
    await client.query('COMMIT');
    return formatIpnApplicationSnapshotResponse(updated, order, orderService, {
      saved: true,
      ipn_number: ipnNumber,
      individual_index: individualIndex,
      individual_name: savedIndividual?.full_name ?? savedIndividual?.name ?? null,
      warning: null,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  saveIpnApplicationVifCroSubmissionDate,
  saveIpnApplicationIpnNumber,
};
