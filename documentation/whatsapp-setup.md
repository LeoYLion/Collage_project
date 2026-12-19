# VPKBIET SmartAttend — WhatsApp Cloud API Setup Guide

## 1. Required Environment Variables (`backend/.env`)

```env
WHATSAPP_API_VERSION=v21.0
WHATSAPP_PHONE_NUMBER_ID=your-phone-number-id
WHATSAPP_BUSINESS_ACCOUNT_ID=your-business-account-id
WHATSAPP_ACCESS_TOKEN=your-meta-system-user-access-token
WHATSAPP_VERIFY_TOKEN=your-webhook-verify-token
WHATSAPP_TEMPLATE_NAME=student_absent_notification
WHATSAPP_TEMPLATE_LANG=en
WHATSAPP_MOCK_MODE=false
WHATSAPP_MAX_RETRIES=3
```

> **Security:** Never place `WHATSAPP_ACCESS_TOKEN` or `WHATSAPP_VERIFY_TOKEN` in `mobile/` or `admin-panel/`.

## 2. Approved Meta Message Template

Create an approved **Utility** template named `student_absent_notification` (language `en`) in Meta WhatsApp Manager with 4 body variables (`{{1}}` Student Name, `{{2}}` Class, `{{3}}` Subject, `{{4}}` Date):

```text
Dear Parent,

This is to inform you that your child {{1}}, studying in {{2}}, was marked ABSENT for {{3}} on {{4}}.

For any clarification, please contact the college.

Regards,
VPKBIET SmartAttend
```

## 3. Meta Webhook Configuration

1. Expose your backend HTTPS endpoint (e.g., via reverse proxy or ngrok for local testing).
2. In Meta App Dashboard → **WhatsApp → Configuration → Webhook**:
   - **Callback URL**: `https://<your-domain>/api/webhooks/whatsapp`
   - **Verify Token**: Must match `WHATSAPP_VERIFY_TOKEN` in `backend/.env`.
   - Subscribe to the **`messages`** webhook field so `sent`, `delivered`, `read`, and `failed` status events update `whatsapp_notifications` automatically.

## 4. Demo & Local Mock Modes

- **Unconfigured Mode** (`WHATSAPP_MOCK_MODE=false` and credentials missing): Backend starts safely without crashing; notifications stay `queued` in SQLite.
- **Local Mock Mode** (`WHATSAPP_MOCK_MODE=true`): Simulates sending and marks rows `is_mock = 1` with `mock-wamid-*` IDs so mock messages are never mistaken for real Meta deliveries.
