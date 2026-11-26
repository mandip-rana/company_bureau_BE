/**
 * Sanitized email previews for CRM storage (GDPR/size minimization).
 * Full bodies remain in Microsoft Graph; metadata-only mode stores preview only (no snapshot).
 */

const BODY_PREVIEW_MAX = 500;
const BODY_SNAPSHOT_MAX_BYTES = 20 * 1024;

const BASE64_IMG_RE = /data:image\/[^;]+;base64,[A-Za-z0-9+/=\s]+/gi;
const TRACKING_IMG_RE = /<img[^>]+(?:width|height)\s*=\s*["']?1["']?[^>]*>/gi;
const QUOTED_REPLY_MARKERS = [
  /^On .+ wrote:\s*$/im,
  /^-{2,}\s*Original Message\s*-{2,}/im,
  /^From:\s.+$/im,
  /^_{5,}/m,
  /class=["']?gmail_quote/i,
  /<blockquote/i,
];

function stripHtmlToPlain(html) {
  if (!html || typeof html !== 'string') return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateAtQuotedChain(text) {
  if (!text) return '';
  const lines = String(text).split('\n');
  const kept = [];
  for (const line of lines) {
    const t = line.trim();
    if (QUOTED_REPLY_MARKERS.some((re) => re.test(t) || re.test(line))) break;
    if (t.startsWith('>')) break;
    kept.push(line);
  }
  return kept.join('\n').trim();
}

const OUTLOOK_REPLY_HR_RE = /<hr[^>]*tabindex=["']-1["'][^>]*>/i;
const OUTLOOK_REPLY_DIV_RE = /<div[^>]+id=["']divRplyFwdMsg["']/i;

function sanitizeHtmlForSnapshot(html) {
  if (!html || typeof html !== 'string') return '';
  let out = html
    .replace(BASE64_IMG_RE, '')
    .replace(TRACKING_IMG_RE, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  out = truncateAtQuotedChain(out);
  return out.trim();
}

function unwrapHtmlBodyContent(html) {
  if (!html || typeof html !== 'string') return '';
  const bodies = [...html.matchAll(/<body[^>]*>([\s\S]*?)<\/body>/gi)];
  if (bodies.length) {
    const best = bodies
      .map((m) => m[1])
      .sort((a, b) => stripHtmlToPlain(b).length - stripHtmlToPlain(a).length)[0];
    if (best && stripHtmlToPlain(best).trim()) return best;
    return bodies[bodies.length - 1][1];
  }
  const open = html.match(/<body[^>]*>([\s\S]*)$/i);
  if (open) return open[1];
  return html;
}

function isTrivialHtmlSkeleton(text) {
  const raw = String(text || '').trim();
  if (!raw) return true;
  const plain = stripHtmlToPlain(raw).trim();
  if (plain.length >= 3) return false;
  const lower = raw.toLowerCase();
  if (lower.startsWith('<html') && !lower.includes('<body')) return true;
  if (/^<html>\s*<head[\s>]/i.test(raw) && plain.length < 3) return true;
  return plain.length === 0 && /<[a-z]/i.test(raw);
}

/** Keep only the current message content (strip Outlook/Gmail quoted reply chains). */
function extractCurrentMessageContent(html) {
  if (!html || typeof html !== 'string') return '';
  let content = unwrapHtmlBodyContent(html);

  const hrIdx = content.search(OUTLOOK_REPLY_HR_RE);
  if (hrIdx > 0) content = content.slice(0, hrIdx);

  const rplyIdx = content.search(OUTLOOK_REPLY_DIV_RE);
  if (rplyIdx > 0) content = content.slice(0, rplyIdx);

  if (isTrivialHtmlSkeleton(content)) {
    const plain = stripHtmlToPlain(html);
    if (plain.trim().length >= 3) return plain.trim();
  }

  if (content.trim().startsWith('<')) return sanitizeHtmlForSnapshot(content);
  return truncateAtQuotedChain(content);
}

/**
 * Build API display fields from raw Graph HTML without persisting to DB.
 * Matches legacy body / bodyPreview / bodySnapshot shape.
 */
function buildDisplayBodyFieldsFromGraph(fullRaw, opts = {}) {
  const raw = fullRaw != null ? String(fullRaw) : '';
  const graphPreview = opts.graphPreview?.trim() || '';
  let current = extractCurrentMessageContent(raw);

  if (isTrivialHtmlSkeleton(current)) {
    if (graphPreview) current = graphPreview;
    else {
      const plain = stripHtmlToPlain(raw).trim();
      current = plain.length >= 3 ? plain : raw;
    }
  }

  if (!current) current = graphPreview || raw;

  const { bodySnapshot } = buildEmailBodyFields(current);
  let body = bodySnapshot || current || raw || '';

  if (isTrivialHtmlSkeleton(body) && graphPreview) {
    body = graphPreview;
  }

  const bodyPreview = buildBodyPreview(body);
  return {
    body,
    bodyPreview: bodyPreview || null,
    bodySnapshot: bodySnapshot || body || null,
  };
}

function buildBodyPreview(fullBody, graphPreview) {
  if (graphPreview && typeof graphPreview === 'string') {
    return graphPreview.trim().slice(0, BODY_PREVIEW_MAX);
  }
  const raw = String(fullBody || '');
  const plain = /<[^>]+>/.test(raw) ? stripHtmlToPlain(raw) : raw.replace(/\s+/g, ' ').trim();
  return plain.slice(0, BODY_PREVIEW_MAX);
}

/**
 * @param {string} fullBody - raw Graph body.content
 * @param {{ graphPreview?: string }} [opts]
 * @returns {{ bodyPreview: string, bodySnapshot: string }}
 */
function buildEmailBodyFields(fullBody, opts = {}) {
  const raw = fullBody != null ? String(fullBody) : '';
  const bodyPreview = buildBodyPreview(raw, opts.graphPreview);

  let snapshot = raw.trim().startsWith('<') ? sanitizeHtmlForSnapshot(raw) : truncateAtQuotedChain(raw);
  if (!snapshot && bodyPreview) snapshot = bodyPreview;
  if (Buffer.byteLength(snapshot, 'utf8') > BODY_SNAPSHOT_MAX_BYTES) {
    snapshot = Buffer.from(snapshot, 'utf8').subarray(0, BODY_SNAPSHOT_MAX_BYTES).toString('utf8');
  }

  return { bodyPreview, bodySnapshot: snapshot || null };
}

function getDisplayTextFromRow(row) {
  if (!row) return '';
  return (
    row.bodySnapshot ||
    row.body_snapshot ||
    row.bodyPreview ||
    row.body_preview ||
    row.body ||
    ''
  );
}

module.exports = {
  BODY_PREVIEW_MAX,
  BODY_SNAPSHOT_MAX_BYTES,
  stripHtmlToPlain,
  extractCurrentMessageContent,
  buildBodyPreview,
  buildEmailBodyFields,
  buildDisplayBodyFieldsFromGraph,
  isTrivialHtmlSkeleton,
  getDisplayTextFromRow,
};
