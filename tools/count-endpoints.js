const fs = require('fs');
const path = require('path');

/**
 * Counts Express endpoints by scanning route files and counting:
 * - router.<method>('/path', ...)
 * - router.route('/path').<method>(...).<method>(...)
 *
 * Notes:
 * - This is a static estimate (string-based), not a runtime router introspection.
 * - It ignores router.use() mounts and non-string computed paths.
 */

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const root = path.resolve(__dirname, '..');
const srcRoot = path.join(root, 'src');

const routeFiles = walk(srcRoot).filter((f) => /(?:^|\\)routes\.js$/.test(f) || /\.routes\.js$/.test(f));

const directMethodRe =
  /\brouter\.(get|post|put|patch|delete|options|head|all)\s*\(\s*(["'`])([\s\S]*?)\2/gi;
const routeCallRe = /\brouter\.route\s*\(\s*(["'`])([\s\S]*?)\1\s*\)/gi;
const chainedMethodRe = /\.(get|post|put|patch|delete|options|head|all)\s*\(/gi;

function isSimplePathLiteral(s) {
  // Keep it conservative: only count typical single-line string paths like "/foo/:id"
  return typeof s === 'string' && !s.includes('\n') && !s.includes('\r') && s.trim().startsWith('/');
}

let total = 0;
const perFile = [];

for (const file of routeFiles) {
  const src = fs.readFileSync(file, 'utf8');
  let count = 0;

  for (const m of src.matchAll(directMethodRe)) {
    const pathArg = m[3] ?? '';
    if (isSimplePathLiteral(pathArg)) count += 1;
  }

  for (const m of src.matchAll(routeCallRe)) {
    const start = (m.index ?? 0) + m[0].length;
    const lookAhead = src.slice(start, Math.min(src.length, start + 1200));

    let cut = lookAhead.length;
    const semi = lookAhead.indexOf(';');
    if (semi !== -1) cut = Math.min(cut, semi);
    const dbl = lookAhead.indexOf('\n\n');
    if (dbl !== -1) cut = Math.min(cut, dbl);
    const segment = lookAhead.slice(0, cut);

    count += [...segment.matchAll(chainedMethodRe)].length;
  }

  perFile.push({
    file: path.relative(root, file).replaceAll('\\', '/'),
    endpoints: count,
  });
  total += count;
}

perFile.sort((a, b) => b.endpoints - a.endpoints);

console.log(
  JSON.stringify(
    {
      routeFiles: routeFiles.length,
      totalEndpoints: total,
      topFiles: perFile.slice(0, 20),
    },
    null,
    2
  )
);

