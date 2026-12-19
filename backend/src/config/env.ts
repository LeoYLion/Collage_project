import dotenv from 'dotenv';

dotenv.config();

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  jwtSecret: process.env.JWT_SECRET || 'smartattend-dev-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  bcryptSaltRounds: Number(process.env.BCRYPT_SALT_ROUNDS || 10),
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  rateLimitMaxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS || 200),
  dbClient: (process.env.DB_CLIENT || (process.env.DATABASE_URL ? 'postgres' : 'sqlite')) as 'sqlite' | 'postgres',
  databaseUrl: process.env.DATABASE_URL || '',
  pgPoolMax: Number(process.env.PG_POOL_MAX || 5),
  whatsapp: {
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v21.0',
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
    businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '',
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN || '',
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || '',
    templateName: process.env.WHATSAPP_TEMPLATE_NAME || 'student_absent_notification',
    templateLang: process.env.WHATSAPP_TEMPLATE_LANG || 'en',
    mockMode: process.env.WHATSAPP_MOCK_MODE === 'true',
    maxRetries: Number(process.env.WHATSAPP_MAX_RETRIES || 3),
  },
};
