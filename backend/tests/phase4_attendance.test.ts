import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key-for-phase4-suite';
process.env.BCRYPT_SALT_ROUNDS = '4';

import { getDb, initializeSchema, setDbInstance } from '../src/db/database';
import { seedDatabase } from '../src/db/seed';
import { createApp } from '../src/app';

describe('Phase 4: Advanced Attendance Management', () => {
  let tmpDir: string;
  let dbPath: string;
  let server: Server;
  let baseUrl: string;
  let adminToken: string;
  let teacherToken: string;
  let parentToken: string;
  let sessionId: number;
  let absentStudentId: number;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartattend-p4-'));
    dbPath = path.join(tmpDir, 'test.db');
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

    const login = async (email: string, password: string) => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      return data.token as string;
    };

    adminToken = await login('admin@smartattend.edu', 'Admin@123');
    teacherToken = await login('anita.desai@smartattend.edu', 'Teacher@123');
    parentToken = await login('parent.verma@smartattend.edu', 'Parent@123');

    // Submit 2 more sessions across different months to test percentages, defaulters, and monthly/daily reports
    const schedRes = await fetch(`${baseUrl}/api/teacher/schedule`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    const sched = await schedRes.json();
    const lec = sched.schedule[0];

    const stuRes = await fetch(`${baseUrl}/api/teacher/classes/${lec.classId}/students`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    const students = (await stuRes.json()).students as { id: number; rollNumber: string }[];
    // Student 0: present; Student 1 & 2: absent
    absentStudentId = students[1].id;

    const submit = async (date: string) => {
      const r = await fetch(`${baseUrl}/api/teacher/attendance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
        body: JSON.stringify({
          lectureId: lec.lectureId,
          sessionDate: date,
          records: students.map((s, idx) => ({
            studentId: s.id,
            status: idx === 0 ? 'present' : 'absent',
          })),
        }),
      });
      return r.json();
    };

    const s1 = await submit('2026-11-15');
    sessionId = s1.session.id;
    await submit('2026-12-10');
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setDbInstance(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function api(route: string, token: string, options: RequestInit = {}) {
    const res = await fetch(`${baseUrl}${route}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
      },
    });
    const text = await res.text();
    let body: any = text;
    try {
      body = JSON.parse(text);
    } catch {
      // CSV or plain text
    }
    return { status: res.status, headers: res.headers, body };
  }

  it('1 & 2. calculates student attendance percentages, color tiers, and daily/monthly reports', async () => {
    const pctRes = await api(`/api/attendance/students/${absentStudentId}/percentage`, teacherToken);
    assert.equal(pctRes.status, 200);
    assert.ok(pctRes.body.overall.totalLectures >= 3);
    assert.equal(pctRes.body.overall.attendancePercentage, 0);
    assert.equal(pctRes.body.overall.color, 'red');

    const dailyRes = await api('/api/attendance/reports?period=daily&startDate=2026-11-01&endDate=2026-12-31', teacherToken);
    assert.equal(dailyRes.status, 200);
    assert.ok(dailyRes.body.byPeriod.length >= 2);
    assert.ok(dailyRes.body.byClass.length >= 1);
    assert.ok(dailyRes.body.bySubject.length >= 1);
    assert.ok(dailyRes.body.byStudent.length >= 2);

    const monthlyRes = await api('/api/attendance/reports?period=monthly', adminToken);
    assert.equal(monthlyRes.status, 200);
    assert.ok(monthlyRes.body.byPeriod.some((p: { period: string }) => p.period === '2026-11'));
  });

  it('3. identifies low attendance defaulters below configurable threshold', async () => {
    const defRes = await api('/api/attendance/defaulters', teacherToken);
    assert.equal(defRes.status, 200);
    assert.equal(defRes.body.threshold, 75);
    assert.ok(defRes.body.defaulters.some((d: { studentId: number }) => d.studentId === absentStudentId));

    // Admin updates threshold to 80%
    const setRes = await api('/api/attendance/settings', adminToken, {
      method: 'PUT',
      body: JSON.stringify({ greenMin: 80, orangeMin: 65 }),
    });
    assert.equal(setRes.status, 200);
    assert.equal(setRes.body.thresholds.greenMin, 80);
  });

  it('4, 5, 6, 7. handles correction requests, blocks unauthorized approval, approves atomically, and logs audit', async () => {
    // Teacher creates correction request
    const createRes = await api('/api/attendance/corrections', teacherToken, {
      method: 'POST',
      body: JSON.stringify({
        sessionId,
        studentId: absentStudentId,
        requestedStatus: 'present',
        reason: 'Student was present in lab viva',
      }),
    });
    assert.equal(createRes.status, 201);
    const correctionId = createRes.body.correctionRequest.id;

    // Duplicate pending correction request is blocked
    const dupRes = await api('/api/attendance/corrections', teacherToken, {
      method: 'POST',
      body: JSON.stringify({
        sessionId,
        studentId: absentStudentId,
        requestedStatus: 'present',
        reason: 'Duplicate try',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Teacher cannot approve correction request (403)
    const unauthApprove = await api(`/api/attendance/corrections/${correctionId}/approve`, teacherToken, {
      method: 'PATCH',
      body: JSON.stringify({ reviewNote: 'Self-approve attempt' }),
    });
    assert.equal(unauthApprove.status, 403);

    // Admin approves correction request
    const approveRes = await api(`/api/attendance/corrections/${correctionId}/approve`, adminToken, {
      method: 'PATCH',
      body: JSON.stringify({ reviewNote: 'Verified with lab register' }),
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.correction.status, 'approved');
    assert.equal(approveRes.body.correction.newStatus, 'present');

    // Audit log recorded & immutable (no PUT/DELETE routes)
    const auditRes = await api(`/api/attendance/audit-logs?sessionId=${sessionId}`, adminToken);
    assert.equal(auditRes.status, 200);
    assert.equal(auditRes.body.logs.length, 1);
    assert.equal(auditRes.body.logs[0].previousStatus, 'absent');
    assert.equal(auditRes.body.logs[0].newStatus, 'present');
    assert.equal(auditRes.body.logs[0].action, 'correction_approved');

    const editAuditAttempt = await api(`/api/attendance/audit-logs`, adminToken, { method: 'DELETE' });
    assert.equal(editAuditAttempt.status, 404);
  });

  it('8 & 9. exports CSV reports and enforces role-based access', async () => {
    const csvRes = await api('/api/attendance/export?type=low_attendance', adminToken);
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get('content-type')?.includes('text/csv'));
    assert.ok(String(csvRes.body).includes('Roll Number,Student Name,Class'));

    const monthlyCsv = await api('/api/attendance/export?type=monthly', teacherToken);
    assert.equal(monthlyCsv.status, 200);
    assert.ok(String(monthlyCsv.body).includes('Month,Total Lectures,Present,Absent'));

    // Parent blocked from reports, defaulters, corrections, and CSV export
    assert.equal((await api('/api/attendance/reports', parentToken)).status, 403);
    assert.equal((await api('/api/attendance/defaulters', parentToken)).status, 403);
    assert.equal((await api('/api/attendance/export?type=student', parentToken)).status, 403);
  });

  it('10. persists updated thresholds, approved corrections, and audit logs across DB restart', async () => {
    setDbInstance(null);
    const reopened = getDb(dbPath);
    setDbInstance(reopened);

    const auditCount = await reopened.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM attendance_audit_logs WHERE session_id = ?',
      sessionId
    );
    assert.equal(auditCount?.count, 1);

    const threshold = await reopened.get<{ value: string }>(
      "SELECT value FROM system_settings WHERE key = 'attendance_threshold_percent'"
    );
    assert.equal(threshold?.value, '80');
  });
});
