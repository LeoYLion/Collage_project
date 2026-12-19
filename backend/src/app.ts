import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env';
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

  app.use(helmet());
  app.use(cors({ origin: env.corsOrigin }));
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

  const healthHandler = (_req: express.Request, res: express.Response) => {
    res.json({ status: 'ok', service: 'smartattend-backend', timestamp: new Date().toISOString() });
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
