const logger = require('../../infrastructure/logger/logger');

/**
 * Wrap fragment HTML in a minimal document for consistent A4 PDF layout.
 * @param {string} innerHtml
 * @returns {string}
 */
function wrapHtmlDocument(innerHtml) {
  const body = innerHtml && String(innerHtml).trim() ? String(innerHtml) : '<p></p>';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; font-size: 12pt; line-height: 1.45; color: #111; }
  img { max-width: 100%; height: auto; }
</style></head><body>${body}</body></html>`;
}

/**
 * Render HTML to PDF (A4, print backgrounds). Launches a headless browser per call — suitable for low-volume CRM use.
 * @param {string} html
 * @returns {Promise<Buffer>}
 */
async function renderHtmlToPdfBuffer(html) {
  let puppeteer;
  try {
    puppeteer = require('puppeteer');
  } catch (e) {
    const err = new Error('Puppeteer is not installed. Run: npm install puppeteer');
    err.statusCode = 500;
    throw err;
  }

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(wrapHtmlDocument(html), { waitUntil: 'networkidle0', timeout: 120000 });
    const buf = await page.pdf({
      format: 'A4',
      printBackground: true,
      timeout: 120000,
    });
    return Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  } catch (err) {
    logger.error('html-to-pdf: render failed', { message: err.message });
    const e = new Error('Failed to generate PDF from HTML');
    e.statusCode = 502;
    throw e;
  } finally {
    await browser.close();
  }
}

module.exports = {
  wrapHtmlDocument,
  renderHtmlToPdfBuffer,
};
