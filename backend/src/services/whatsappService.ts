import crypto from 'node:crypto';
import { env } from '../config/env';

export interface NotificationTemplateParams {
  student_name: string;
  class_name: string;
  subject_name: string;
  date: string;
  teacher_name?: string;
}

export interface WhatsAppConfigStatus {
  configured: boolean;
  mode: 'live' | 'mock' | 'unconfigured';
  missingVars: string[];
  apiVersion: string;
  templateName: string;
}

export interface SendResult {
  ok: boolean;
  isMock: boolean;
  providerMessageId?: string;
  error?: string;
  retryable: boolean;
}

function isPlaceholder(val: string): boolean {
  const trimmed = val.trim();
  return !trimmed || trimmed.startsWith('your-');
}

export function getWhatsAppConfigStatus(): WhatsAppConfigStatus {
  const missingVars: string[] = [];
  if (isPlaceholder(env.whatsapp.accessToken)) missingVars.push('WHATSAPP_ACCESS_TOKEN');
  if (isPlaceholder(env.whatsapp.phoneNumberId)) missingVars.push('WHATSAPP_PHONE_NUMBER_ID');
  if (isPlaceholder(env.whatsapp.businessAccountId)) missingVars.push('WHATSAPP_BUSINESS_ACCOUNT_ID');
  if (isPlaceholder(env.whatsapp.verifyToken)) missingVars.push('WHATSAPP_VERIFY_TOKEN');

  const configured = missingVars.length === 0;
  const mode: WhatsAppConfigStatus['mode'] = env.whatsapp.mockMode
    ? 'mock'
    : configured
      ? 'live'
      : 'unconfigured';

  return {
    configured,
    mode,
    missingVars,
    apiVersion: env.whatsapp.apiVersion,
    templateName: env.whatsapp.templateName,
  };
}

export function formatAbsentMessage(params: NotificationTemplateParams): string {
  return [
    'Dear Parent,',
    '',
    `This is to inform you that your child ${params.student_name}, studying in ${params.class_name}, was marked ABSENT for ${params.subject_name} on ${params.date}.`,
    '',
    'For any clarification, please contact the college.',
    '',
    'Regards,',
    'VPKBIET SmartAttend',
  ].join('\n');
}

export function normalizePhoneForWhatsApp(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

export async function sendWhatsAppTemplateMessage(
  recipientPhone: string,
  templateName: string,
  params: NotificationTemplateParams,
  fetchImpl: typeof fetch = fetch
): Promise<SendResult> {
  const status = getWhatsAppConfigStatus();

  if (status.mode === 'mock') {
    return {
      ok: true,
      isMock: true,
      providerMessageId: `mock-wamid-${crypto.randomUUID()}`,
      error: 'MOCK MODE: Simulated send only (not delivered via Meta WhatsApp API)',
      retryable: false,
    };
  }

  if (status.mode === 'unconfigured') {
    return {
      ok: false,
      isMock: false,
      error: `WhatsApp credentials not configured (missing: ${status.missingVars.join(', ')})`,
      retryable: false,
    };
  }

  const to = normalizePhoneForWhatsApp(recipientPhone);
  if (to.length < 10) {
    return {
      ok: false,
      isMock: false,
      error: 'Invalid recipient phone number',
      retryable: false,
    };
  }

  const url = `https://graph.facebook.com/${env.whatsapp.apiVersion}/${env.whatsapp.phoneNumberId}/messages`;
  const body = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: {
      name: templateName || env.whatsapp.templateName,
      language: { code: env.whatsapp.templateLang },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: params.student_name },
            { type: 'text', text: params.class_name },
            { type: 'text', text: params.subject_name },
            { type: 'text', text: params.date },
          ],
        },
      ],
    },
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetchImpl(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${env.whatsapp.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    clearTimeout(timer);

    const data = (await res.json().catch(() => ({}))) as {
      messages?: { id?: string }[];
      error?: { message?: string; code?: number };
    };

    if (!res.ok) {
      const apiMsg = data?.error?.message || `Meta API HTTP ${res.status}`;
      const retryable = res.status === 429 || res.status >= 500;
      return {
        ok: false,
        isMock: false,
        error: apiMsg,
        retryable,
      };
    }

    const messageId = data?.messages?.[0]?.id;
    return {
      ok: true,
      isMock: false,
      providerMessageId: messageId,
      retryable: false,
    };
  } catch (err) {
    return {
      ok: false,
      isMock: false,
      error: err instanceof Error ? err.message : 'Network error calling Meta API',
      retryable: true,
    };
  }
}
