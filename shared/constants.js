/**
 * Shared Constants
 * Common constants used across the application
 */

// Image processing status
const PROCESSING_STATUS = {
  UPLOADED: 'uploaded',
  PROCESSING: 'processing',
  COMPLETED: 'completed',
  FAILED: 'failed',
  RETRYING: 'retrying',
};

// Processing types
const PROCESSING_TYPES = {
  RESIZE: 'resize',
  COMPRESS: 'compress',
  RESIZE_AND_COMPRESS: 'resize_and_compress',
  THUMBNAIL: 'thumbnail',
  CONVERT_FORMAT: 'convert_format',
};

// Image formats
const SUPPORTED_FORMATS = ['jpeg', 'jpg', 'png', 'webp', 'gif', 'tiff'];

// Default processing options
const DEFAULT_OPTIONS = {
  resize: {
    width: 800,
    height: 600,
    fit: 'inside',
    withoutEnlargement: true,
  },
  compress: {
    quality: 80,
    progressive: true,
  },
  thumbnail: {
    width: 150,
    height: 150,
    fit: 'cover',
  },
};

// SQS Message attributes
const MESSAGE_ATTRIBUTES = {
  MAX_RETRIES: 3,
  VISIBILITY_TIMEOUT: 300, // 5 minutes
  MESSAGE_RETENTION_PERIOD: 1209600, // 14 days
};

module.exports = {
  PROCESSING_STATUS,
  PROCESSING_TYPES,
  SUPPORTED_FORMATS,
  DEFAULT_OPTIONS,
  MESSAGE_ATTRIBUTES,
};
