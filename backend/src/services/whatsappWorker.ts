import { env } from '../config/env';
import { getDb } from '../db/database';
import {
  getWhatsAppConfigStatus,
  sendWhatsAppTemplateMessage,
  type NotificationTemplateParams,
} from './whatsappService';

interface QueuedNotificationRow {
  id: number;
  recipient_phone: string;
  template_name: string;
  payload_json: string;
  retry_count: number;
}

let isProcessing = false;
let workerTimer: NodeJS.Timeout | null = null;

export interface BatchProcessSummary {
  processed: number;
  sent: number;
  failed: number;
  requeued: number;
  skippedUnconfigured: boolean;
}

export async function processNotificationBatch(
  batchSize = 10,
  fetchImpl: typeof fetch = fetch
): Promise<BatchProcessSummary> {
  if (isProcessing) {
    return { processed: 0, sent: 0, failed: 0, requeued: 0, skippedUnconfigured: false };
  }

  const configStatus = getWhatsAppConfigStatus();
  if (configStatus.mode === 'unconfigured') {
    return { processed: 0, sent: 0, failed: 0, requeued: 0, skippedUnconfigured: true };
  }

  isProcessing = true;
  const summary: BatchProcessSummary = {
    processed: 0,
    sent: 0,
    failed: 0,
    requeued: 0,
    skippedUnconfigured: false,
  };

  try {
    const db = getDb();
    const nowIso = new Date().toISOString();
    const pending = await db.all<QueuedNotificationRow>(
      `SELECT id, recipient_phone, template_name, payload_json, retry_count
       FROM whatsapp_notifications
       WHERE status = 'queued'
         AND (next_retry_at IS NULL OR next_retry_at <= ?)
       ORDER BY created_at ASC, id ASC
       LIMIT ?`,
      nowIso,
      batchSize
    );

    for (const row of pending) {
      summary.processed++;
      let params: NotificationTemplateParams;
      try {
        params = JSON.parse(row.payload_json) as NotificationTemplateParams;
      } catch {
        await db.run(
          `UPDATE whatsapp_notifications
           SET status = 'failed', error_message = 'Invalid notification payload JSON'
           WHERE id = ?`,
          row.id
        );
        summary.failed++;
        continue;
      }

      const result = await sendWhatsAppTemplateMessage(
        row.recipient_phone,
        row.template_name,
        params,
        fetchImpl
      );

      if (result.ok) {
        await db.run(
          `UPDATE whatsapp_notifications
           SET status = 'sent',
               provider_message_id = ?,
               is_mock = ?,
               error_message = ?,
               sent_at = CURRENT_TIMESTAMP,
               next_retry_at = NULL
           WHERE id = ?`,
          result.providerMessageId ?? null,
          result.isMock ? 1 : 0,
          result.isMock ? result.error ?? null : null,
          row.id
        );
        summary.sent++;
      } else {
        const nextRetryCount = row.retry_count + 1;
        if (result.retryable && nextRetryCount < env.whatsapp.maxRetries) {
          const delaySeconds = Math.min(30 * Math.pow(2, row.retry_count), 900);
          const nextRetryIso = new Date(Date.now() + delaySeconds * 1000).toISOString();
          await db.run(
            `UPDATE whatsapp_notifications
             SET retry_count = ?,
                 error_message = ?,
                 next_retry_at = ?
             WHERE id = ?`,
            nextRetryCount,
            result.error ?? 'Temporary error',
            nextRetryIso,
            row.id
          );
          summary.requeued++;
        } else {
          await db.run(
            `UPDATE whatsapp_notifications
             SET status = 'failed',
                 retry_count = ?,
                 error_message = ?,
                 next_retry_at = NULL
             WHERE id = ?`,
            nextRetryCount,
            result.error ?? 'Delivery failed',
            row.id
          );
          summary.failed++;
        }
      }
    }

    return summary;
  } finally {
    isProcessing = false;
  }
}

export function triggerNotificationWorker(): void {
  if (process.env.NODE_ENV === 'test') return;
  setImmediate(() => {
    void processNotificationBatch().catch((err) => {
      console.error('[WhatsApp Worker Error]', err);
    });
  });
}

export function startNotificationWorker(intervalMs = 30000): void {
  if (workerTimer || process.env.NODE_ENV === 'test') return;
  const status = getWhatsAppConfigStatus();
  console.log(`[WhatsApp Worker] Started in ${status.mode.toUpperCase()} mode`);
  workerTimer = setInterval(() => {
    void processNotificationBatch().catch((err) => {
      console.error('[WhatsApp Worker Error]', err);
    });
  }, intervalMs);
}

export function stopNotificationWorker(): void {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
