const { normalizeSlabs } = require('./commission-calculation.util');

const MONTH_LABELS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];

function formatHistoryTimestamp(dateLike) {
  const d = dateLike instanceof Date ? dateLike : new Date(dateLike);
  if (Number.isNaN(d.getTime())) return null;
  const month = MONTH_LABELS[d.getUTCMonth()];
  const day = String(d.getUTCDate()).padStart(2, '0');
  const year = d.getUTCFullYear();
  let hours = d.getUTCHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const mins = String(d.getUTCMinutes()).padStart(2, '0');
  return `${month} ${day}, ${year} - ${String(hours).padStart(2, '0')}:${mins} ${ampm}`;
}

function buildUserInitials(firstName, lastName) {
  const a = String(firstName || '').trim().charAt(0);
  const b = String(lastName || '').trim().charAt(0);
  const initials = `${a}${b}`.toUpperCase();
  return initials || '—';
}

function buildUserDisplayName(firstName, lastName) {
  const name = `${String(firstName || '').trim()} ${String(lastName || '').trim()}`.trim();
  return name || 'Unknown user';
}

function formatRate(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function slabsEqual(a, b) {
  return (
    Number(a.minUnits) === Number(b.minUnits) &&
    (a.maxUnits == null ? null : Number(a.maxUnits)) ===
      (b.maxUnits == null ? null : Number(b.maxUnits)) &&
    Number(a.ratePercent) === Number(b.ratePercent)
  );
}

function pickSettingsSnapshot(settings) {
  if (!settings) return { unitSlabs: [], slabAppliesRetroactively: true };
  return {
    unitSlabs: normalizeSlabs(settings.unitSlabs ?? settings.unit_slabs),
    slabAppliesRetroactively: settings.slabAppliesRetroactively !== false,
  };
}

function diffSlabSettings(beforeSettings, afterSettings) {
  const before = pickSettingsSnapshot(beforeSettings);
  const after = pickSettingsSnapshot(afterSettings);
  const changes = [];

  if (before.slabAppliesRetroactively !== after.slabAppliesRetroactively) {
    changes.push({
      field: 'slabAppliesRetroactively',
      text: `Retroactive slab application changed from ${before.slabAppliesRetroactively ? 'enabled' : 'disabled'} to ${after.slabAppliesRetroactively ? 'enabled' : 'disabled'}`,
      from: before.slabAppliesRetroactively,
      to: after.slabAppliesRetroactively,
    });
  }

  const beforeSlabs = before.unitSlabs;
  const afterSlabs = after.unitSlabs;
  const maxLen = Math.max(beforeSlabs.length, afterSlabs.length);

  for (let i = 0; i < maxLen; i += 1) {
    const oldSlab = beforeSlabs[i];
    const newSlab = afterSlabs[i];

    if (!oldSlab && newSlab) {
      changes.push({
        field: 'slabAdded',
        slabIndex: i,
        text: `Slab tier ${i + 1} added (Min Units ${newSlab.minUnits}, Rate ${formatRate(newSlab.ratePercent)}%)`,
        from: null,
        to: newSlab,
      });
      continue;
    }
    if (oldSlab && !newSlab) {
      changes.push({
        field: 'slabRemoved',
        slabIndex: i,
        text: `Slab tier ${i + 1} removed`,
        from: oldSlab,
        to: null,
      });
      continue;
    }
    if (!oldSlab || !newSlab || slabsEqual(oldSlab, newSlab)) continue;

    if (Number(oldSlab.minUnits) !== Number(newSlab.minUnits)) {
      changes.push({
        field: 'minUnits',
        slabIndex: i,
        text: `Min Units updated from ${oldSlab.minUnits} to ${newSlab.minUnits}`,
        from: oldSlab.minUnits,
        to: newSlab.minUnits,
      });
    }

    const oldMax = oldSlab.maxUnits == null ? 'unlimited' : oldSlab.maxUnits;
    const newMax = newSlab.maxUnits == null ? 'unlimited' : newSlab.maxUnits;
    if (oldMax !== newMax) {
      changes.push({
        field: 'maxUnits',
        slabIndex: i,
        text: `Max Units updated from ${oldMax} to ${newMax}`,
        from: oldSlab.maxUnits ?? null,
        to: newSlab.maxUnits ?? null,
      });
    }

    if (Number(oldSlab.ratePercent) !== Number(newSlab.ratePercent)) {
      changes.push({
        field: 'commissionRate',
        slabIndex: i,
        text: `Commission Rate changed from ${formatRate(oldSlab.ratePercent)}% to ${formatRate(newSlab.ratePercent)}%`,
        from: oldSlab.ratePercent,
        to: newSlab.ratePercent,
      });
    }
  }

  return changes;
}

function mapHistoryRowToResponse(row) {
  const changes = Array.isArray(row.changes)
    ? row.changes.map((c) => (typeof c === 'string' ? c : c.text)).filter(Boolean)
    : [];

  return {
    timestamp: formatHistoryTimestamp(row.createdAt),
    status: String(row.status || 'archived').toUpperCase(),
    changes,
    modifiedBy: {
      name: buildUserDisplayName(row.changedByFirstName, row.changedByLastName),
      initials: buildUserInitials(row.changedByFirstName, row.changedByLastName),
    },
  };
}

module.exports = {
  formatHistoryTimestamp,
  buildUserInitials,
  buildUserDisplayName,
  diffSlabSettings,
  pickSettingsSnapshot,
  mapHistoryRowToResponse,
};
