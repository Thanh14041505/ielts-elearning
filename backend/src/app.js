'use strict';
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const swaggerUi = require('swagger-ui-express');

const { requestId } = require('./middleware/requestId');
const { requestLogger } = require('./middleware/requestLogger');
const { notFoundHandler, createErrorHandler } = require('./middleware/errorHandler');
const { createAuthenticate } = require('./middleware/authenticate');
const { createAuthLimiter, createUploadLimiter } = require('./middleware/rateLimiters');
const { createUploadMiddleware } = require('./middleware/upload');
const { spec } = require('./docs/openapi');

/**
 * Tạo Express app từ các dependency đã được dựng sẵn (services, controllers...).
 * Tách khỏi server.js để test (supertest) có thể truyền repository giả lập mà không cần MySQL thật.
 */
function createApp({ config, logger, controllers, storage }) {
  const app = express();
  app.disable('x-powered-by');
  // Sau reverse proxy (nginx, cloud) cần bật để req.ip và rate limit dùng IP thật của client.
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(requestId);
  app.use(requestLogger(logger));
  app.use(helmet());

  // CORS allowlist: chỉ origin khai báo trong CLIENT_ORIGIN được gọi kèm cookie (credentials).
  app.use(
    cors({
      origin(origin, cb) {
        // Request không có Origin (curl, server-to-server, cùng origin) không phải CORS nên cho qua.
        if (!origin || config.clientOrigins.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
      exposedHeaders: ['Content-Disposition', 'X-Import-Job-Id'],
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  const authenticate = createAuthenticate(config.auth);
  const authLimiter = createAuthLimiter(config.auth);
  const uploadLimiter = createUploadLimiter(config.upload);
  const uploadMiddleware = createUploadMiddleware({ config, storage });
  const deps = { ...controllers, authenticate, authLimiter, uploadLimiter, uploadMiddleware };

  if (config.enableApiDocs) {
    app.get('/api/v1/openapi.json', (req, res) => res.json(spec));
    // Swagger UI cần inline script/style nên nới CSP riêng cho đường dẫn docs, không ảnh hưởng API.
    app.use(
      '/api/v1/docs',
      helmet({ contentSecurityPolicy: false }),
      swaggerUi.serve,
      swaggerUi.setup(spec, { customSiteTitle: 'IELTS E-learning API' }),
    );
  }

  app.use('/api/v1', require('./routes/v1')(deps));

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}

module.exports = { createApp };
