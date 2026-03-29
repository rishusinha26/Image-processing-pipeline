/**
 * Image Model
 * Mongoose schema for storing image processing metadata
 */
const mongoose = require('mongoose');
const { PROCESSING_STATUS, PROCESSING_TYPES } = require('../../shared/constants');

const imageSchema = new mongoose.Schema({
  imageId: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  originalName: {
    type: String,
    required: true,
  },
  originalUrl: {
    type: String,
    required: true,
  },
  processedUrl: {
    type: String,
    default: null,
  },
  status: {
    type: String,
    enum: Object.values(PROCESSING_STATUS),
    default: PROCESSING_STATUS.UPLOADED,
    index: true,
  },
  processingType: {
    type: String,
    enum: Object.values(PROCESSING_TYPES),
    default: PROCESSING_TYPES.RESIZE_AND_COMPRESS,
  },
  processingOptions: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  metadata: {
    originalSize: Number,
    processedSize: Number,
    width: Number,
    height: Number,
    format: String,
    mimeType: String,
  },
  errorMessage: {
    type: String,
    default: null,
  },
  retryCount: {
    type: Number,
    default: 0,
  },
  processingStartedAt: {
    type: Date,
    default: null,
  },
  processingCompletedAt: {
    type: Date,
    default: null,
  },
  createdAt: {
    type: Date,
    default: Date.now,
    index: true,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

// Update timestamp on save
imageSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

// Static method to find by imageId
imageSchema.statics.findByImageId = function(imageId) {
  return this.findOne({ imageId });
};

// Method to update status
imageSchema.methods.updateStatus = async function(status, additionalData = {}) {
  this.status = status;
  
  if (status === PROCESSING_STATUS.PROCESSING) {
    this.processingStartedAt = new Date();
  }
  
  if (status === PROCESSING_STATUS.COMPLETED || status === PROCESSING_STATUS.FAILED) {
    this.processingCompletedAt = new Date();
  }
  
  Object.assign(this, additionalData);
  return this.save();
};

module.exports = mongoose.model('Image', imageSchema);
