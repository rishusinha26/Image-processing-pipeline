# Image Processing Pipeline

A scalable, event-driven image processing pipeline built with Node.js, AWS S3, SQS, and MongoDB.

## Features

- **Event-Driven Architecture** - Uses AWS SQS for decoupled processing
- **Multiple Processing Types** - Resize, compress, thumbnail generation
- **Scalable Workers** - Process multiple images concurrently
- **Status Tracking** - Real-time processing status via MongoDB
- **Error Handling** - Automatic retries with dead-letter queue support
- **REST API** - Simple HTTP endpoints for upload and status

## Quick Start

### 1. Clone and Install

```bash
git clone <repo-url>
cd image-processing-pipeline
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
# Edit .env with your AWS and MongoDB credentials
```

### 3. Start Services

```bash
# Terminal 1: Start API server
npm run dev

# Terminal 2: Start worker
npm run dev:worker
```

### 4. Test Upload

```bash
curl -X POST http://localhost:3000/upload \
  -F "image=@/path/to/image.jpg" \
  -F "processingType=resize_and_compress"
```

## Project Structure

```
image-processing-pipeline/
├── backend/
│   ├── controllers/     # Request handlers
│   ├── middleware/      # Express middleware
│   ├── models/          # MongoDB models
│   ├── routes/          # API routes
│   ├── services/        # Business logic
│   └── server.js        # Entry point
├── worker/
│   └── worker.js        # SQS consumer
├── config/
│   ├── aws.js           # AWS SDK config
│   └── database.js      # MongoDB connection
├── shared/
│   ├── constants.js     # App constants
│   └── logger.js        # Winston logger
├── package.json
├── .env.example
└── DEPLOYMENT.md
```

## API Reference

### Upload Image
```http
POST /upload
Content-Type: multipart/form-data

image: <file>
processingType: resize_and_compress (optional)
processingOptions: {"resize":{"width":800}} (optional)
```

### Check Status
```http
GET /status/:imageId
```

### List Images
```http
GET /images?page=1&limit=10&status=completed
```

## Processing Types

| Type | Description |
|------|-------------|
| `resize` | Resize to specified dimensions |
| `compress` | Compress quality |
| `resize_and_compress` | Both operations |
| `thumbnail` | Create square thumbnail |
| `convert_format` | Change image format |

## Environment Variables

| Variable | Description |
|----------|-------------|
| `AWS_REGION` | AWS region |
| `AWS_ACCESS_KEY_ID` | AWS access key |
| `AWS_SECRET_ACCESS_KEY` | AWS secret key |
| `S3_BUCKET_NAME` | Uploads bucket |
| `S3_PROCESSED_BUCKET_NAME` | Processed images bucket |
| `SQS_QUEUE_URL` | SQS queue URL |
| `MONGODB_URI` | MongoDB connection string |
| `PORT` | API server port |

## Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for detailed AWS deployment instructions.

## License

MIT
