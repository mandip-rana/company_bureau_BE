const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const crypto = require('crypto');
const path = require('path');
const logger = require('../../infrastructure/logger/logger');

const BUCKET = process.env.S3_BUCKET;
const REGION = process.env.S3_REGION;
const ENDPOINT = process.env.S3_ENDPOINT_URL;
const ACCESS_KEY = process.env.S3_ACCESS_KEY;
const SECRET_KEY = process.env.S3_SECRET_KEY;

if (!BUCKET || !REGION || !ENDPOINT || !ACCESS_KEY || !SECRET_KEY) {
  logger.warn(
    'S3/Spaces configuration is incomplete. Please set S3_BUCKET, S3_REGION, S3_ENDPOINT_URL, S3_ACCESS_KEY, S3_SECRET_KEY in .env'
  );
}

const s3Client =
  BUCKET && REGION && ENDPOINT && ACCESS_KEY && SECRET_KEY
    ? new S3Client({
        region: REGION,
        endpoint: ENDPOINT,
        forcePathStyle: false,
        credentials: {
          accessKeyId: ACCESS_KEY,
          secretAccessKey: SECRET_KEY,
        },
      })
    : null;

/** Folders allowed for GET/POST /api/v1/uploads/:folder and for direct uploadFileToSpaces callers. */
const ALLOWED_UPLOAD_FOLDERS = Object.freeze([
  'brochure',
  'certificate',
  'profile',
  'onboarding',
  'task-attachments',
  'client-document',
  'order_service_documents',
  'generated-documents',
  'aml-documents',
  'aos-documents',
  'signature',
]);

/** Outlook / TinyMCE email signature image uploads (POST /uploads/signature). */
const UPLOAD_FOLDER_SIGNATURE = 'signature';

const SIGNATURE_ALLOWED_MIME_TYPES = Object.freeze([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
]);

const UPLOAD_FOLDER_CLIENT_DOCUMENT = 'client-document';

const UPLOAD_FOLDER_ORDER_SERVICE_DOCUMENT = 'order_service_documents';

const UPLOAD_FOLDER_GENERATED_DOCUMENT = 'generated-documents';

const UPLOAD_FOLDER_AOS_DOCUMENT = 'aos-documents';

function normalizeUploadFolder(folder) {
  return String(folder || '')
    .trim()
    .toLowerCase();
}

function isAllowedUploadFolder(folder) {
  return ALLOWED_UPLOAD_FOLDERS.includes(normalizeUploadFolder(folder));
}

function isSignatureUploadFolder(folder) {
  return normalizeUploadFolder(folder) === UPLOAD_FOLDER_SIGNATURE;
}

function assertSignatureUploadMimeType(mimeType) {
  const mime = String(mimeType || '')
    .trim()
    .toLowerCase();
  if (!mime || !SIGNATURE_ALLOWED_MIME_TYPES.includes(mime)) {
    const err = new Error(
      `Invalid file type for signature upload. Allowed: ${SIGNATURE_ALLOWED_MIME_TYPES.join(', ')}`
    );
    err.statusCode = 400;
    throw err;
  }
}

/**
 * Generate a safe object key under companybureau/{folder}/.
 */
function buildObjectKey(folder, originalName) {
  const safeFolder =
    String(folder || '')
      .trim()
      .toLowerCase() || 'misc';
  const ext = path.extname(originalName || '').slice(1);
  const base = path.basename(originalName || 'file', ext ? `.${ext}` : undefined);
  const slugBase =
    base
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'file';
  const random = crypto.randomBytes(8).toString('hex');
  const fileName = ext ? `${slugBase}-${random}.${ext}` : `${slugBase}-${random}`;
  return `companybureau/${safeFolder}/${fileName}`;
}

/**
 * Upload a single file buffer to Spaces and return public URL + key.
 *
 * @param {Object} params
 * @param {Buffer} params.buffer
 * @param {string} params.originalName
 * @param {string} params.mimeType
 * @param {string} params.folder - brochure | certificate | ...
 * @returns {Promise<{ key: string, url: string }>}
 */
async function uploadFileToSpaces({ buffer, originalName, mimeType, folder }) {
  if (!s3Client) {
    const err = new Error('S3/Spaces client not configured');
    err.statusCode = 500;
    throw err;
  }
  const key = buildObjectKey(folder, originalName);

  const putParams = {
    Bucket: BUCKET,
    Key: key,
    Body: buffer,
    ContentType: mimeType || 'application/octet-stream',
    ACL: 'public-read',
  };

  try {
    await s3Client.send(new PutObjectCommand(putParams));
    const endpointNoSlash = ENDPOINT.replace(/\/+$/, '');
    // DigitalOcean Spaces supports both virtual-host and path-style public URLs.
    // If the endpoint already includes the bucket as subdomain, don't add it again.
    // Otherwise, prepend the bucket as the first path segment.
    const url = endpointNoSlash.includes(`://${BUCKET}.`)
      ? `${endpointNoSlash}/${key}`
      : `${endpointNoSlash}/${BUCKET}/${key}`;
    return { key, url };
  } catch (err) {
    logger.error('Error uploading file to Spaces', { error: err.message });
    const e = new Error('Failed to upload file');
    e.statusCode = 502;
    throw e;
  }
}

/**
 * Delete an object by key from Spaces/S3 bucket.
 * Safe to call multiple times; missing objects are treated as success by S3-compatible APIs.
 */
async function deleteFileFromSpaces(key) {
  if (!s3Client) {
    const err = new Error('S3/Spaces client not configured');
    err.statusCode = 500;
    throw err;
  }
  const objectKey = String(key || '').trim();
  if (!objectKey) return;
  try {
    await s3Client.send(
      new DeleteObjectCommand({
        Bucket: BUCKET,
        Key: objectKey,
      })
    );
  } catch (err) {
    logger.error('Error deleting file from Spaces', { key: objectKey, error: err.message });
    const e = new Error('Failed to delete file');
    e.statusCode = 502;
    throw e;
  }
}

module.exports = {
  uploadFileToSpaces,
  deleteFileFromSpaces,
  ALLOWED_UPLOAD_FOLDERS,
  UPLOAD_FOLDER_CLIENT_DOCUMENT,
  UPLOAD_FOLDER_ORDER_SERVICE_DOCUMENT,
  UPLOAD_FOLDER_GENERATED_DOCUMENT,
  UPLOAD_FOLDER_AOS_DOCUMENT,
  UPLOAD_FOLDER_SIGNATURE,
  SIGNATURE_ALLOWED_MIME_TYPES,
  normalizeUploadFolder,
  isAllowedUploadFolder,
  isSignatureUploadFolder,
  assertSignatureUploadMimeType,
};
