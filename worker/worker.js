/**
 * Image Processing Worker
 * Polls SQS queue and processes images using Sharp
 */
const path = require('path');
const fs = require('fs').promises;
const os = require('os');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const connectDB = require('../config/database');
const sqsService = require('../backend/services/sqsService');
const s3Service = require('../backend/services/s3Service');
const imageProcessingService = require('../backend/services/imageProcessingService');
const Image = require('../backend/models/Image');
const logger = require('../shared/logger');
const { PROCESSING_STATUS, MESSAGE_ATTRIBUTES } = require('../shared/constants');

// Worker configuration
const CONFIG = {
  POLL_INTERVAL: parseInt(process.env.WORKER_POLL_INTERVAL) || 5000, // 5 seconds
  MAX_MESSAGES_PER_POLL: parseInt(process.env.WORKER_MAX_MESSAGES) || 5,
  WAIT_TIME_SECONDS: parseInt(process.env.WORKER_WAIT_TIME) || 20,
  TEMP_DIR: process.env.WORKER_TEMP_DIR || path.join(os.tmpdir(), 'image-processing'),
};

// Track worker state
let isRunning = true;
let processedCount = 0;
let errorCount = 0;

/**
 * Ensure temp directory exists
 */
const ensureTempDir = async () => {
  try {
    await fs.mkdir(CONFIG.TEMP_DIR, { recursive: true });
    logger.info(`Temp directory ready: ${CONFIG.TEMP_DIR}`);
  } catch (error) {
    logger.error('Failed to create temp directory:', error);
    throw error;
  }
};

/**
 * Process a single image
 * @param {Object} message - SQS message
 */
const processImageMessage = async (message) => {
  const { body, receiptHandle } = message;
  const { imageId, originalUrl, s3Key, processingType, processingOptions } = body;
  
  logger.info(`Received message body: ${JSON.stringify(body)}`);

  const tempInputPath = path.join(CONFIG.TEMP_DIR, `input-${imageId}`);
  const tempOutputPath = path.join(CONFIG.TEMP_DIR, `output-${imageId}`);

  try {
    logger.info(`Starting processing for image: ${imageId}`);

    // Find and update image record
    const imageRecord = await Image.findByImageId(imageId);
    if (!imageRecord) {
      throw new Error(`Image record not found: ${imageId}`);
    }

    // Check if already processed
    if (imageRecord.status === PROCESSING_STATUS.COMPLETED) {
      logger.info(`Image already processed: ${imageId}`);
      await sqsService.deleteMessage(receiptHandle);
      return { success: true, skipped: true };
    }

    // Update status to processing
    await imageRecord.updateStatus(PROCESSING_STATUS.PROCESSING);

    // Download image from S3
    logger.info(`Downloading image from S3: ${s3Key}`);
    await s3Service.downloadFile(s3Key, tempInputPath);

    // Get file extension - use target format for convert_format, otherwise use original
    const metadata = await imageProcessingService.getImageMetadata(tempInputPath);
    const outputExtension = processingType === 'convert_format' && processingOptions?.format 
      ? processingOptions.format 
      : (metadata.format || 'jpg');
    const finalOutputPath = `${tempOutputPath}.${outputExtension}`;

    // Process image
    logger.info(`Processing image: ${processingType}`);
    const processResult = await imageProcessingService.processImage(
      tempInputPath,
      finalOutputPath,
      processingType,
      processingOptions || {}
    );

    // Upload processed image to S3
    const processedKey = `processed/${imageId}.${outputExtension}`;
    const contentType = outputExtension === 'jpg' ? 'jpeg' : outputExtension;
    logger.info(`Uploading processed image to S3: ${processedKey}`);
    
    const uploadResult = await s3Service.uploadBuffer(
      await fs.readFile(finalOutputPath),
      processedKey,
      `image/${contentType}`
    );

    // Update database record
    await imageRecord.updateStatus(PROCESSING_STATUS.COMPLETED, {
      processedUrl: uploadResult.url,
      metadata: {
        ...imageRecord.metadata,
        processedSize: processResult.outputMetadata.size,
        width: processResult.outputMetadata.width,
        height: processResult.outputMetadata.height,
        format: processResult.outputMetadata.format,
      },
    });

    // Delete message from queue
    await sqsService.deleteMessage(receiptHandle);

    processedCount++;
    logger.info(`Image processing completed successfully: ${imageId}`);

    return {
      success: true,
      imageId,
      compressionRatio: processResult.compressionRatio,
    };
  } catch (error) {
    logger.error(`Error processing image ${imageId}:`, error);
    
    // Update database with error
    try {
      const imageRecord = await Image.findByImageId(imageId);
      if (imageRecord) {
        const retryCount = (imageRecord.retryCount || 0) + 1;
        
        if (retryCount >= MESSAGE_ATTRIBUTES.MAX_RETRIES) {
          await imageRecord.updateStatus(PROCESSING_STATUS.FAILED, {
            errorMessage: error.message,
            retryCount,
          });
          // Delete from queue after max retries
          await sqsService.deleteMessage(receiptHandle);
        } else {
          await imageRecord.updateStatus(PROCESSING_STATUS.RETRYING, {
            errorMessage: error.message,
            retryCount,
          });
          // Make message visible again for retry
          await sqsService.changeMessageVisibility(receiptHandle, 0);
        }
      }
    } catch (dbError) {
      logger.error('Failed to update database with error:', dbError);
    }

    errorCount++;
    throw error;
  } finally {
    // Cleanup temp files
    try {
      await fs.unlink(tempInputPath).catch(() => {});
      await fs.unlink(`${tempOutputPath}.${metadata?.format || 'jpg'}`).catch(() => {});
    } catch (cleanupError) {
      logger.warn('Cleanup error:', cleanupError);
    }
  }
};

/**
 * Poll SQS queue for messages
 */
const pollQueue = async () => {
  try {
    logger.debug('Polling SQS queue for messages...');

    const messages = await sqsService.receiveMessages(
      CONFIG.MAX_MESSAGES_PER_POLL,
      CONFIG.WAIT_TIME_SECONDS
    );

    if (messages.length === 0) {
      logger.debug('No messages received');
      return;
    }

    logger.info(`Received ${messages.length} message(s) from queue`);

    // Process messages concurrently
    const results = await Promise.allSettled(
      messages.map(msg => processImageMessage(msg))
    );

    // Log results
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        logger.error(`Message ${index + 1} failed:`, result.reason);
      }
    });
  } catch (error) {
    logger.error('Error polling queue:', error);
  }
};

/**
 * Main worker loop
 */
const startWorker = async () => {
  logger.info('========================================');
  logger.info('Image Processing Worker Starting...');
  logger.info('========================================');
  logger.info(`Configuration: ${JSON.stringify(CONFIG, null, 2)}`);

  // Connect to database
  await connectDB();

  // Ensure temp directory exists
  await ensureTempDir();

  logger.info('Worker is ready and polling for messages...');

  // Main loop
  while (isRunning) {
    await pollQueue();
    
    if (isRunning) {
      await new Promise(resolve => setTimeout(resolve, CONFIG.POLL_INTERVAL));
    }
  }
};

/**
 * Graceful shutdown
 */
const shutdown = async () => {
  logger.info('Shutting down worker...');
  isRunning = false;
  
  // Log final stats
  logger.info('========================================');
  logger.info('Worker Statistics:');
  logger.info(`  Processed: ${processedCount}`);
  logger.info(`  Errors: ${errorCount}`);
  logger.info('========================================');
  
  // Cleanup temp directory
  try {
    await fs.rm(CONFIG.TEMP_DIR, { recursive: true, force: true });
    logger.info('Temp directory cleaned up');
  } catch (error) {
    logger.warn('Failed to cleanup temp directory:', error);
  }
  
  process.exit(0);
};

// Handle shutdown signals
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Handle errors
process.on('unhandledRejection', (err) => {
  logger.error('Unhandled Promise Rejection:', err);
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception:', err);
  shutdown();
});

// Start the worker
startWorker().catch(error => {
  logger.error('Worker failed to start:', error);
  process.exit(1);
});
