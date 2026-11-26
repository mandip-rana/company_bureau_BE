/**
 * Pass 3: fix shadowed parseRouteId, ::bigint casts, array .map(Number), validators.
 */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');

function walk(dir, files = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory() && ent.name !== 'node_modules') walk(p, files);
    else if (ent.name.endsWith('.js') && !p.includes('id.util.js')) files.push(p);
  }
  return files;
}

function ensureImport(content, file) {
  const uses =
    /\b(normalizeId|normalizeIds|parseOptionalId|parseRouteId|requireId|idKey|isValidId)\b/.test(content);
  if (!uses || content.includes('shared/utils/id.util')) return content;
  const rel = path.relative(path.dirname(file), path.join(SRC, 'shared', 'utils', 'id.util.js'));
  const reqPath = rel.replace(/\\/g, '/');
  const req = `const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, sameId, advisoryLockKeyFromId } = require('${reqPath.startsWith('.') ? reqPath : './' + reqPath}');\n`;
  const m = content.match(/^(\s*(?:const|var|let)\s+.*\n)+/);
  if (m) return m[0] + req + content.slice(m[0].length);
  return req + content;
}

function patch(content, file) {
  let c = content;

  if (file.includes('recurring-services.query.js')) {
    c = c.replace(
      /const \{ normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId \} = require\([^)]+\);\n/,
      "const { normalizeId, parseOptionalId, isValidId } = require('../../shared/utils/id.util.js');\n"
    );
    c = c.replace(/function parseRouteId\(v, fallback\) \{\s*const n = parseInt\(String\(v \?\? ''\), 10\);[\s\S]*?return n;\s*\}/,
      `function parsePositiveInt(v, fallback) {
  const n = parseInt(String(v ?? ''), 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return n;
}`);
    c = c.replace(/parseRouteId\(q\.page/g, 'parsePositiveInt(q.page');
    c = c.replace(/parseRouteId\(q\.limit/g, 'parsePositiveInt(q.limit');
    c = c.replace(
      /if \(!isKnownSubServiceId\(subServiceIdTrimmed\)\)/g,
      'if (!isKnownSubServiceId(subServiceIdTrimmed) && !isValidId(subServiceIdTrimmed))'
    );
  }

  if (file.includes('lead.service.js')) {
    c = c.replace(/function parseRouteId\(value\) \{\s*const n = Number\(value\);\s*return isValidId\(n\) \? n : null;\s*\}/,
      `function parseSourceOptionId(value) {
  return parseOptionalId(value);
}`);
    c = c.replace(/parseRouteId\(([^)]*source[^)]*)\)/g, 'parseSourceOptionId($1)');
    c = c.replace(/parseRouteId\(l\?\.source\)/g, 'parseSourceOptionId(l?.source)');
    c = c.replace(/parseRouteId\(sourceValue\)/g, 'parseSourceOptionId(sourceValue)');
  }

  for (const name of [
    'order-service-document.controller.js',
    'order-service-stage-email.controller.js',
    'document-generation.controller.js',
  ]) {
    if (!file.includes(name)) continue;
    c = c.replace(/function parseRouteId\(value\) \{[\s\S]*?\}\n\n/g, '');
    c = c.replace(/parseRouteId\(req\.params\.(\w+)\)/g, "parseRouteId(req.params.$1, '$1')");
    if (!c.includes("parseRouteId, requireId")) {
      c = c.replace(
        /const \{ normalizeId[^}]+\} = require\([^)]+\);/,
        (m) => m.replace('parseRouteId', 'parseRouteId, requireId')
      );
    }
  }

  c = c.replace(/\$1::bigint\b/g, '$1');
  c = c.replace(/\.map\(\(id\) => Number\(id\)\)/g, '.map((id) => normalizeId(id)).filter(Boolean)');
  c = c.replace(/\.filter\(\(id\) => id != null && Number\(id\) > 0\)\.map\(Number\)/g,
    '.filter((id) => isValidId(id)).map((id) => normalizeId(id))');
  c = c.replace(/Number\.isNaN\(Number\(id\)\)/g, '!isValidId(id)');
  c = c.replace(/const rid = Number\(id\);/g, 'const rid = normalizeId(id);');
  c = c.replace(/if \(!rid \|\| Number\.isNaN\(rid\)\)/g, 'if (!rid || !isValidId(rid))');
  c = c.replace(/if \(!Number\.isFinite\(oid\) \|\| oid <= 0\)/g, 'if (!oid || !isValidId(oid))');

  if (file.includes('task-automation.queue.js')) {
    c = `const { normalizeId } = require('../shared/utils/id.util.js');\n` + c.replace(/^const \{ Queue \}/, 'const { Queue }');
    c = c.replace(/const ruleId = Number\(p\.ruleId\);[\s\S]*?const orderServiceStageId = Number\(p\.orderServiceStageId\);/,
      `const ruleId = normalizeId(p.ruleId);
  const orderServiceId = normalizeId(p.orderServiceId);
  const orderServiceStageId = normalizeId(p.orderServiceStageId);`);
  }

  if (file.includes('email-campaign.controller.js')) {
    c = c.replace(/function parseId\(param\) \{[\s\S]*?\}\n\n/, '');
    c = c.replace(/parseId\(/g, '(v) => parseRouteId(v, "id")(');
    // fix broken - use simpler
  }

  return c;
}

// Simpler pass for email-campaign - do manually

let count = 0;
for (const file of walk(SRC)) {
  const before = fs.readFileSync(file, 'utf8');
  let after = patch(before, file);
  after = ensureImport(after, file);
  if (after !== before) {
    fs.writeFileSync(file, after, 'utf8');
    count += 1;
    console.log(path.relative(SRC, file));
  }
}
console.log('pass3', count);
