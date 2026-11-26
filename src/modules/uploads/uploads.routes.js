const express = require('express');
const multer = require('multer');
const authMiddleware = require('../../middleware/auth.middleware');
const uploadController = require('./upload.controller');

const router = express.Router();

const storage = multer.memoryStorage();
const upload = multer({ storage });

router.use(authMiddleware);

/**
 * List uploaded files for a folder (same allowlist as POST; reads brochure_files).
 * Examples: GET /api/v1/uploads/aml-documents | GET /api/v1/uploads/aos-documents
 */
router.get('/:folder', uploadController.listByFolder);

/**
 * Common upload endpoint.
 * Examples:
 *   POST /api/v1/uploads/brochure    -> folder = brochure
 *   POST /api/v1/uploads/certificate -> folder = certificate
 *   POST /api/v1/uploads/signature   -> folder = signature (TinyMCE / Outlook signature images)
 *
 * Body: multipart/form-data with field "file".
 */
router.post('/:folder', upload.single('file'), uploadController.uploadSingle);

module.exports = router;

