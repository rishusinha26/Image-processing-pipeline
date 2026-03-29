/**
 * Image Processing Service
 * Handles image transformations using Sharp library
 */
const sharp = require('sharp');
const fs = require('fs').promises;
const path = require('path');
const logger = require('../../shared/logger');
const { PROCESSING_TYPES, DEFAULT_OPTIONS, SUPPORTED_FORMATS } = require('../../shared/constants');

/**
 * Process image based on processing type and options
 * @param {string} inputPath - Input image path
 * @param {string} outputPath - Output image path
 * @param {string} processingType - Type of processing
 * @param {Object} options - Processing options
 * @returns {Promise<Object>} Processing result with metadata
 */
const processImage = async (inputPath, outputPath, processingType, options = {}) => {
  try {
    logger.info(`Starting image processing: ${processingType} for ${inputPath}`);

    // Get input image metadata
    const inputMetadata = await sharp(inputPath).metadata();
    logger.info(`Input image metadata: ${JSON.stringify(inputMetadata)}`);

    // Initialize sharp pipeline
    let pipeline = sharp(inputPath);

    // Apply processing based on type
    switch (processingType) {
      case PROCESSING_TYPES.RESIZE:
        pipeline = applyResize(pipeline, options.resize);
        break;

      case PROCESSING_TYPES.COMPRESS:
        pipeline = applyCompression(pipeline, options.compress, inputMetadata.format);
        break;

      case PROCESSING_TYPES.RESIZE_AND_COMPRESS:
        pipeline = applyResize(pipeline, options.resize);
        pipeline = applyCompression(pipeline, options.compress, inputMetadata.format);
        break;

      case PROCESSING_TYPES.THUMBNAIL:
        pipeline = applyThumbnail(pipeline, options.thumbnail);
        break;

      case PROCESSING_TYPES.CONVERT_FORMAT:
        pipeline = applyFormatConversion(pipeline, options.format);
        break;

      default:
        // Default to resize and compress
        pipeline = applyResize(pipeline, DEFAULT_OPTIONS.resize);
        pipeline = applyCompression(pipeline, DEFAULT_OPTIONS.compress, inputMetadata.format);
    }

    // Ensure output directory exists
    const outputDir = path.dirname(outputPath);
    await fs.mkdir(outputDir, { recursive: true });

    // Process and save image
    await pipeline.toFile(outputPath);

    // Get output metadata
    const outputMetadata = await sharp(outputPath).metadata();
    const outputStats = await fs.stat(outputPath);

    const result = {
      success: true,
      inputPath,
      outputPath,
      inputMetadata: {
        width: inputMetadata.width,
        height: inputMetadata.height,
        format: inputMetadata.format,
        size: (await fs.stat(inputPath)).size,
      },
      outputMetadata: {
        width: outputMetadata.width,
        height: outputMetadata.height,
        format: outputMetadata.format,
        size: outputStats.size,
      },
      compressionRatio: ((1 - outputStats.size / (await fs.stat(inputPath)).size) * 100).toFixed(2),
    };

    logger.info(`Image processing completed: ${JSON.stringify(result)}`);
    return result;
  } catch (error) {
    logger.error('Image processing error:', error);
    throw new Error(`Failed to process image: ${error.message}`);
  }
};

/**
 * Apply resize transformation
 * @param {Sharp} pipeline - Sharp instance
 * @param {Object} options - Resize options
 * @returns {Sharp} Modified pipeline
 */
const applyResize = (pipeline, options = {}) => {
  const resizeOptions = {
    width: options.width || DEFAULT_OPTIONS.resize.width,
    height: options.height || DEFAULT_OPTIONS.resize.height,
    fit: options.fit || DEFAULT_OPTIONS.resize.fit,
    withoutEnlargement: options.withoutEnlargement !== false,
  };

  logger.info(`Applying resize: ${JSON.stringify(resizeOptions)}`);
  return pipeline.resize(resizeOptions);
};

/**
 * Apply compression based on format
 * @param {Sharp} pipeline - Sharp instance
 * @param {Object} options - Compression options
 * @param {string} format - Image format
 * @returns {Sharp} Modified pipeline
 */
const applyCompression = (pipeline, options = {}, format) => {
  const quality = options.quality || DEFAULT_OPTIONS.compress.quality;
  const progressive = options.progressive !== false;

  logger.info(`Applying compression: quality=${quality}, progressive=${progressive}`);

  switch (format) {
    case 'jpeg':
    case 'jpg':
      return pipeline.jpeg({ quality, progressive, mozjpeg: true });

    case 'png':
      return pipeline.png({ 
        quality, 
        progressive,
        compressionLevel: 9,
        adaptiveFiltering: true,
      });

    case 'webp':
      return pipeline.webp({ quality, effort: 6 });

    case 'gif':
      return pipeline.gif({ effort: 10 });

    case 'tiff':
      return pipeline.tiff({ quality, compression: 'lzw' });

    case 'avif':
      return pipeline.avif({ quality, effort: 4 });

    default:
      // Default to JPEG compression
      return pipeline.jpeg({ quality, progressive });
  }
};

/**
 * Apply thumbnail transformation
 * @param {Sharp} pipeline - Sharp instance
 * @param {Object} options - Thumbnail options
 * @returns {Sharp} Modified pipeline
 */
const applyThumbnail = (pipeline, options = {}) => {
  const thumbnailOptions = {
    width: options.width || DEFAULT_OPTIONS.thumbnail.width,
    height: options.height || DEFAULT_OPTIONS.thumbnail.height,
    fit: options.fit || DEFAULT_OPTIONS.thumbnail.fit,
    position: options.position || 'centre',
  };

  logger.info(`Applying thumbnail: ${JSON.stringify(thumbnailOptions)}`);
  return pipeline.resize(thumbnailOptions);
};

/**
 * Apply format conversion
 * @param {Sharp} pipeline - Sharp instance
 * @param {string} targetFormat - Target format
 * @returns {Sharp} Modified pipeline
 */
const applyFormatConversion = (pipeline, targetFormat) => {
  const format = targetFormat?.toLowerCase();
  
  // Default to webp if no format specified
  if (!format) {
    logger.info('No target format specified, defaulting to webp');
    return pipeline.webp({ quality: 90 });
  }
  
  if (!SUPPORTED_FORMATS.includes(format)) {
    throw new Error(`Unsupported format: ${format}. Supported: ${SUPPORTED_FORMATS.join(', ')}`);
  }

  logger.info(`Converting to format: ${format}`);

  switch (format) {
    case 'jpeg':
    case 'jpg':
      return pipeline.jpeg({ quality: 90, progressive: true });
    case 'png':
      return pipeline.png({ compressionLevel: 9 });
    case 'webp':
      return pipeline.webp({ quality: 90 });
    case 'gif':
      return pipeline.gif();
    case 'tiff':
      return pipeline.tiff();
    default:
      return pipeline;
  }
};

/**
 * Get image metadata without processing
 * @param {string} imagePath - Path to image
 * @returns {Promise<Object>} Image metadata
 */
const getImageMetadata = async (imagePath) => {
  try {
    const metadata = await sharp(imagePath).metadata();
    const stats = await fs.stat(imagePath);

    return {
      width: metadata.width,
      height: metadata.height,
      format: metadata.format,
      size: stats.size,
      mimeType: `image/${metadata.format}`,
      hasAlpha: metadata.hasAlpha,
      orientation: metadata.orientation,
    };
  } catch (error) {
    logger.error('Metadata extraction error:', error);
    throw new Error(`Failed to get image metadata: ${error.message}`);
  }
};

/**
 * Validate image file
 * @param {string} imagePath - Path to image
 * @returns {Promise<boolean>} Validation result
 */
const validateImage = async (imagePath) => {
  try {
    const metadata = await sharp(imagePath).metadata();
    
    if (!metadata.format || !SUPPORTED_FORMATS.includes(metadata.format)) {
      throw new Error(`Unsupported image format: ${metadata.format}`);
    }

    // Check if image is readable
    await sharp(imagePath).stats();

    return true;
  } catch (error) {
    logger.error('Image validation error:', error);
    return false;
  }
};

/**
 * Generate multiple sizes for responsive images
 * @param {string} inputPath - Input image path
 * @param {string} outputDir - Output directory
 * @param {Array} sizes - Array of size configurations
 * @returns {Promise<Array>} Array of generated file paths
 */
const generateResponsiveImages = async (inputPath, outputDir, sizes = []) => {
  const defaultSizes = [
    { suffix: 'small', width: 320 },
    { suffix: 'medium', width: 768 },
    { suffix: 'large', width: 1200 },
    { suffix: 'xlarge', width: 1920 },
  ];

  const sizesToGenerate = sizes.length > 0 ? sizes : defaultSizes;
  const results = [];

  const baseName = path.basename(inputPath, path.extname(inputPath));
  const ext = path.extname(inputPath);

  await fs.mkdir(outputDir, { recursive: true });

  for (const size of sizesToGenerate) {
    const outputPath = path.join(outputDir, `${baseName}-${size.suffix}${ext}`);
    
    try {
      await sharp(inputPath)
        .resize(size.width, null, { withoutEnlargement: true })
        .jpeg({ quality: 85, progressive: true })
        .toFile(outputPath);

      results.push({
        suffix: size.suffix,
        width: size.width,
        path: outputPath,
      });
    } catch (error) {
      logger.error(`Failed to generate ${size.suffix} image:`, error);
    }
  }

  return results;
};

module.exports = {
  processImage,
  getImageMetadata,
  validateImage,
  generateResponsiveImages,
  applyResize,
  applyCompression,
};
