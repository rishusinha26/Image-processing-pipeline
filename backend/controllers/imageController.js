/**
 * Image Controller
 * Handles HTTP requests for image upload and status checking
 */
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const fs = require('fs').promises;
const Image = require('../models/Image');
const s3Service = require('../services/s3Service');
const sqsService = require('../services/sqsService');
const imageProcessingService = require('../services/imageProcessingService');
const logger = require('../../shared/logger');
const { PROCESSING_STATUS, PROCESSING_TYPES } = require('../../shared/constants');

/**
 * Upload image handler
 * POST /upload
 */
const uploadImage = async (req, res) => {
  try {
    // Check if file exists
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No image file provided',
      });
    }

    const { path: tempPath, originalname, mimetype, size } = req.file;
    const processingType = req.body.processingType || PROCESSING_TYPES.RESIZE_AND_COMPRESS;
    
    // Parse processing options from request
    let processingOptions = {};
    if (req.body.processingOptions) {
      try {
        processingOptions = JSON.parse(req.body.processingOptions);
      } catch (e) {
        logger.warn('Invalid processing options JSON, using defaults');
      }
    }

    // Generate unique image ID
    const imageId = uuidv4();
    const fileExtension = path.extname(originalname);
    const s3Key = `uploads/${imageId}${fileExtension}`;

    logger.info(`Processing upload request: ${imageId}, type: ${processingType}`);

    // Validate image
    const isValid = await imageProcessingService.validateImage(tempPath);
    if (!isValid) {
      await fs.unlink(tempPath).catch(() => {});
      return res.status(400).json({
        success: false,
        message: 'Invalid or unsupported image file',
      });
    }

    // Get image metadata
    const metadata = await imageProcessingService.getImageMetadata(tempPath);

    // Upload to S3
    const uploadResult = await s3Service.uploadFile(
      tempPath,
      s3Key,
      mimetype
    );

    // Create database record
    const imageRecord = new Image({
      imageId,
      originalName: originalname,
      originalUrl: uploadResult.url,
      status: PROCESSING_STATUS.UPLOADED,
      processingType,
      processingOptions,
      metadata: {
        originalSize: size,
        width: metadata.width,
        height: metadata.height,
        format: metadata.format,
        mimeType: mimetype,
      },
    });

    await imageRecord.save();

    // Send message to SQS queue
    const messagePayload = {
      imageId,
      originalUrl: uploadResult.url,
      s3Key,
      processingType,
      processingOptions,
      metadata: {
        originalSize: size,
        format: metadata.format,
        mimeType: mimetype,
      },
      uploadedAt: new Date().toISOString(),
    };

    const sqsResult = await sqsService.sendMessage(messagePayload, {
      messageType: 'image-processing',
      priority: 1,
    });

    // Clean up temp file
    await fs.unlink(tempPath).catch((err) => {
      logger.warn(`Failed to delete temp file: ${err.message}`);
    });

    logger.info(`Upload completed successfully: ${imageId}`);

    return res.status(201).json({
      success: true,
      message: 'Image uploaded successfully and queued for processing',
      data: {
        imageId,
        originalUrl: uploadResult.url,
        status: PROCESSING_STATUS.UPLOADED,
        processingType,
        messageId: sqsResult.messageId,
      },
    });
  } catch (error) {
    logger.error('Upload error:', error);
    
    // Clean up temp file on error
    if (req.file?.path) {
      await fs.unlink(req.file.path).catch(() => {});
    }

    return res.status(500).json({
      success: false,
      message: 'Failed to upload image',
      error: error.message,
    });
  }
};

/**
 * Get image status handler
 * GET /status/:id
 */
const getImageStatus = async (req, res) => {
  try {
    const { id } = req.params;

    logger.info(`Checking status for image: ${id}`);

    // Find image in database
    const image = await Image.findByImageId(id);

    if (!image) {
      return res.status(404).json({
        success: false,
        message: 'Image not found',
      });
    }

    // Calculate processing duration if completed
    let processingDuration = null;
    if (image.processingStartedAt && image.processingCompletedAt) {
      processingDuration = image.processingCompletedAt - image.processingStartedAt;
    }

    return res.status(200).json({
      success: true,
      data: {
        imageId: image.imageId,
        status: image.status,
        originalUrl: image.originalUrl,
        processedUrl: image.processedUrl,
        processingType: image.processingType,
        metadata: image.metadata,
        retryCount: image.retryCount,
        errorMessage: image.errorMessage,
        createdAt: image.createdAt,
        updatedAt: image.updatedAt,
        processingStartedAt: image.processingStartedAt,
        processingCompletedAt: image.processingCompletedAt,
        processingDuration: processingDuration ? `${processingDuration}ms` : null,
      },
    });
  } catch (error) {
    logger.error('Status check error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to get image status',
      error: error.message,
    });
  }
};

/**
 * Get all images handler (with pagination)
 * GET /images
 */
const getAllImages = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const status = req.query.status;

    const query = status ? { status } : {};

    const images = await Image.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const total = await Image.countDocuments(query);

    return res.status(200).json({
      success: true,
      data: {
        images: images.map(img => ({
          imageId: img.imageId,
          status: img.status,
          originalUrl: img.originalUrl,
          processedUrl: img.processedUrl,
          processingType: img.processingType,
          createdAt: img.createdAt,
          updatedAt: img.updatedAt,
        })),
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    logger.error('Get all images error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to get images',
      error: error.message,
    });
  }
};

/**
 * Delete image handler
 * DELETE /images/:id
 */
const deleteImage = async (req, res) => {
  try {
    const { id } = req.params;

    const image = await Image.findByImageId(id);
    if (!image) {
      return res.status(404).json({
        success: false,
        message: 'Image not found',
      });
    }

    // Delete from S3
    try {
      const originalKey = s3Service.extractKeyFromUrl(image.originalUrl);
      await s3Service.deleteFile(originalKey);

      if (image.processedUrl) {
        const processedKey = s3Service.extractKeyFromUrl(image.processedUrl);
        await s3Service.deleteFile(processedKey, process.env.S3_PROCESSED_BUCKET_NAME);
      }
    } catch (s3Error) {
      logger.warn(`S3 deletion warning: ${s3Error.message}`);
    }

    // Delete from database
    await Image.deleteOne({ imageId: id });

    return res.status(200).json({
      success: true,
      message: 'Image deleted successfully',
    });
  } catch (error) {
    logger.error('Delete image error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete image',
      error: error.message,
    });
  }
};

/**
 * Get queue statistics
 * GET /queue/stats
 */
const getQueueStats = async (req, res) => {
  try {
    const stats = await sqsService.getQueueAttributes();
    
    return res.status(200).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    logger.error('Queue stats error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to get queue statistics',
      error: error.message,
    });
  }
};

module.exports = {
  uploadImage,
  getImageStatus,
  getAllImages,
  deleteImage,
  getQueueStats,
};
