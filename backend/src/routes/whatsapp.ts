import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { getDb } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';
import { getWhatsAppConfigStatus } from '../services/whatsappService';
import { triggerNotificationWorker } from '../services/whatsappWorker';

export const webhookRouter = Router();

webhookRouter.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  const configuredToken = env.whatsapp.verifyToken;
  if (
    !configuredToken ||
    configuredToken.startsWith('your-') ||
    mode !== 'subscribe' ||
    token !== configuredToken ||
    typeof challenge !== 'string'
  ) {
    res.status(403).json({ error: 'Webhook verification failed' });
    return;
  }

  res.status(200).send(challenge);
});

const metaWebhookSchema = z.object({
  object: z.string().optional(),
  entry: z
    .array(
      z.object({
        changes: z
          .array(
            z.object({
              value: z
                .object({
                  statuses: z
                    .array(
                      z.object({
                        id: z.string().min(1),
                        status: z.enum(['sent', 'delivered', 'read', 'failed']),
                        timestamp: z.string().optional(),
                        errors: z
                          .array(
                            z.object({
                              code: z.number().optional(),
                              title: z.string().optional(),
                              message: z.string().optional(),
                            })
                          )
                          .optional(),
                      })
                    )
                    .optional(),
                })
                .optional(),
            })
          )
          .optional(),
      })
    )
    .optional(),
});

webhookRouter.post('/', async (req, res, next) => {
  try {
    const parsed = metaWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid webhook payload' });
      return;
    }

    const db = getDb();
    let updatedCount = 0;

    for (const entry of parsed.data.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const st of change.value?.statuses ?? []) {
          const errorMsg =
            st.status === 'failed'
              ? st.errors?.[0]?.message || st.errors?.[0]?.title || 'Meta reported delivery failure'
              : null;

          const result = await db.run(
            `UPDATE whatsapp_notifications
             SET status = ?,
                 error_message = COALESCE(?, error_message),
                 delivered_at = CASE WHEN ? IN ('delivered', 'read') THEN COALESCE(delivered_at, CURRENT_TIMESTAMP) ELSE delivered_at END
             WHERE provider_message_id = ?`,
            st.status,
            errorMsg,
            st.status,
            st.id
          );
          updatedCount += Number(result.changes);
        }
      }
    }

    res.status(200).json({ received: true, updatedCount });
  } catch (err) {
    next(err);
  }
});

export const adminNotificationsRouter = Router();
adminNotificationsRouter.use(authenticate, requireRole('admin'));

adminNotificationsRouter.get('/stats', async (_req, res, next) => {
  try {
    const db = getDb();
    const row = await db.get<{
      total: number;
      queued: number;
      sent: number;
      delivered: number;
      read: number;
      failed: number;
      mockCount: number;
    }>(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END), 0) AS queued,
              COALESCE(SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END), 0) AS sent,
              COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered,
              COALESCE(SUM(CASE WHEN status = 'read' THEN 1 ELSE 0 END), 0) AS read,
              COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
              COALESCE(SUM(CASE WHEN is_mock = 1 THEN 1 ELSE 0 END), 0) AS "mockCount"
       FROM whatsapp_notifications`
    );

    res.json({
      stats: row
        ? {
            total: Number(row.total),
            queued: Number(row.queued),
            sent: Number(row.sent),
            delivered: Number(row.delivered),
            read: Number(row.read),
            failed: Number(row.failed),
            mockCount: Number(row.mockCount),
          }
        : { total: 0, queued: 0, sent: 0, delivered: 0, read: 0, failed: 0, mockCount: 0 },
      configStatus: getWhatsAppConfigStatus(),
    });
  } catch (err) {
    next(err);
  }
});

async function queryNotifications(
  filters: { status?: string; date?: string; sessionId?: number; limit: number; offset: number }
) {
  const db = getDb();
  const clauses: string[] = ['1=1'];
  const params: (string | number)[] = [];

  if (filters.status) {
    clauses.push('wn.status = ?');
    params.push(filters.status);
  }
  if (filters.date) {
    clauses.push('sess.session_date = ?');
    params.push(filters.date);
  }
  if (filters.sessionId) {
    clauses.push('wn.session_id = ?');
    params.push(filters.sessionId);
  }

  const totalRow = await db.get<{ count: number }>(
    `SELECT COUNT(*) AS count
     FROM whatsapp_notifications wn
     JOIN attendance_sessions sess ON sess.id = wn.session_id
     WHERE ${clauses.join(' AND ')}`,
    ...params
  );

  const notifications = await db.all(
    `SELECT wn.id,
            wn.session_id AS "sessionId",
            sess.session_date AS "sessionDate",
            wn.student_id AS "studentId",
            st.roll_number AS "rollNumber",
            st.full_name AS "studentName",
            c.name AS "className",
            c.section,
            sub.name AS "subjectName",
            wn.parent_id AS "parentId",
            pu.full_name AS "parentName",
            wn.recipient_phone AS "recipientPhone",
            wn.template_name AS "templateName",
            wn.status,
            wn.provider_message_id AS "providerMessageId",
            wn.error_message AS "errorMessage",
            wn.retry_count AS "retryCount",
            wn.is_mock AS "isMock",
            wn.created_at AS "createdAt",
            wn.sent_at AS "sentAt",
            wn.delivered_at AS "deliveredAt"
     FROM whatsapp_notifications wn
     JOIN attendance_sessions sess ON sess.id = wn.session_id
     JOIN students st ON st.id = wn.student_id
     JOIN classes c ON c.id = sess.class_id
     JOIN subjects sub ON sub.id = sess.subject_id
     JOIN parents p ON p.id = wn.parent_id
     JOIN users pu ON pu.id = p.user_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY wn.created_at DESC, wn.id DESC
     LIMIT ? OFFSET ?`,
    ...params,
    filters.limit,
    filters.offset
  );

  return { total: Number(totalRow?.count ?? 0), notifications };
}

adminNotificationsRouter.get('/', async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    if (status && !['queued', 'sent', 'delivered', 'read', 'failed'].includes(status)) {
      throw new AppError(400, 'Invalid status filter');
    }
    const date =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : undefined;
    const sessionId = req.query.sessionId !== undefined ? Number(req.query.sessionId) : undefined;
    if (sessionId !== undefined && (!Number.isInteger(sessionId) || sessionId <= 0)) {
      throw new AppError(400, 'Invalid sessionId');
    }

    const limit = Math.min(Number(req.query.limit || 25), 100);
    const offset = Math.max(Number(req.query.offset || 0), 0);

    const data = await queryNotifications({ status, date, sessionId, limit, offset });
    res.json({ ...data, limit, offset });
  } catch (err) {
    next(err);
  }
});

adminNotificationsRouter.get('/failed', async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit || 25), 100);
    const offset = Math.max(Number(req.query.offset || 0), 0);
    const data = await queryNotifications({ status: 'failed', limit, offset });
    res.json({ ...data, limit, offset });
  } catch (err) {
    next(err);
  }
});

const retrySchema = z.object({
  notificationId: z.number().int().positive().optional(),
  notificationIds: z.array(z.number().int().positive()).optional(),
});

adminNotificationsRouter.post('/retry', validateBody(retrySchema), async (req, res, next) => {
  try {
    const db = getDb();
    const { notificationId, notificationIds } = req.body as z.infer<typeof retrySchema>;
    const ids = notificationIds ?? (notificationId ? [notificationId] : []);

    let changes = 0;
    if (ids.length > 0) {
      const placeholders = ids.map(() => '?').join(', ');
      const result = await db.run(
        `UPDATE whatsapp_notifications
         SET status = 'queued', next_retry_at = NULL, error_message = NULL
         WHERE id IN (${placeholders}) AND status = 'failed'`,
        ...ids
      );
      changes = Number(result.changes);
    } else {
      const result = await db.run(
        `UPDATE whatsapp_notifications
         SET status = 'queued', next_retry_at = NULL, error_message = NULL
         WHERE status = 'failed'`
      );
      changes = Number(result.changes);
    }

    if (changes > 0) {
      triggerNotificationWorker();
    }

    res.json({ message: `${changes} notification(s) queued for retry`, requeuedCount: changes });
  } catch (err) {
    next(err);
  }
});

adminNotificationsRouter.get('/:id', async (req, res, next) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError(400, 'Invalid notification ID');
    }

    const notification = await db.get(
      `SELECT wn.id,
              wn.session_id AS "sessionId",
              sess.session_date AS "sessionDate",
              wn.student_id AS "studentId",
              st.roll_number AS "rollNumber",
              st.full_name AS "studentName",
              c.name AS "className",
              c.section,
              sub.name AS "subjectName",
              wn.parent_id AS "parentId",
              pu.full_name AS "parentName",
              wn.recipient_phone AS "recipientPhone",
              wn.template_name AS "templateName",
              wn.payload_json AS "payloadJson",
              wn.message_text AS "messageText",
              wn.status,
              wn.provider_message_id AS "providerMessageId",
              wn.error_message AS "errorMessage",
              wn.retry_count AS "retryCount",
              wn.is_mock AS "isMock",
              wn.created_at AS "createdAt",
              wn.sent_at AS "sentAt",
              wn.delivered_at AS "deliveredAt"
       FROM whatsapp_notifications wn
       JOIN attendance_sessions sess ON sess.id = wn.session_id
       JOIN students st ON st.id = wn.student_id
       JOIN classes c ON c.id = sess.class_id
       JOIN subjects sub ON sub.id = sess.subject_id
       JOIN parents p ON p.id = wn.parent_id
       JOIN users pu ON pu.id = p.user_id
       WHERE wn.id = ?`,
      id
    );

    if (!notification) {
      throw new AppError(404, 'Notification not found');
    }

    res.json({ notification });
  } catch (err) {
    next(err);
  }
});
