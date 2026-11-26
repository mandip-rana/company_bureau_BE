/**
 * Pass 2: Number(*) on *Id fields, validators, queues, remaining controllers.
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
    /\b(normalizeId|normalizeIds|parseOptionalId|parseRouteId|requireId|idKey|isValidId|isPresentId|sameId|advisoryLockKeyFromId)\b/.test(
      content
    );
  if (!uses || content.includes('shared/utils/id.util')) return content;
  const rel = path.relative(path.dirname(file), path.join(SRC, 'shared', 'utils', 'id.util.js'));
  const reqPath = rel.replace(/\\/g, '/');
  const req = `const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('${reqPath.startsWith('.') ? reqPath : './' + reqPath}');\n`;
  const m = content.match(/^(\s*(?:const|var|let)\s+.*\n)+/);
  if (m) return m[0] + req + content.slice(m[0].length);
  return req + content;
}

function patch(content) {
  let c = content;
  // Entity id Number() -> normalizeId()
  c = c.replace(/\bNumber\(([a-zA-Z_][a-zA-Z0-9_]*[iI]d(?:Input|Raw)?)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\(([a-zA-Z_][a-zA-Z0-9_]*_id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((row\.id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((r\.id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((t\.[a-zA-Z_]+Id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((rule\.id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((service\.id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((service\.orderId)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((stage\.orderServiceId)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((previousActive\.id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((payload\.[a-zA-Z]+Id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((ctx\.[a-zA-Z]+Id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((existing\.[a-zA-Z]+Id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((orderRow\.clientId)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((orderRow\?\.clientId)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((first\.assignedToUserId)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((assignedToUserId)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((automationRuleId)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((ref\.orderServiceStageId)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((lead\.enquiryId)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((l\.enquiryId)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((l\.id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((c\.id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((d\.id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((o\.id)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((oid)\)/g, 'normalizeId($1)');
  c = c.replace(/\bNumber\((sid)\)/g, 'normalizeId($1)');

  c = c.replace(/!Number\.isInteger\((\w+)\)\s*\|\|\s*\1\s*<=\s*0/g, '!isValidId($1)');
  c = c.replace(/Number\.isInteger\((\w+)\)\s*&&\s*\1\s*>\s*0/g, 'isValidId($1)');
  c = c.replace(/(\w+Id)\s*<=\s*0/g, '!isValidId($1)');
  c = c.replace(/(\w+_id)\s*<=\s*0/g, '!isValidId($1)');
  c = c.replace(/if \(!(\w+Id) \|\| Number\.isNaN\(\1\)\)/g, 'if (!$1 || !isValidId($1))');
  c = c.replace(/Number\.isFinite\(Number\(ctx\.orderServiceId\)\)/g, 'isValidId(ctx.orderServiceId)');
  c = c.replace(/Number\.isFinite\(Number\(ctx\.orderId\)\)/g, 'isValidId(ctx.orderId)');
  c = c.replace(/Number\.isFinite\(Number\((\w+Id)\)\)/g, 'isValidId($1)');
  c = c.replace(/Number\((\w+Id)\)\s*!==\s*Number\((\w+Id)\)/g, '!sameId($1, $2)');
  c = c.replace(/Number\((\w+)\)\s*!==\s*Number\((\w+)\)/g, '!sameId($1, $2)');

  c = c.replace(/parsePositiveInt/g, 'parseRouteId');
  c = c.replace(/function parseId\((\w+)\)\s*\{\s*return parseInt\(\1,\s*10\);\s*\}/g,
    'function parseId(v) { return parseRouteId(v, "id"); }');

  c = c.replace(/req\.query\.(\w+_id)\s*\?\s*Number\(req\.query\.\1\)/g,
    'parseOptionalId(req.query.$1)');

  c = c.replace(/getUserId\(\)\s*\{[^}]*Number\(req\.user\.userId\)/g,
    (m) => m.replace('Number(req.user.userId)', 'normalizeId(req.user.userId)'));

  c = c.replace(/Number\.isNaN\(Number\((deptId|dept_id|department_id)\)\)/g,
    '!parseOptionalId($1) && $1 != null && String($1).trim() !== ""');

  c = c.replace(/profileId % 2147483647/g, 'advisoryLockKeyFromId(profileId)');
  c = c.replace(/oid % 2147483647/g, 'advisoryLockKeyFromId(oid)');

  c = c.replace(/const DEFAULT_TASK_TYPE_ID = 59;/g,
    'const DEFAULT_TASK_TYPE_ID = process.env.DEFAULT_TASK_TYPE_ID || null;');
  c = c.replace(
    /const STATIC_ORDER_FORM_TASK_TYPE_ID = Number\(process\.env\.ORDER_FORM_SUBMIT_TASK_TYPE_ID \|\| 59\);/g,
    'const STATIC_ORDER_FORM_TASK_TYPE_ID = process.env.ORDER_FORM_SUBMIT_TASK_TYPE_ID || null;'
  );
  c = c.replace(
    /const STATIC_ORDER_FORM_ACTIVITY_TYPE_ID = Number\(process\.env\.ORDER_FORM_SUBMIT_ACTIVITY_TYPE_ID \|\| 61\);/g,
    'const STATIC_ORDER_FORM_ACTIVITY_TYPE_ID = process.env.ORDER_FORM_SUBMIT_ACTIVITY_TYPE_ID || null;'
  );

  return c;
}

let count = 0;
for (const file of walk(SRC)) {
  const before = fs.readFileSync(file, 'utf8');
  let after = patch(before);
  after = ensureImport(after, file);
  if (after !== before) {
    fs.writeFileSync(file, after, 'utf8');
    count += 1;
    console.log('patched', path.relative(SRC, file));
  }
}
console.log('pass2 done', count);
