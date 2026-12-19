import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key-for-phase3-suite';
process.env.BCRYPT_SALT_ROUNDS = '4';

import { getDb, initializeSchema, setDbInstance } from '../src/db/database';
import { seedDatabase } from '../src/db/seed';
import { createApp } from '../src/app';

describe('Phase 3: Teacher Attendance Endpoints', () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartattend-p3-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const db = getDb(dbPath);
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
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setDbInstance(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function api(route: string, options: RequestInit = {}) {
    const res = await fetch(`${baseUrl}${route}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    return { status: res.status, body: await res.json() };
  }

  it('fetches class students, submits attendance with WhatsApp queue, prevents duplicates, and returns history', async () => {
    const login = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'anita.desai@smartattend.edu', password: 'Teacher@123' }),
    });
    assert.equal(login.status, 200);
    const token = login.body.token;

    const scheduleRes = await api('/api/teacher/schedule', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(scheduleRes.status, 200);
    const lecture = scheduleRes.body.schedule[0];
    assert.ok(lecture);

    const studentsRes = await api(`/api/teacher/classes/${lecture.classId}/students`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(studentsRes.status, 200);
    assert.ok(studentsRes.body.students.length >= 2);

    const records = studentsRes.body.students.map((s: { id: number }, idx: number) => ({
      studentId: s.id,
      status: idx === 0 ? 'present' : 'absent',
    }));

    // Use a future date to avoid colliding with seeded today's session
    const futureDate = '2026-12-25';
    const syncId = 'sync-test-uuid-001';

    const submitRes = await api('/api/teacher/attendance', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        lectureId: lecture.lectureId,
        sessionDate: futureDate,
        clientSyncId: syncId,
        records,
      }),
    });
    assert.equal(submitRes.status, 201);
    assert.equal(submitRes.body.session.presentCount, 1);
    assert.equal(submitRes.body.session.absentCount, records.length - 1);
    assert.ok(submitRes.body.whatsappStatus.queuedCount >= 1);

    // Offline retry with same clientSyncId is idempotent (200 duplicateSync: true)
    const retryRes = await api('/api/teacher/attendance', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        lectureId: lecture.lectureId,
        sessionDate: futureDate,
        clientSyncId: syncId,
        records,
      }),
    });
    assert.equal(retryRes.status, 200);
    assert.equal(retryRes.body.duplicateSync, true);

    // Different clientSyncId on same lecture+date is rejected with 409
    const dupRes = await api('/api/teacher/attendance', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        lectureId: lecture.lectureId,
        sessionDate: futureDate,
        clientSyncId: 'sync-test-uuid-002',
        records,
      }),
    });
    assert.equal(dupRes.status, 409);

    const historyRes = await api('/api/teacher/attendance/history', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(historyRes.status, 200);
    assert.ok(historyRes.body.history.length >= 1);
  });
});
