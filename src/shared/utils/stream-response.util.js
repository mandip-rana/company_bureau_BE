const { pipeline } = require('stream');
const logger = require('../../infrastructure/logger/logger');

function buildContentDisposition(fileName) {
  const fallback = 'attachment';
  const raw = String(fileName || fallback).trim() || fallback;
  const ascii = raw.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_') || fallback;
  const encoded = encodeURIComponent(raw).replace(/['()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * Pipe a remote readable stream to an Express response.
 * Avoids setting Content-Length from DB metadata (mismatches break HTTP/2 downloads).
 */
function pipeRemoteStreamToResponse(res, stream, opts = {}) {
  return new Promise((resolve, reject) => {
    if (!stream) {
      reject(new Error('Empty attachment stream'));
      return;
    }

    res.status(opts.statusCode || 200);
    res.setHeader('Content-Type', opts.contentType || 'application/octet-stream');
    if (opts.fileName) {
      res.setHeader('Content-Disposition', buildContentDisposition(opts.fileName));
    }

    const upstreamLength = Number(opts.contentLength);
    if (Number.isFinite(upstreamLength) && upstreamLength > 0) {
      res.setHeader('Content-Length', String(upstreamLength));
    }

    const onClientClose = () => {
      if (!res.writableFinished && typeof stream.destroy === 'function') {
        stream.destroy();
      }
    };
    res.on('close', onClientClose);

    pipeline(stream, res, (err) => {
      res.off('close', onClientClose);
      if (err) {
        logger.warn('attachment stream pipeline failed', { error: err.message });
        if (!res.headersSent) {
          reject(err);
          return;
        }
        try {
          if (!res.writableEnded) res.destroy();
        } catch (_) {
          /* ignore */
        }
        resolve(false);
        return;
      }
      resolve(true);
    });
  });
}

module.exports = {
  buildContentDisposition,
  pipeRemoteStreamToResponse,
};
