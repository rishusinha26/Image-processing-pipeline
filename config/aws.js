/**
 * AWS Configuration
 * Centralized AWS SDK configuration for all services
 */
const { S3Client } = require('@aws-sdk/client-s3');
const { SQSClient } = require('@aws-sdk/client-sqs');

// AWS Configuration
const awsConfig = {
  region: process.env.AWS_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
};

// Initialize S3 Client
const s3Client = new S3Client(awsConfig);

// Initialize SQS Client
const sqsClient = new SQSClient(awsConfig);

// Bucket and Queue configurations
const BUCKET_NAME = process.env.S3_BUCKET_NAME;
const QUEUE_URL = process.env.SQS_QUEUE_URL;
const PROCESSED_BUCKET_NAME = process.env.S3_PROCESSED_BUCKET_NAME || `${BUCKET_NAME}-processed`;

module.exports = {
  s3Client,
  sqsClient,
  BUCKET_NAME,
  QUEUE_URL,
  PROCESSED_BUCKET_NAME,
  awsConfig,
};
