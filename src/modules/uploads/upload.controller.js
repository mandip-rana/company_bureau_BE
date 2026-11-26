const constants = require('../../shared/constants');
const { pool } = require('../../config/database');
const logger = require('../../infrastructure/logger/logger');
const brochureFileRepo = require('../../database/repositories/brochure-file.repository');
const {
  uploadFileToSpaces,
  ALLOWED_UPLOAD_FOLDERS,
  normalizeUploadFolder,
  isSignatureUploadFolder,
  assertSignatureUploadMimeType,
} = require('./upload.service');

function sendError(res, status, message) {
  res.status(status).json({
    status,
    message,
    data: null,
  });
}

async function uploadSingle(req, res) {
  try {
    const folderParam = normalizeUploadFolder(req.params.folder);
    if (!folderParam) {
      return sendError(res, constants.HTTP_STATUS.BAD_REQUEST, 'Folder is required in path');
    }

    if (!ALLOWED_UPLOAD_FOLDERS.includes(folderParam)) {
      return sendError(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        `Invalid folder. Allowed: ${ALLOWED_UPLOAD_FOLDERS.join(', ')}`
      );
    }

    if (!req.file || !req.file.buffer) {
      return sendError(res, constants.HTTP_STATUS.BAD_REQUEST, 'No file uploaded');
    }

    const file = req.file;

    if (isSignatureUploadFolder(folderParam)) {
      assertSignatureUploadMimeType(file.mimetype);
    }

    const { key, url } = await uploadFileToSpaces({
      buffer: file.buffer,
      originalName: file.originalname,
      mimeType: file.mimetype,
      folder: folderParam,
    });

    const client = await pool.connect();
    let saved;
    try {
      saved = await brochureFileRepo.create(client, {
        folder: folderParam,
        fileName: file.originalname,
        fileUrl: url,
      });
    } finally {
      client.release();
    }

    return res.status(constants.HTTP_STATUS.CREATED).json({
      status: constants.HTTP_STATUS.CREATED,
      message: 'File uploaded successfully',
      data: {
        id: saved.id,
        folder: saved.folder,
        fileName: saved.fileName,
        url: saved.fileUrl,
        fileUrl: saved.fileUrl,
        location: saved.fileUrl,
        key,
      },
    });
  } catch (err) {
    logger.error('Error in uploadSingle', { error: err.message });
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return sendError(res, status, err.message || 'Failed to upload file');
  }
}

async function listByFolder(req, res) {
  try {
    const folderParam = normalizeUploadFolder(req.params.folder);
    if (!folderParam) {
      return sendError(res, constants.HTTP_STATUS.BAD_REQUEST, 'Folder is required in path');
    }

    if (!ALLOWED_UPLOAD_FOLDERS.includes(folderParam)) {
      return sendError(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        `Invalid folder. Allowed: ${ALLOWED_UPLOAD_FOLDERS.join(', ')}`
      );
    }

    const client = await pool.connect();
    let rows;
    try {
      rows = await brochureFileRepo.listByFolder(client, folderParam);
    } finally {
      client.release();
    }

    return res.status(constants.HTTP_STATUS.OK).json({
      status: constants.HTTP_STATUS.OK,
      message: 'Files retrieved successfully',
      data: {
        folder: folderParam,
        files: rows.map((r) => ({
          id: r.id,
          folder: r.folder,
          fileName: r.fileName,
          url: r.fileUrl,
          createdAt: r.createdAt,
        })),
      },
    });
  } catch (err) {
    logger.error('Error in listByFolder', { error: err.message });
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return sendError(res, status, err.message || 'Failed to list files');
  }
}

module.exports = {
  uploadSingle,
  listByFolder,
};
