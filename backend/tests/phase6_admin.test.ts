import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key-for-phase6-suite';
process.env.BCRYPT_SALT_ROUNDS = '4';

import { getDb, initializeSchema, setDbInstance } from '../src/db/database';
import { seedDatabase } from '../src/db/seed';
import { createApp } from '../src/app';

describe('Phase 6: Admin Dashboard Endpoints', () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;
  let adminToken: string;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartattend-p6-'));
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

    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@smartattend.edu', password: 'Admin@123' }),
    });
    adminToken = ((await res.json()) as { token: string }).token;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setDbInstance(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns enriched dashboard, students, teachers, classes, subjects, assignments, and college settings', async () => {
    const auth = { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' };

    const dash = await (await fetch(`${baseUrl}/api/admin/dashboard`, { headers: auth })).json();
    assert.ok(typeof dash.summary.todayAttendancePercentage === 'number');
    assert.ok(Array.isArray(dash.recentActivity));

    const stu = await (await fetch(`${baseUrl}/api/admin/students?search=Aarav`, { headers: auth })).json();
    assert.equal(stu.students.length, 1);
    assert.ok(typeof stu.students[0].attendancePercentage === 'number');

    const tch = await (await fetch(`${baseUrl}/api/admin/teachers`, { headers: auth })).json();
    assert.ok(tch.teachers.length >= 2);

    const cls = await (await fetch(`${baseUrl}/api/admin/classes`, { headers: auth })).json();
    assert.ok(cls.classes.length >= 2);

    const editCls = await fetch(`${baseUrl}/api/admin/classes/${cls.classes[0].id}`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ name: cls.classes[0].name, section: 'C', academicYear: '2026-2027' }),
    });
    assert.equal(editCls.status, 200);

    const sub = await (await fetch(`${baseUrl}/api/admin/subjects`, { headers: auth })).json();
    assert.ok(sub.subjects.length >= 2);

    const assign = await fetch(`${baseUrl}/api/admin/assignments`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        teacherId: tch.teachers[0].id,
        classId: cls.classes[1].id,
        subjectId: sub.subjects[1].id,
      }),
    });
    assert.equal(assign.status, 201);

    const saveCollege = await fetch(`${baseUrl}/api/admin/college-settings`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({
        collegeName: 'VPKBIET Baramati',
        departmentName: 'Computer Science',
        academicYear: '2026-2027',
      }),
    });
    assert.equal(saveCollege.status, 200);

    const getCollege = await (await fetch(`${baseUrl}/api/admin/college-settings`, { headers: auth })).json();
    assert.equal(getCollege.settings.collegeName, 'VPKBIET Baramati');
  });
});
