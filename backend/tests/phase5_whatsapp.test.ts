import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key-for-phase5-suite';
process.env.BCRYPT_SALT_ROUNDS = '4';

import { env } from '../src/config/env';
import { getDb, initializeSchema, setDbInstance } from '../src/db/database';
import { seedDatabase } from '../src/db/seed';
import { createApp } from '../src/app';
import { formatAbsentMessage, getWhatsAppConfigStatus } from '../src/services/whatsappService';
import { processNotificationBatch } from '../src/services/whatsappWorker';

describe('Phase 5: WhatsApp Cloud API Integration', () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;
  let adminToken: string;
  let teacherToken: string;
  let lectureId: number;
  let students: { id: number; fullName: string }[];

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartattend-p5-'));
    const db = getDb(path.join(tmpDir, 'test.db'));
    setDbInstance(db);
    await initializeSchema(db);
    await seedDatabase(db);

    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    const login = async (email: string, password: string) => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      return ((await res.json()) as { token: string }).token;
    };

    adminToken = await login('admin@smartattend.edu', 'Admin@123');
    teacherToken = await login('anita.desai@smartattend.edu', 'Teacher@123');

    const schedRes = await fetch(`${baseUrl}/api/teacher/schedule`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    const lec = ((await schedRes.json()) as { schedule: { lectureId: number; classId: number }[] }).schedule[0];
    lectureId = lec.lectureId;

    const stuRes = await fetch(`${baseUrl}/api/teacher/classes/${lec.classId}/students`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    students = ((await stuRes.json()) as { students: { id: number; fullName: string }[] }).students;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setDbInstance(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function setLiveConfig() {
    env.whatsapp.accessToken = 'test-meta-token';
    env.whatsapp.phoneNumberId = '123456789012345';
    env.whatsapp.businessAccountId = '987654321098765';
    env.whatsapp.verifyToken = 'smartattend-verify-secret';
    env.whatsapp.mockMode = false;
    env.whatsapp.maxRetries = 3;
  }

  function clearConfig() {
    env.whatsapp.accessToken = '';
    env.whatsapp.phoneNumberId = '';
    env.whatsapp.businessAccountId = '';
    env.whatsapp.verifyToken = '';
    env.whatsapp.mockMode = false;
  }

  it('1. queues absent notifications with exact VPKBIET message and handles unconfigured demo mode safely', async () => {
    clearConfig();
    const cfg = getWhatsAppConfigStatus();
    assert.equal(cfg.configured, false);
    assert.equal(cfg.mode, 'unconfigured');

    const res = await fetch(`${baseUrl}/api/teacher/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({
        lectureId,
        sessionDate: '2026-12-20',
        records: students.map((s, idx) => ({ studentId: s.id, status: idx === 0 ? 'present' : 'absent' })),
      }),
    });
    assert.equal(res.status, 201);
    const body = (await res.json()) as { session: { id: number }; whatsappStatus: { queuedCount: number } };
    assert.ok(body.whatsappStatus.queuedCount >= 1);

    // Worker in unconfigured mode keeps notifications queued without crashing
    const batch = await processNotificationBatch(10);
    assert.equal(batch.skippedUnconfigured, true);
    assert.equal(batch.processed, 0);

    const db = getDb();
    const row = await db.get<{ message_text: string; status: string }>(
      'SELECT message_text, status FROM whatsapp_notifications WHERE session_id = ? LIMIT 1',
      body.session.id
    );
    assert.equal(row?.status, 'queued');
    assert.ok(row?.message_text.includes('VPKBIET SmartAttend'));
    assert.ok(row?.message_text.includes('marked ABSENT for'));

    // Duplicate prevention check at DB level
    const countBefore = (
      await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM whatsapp_notifications WHERE session_id = ?', body.session.id)
    )?.c;
    await db.run(
      `INSERT INTO whatsapp_notifications
        (session_id, student_id, parent_id, recipient_phone, template_name, payload_json, status)
       VALUES (?, ?, 1, '+919811111101', 'student_absent_notification', '{}', 'queued')
       ON CONFLICT (session_id, student_id) DO NOTHING`,
      body.session.id,
      students[1].id
    );
    const countAfter = (
      await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM whatsapp_notifications WHERE session_id = ?', body.session.id)
    )?.c;
    assert.equal(countBefore, countAfter);

    const msg = formatAbsentMessage({
      student_name: 'Aarav Verma',
      class_name: 'B.Sc CS Year 2 A',
      subject_name: 'Data Structures',
      date: '2026-12-20',
    });
    assert.ok(msg.startsWith('Dear Parent,'));
  });

  it('2. sends queued notifications via mocked Meta API and updates delivery status via webhook', async () => {
    setLiveConfig();
    let callCount = 0;
    const mockFetch = (async () => {
      callCount++;
      return new Response(
        JSON.stringify({ messages: [{ id: `wamid.test.${callCount}` }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const batch = await processNotificationBatch(10, mockFetch);
    assert.ok(batch.sent >= 1);
    assert.equal(batch.failed, 0);

    // Webhook verification: invalid token -> 403, valid token -> 200 challenge
    const badVerify = await fetch(`${baseUrl}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc`);
    assert.equal(badVerify.status, 403);

    const goodVerify = await fetch(
      `${baseUrl}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=smartattend-verify-secret&hub.challenge=challenge-123`
    );
    assert.equal(goodVerify.status, 200);
    assert.equal(await goodVerify.text(), 'challenge-123');

    // Webhook delivery status update
    const webhookPost = await fetch(`${baseUrl}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                value: {
                  statuses: [{ id: 'wamid.test.1', status: 'delivered', timestamp: '1700000000' }],
                },
              },
            ],
          },
        ],
      }),
    });
    assert.equal(webhookPost.status, 200);
    const webhookBody = (await webhookPost.json()) as { updatedCount: number };
    assert.equal(webhookBody.updatedCount, 1);

    const db = getDb();
    const deliveredRow = await db.get<{ status: string; delivered_at: string | null }>(
      'SELECT status, delivered_at FROM whatsapp_notifications WHERE provider_message_id = ?',
      'wamid.test.1'
    );
    assert.equal(deliveredRow?.status, 'delivered');
    assert.ok(deliveredRow?.delivered_at);
  });

  it('3. handles temporary failures with exponential backoff, invalid credentials, and admin retry', async () => {
    setLiveConfig();
    // Submit another session to create fresh queued notifications
    await fetch(`${baseUrl}/api/teacher/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({
        lectureId,
        sessionDate: '2026-12-21',
        records: students.map((s, idx) => ({ studentId: s.id, status: idx === 0 ? 'present' : 'absent' })),
      }),
    });

    // Simulate 429 rate-limit temporary failure -> requeued with retry_count = 1
    const rateLimitFetch = (async () =>
      new Response(JSON.stringify({ error: { message: 'Rate limit exceeded' } }), { status: 429 })) as typeof fetch;
    const retryBatch = await processNotificationBatch(10, rateLimitFetch);
    assert.ok(retryBatch.requeued >= 1);
    assert.equal(retryBatch.failed, 0);

    // Clear next_retry_at in DB to test invalid credentials (401 -> immediate failed)
    const db = getDb();
    await db.run("UPDATE whatsapp_notifications SET next_retry_at = NULL WHERE status = 'queued'");

    const invalidCredFetch = (async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token' } }), { status: 401 })) as typeof fetch;
    const failBatch = await processNotificationBatch(10, invalidCredFetch);
    assert.ok(failBatch.failed >= 1);

    // Admin endpoints: stats, failed list, retry, details, RBAC check
    const teacherStatsRes = await fetch(`${baseUrl}/api/admin/notifications/stats`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    assert.equal(teacherStatsRes.status, 403);

    const statsRes = await fetch(`${baseUrl}/api/admin/notifications/stats`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(statsRes.status, 200);
    const statsJson = (await statsRes.json()) as { stats: { failed: number } };
    assert.ok(statsJson.stats.failed >= 1);

    const failedRes = await fetch(`${baseUrl}/api/admin/notifications/failed`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(failedRes.status, 200);
    const failedJson = (await failedRes.json()) as { notifications: { id: number }[] };
    assert.ok(failedJson.notifications.length >= 1);
    const firstFailedId = failedJson.notifications[0].id;

    const detailRes = await fetch(`${baseUrl}/api/admin/notifications/${firstFailedId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(detailRes.status, 200);

    const retryApiRes = await fetch(`${baseUrl}/api/admin/notifications/retry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ notificationId: firstFailedId }),
    });
    assert.equal(retryApiRes.status, 200);
    const retryJson = (await retryApiRes.json()) as { requeuedCount: number };
    assert.equal(retryJson.requeuedCount, 1);
  });

  it('4. supports local mock mode without pretending real Meta delivery', async () => {
    clearConfig();
    env.whatsapp.mockMode = true;

    const res = await fetch(`${baseUrl}/api/teacher/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({
        lectureId,
        sessionDate: '2026-12-22',
        records: students.map((s, idx) => ({ studentId: s.id, status: idx === 0 ? 'present' : 'absent' })),
      }),
    });
    assert.equal(res.status, 201);

    const batch = await processNotificationBatch(10);
    assert.ok(batch.sent >= 1);

    const db = getDb();
    const mockRow = await db.get<{ is_mock: number; provider_message_id: string; error_message: string }>(
      "SELECT is_mock, provider_message_id, error_message FROM whatsapp_notifications WHERE provider_message_id LIKE 'mock-wamid-%' LIMIT 1"
    );
    assert.equal(mockRow?.is_mock, 1);
    assert.ok(mockRow?.error_message.includes('MOCK MODE'));
  });
});
