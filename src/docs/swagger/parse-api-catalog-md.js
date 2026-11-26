const fs = require('fs');
const path = require('path');
const { defineModule } = require('./helpers');

const CATALOG_MD = path.join(__dirname, '../../../docs/swagger-api-catalog.md');

/**
 * Read `docs/swagger-api-catalog.md` and convert markdown tables into OpenAPI module defs.
 * Add new APIs here when you create routes — they appear in Swagger after server restart.
 */
function parseApiCatalogMarkdown(filePath = CATALOG_MD) {
  if (!fs.existsSync(filePath)) {
    return [];
  }

  const text = fs.readFileSync(filePath, 'utf8');
  const lines = text.split(/\r?\n/);
  const modules = [];

  let current = null;
  let inTable = false;
  let inCodeFence = false;

  const flush = () => {
    if (current && current.endpoints.length > 0) {
      modules.push(
        defineModule({
          tag: current.tag,
          description: current.description,
          basePath: current.basePath,
          endpoints: current.endpoints,
        })
      );
    }
    current = null;
    inTable = false;
  };

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    const h2 = line.match(/^##\s+(.+?)\s*$/);
    if (h2) {
      flush();
      const tag = h2[1].replace(/\s*\(.*\)\s*$/, '').trim();
      current = { tag, basePath: '', description: `${tag} APIs (from swagger-api-catalog.md)`, endpoints: [] };
      continue;
    }

    if (!current) continue;

    const baseMatch = line.match(/^base:\s*(\/\S*)\s*$/i);
    if (baseMatch) {
      current.basePath = baseMatch[1].trim();
      continue;
    }

    const descMatch = line.match(/^description:\s*(.+)\s*$/i);
    if (descMatch) {
      current.description = descMatch[1].trim();
      continue;
    }

    if (/^\|\s*Method\s*\|/i.test(line)) {
      inTable = true;
      continue;
    }
    if (inTable && /^\|[-:\s|]+\|$/.test(line)) {
      continue;
    }
    if (inTable && line.startsWith('|')) {
      const cells = line
        .split('|')
        .map((c) => c.trim())
        .filter((c) => c !== '');
      if (cells.length < 3) continue;
      const [method, routePath, summary, description] = cells;
      if (!method || !routePath || /^method$/i.test(method)) continue;
      current.endpoints.push({
        method: method.toLowerCase(),
        path: routePath.startsWith('/') ? routePath : `/${routePath}`,
        summary,
        description: description || summary,
      });
      continue;
    }
    if (inTable && line.trim() === '') {
      inTable = false;
    }
  }

  flush();
  return modules;
}

module.exports = { parseApiCatalogMarkdown, CATALOG_MD };
