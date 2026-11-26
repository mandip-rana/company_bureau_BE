/**
 * One-off codemod: SQL uuid casts + common id coercion patterns.
 * Run: node scripts/apply-uuid-id-patches.js
 */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const ID_UTIL = "require('../shared/utils/id.util')";
const ID_UTIL_DEPTH = (rel) => {
  const depth = rel.split(path.sep).filter((p) => p === '..').length;
  const up = '../'.repeat(depth || 1);
  return `require('${up}shared/utils/id.util')`;
};

function walk(dir, files = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory() && ent.name !== 'node_modules') walk(p, files);
    else if (ent.name.endsWith('.js') && !p.includes('id.util.js')) files.push(p);
  }
  return files;
}

function relFromSrc(file) {
  return path.relative(path.join(SRC, '..'), file).replace(/\\/g, '/');
}

function ensureIdUtilImport(content, file) {
  if (content.includes('shared/utils/id.util')) return content;
  if (!content.includes('idKey(') && !content.includes('parseRouteId(') && !content.includes('normalizeId(') &&
      !content.includes('normalizeIds(') && !content.includes('parseOptionalId(') && !content.includes('requireId(') &&
      !content.includes('isValidId(') && !content.includes('advisoryLockKeyFromId(') && !content.includes('sameId(')) {
    return content;
  }
  const rel = path.relative(path.dirname(file), path.join(SRC, 'shared', 'utils', 'id.util.js'));
  const reqPath = rel.startsWith('.') ? rel : `./${rel}`;
  const req = `const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('${reqPath.replace(/\\/g, '/')}');\n`;
  const m = content.match(/^(\s*(?:const|var|let)\s+.*\n)+/);
  if (m) return m[0] + req + content.slice(m[0].length);
  return req + content;
}

function patch(content) {
  let c = content;
  c = c.replace(/::bigint\[\]/g, '::uuid[]');
  c = c.replace(/::int\[\]/g, '::uuid[]');
  c = c.replace(/array_position\(\$3::uuid\[\], osd\.id::bigint\)/g, 'array_position($3::uuid[], osd.id)');
  c = c.replace(/array_position\(\$3::uuid\[\], id::bigint\)/g, 'array_position($3::uuid[], id)');
  c = c.replace(/parseInt\(req\.params\.(\w+),\s*10\)/g, "parseRouteId(req.params.$1, '$1')");
  c = c.replace(
    /roleIds\.map\(\(id\) => Number\(id\)\)\.filter\(\(id\) => Number\.isInteger\(id\)(?:\s*&&\s*id\s*>\s*0)?\)/g,
    'normalizeIds(roleIds)'
  );
  c = c.replace(
    /roleIds\.map\(\(id\) => Number\(id\)\)\.filter\(\(id\) => Number\.isInteger\(id\)\)/g,
    'normalizeIds(roleIds)'
  );
  c = c.replace(/return roleResult\.rows\.map\(\(row\) => Number\(row\.role_id\)\)\.filter\(\(id\) => Number\.isInteger\(id\)\)/g,
    'return normalizeIds(roleResult.rows.map((row) => row.role_id))');
  c = c.replace(/const uid = Number\(userId\);\s*\n\s*if \(!uid \|\| Number\.isNaN\(uid\)\) return \[\]/g,
    'const uid = normalizeId(userId);\n  if (!uid || !isValidId(uid)) return []');
  c = c.replace(/id: Number\(r\.id\)/g, 'id: r.id');
  c = c.replace(/const numId = Number\(id\);\s*\n\s*if \(!numId \|\| Number\.isNaN\(numId\)\)/g,
    'const numId = normalizeId(id);\n  if (!numId || !isValidId(numId))');
  c = c.replace(/const id = Number\(roleId\);\s*\n\s*if \(!Number\.isInteger\(id\)\) return;/g,
    'const id = normalizeId(roleId);\n  if (!id || !isValidId(id)) return;');
  c = c.replace(/userIds\.map\(Number\)\.filter\(\(id\) => id > 0\)/g,
    'normalizeIds(userIds)');
  c = c.replace(/new Map\((\w+)\.map\(\((\w+)\) => \[Number\(\2\.id\), \2\]\)\)/g,
    'new Map($1.map(($2) => [idKey($2.id), $2]).filter(([k]) => k))');
  c = c.replace(/\.get\(Number\(([^)]+)\)\)/g, '.get(idKey($1))');
  c = c.replace(/byOrder\.get\(Number\(o\.id\)\)/g, 'byOrder.get(idKey(o.id))');
  c = c.replace(/resolvedDepartmentId = department_id != null \? parseInt\(department_id, 10\) : null/g,
    'resolvedDepartmentId = department_id != null ? parseOptionalId(department_id) : null');
  c = c.replace(/if \(resolvedDepartmentId == null \|\| Number\.isNaN\(resolvedDepartmentId\)\)/g,
    'if (resolvedDepartmentId == null)');
  c = c.replace(/const id = Number\(clientId\);\s*\n/g, 'const id = normalizeId(clientId);\n');
  c = c.replace(/Number\(clientId\)/g, 'normalizeId(clientId)');
  c = c.replace(/resolveEnsureAmlJobId[\s\S]*?const id = Number\(clientId\)/,
    (m) => m.replace('const id = Number(clientId)', 'const id = normalizeId(clientId)'));
  return c;
}

let count = 0;
for (const file of walk(SRC)) {
  const before = fs.readFileSync(file, 'utf8');
  let after = patch(before);
  after = ensureIdUtilImport(after, file);
  if (after !== before) {
    fs.writeFileSync(file, after, 'utf8');
    count += 1;
    console.log('patched', relFromSrc(file));
  }
}
console.log('done', count, 'files');
