# Image Processing Pipeline - Deployment Guide

Complete guide for deploying the event-driven image processing pipeline on AWS.

## Architecture Overview

```
┌─────────────┐     ┌─────────────┐     ┌─────────────────┐     ┌─────────────┐
│   Client    │────▶│   Express   │────▶│   S3 Bucket     │────▶│    SQS      │
│             │     │   Backend   │     │  (Originals)    │     │   Queue     │
└─────────────┘     └─────────────┘     └─────────────────┘     └──────┬──────┘
                                                                        │
                    ┌─────────────┐     ┌─────────────┐                │
                    │  Processed  │◀────│   Worker    │◀───────────────┘
                    │  S3 Bucket  │     │  (Sharp)    │
                    └─────────────┘     └──────┬──────┘
                                               │
                                        ┌──────┴──────┐
                                        │  MongoDB    │
                                        │  (Status)   │
                                        └─────────────┘
```

## Prerequisites

- AWS Account
- Node.js 18+ installed locally
- MongoDB instance (local or Atlas)
- AWS CLI configured (optional but recommended)

## Step 1: AWS Setup

### 1.1 Create S3 Buckets

```bash
# Original uploads bucket
aws s3 mb s3://your-image-uploads-bucket --region us-east-1

# Processed images bucket
aws s3 mb s3://your-image-processed-bucket --region us-east-1
```

Or via AWS Console:
1. Go to S3 Console → Create bucket
2. Enter bucket name: `your-image-uploads-bucket`
3. Region: US East (N. Virginia)
4. Uncheck "Block all public access" (for public URLs)
5. Create bucket
6. Repeat for processed bucket

### 1.2 Create SQS Queue

```bash
aws sqs create-queue \
  --queue-name image-processing-queue \
  --attributes VisibilityTimeout=300,MessageRetentionPeriod=1209600
```

Or via AWS Console:
1. Go to SQS Console → Create queue
2. Type: Standard
3. Name: `image-processing-queue`
4. Visibility timeout: 5 minutes (300 seconds)
5. Message retention period: 14 days
6. Create queue

### 1.3 Create IAM User/Role

Create a user with the following policy:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:PutObject",
        "s3:GetObject",
        "s3:DeleteObject",
        "s3:ListBucket"
      ],
      "Resource": [
        "arn:aws:s3:::your-image-uploads-bucket/*",
        "arn:aws:s3:::your-image-uploads-bucket",
        "arn:aws:s3:::your-image-processed-bucket/*",
        "arn:aws:s3:::your-image-processed-bucket"
      ]
    },
    {
      "Effect": "Allow",
      "Action": [
        "sqs:SendMessage",
        "sqs:ReceiveMessage",
        "sqs:DeleteMessage",
        "sqs:ChangeMessageVisibility",
        "sqs:GetQueueAttributes"
      ],
      "Resource": "arn:aws:sqs:us-east-1:YOUR_ACCOUNT_ID:image-processing-queue"
    }
  ]
}
```

1. Go to IAM Console → Users → Create user
2. Name: `image-processing-user`
3. Attach policy above
4. Create access keys (for programmatic access)
5. Save Access Key ID and Secret Access Key

## Step 2: MongoDB Setup

### Option A: Local MongoDB

```bash
# Install MongoDB Community Edition
# Then start the service
mongod --dbpath /path/to/data
```

### Option B: MongoDB Atlas (Cloud)

1. Go to https://www.mongodb.com/cloud/atlas
2. Create free cluster
3. Database Access → Create database user
4. Network Access → Add IP whitelist (0.0.0.0/0 for all IPs)
5. Clusters → Connect → Connect your application
6. Copy connection string

## Step 3: Application Setup

### 3.1 Install Dependencies

```bash
cd image-processing-pipeline
npm install
```

### 3.2 Configure Environment Variables

```bash
cp .env.example .env
```

Edit `.env` with your credentials:

```env
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=AKIA...
AWS_SECRET_ACCESS_KEY=...
S3_BUCKET_NAME=your-image-uploads-bucket
S3_PROCESSED_BUCKET_NAME=your-image-processed-bucket
SQS_QUEUE_URL=https://sqs.us-east-1.amazonaws.com/123456789012/image-processing-queue
MONGODB_URI=mongodb://localhost:27017/image-processing
PORT=3000
NODE_ENV=production
```

### 3.3 Test Locally

Terminal 1 - Start Backend:
```bash
npm run dev
```

Terminal 2 - Start Worker:
```bash
npm run dev:worker
```

### 3.4 Test the API

Upload an image:
```bash
curl -X POST http://localhost:3000/upload \
  -F "image=@/path/to/your/image.jpg" \
  -F "processingType=resize_and_compress"
```

Check status:
```bash
curl http://localhost:3000/status/YOUR_IMAGE_ID
```

## Step 4: Production Deployment

### Option A: Deploy on EC2

1. Launch EC2 instance (Amazon Linux 2, t3.small or larger)
2. Install Node.js 18+:
```bash
curl -fsSL https://rpm.nodesource.com/setup_18.x | sudo bash -
sudo yum install -y nodejs
```

3. Install PM2:
```bash
sudo npm install -g pm2
```

4. Clone and setup application:
```bash
git clone <your-repo>
cd image-processing-pipeline
npm install --production
cp .env.example .env
# Edit .env with production values
```

5. Start with PM2:
```bash
pm2 start backend/server.js --name "image-api"
pm2 start worker/worker.js --name "image-worker"
pm2 startup
pm2 save
```

### Option B: Deploy Backend on Elastic Beanstalk

1. Create `.ebextensions/nodecommand.config`:
```yaml
option_settings:
  aws:elasticbeanstalk:container:nodejs:
    NodeCommand: "npm start"
  aws:elasticbeanstalk:application:environment:
    NODE_ENV: production
```

2. Zip the project (excluding node_modules)
3. Go to Elastic Beanstalk Console
4. Create new application
5. Upload and deploy

### Option C: Docker Deployment

Create `Dockerfile`:

```dockerfile
FROM node:18-alpine

# Install dependencies for Sharp
RUN apk add --no-cache python3 make g++ vips-dev

WORKDIR /app

COPY package*.json ./
RUN npm ci --only=production

COPY . .

EXPOSE 3000

CMD ["npm", "start"]
```

Build and run:
```bash
docker build -t image-processing-api .
docker run -p 3000:3000 --env-file .env image-processing-api
```

## Step 5: Monitoring & Scaling

### CloudWatch Logs

Application logs are automatically sent to CloudWatch if using EC2/Beanstalk.

### Scaling Workers

To handle more load, run multiple worker instances:

```bash
# On multiple EC2 instances
pm2 start worker/worker.js -i max  # Cluster mode
```

Or use AWS ECS with auto-scaling based on SQS queue depth.

### Auto-Scaling Setup

1. Create Auto Scaling Group for workers
2. CloudWatch Alarm on `ApproximateNumberOfMessagesVisible`
3. Scale out when queue depth > 10
4. Scale in when queue depth < 5

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/` | GET | API info |
| `/health` | GET | Health check |
| `/upload` | POST | Upload image |
| `/status/:id` | GET | Check status |
| `/images` | GET | List images |
| `/images/:id` | DELETE | Delete image |
| `/queue/stats` | GET | Queue statistics |

## Processing Types

- `resize` - Resize image to specified dimensions
- `compress` - Compress without resizing
- `resize_and_compress` - Both operations (default)
- `thumbnail` - Create square thumbnail
- `convert_format` - Convert to different format

## Troubleshooting

### Common Issues

1. **Sharp installation fails**
   ```bash
   npm install --build-from-source sharp
   ```

2. **S3 access denied**
   - Check IAM permissions
   - Verify bucket policy allows access

3. **Worker not processing**
   - Check SQS queue URL
   - Verify AWS credentials
   - Check worker logs

4. **MongoDB connection fails**
   - Check network access (Atlas IP whitelist)
   - Verify connection string

## Security Best Practices

1. Never commit `.env` file
2. Use IAM roles instead of access keys on EC2
3. Enable S3 bucket versioning
4. Use HTTPS only
5. Implement API rate limiting
6. Validate file types and sizes
7. Scan uploads for malware (add ClamAV)

## Cost Optimization

- Use S3 Intelligent-Tiering
- Set S3 lifecycle policies
- Use Spot instances for workers
- Monitor SQS empty receives
- Consider Lambda for sporadic workloads

## Support

For issues or questions, check:
- Application logs in CloudWatch
- MongoDB logs
- SQS Dead Letter Queue for failed messages
