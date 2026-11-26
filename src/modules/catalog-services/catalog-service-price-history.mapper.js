const { normalizeId, idKey } = require('../../shared/utils/id.util.js');
const { priceIncVat } = require('./service-pricing.util');

const SERVICE_PRICE_FIELD_KEYS = [
  'standardPrice',
  'paPrice',
  'vatPercent',
  'isVatIncluded',
  'isActive',
];

const SERVICE_CREATE_FIELD_KEYS = [
  ...SERVICE_PRICE_FIELD_KEYS,
  'serviceName',
  'serviceId',
  'serviceCode',
];

const CLIENT_OVERRIDE_FIELD_KEYS = ['price', 'vatPercent', 'notes'];

const FIELD_LABELS = {
  standardPrice: 'Standard price (ex VAT)',
  paPrice: 'PA price (ex VAT)',
  vatPercent: 'VAT rate',
  isVatIncluded: 'VAT optional',
  isActive: 'Active',
  serviceName: 'Service name',
  serviceId: 'Service ID',
  serviceCode: 'Service code',
  price: 'Client price (ex VAT)',
  notes: 'Notes',
};

const ACTION_META = {
  created: { scope: 'catalog', action: 'service_created', actionLabel: 'Service created' },
  deleted: { scope: 'catalog', action: 'service_deleted', actionLabel: 'Service deleted' },
  service_global: { scope: 'catalog', action: 'catalog_price_updated', actionLabel: 'Catalog price updated' },
  client_override_created: {
    scope: 'client',
    action: 'client_price_created',
    actionLabel: 'Client price added',
  },
  client_override_updated: {
    scope: 'client',
    action: 'client_price_updated',
    actionLabel: 'Client price updated',
  },
  client_override_deleted: {
    scope: 'client',
    action: 'client_price_removed',
    actionLabel: 'Client price removed',
  },
};

function parseClientNameFromSummary(summary) {
  if (!summary || typeof summary !== 'string') return null;
  const m = summary.match(
    /^(?:Client override for|Updated client override for|Removed client override for)\s+(.+)$/i
  );
  return m ? m[1].trim() : null;
}

function extractClientIdFromRow(row) {
  if (row?.clientId) return normalizeId(row.clientId) || null;
  const fromNew = row?.newValue?.clientId ?? row?.newValue?.client_id;
  const fromOld = row?.oldValue?.clientId ?? row?.oldValue?.client_id;
  return normalizeId(fromNew ?? fromOld) || null;
}

function formatMoney(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return `€${n.toFixed(2)}`;
}

function formatVatPercent(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return `${n}%`;
}

function formatBoolean(value) {
  if (value === true) return 'Yes';
  if (value === false) return 'No';
  return null;
}

function formatFieldDisplay(field, value) {
  if (value == null || value === '') return '—';
  if (field === 'standardPrice' || field === 'paPrice' || field === 'price') {
    return formatMoney(value) ?? '—';
  }
  if (field === 'vatPercent') return formatVatPercent(value) ?? '—';
  if (field === 'isActive' || field === 'isVatIncluded') {
    return formatBoolean(value) ?? '—';
  }
  if (field === 'notes') {
    const s = String(value).trim();
    return s || '—';
  }
  return String(value);
}

function diffFields(oldVal, newVal, fieldKeys) {
  const changes = [];
  for (const field of fieldKeys) {
    if (oldVal?.[field] === undefined && newVal?.[field] === undefined) continue;
    const previous = oldVal?.[field] ?? null;
    const current = newVal?.[field] ?? null;
    if (JSON.stringify(previous) === JSON.stringify(current)) continue;

    const from = formatFieldDisplay(field, previous);
    const to = formatFieldDisplay(field, current);
    const entry = {
      label: FIELD_LABELS[field] || field,
      from,
      to,
    };

    if (field === 'standardPrice' || field === 'paPrice' || field === 'price') {
      const vat = newVal?.vatPercent ?? oldVal?.vatPercent;
      if (vat != null) {
        if (previous != null) entry.fromIncVat = formatMoney(priceIncVat(previous, vat));
        if (current != null) entry.toIncVat = formatMoney(priceIncVat(current, vat));
      }
    }

    changes.push(entry);
  }
  return changes;
}

function resolveActionMeta(changeType) {
  return (
    ACTION_META[changeType] || {
      scope: 'other',
      action: changeType || 'unknown',
      actionLabel: 'Change',
    }
  );
}

function formatChangedAtDisplay(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-IE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

function buildTitle({ actionMeta, clientName, changes, serviceName }) {
  const client = clientName || 'Client';
  if (actionMeta.action === 'service_created') {
    return `Service created — ${serviceName || 'catalog entry'}`;
  }
  if (actionMeta.action === 'service_deleted') {
    return `Service deleted — ${serviceName || 'catalog entry'}`;
  }
  if (actionMeta.action === 'client_price_created') {
    return `${client} — client price added`;
  }
  if (actionMeta.action === 'client_price_removed') {
    return `${client} — client price removed`;
  }
  if (actionMeta.action === 'client_price_updated') {
    const price = changes.find((c) => c.label === FIELD_LABELS.price);
    if (price && price.from !== '—' && price.to !== '—') {
      return `${client} — price ${price.from} → ${price.to}`;
    }
    return `${client} — client price updated`;
  }
  if (actionMeta.action === 'catalog_price_updated') {
    const std = changes.find((c) => c.label === FIELD_LABELS.standardPrice);
    const pa = changes.find((c) => c.label === FIELD_LABELS.paPrice);
    const bits = [];
    if (std) bits.push(`Standard ${std.from} → ${std.to}`);
    if (pa) bits.push(`PA ${pa.from} → ${pa.to}`);
    if (bits.length) return bits.join(' · ');
    if (changes.length) return `Catalog updated (${changes.map((c) => c.label).join(', ')})`;
    return 'Catalog service updated';
  }
  return null;
}

function buildDescription({ actionMeta, clientName, changes }) {
  if (actionMeta.action === 'client_price_created') {
    const price = changes.find((c) => c.label === FIELD_LABELS.price);
    const vat = changes.find((c) => c.label === FIELD_LABELS.vatPercent);
    if (price) {
      const vatText = vat?.to && vat.to !== '—' ? ` (${vat.to} VAT)` : '';
      return `Set ${clientName || 'client'} price to ${price.to} ex VAT${vatText}.`;
    }
  }
  if (actionMeta.action === 'client_price_removed') {
    return `Removed custom pricing for ${clientName || 'client'}. Catalog default pricing applies.`;
  }
  if (actionMeta.action === 'service_created') {
    const std = changes.find((c) => c.label === FIELD_LABELS.standardPrice);
    const pa = changes.find((c) => c.label === FIELD_LABELS.paPrice);
    const bits = [];
    if (std) bits.push(`Standard ${std.to} ex VAT`);
    if (pa) bits.push(`PA ${pa.to} ex VAT`);
    return bits.length ? `Initial pricing: ${bits.join(', ')}.` : 'Service added to catalog.';
  }
  if (!changes.length) return null;
  return changes.map((c) => `${c.label}: ${c.from} → ${c.to}`).join(' · ');
}

function resolveFieldKeysForRow(row) {
  if (row.changeType === 'client_override_created') {
    return { oldVal: null, newVal: row.newValue, keys: CLIENT_OVERRIDE_FIELD_KEYS };
  }
  if (row.changeType === 'client_override_deleted') {
    return { oldVal: row.oldValue, newVal: null, keys: CLIENT_OVERRIDE_FIELD_KEYS };
  }
  if (row.changeType === 'client_override_updated') {
    return { oldVal: row.oldValue, newVal: row.newValue, keys: CLIENT_OVERRIDE_FIELD_KEYS };
  }
  if (row.changeType === 'created') {
    return { oldVal: null, newVal: row.newValue, keys: SERVICE_CREATE_FIELD_KEYS };
  }
  if (row.changeType === 'deleted') {
    return { oldVal: row.oldValue, newVal: null, keys: SERVICE_PRICE_FIELD_KEYS };
  }
  return { oldVal: row.oldValue, newVal: row.newValue, keys: SERVICE_PRICE_FIELD_KEYS };
}

function formatPriceHistoryItem(row, { clientNameById = new Map(), service = null } = {}) {
  const actionMeta = resolveActionMeta(row.changeType);
  const clientId = extractClientIdFromRow(row);
  const clientName =
    row.clientCompanyName ||
    (clientId && clientNameById.get(idKey(clientId))) ||
    parseClientNameFromSummary(row.summary) ||
    null;

  const { oldVal, newVal, keys } = resolveFieldKeysForRow(row);
  const changes = diffFields(oldVal, newVal, keys);
  const serviceName = service?.serviceName ?? newVal?.serviceName ?? oldVal?.serviceName ?? null;

  return {
    id: row.id,
    changedAt: row.createdAt ?? null,
    changedAtDisplay: formatChangedAtDisplay(row.createdAt),
    changedBy: row.changedByUserName || row.changedByUserEmail || 'Unknown user',
    changedByUserId: row.changedByUserId ?? null,
    scope: actionMeta.scope,
    action: actionMeta.action,
    actionLabel: actionMeta.actionLabel,
    clientId,
    clientName,
    title: buildTitle({ actionMeta, clientName, changes, serviceName }) || row.summary || actionMeta.actionLabel,
    description: buildDescription({ actionMeta, clientName, changes }) || row.summary || actionMeta.actionLabel,
    changes,
  };
}

function collectClientIdsFromHistoryRows(items) {
  const ids = new Set();
  for (const row of items || []) {
    const cid = extractClientIdFromRow(row);
    if (cid) ids.add(cid);
  }
  return [...ids];
}

function formatPriceHistoryResponse(service, listResult, clientRows = []) {
  const clientNameById = new Map();
  for (const c of clientRows || []) {
    const key = idKey(c.id);
    if (!key) continue;
    clientNameById.set(key, c.companyName ?? c.company_name ?? null);
  }

  const items = (listResult?.items || []).map((row) =>
    formatPriceHistoryItem(row, { clientNameById, service })
  );

  return {
    service: service
      ? {
          id: service.id,
          serviceId: service.serviceId ?? null,
          serviceName: service.serviceName,
        }
      : null,
    items,
    meta: {
      total: listResult?.total ?? items.length,
      page:
        listResult?.limit > 0
          ? Math.floor((listResult?.offset ?? 0) / listResult.limit) + 1
          : 1,
      limit: listResult?.limit ?? items.length,
      totalPages:
        listResult?.limit > 0
          ? Math.ceil((listResult?.total ?? 0) / listResult.limit)
          : 1,
    },
  };
}

module.exports = {
  formatPriceHistoryItem,
  formatPriceHistoryResponse,
  collectClientIdsFromHistoryRows,
};
