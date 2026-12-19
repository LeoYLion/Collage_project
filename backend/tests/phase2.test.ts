import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key-for-phase2-suite';
process.env.BCRYPT_SALT_ROUNDS = '4';

import { getDb, initializeSchema, setDbInstance } from '../src/db/database';
import { seedDatabase } from '../src/db/seed';
import { createDatabaseBackup } from '../src/db/backup';
import { createApp } from '../src/app';

describe('Phase 2: Database & Authentication', () => {
  let tmpDir: string;
  let dbPath: string;
  let server: Server;
  let baseUrl: string;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartattend-test-'));
    dbPath = path.join(tmpDir, 'test.db');
    process.env.SQLITE_DB_PATH = dbPath;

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
    const body = await res.json();
    return { status: res.status, body };
  }

  it('initializes all required SQLite tables with WAL mode and foreign keys', async () => {
    const db = getDb();
    const tables = (
      await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    ).map((r) => r.name);

    const required = [
      'users',
      'teachers',
      'parents',
      'students',
      'classes',
      'subjects',
      'lectures',
      'teacher_assignments',
      'attendance_sessions',
      'attendance_records',
      'attendance_audit_logs',
      'whatsapp_notifications',
    ];
    for (const table of required) {
      assert.ok(tables.includes(table), `Expected table ${table} to exist`);
    }

    const fk = await db.get<{ foreign_keys: number }>('PRAGMA foreign_keys');
    assert.equal(fk?.foreign_keys, 1);

    const wal = await db.get<{ journal_mode: string }>('PRAGMA journal_mode');
    assert.equal(wal?.journal_mode, 'wal');
  });

  it('hashes passwords and rejects invalid login credentials', async () => {
    const db = getDb();
    const adminRow = await db.get<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE email = ?',
      'admin@smartattend.edu'
    );
    assert.ok(adminRow);
    assert.notEqual(adminRow.password_hash, 'Admin@123');
    assert.ok(adminRow.password_hash.startsWith('$2'));

    const wrongPass = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@smartattend.edu', password: 'WrongPassword' }),
    });
    assert.equal(wrongPass.status, 401);

    const invalidInput = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'not-an-email', password: '123' }),
    });
    assert.equal(invalidInput.status, 400);
  });

  it('authenticates admin, teacher, and parent and enforces /api/auth/me + logout', async () => {
    const login = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'anita.desai@smartattend.edu', password: 'Teacher@123' }),
    });
    assert.equal(login.status, 200);
    assert.ok(login.body.token);
    assert.equal(login.body.user.role, 'teacher');
    assert.equal(login.body.user.password_hash, undefined);

    const me = await api('/api/auth/me', {
      headers: { Authorization: `Bearer ${login.body.token}` },
    });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.profile.employeeCode, 'TCH-101');

    const badToken = await api('/api/auth/me', {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    assert.equal(badToken.status, 401);

    const logout = await api('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${login.body.token}` },
    });
    assert.equal(logout.status, 200);

    const afterLogout = await api('/api/auth/me', {
      headers: { Authorization: `Bearer ${login.body.token}` },
    });
    assert.equal(afterLogout.status, 401);
  });

  it('enforces role-based access control across admin, teacher, and parent routes', async () => {
    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@smartattend.edu', password: 'Admin@123' }),
    });
    const teacherLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'anita.desai@smartattend.edu', password: 'Teacher@123' }),
    });
    const parentLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'parent.verma@smartattend.edu', password: 'Parent@123' }),
    });

    const adminToken = adminLogin.body.token;
    const teacherToken = teacherLogin.body.token;
    const parentToken = parentLogin.body.token;

    // Teacher & Parent blocked from Admin
    assert.equal((await api('/api/admin/dashboard', { headers: { Authorization: `Bearer ${teacherToken}` } })).status, 403);
    assert.equal((await api('/api/admin/dashboard', { headers: { Authorization: `Bearer ${parentToken}` } })).status, 403);
    assert.equal((await api('/api/admin/dashboard', { headers: { Authorization: `Bearer ${adminToken}` } })).status, 200);

    // Admin & Parent blocked from Teacher
    assert.equal((await api('/api/teacher/dashboard', { headers: { Authorization: `Bearer ${adminToken}` } })).status, 403);
    assert.equal((await api('/api/teacher/dashboard', { headers: { Authorization: `Bearer ${parentToken}` } })).status, 403);
    const teacherDash = await api('/api/teacher/dashboard', { headers: { Authorization: `Bearer ${teacherToken}` } });
    assert.equal(teacherDash.status, 200);
    assert.ok(teacherDash.body.greeting);

    const teacherClasses = await api('/api/teacher/classes', { headers: { Authorization: `Bearer ${teacherToken}` } });
    assert.equal(teacherClasses.status, 200);
    assert.ok(teacherClasses.body.classes.length >= 1);

    const teacherSchedule = await api('/api/teacher/schedule', { headers: { Authorization: `Bearer ${teacherToken}` } });
    assert.equal(teacherSchedule.status, 200);
    assert.ok(teacherSchedule.body.schedule.length >= 1);
  });

  it('restricts parents to only their linked children', async () => {
    const parent1Login = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'parent.verma@smartattend.edu', password: 'Parent@123' }),
    });
    const parent2Login = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'parent.iyer@smartattend.edu', password: 'Parent@123' }),
    });

    const p1Dash = await api('/api/parent/dashboard', {
      headers: { Authorization: `Bearer ${parent1Login.body.token}` },
    });
    assert.equal(p1Dash.status, 200);

    const p1Children = await api('/api/parent/children', {
      headers: { Authorization: `Bearer ${parent1Login.body.token}` },
    });
    assert.equal(p1Children.status, 200);
    const p1ChildIds = p1Children.body.children.map((c: { studentId: number }) => c.studentId);

    const p2Children = await api('/api/parent/children', {
      headers: { Authorization: `Bearer ${parent2Login.body.token}` },
    });
    const p2ChildId = p2Children.body.children[0].studentId;
    assert.ok(!p1ChildIds.includes(p2ChildId));

    // Parent 1 can view their own child's attendance
    const ownAttendance = await api(`/api/parent/attendance?studentId=${p1ChildIds[0]}`, {
      headers: { Authorization: `Bearer ${parent1Login.body.token}` },
    });
    assert.equal(ownAttendance.status, 200);

    // Parent 1 is forbidden from viewing Parent 2's child's attendance
    const otherAttendance = await api(`/api/parent/attendance?studentId=${p2ChildId}`, {
      headers: { Authorization: `Bearer ${parent1Login.body.token}` },
    });
    assert.equal(otherAttendance.status, 403);
  });

  it('creates records via admin endpoints, persists across DB restart, and creates backup', async () => {
    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@smartattend.edu', password: 'Admin@123' }),
    });
    const adminToken = adminLogin.body.token;

    const newClass = await api('/api/admin/classes', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'B.Sc IT Year 3', section: 'A', academicYear: '2026-2027' }),
    });
    assert.equal(newClass.status, 201);

    const newSubject = await api('/api/admin/subjects', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ code: 'IT301', name: 'Cloud Computing' }),
    });
    assert.equal(newSubject.status, 201);

    const newTeacher = await api('/api/admin/teachers', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        email: 'neha.rao@smartattend.edu',
        password: 'Password@123',
        fullName: 'Prof. Neha Rao',
        employeeCode: 'TCH-205',
        department: 'Information Technology',
      }),
    });
    assert.equal(newTeacher.status, 201);

    const newStudent = await api('/api/admin/students', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        rollNumber: 'IT301',
        fullName: 'Kabir Mehta',
        classId: newClass.body.class.id,
      }),
    });
    assert.equal(newStudent.status, 201);

    // Backup test
    const backupFile = await createDatabaseBackup(path.join(tmpDir, 'backups'));
    assert.ok(fs.existsSync(backupFile));

    // Simulate restart: close and reopen DB
    setDbInstance(null);
    const reopenedDb = getDb(dbPath);
    setDbInstance(reopenedDb);

    const persistedStudent = await reopenedDb.get<{ full_name: string }>(
      'SELECT full_name FROM students WHERE roll_number = ?',
      'IT301'
    );
    assert.equal(persistedStudent?.full_name, 'Kabir Mehta');
  });
});
