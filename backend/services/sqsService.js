/**
 * SQS Service
 * Handles all SQS queue operations for message sending and receiving
 */
const { 
  SendMessageCommand, 
  ReceiveMessageCommand,
  DeleteMessageCommand,
  ChangeMessageVisibilityCommand,
  GetQueueAttributesCommand
} = require('@aws-sdk/client-sqs');
const { sqsClient, QUEUE_URL } = require('../../config/aws');
const logger = require('../../shared/logger');
const { MESSAGE_ATTRIBUTES } = require('../../shared/constants');

/**
 * Send a message to SQS queue
 * @param {Object} messageBody - Message payload
 * @param {Object} options - Additional options
 * @returns {Promise<Object>} Send result with MessageId
 */
const sendMessage = async (messageBody, options = {}) => {
  try {
    const params = {
      QueueUrl: QUEUE_URL,
      MessageBody: JSON.stringify(messageBody),
      MessageAttributes: {
        'MessageType': {
          DataType: 'String',
          StringValue: options.messageType || 'image-processing',
        },
        'Priority': {
          DataType: 'Number',
          StringValue: String(options.priority || 1),
        },
        'Timestamp': {
          DataType: 'String',
          StringValue: new Date().toISOString(),
        },
      },
      // Add delay if specified (in seconds, max 900)
      DelaySeconds: options.delaySeconds || 0,
    };

    logger.info(`Sending message to SQS: ${messageBody.imageId || 'unknown'}`);
    
    const command = new SendMessageCommand(params);
    const result = await sqsClient.send(command);

    logger.info(`Message sent successfully: ${result.MessageId}`);
    
    return {
      success: true,
      messageId: result.MessageId,
      md5OfMessageBody: result.MD5OfMessageBody,
    };
  } catch (error) {
    logger.error('SQS send message error:', error);
    throw new Error(`Failed to send message: ${error.message}`);
  }
};

/**
 * Receive messages from SQS queue
 * @param {number} maxMessages - Maximum messages to receive (1-10)
 * @param {number} waitTimeSeconds - Long polling wait time
 * @returns {Promise<Array>} Array of messages
 */
const receiveMessages = async (maxMessages = 1, waitTimeSeconds = 20) => {
  try {
    const params = {
      QueueUrl: QUEUE_URL,
      MaxNumberOfMessages: Math.min(maxMessages, 10),
      WaitTimeSeconds: waitTimeSeconds,
      VisibilityTimeout: MESSAGE_ATTRIBUTES.VISIBILITY_TIMEOUT,
      MessageAttributeNames: ['All'],
      AttributeNames: ['All'],
    };

    const command = new ReceiveMessageCommand(params);
    const result = await sqsClient.send(command);

    if (!result.Messages || result.Messages.length === 0) {
      return [];
    }

    logger.info(`Received ${result.Messages.length} message(s) from SQS`);
    
    return result.Messages.map(msg => ({
      messageId: msg.MessageId,
      receiptHandle: msg.ReceiptHandle,
      body: JSON.parse(msg.Body),
      attributes: msg.Attributes,
      messageAttributes: msg.MessageAttributes,
      md5OfBody: msg.MD5OfBody,
      receivedAt: new Date().toISOString(),
    }));
  } catch (error) {
    logger.error('SQS receive message error:', error);
    throw new Error(`Failed to receive messages: ${error.message}`);
  }
};

/**
 * Delete a message from SQS queue
 * @param {string} receiptHandle - Message receipt handle
 * @returns {Promise<boolean>} Deletion success
 */
const deleteMessage = async (receiptHandle) => {
  try {
    const params = {
      QueueUrl: QUEUE_URL,
      ReceiptHandle: receiptHandle,
    };

    const command = new DeleteMessageCommand(params);
    await sqsClient.send(command);

    logger.info('Message deleted from SQS');
    return true;
  } catch (error) {
    logger.error('SQS delete message error:', error);
    throw new Error(`Failed to delete message: ${error.message}`);
  }
};

/**
 * Change message visibility (for retry/delay)
 * @param {string} receiptHandle - Message receipt handle
 * @param {number} visibilityTimeout - New visibility timeout in seconds
 * @returns {Promise<boolean>} Success status
 */
const changeMessageVisibility = async (receiptHandle, visibilityTimeout = 0) => {
  try {
    const params = {
      QueueUrl: QUEUE_URL,
      ReceiptHandle: receiptHandle,
      VisibilityTimeout: visibilityTimeout,
    };

    const command = new ChangeMessageVisibilityCommand(params);
    await sqsClient.send(command);

    logger.info(`Message visibility changed to ${visibilityTimeout} seconds`);
    return true;
  } catch (error) {
    logger.error('SQS change visibility error:', error);
    throw new Error(`Failed to change message visibility: ${error.message}`);
  }
};

/**
 * Get queue attributes and statistics
 * @returns {Promise<Object>} Queue statistics
 */
const getQueueAttributes = async () => {
  try {
    const params = {
      QueueUrl: QUEUE_URL,
      AttributeNames: [
        'All',
      ],
    };

    const command = new GetQueueAttributesCommand(params);
    const result = await sqsClient.send(command);

    return {
      approximateNumberOfMessages: parseInt(result.Attributes.ApproximateNumberOfMessages),
      approximateNumberOfMessagesNotVisible: parseInt(result.Attributes.ApproximateNumberOfMessagesNotVisible),
      approximateNumberOfMessagesDelayed: parseInt(result.Attributes.ApproximateNumberOfMessagesDelayed),
      visibilityTimeout: parseInt(result.Attributes.VisibilityTimeout),
      messageRetentionPeriod: parseInt(result.Attributes.MessageRetentionPeriod),
      createdTimestamp: new Date(parseInt(result.Attributes.CreatedTimestamp) * 1000),
      lastModifiedTimestamp: new Date(parseInt(result.Attributes.LastModifiedTimestamp) * 1000),
    };
  } catch (error) {
    logger.error('SQS get attributes error:', error);
    throw new Error(`Failed to get queue attributes: ${error.message}`);
  }
};

/**
 * Send batch messages to SQS
 * @param {Array} messages - Array of message objects
 * @returns {Promise<Object>} Batch send result
 */
const sendMessageBatch = async (messages) => {
  try {
    const entries = messages.map((msg, index) => ({
      Id: String(index),
      MessageBody: JSON.stringify(msg.body),
      MessageAttributes: {
        'MessageType': {
          DataType: 'String',
          StringValue: msg.messageType || 'image-processing',
        },
      },
    }));

    const { SendMessageBatchCommand } = require('@aws-sdk/client-sqs');
    const params = {
      QueueUrl: QUEUE_URL,
      Entries: entries,
    };

    const command = new SendMessageBatchCommand(params);
    const result = await sqsClient.send(command);

    logger.info(`Batch send completed: ${result.Successful?.length || 0} successful, ${result.Failed?.length || 0} failed`);
    
    return {
      successful: result.Successful || [],
      failed: result.Failed || [],
    };
  } catch (error) {
    logger.error('SQS batch send error:', error);
    throw new Error(`Failed to send batch messages: ${error.message}`);
  }
};

module.exports = {
  sendMessage,
  receiveMessages,
  deleteMessage,
  changeMessageVisibility,
  getQueueAttributes,
  sendMessageBatch,
};
