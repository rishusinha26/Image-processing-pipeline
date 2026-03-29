/**
 * S3 Service
 * Handles all S3 operations for file upload and download
 */
const { 
  PutObjectCommand, 
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand 
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { s3Client, BUCKET_NAME, PROCESSED_BUCKET_NAME } = require('../../config/aws');
const logger = require('../../shared/logger');
const fs = require('fs');
const path = require('path');

/**
 * Upload a file to S3
 * @param {string} filePath - Local file path
 * @param {string} key - S3 object key
 * @param {string} contentType - MIME type
 * @param {string} bucket - Target bucket (defaults to BUCKET_NAME)
 * @returns {Promise<Object>} Upload result with URL and key
 */
const uploadFile = async (filePath, key, contentType, bucket = BUCKET_NAME) => {
  try {
    const fileStream = fs.createReadStream(filePath);
    const fileStats = fs.statSync(filePath);

    const params = {
      Bucket: bucket,
      Key: key,
      Body: fileStream,
      ContentType: contentType,
      Metadata: {
        'upload-timestamp': new Date().toISOString(),
        'original-name': path.basename(filePath),
      },
    };

    logger.info(`Uploading file to S3: ${key}`);
    
    const command = new PutObjectCommand(params);
    await s3Client.send(command);

    // Generate the S3 URL
    const url = `https://${bucket}.s3.amazonaws.com/${key}`;

    logger.info(`File uploaded successfully: ${url}`);
    
    return {
      success: true,
      url,
      key,
      size: fileStats.size,
      bucket,
    };
  } catch (error) {
    logger.error('S3 upload error:', error);
    throw new Error(`Failed to upload file: ${error.message}`);
  }
};

/**
 * Upload buffer to S3
 * @param {Buffer} buffer - File buffer
 * @param {string} key - S3 object key
 * @param {string} contentType - MIME type
 * @param {string} bucket - Target bucket
 * @returns {Promise<Object>} Upload result
 */
const uploadBuffer = async (buffer, key, contentType, bucket = PROCESSED_BUCKET_NAME) => {
  try {
    const params = {
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      Metadata: {
        'processed-timestamp': new Date().toISOString(),
      },
    };

    logger.info(`Uploading buffer to S3: ${key}`);
    
    const command = new PutObjectCommand(params);
    await s3Client.send(command);

    const url = `https://${bucket}.s3.amazonaws.com/${key}`;

    logger.info(`Buffer uploaded successfully: ${url}`);
    
    return {
      success: true,
      url,
      key,
      size: buffer.length,
      bucket,
    };
  } catch (error) {
    logger.error('S3 buffer upload error:', error);
    throw new Error(`Failed to upload buffer: ${error.message}`);
  }
};

/**
 * Download file from S3 to local path
 * @param {string} key - S3 object key
 * @param {string} downloadPath - Local download path
 * @param {string} bucket - Source bucket
 * @returns {Promise<string>} Downloaded file path
 */
const downloadFile = async (key, downloadPath, bucket = BUCKET_NAME) => {
  try {
    const params = {
      Bucket: bucket,
      Key: key,
    };

    logger.info(`Downloading file from S3: ${key}`);
    
    const command = new GetObjectCommand(params);
    const response = await s3Client.send(command);

    // Ensure directory exists
    const dir = path.dirname(downloadPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    // Write stream to file
    const writeStream = fs.createWriteStream(downloadPath);
    response.Body.pipe(writeStream);

    return new Promise((resolve, reject) => {
      writeStream.on('finish', () => {
        logger.info(`File downloaded successfully: ${downloadPath}`);
        resolve(downloadPath);
      });
      writeStream.on('error', (err) => {
        logger.error('Download write error:', err);
        reject(err);
      });
    });
  } catch (error) {
    logger.error('S3 download error:', error);
    throw new Error(`Failed to download file: ${error.message}`);
  }
};

/**
 * Get file metadata from S3
 * @param {string} key - S3 object key
 * @param {string} bucket - Source bucket
 * @returns {Promise<Object>} File metadata
 */
const getFileMetadata = async (key, bucket = BUCKET_NAME) => {
  try {
    const params = {
      Bucket: bucket,
      Key: key,
    };

    const command = new HeadObjectCommand(params);
    const response = await s3Client.send(command);

    return {
      contentType: response.ContentType,
      contentLength: response.ContentLength,
      lastModified: response.LastModified,
      metadata: response.Metadata,
    };
  } catch (error) {
    logger.error('S3 metadata error:', error);
    throw new Error(`Failed to get file metadata: ${error.message}`);
  }
};

/**
 * Generate presigned URL for temporary access
 * @param {string} key - S3 object key
 * @param {number} expiresIn - URL expiration time in seconds
 * @param {string} bucket - Source bucket
 * @returns {Promise<string>} Presigned URL
 */
const getPresignedUrl = async (key, expiresIn = 3600, bucket = BUCKET_NAME) => {
  try {
    const params = {
      Bucket: bucket,
      Key: key,
    };

    const command = new GetObjectCommand(params);
    const url = await getSignedUrl(s3Client, command, { expiresIn });

    return url;
  } catch (error) {
    logger.error('Presigned URL error:', error);
    throw new Error(`Failed to generate presigned URL: ${error.message}`);
  }
};

/**
 * Delete file from S3
 * @param {string} key - S3 object key
 * @param {string} bucket - Target bucket
 * @returns {Promise<boolean>} Deletion success
 */
const deleteFile = async (key, bucket = BUCKET_NAME) => {
  try {
    const params = {
      Bucket: bucket,
      Key: key,
    };

    const command = new DeleteObjectCommand(params);
    await s3Client.send(command);

    logger.info(`File deleted from S3: ${key}`);
    return true;
  } catch (error) {
    logger.error('S3 delete error:', error);
    throw new Error(`Failed to delete file: ${error.message}`);
  }
};

/**
 * Extract S3 key from URL
 * @param {string} url - S3 URL
 * @returns {string} S3 key
 */
const extractKeyFromUrl = (url) => {
  try {
    const urlObj = new URL(url);
    // Remove leading slash
    return urlObj.pathname.substring(1);
  } catch (error) {
    // If URL parsing fails, assume it's already a key
    return url;
  }
};

module.exports = {
  uploadFile,
  uploadBuffer,
  downloadFile,
  getFileMetadata,
  getPresignedUrl,
  deleteFile,
  extractKeyFromUrl,
};
