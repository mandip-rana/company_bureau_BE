/**
 * Pass 4: fix broken ternaries and remove Number.isNaN checks after parseRouteId.
 */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');

function walk(dir, files = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory() && ent.name !== 'node_modules') walk(p, files);
    else if (ent.name.endsWith('.js')) files.push(p);
  }
  return files;
}

function patch(content) {
  let c = content;
  c = c.replace(
    /parseOptionalId\(([^)]+)\)\s*:\s*undefined/g,
    '($1 ? parseOptionalId($1) : undefined)'
  );
  // Remove redundant NaN checks right after parseRouteId assignment (UUID strings)
  c = c.replace(
    /\n\s*if \(Number\.isNaN\((\w+)\)\) \{\s*\n\s*return handleResponse\([^;]+;\s*\n\s*\}/g,
    ''
  );
  c = c.replace(
    /\n\s*if \(Number\.isNaN\((\w+)\)\) \{\s*\n\s*return \w+\([^;]+;\s*\n\s*\}/g,
    ''
  );
  c = c.replace(
    /if \(Number\.isNaN\((\w+)\) \|\| Number\.isNaN\((\w+)\)\) \{\s*return handleResponse\([^}]+\}, null\);\s*\}/g,
    ''
  );
  c = c.replace(
    /if \(Number\.isNaN\((\w+)\) \|\| Number\.isNaN\((\w+)\) \|\| Number\.isNaN\((\w+)\)\) \{\s*return handleResponse\([^}]+\}, null\);\s*\}/g,
    ''
  );
  // task-automation Number.isFinite on UUID ids
  c = c.replace(/Number\.isFinite\((ruleId|orderServiceId|orderServiceStageId|orderId|clientId)\)/g, 'isValidId($1)');
  c = c.replace(/!Number\.isFinite\((ruleId|orderServiceId|orderServiceStageId|orderId|clientId)\)/g, '!isValidId($1)');
  c = c.replace(
    /(campaignId|groupId|logId): Number\.isFinite\((\1)\) && \2 > 0 \? \2 : null/g,
    '$1: isValidId($2) ? normalizeId($2) : null'
  );
  c = c.replace(
    /parsedRuleId != null && Number\.isFinite\(parsedRuleId\) \? parsedRuleId : null/g,
    'parsedRuleId != null && isValidId(parsedRuleId) ? parsedRuleId : null'
  );
  c = c.replace(
    /parsedOsId != null && Number\.isFinite\(parsedOsId\) \? parsedOsId : null/g,
    'parsedOsId != null && isValidId(parsedOsId) ? parsedOsId : null'
  );
  c = c.replace(
    /parsedStageId != null && Number\.isFinite\(parsedStageId\) \? parsedStageId : null/g,
    'parsedStageId != null && isValidId(parsedStageId) ? parsedStageId : null'
  );
  c = c.replace(/if \(!Number\.isFinite\(clientId\)\)/g, 'if (!isValidId(clientId))');
  c = c.replace(/if \(!Number\.isFinite\(ruleId\)\)/g, 'if (!isValidId(ruleId))');
  c = c.replace(/return Number\.isFinite\(deptId\) && deptId > 0/g, 'return isValidId(deptId)');
  c = c.replace(/if \(!Number\.isFinite\(clientId\)\)/g, 'if (!isValidId(clientId))');
  c = c.replace(
    /if \(!orderId \|\| Number\.isNaN\(orderId\) \|\| !serviceId \|\| Number\.isNaN\(serviceId\) \|\| !templateId \|\| Number\.isNaN\(templateId\)\)/g,
    'if (!orderId || !isValidId(orderId) || !serviceId || !isValidId(serviceId) || !templateId || !isValidId(templateId)'
  );
  c = c.replace(/if \(!Number\.isFinite\(clientId\)\)/g, 'if (!isValidId(clientId))');
  return c;
}

let n = 0;
for (const file of walk(SRC)) {
  if (file.includes('id.util.js') || file.includes('aml-hq-credentials') || file.includes('aml.service.js'))
    continue;
  const before = fs.readFileSync(file, 'utf8');
  const after = patch(before);
  if (after !== before) {
    fs.writeFileSync(file, after, 'utf8');
    n++;
    console.log(path.relative(SRC, file));
  }
}
console.log('pass4', n);
