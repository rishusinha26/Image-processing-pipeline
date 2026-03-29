/**
 * Image Routes
 * Defines routes for image upload and status endpoints
 */
const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const imageController = require('../controllers/imageController');
const logger = require('../../shared/logger');

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Configure multer storage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1E9)}`;
    cb(null, `${uniqueSuffix}-${file.originalname}`);
  },
});

// File filter for images
const fileFilter = (req, file, cb) => {
  const allowedMimes = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/tiff',
  ];
  
  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error(`Invalid file type: ${file.mimetype}. Only images are allowed.`), false);
  }
};

// Configure multer upload
const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB max file size
    files: 1, // Only 1 file per request
  },
});

// Handle multer errors
const handleMulterError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        message: 'File too large. Maximum size is 10MB.',
      });
    }
    return res.status(400).json({
      success: false,
      message: err.message,
    });
  }
  
  if (err) {
    logger.error('Upload middleware error:', err);
    return res.status(400).json({
      success: false,
      message: err.message,
    });
  }
  
  next();
};

// Routes

/**
 * @route   POST /upload
 * @desc    Upload an image for processing
 * @access  Public
 * @body    image (file) - Image file to upload
 * @body    processingType (optional) - Type of processing (resize, compress, resize_and_compress, thumbnail)
 * @body    processingOptions (optional) - JSON string with processing options
 */
router.post('/upload', upload.single('image'), handleMulterError, imageController.uploadImage);

/**
 * @route   GET /status/:id
 * @desc    Get processing status of an image
 * @access  Public
 * @param   id - Image ID
 */
router.get('/status/:id', imageController.getImageStatus);

/**
 * @route   GET /images
 * @desc    Get all images with pagination
 * @access  Public
 * @query   page - Page number (default: 1)
 * @query   limit - Items per page (default: 10)
 * @query   status - Filter by status (uploaded, processing, completed, failed)
 */
router.get('/images', imageController.getAllImages);

/**
 * @route   DELETE /images/:id
 * @desc    Delete an image and its processed version
 * @access  Public
 * @param   id - Image ID
 */
router.delete('/images/:id', imageController.deleteImage);

/**
 * @route   GET /queue/stats
 * @desc    Get SQS queue statistics
 * @access  Public
 */
router.get('/queue/stats', imageController.getQueueStats);

// Health check endpoint
router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Server is running',
    timestamp: new Date().toISOString(),
  });
});

module.exports = router;
