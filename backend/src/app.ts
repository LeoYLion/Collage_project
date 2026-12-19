import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env';
import { getDb } from './db/database';
import { errorHandler } from './middleware/errorHandler';
import authRoutes from './routes/auth';
import adminRoutes from './routes/admin';
import teacherRoutes from './routes/teacher';
import parentRoutes from './routes/parent';
import attendanceRoutes from './routes/attendance';
import { adminNotificationsRouter, webhookRouter } from './routes/whatsapp';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const rawCorsOrigin = env.corsOrigin.trim();
  const allowedOrigins = new Set(
    rawCorsOrigin
      .split(/[,\r\n]+/)
      .map((value) => value.trim().replace(/^['"]|['"]$/g, '').replace(/\/+$/, ''))
      .filter(Boolean)
  );
  if (env.nodeEnv !== 'production') {
    allowedOrigins.add('http://localhost:5173');
  }
  const corsOptions: cors.CorsOptions =
    rawCorsOrigin === '*'
      ? { origin: '*' }
      : {
          origin(origin, callback) {
            // Allow non-browser clients (mobile apps, curl, Render health checks)
            if (!origin) {
              callback(null, true);
              return;
            }
            callback(null, allowedOrigins.has(origin.replace(/\/+$/, '')));
          },
        };

  app.use(helmet());
  app.use(cors(corsOptions));
  app.use(express.json({ limit: '1mb' }));

  const apiLimiter = rateLimit({
    windowMs: env.rateLimitWindowMs,
    max: env.rateLimitMaxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => env.nodeEnv === 'test',
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => env.nodeEnv === 'test',
    message: { error: 'Too many login attempts, please try again later' },
  });

  app.use('/api', apiLimiter);
  app.use('/api/auth/login', authLimiter);

  const healthHandler = async (_req: express.Request, res: express.Response) => {
    let dbStatus: 'connected' | 'disconnected' = 'disconnected';
    let dbDialect: string = env.dbClient;

    try {
      const db = getDb();
      dbDialect = db.dialect;
      await db.get('SELECT 1 AS ok');
      dbStatus = 'connected';
    } catch {
      dbStatus = 'disconnected';
    }

    const healthy = dbStatus === 'connected';
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      service: 'smartattend-backend',
      uptime: Math.floor(process.uptime()),
      environment: env.nodeEnv,
      database: {
        dialect: dbDialect,
        status: dbStatus,
      },
      timestamp: new Date().toISOString(),
    });
  };
  app.get('/api/health', healthHandler);
  app.get('/api/v1/health', healthHandler);

  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/teacher', teacherRoutes);
  app.use('/api/parent', parentRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/admin/notifications', adminNotificationsRouter);
  app.use('/api/webhooks/whatsapp', webhookRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  app.use(errorHandler);

  return app;
}
