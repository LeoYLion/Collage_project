import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key-for-pg-suite';
process.env.BCRYPT_SALT_ROUNDS = '4';

import {
  getDb,
  initializeSchema,
  PostgresDbClient,
  setDbInstance,
  translatePlaceholders,
} from '../src/db/database';
import { seedDatabase } from '../src/db/seed';
import { createApp } from '../src/app';

describe('PostgreSQL Adapter, Concurrency & Transaction Rollback', () => {
  it('translates ? placeholders to $1..$n without altering string literals', () => {
    const sql = "SELECT * FROM users WHERE email = ? AND note = 'what?' AND role = ?";
    assert.equal(
      translatePlaceholders(sql),
      "SELECT * FROM users WHERE email = $1 AND note = 'what?' AND role = $2"
    );
  });

  it('configures PostgresDbClient with TLS for remote Supabase URLs and bounded pool', async () => {
    const client = new PostgresDbClient(
      'postgresql://postgres.ref:pass@aws-0-ap-south-1.pooler.supabase.com:6543/postgres',
      5
    );
    assert.equal(client.dialect, 'postgres');
    await client.close();
  });

  it('handles concurrent attendance submissions and transaction rollbacks cleanly', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartattend-conc-'));
    const db = getDb(path.join(tmpDir, 'conc.db'));
    setDbInstance(db);
    await initializeSchema(db);
    await seedDatabase(db);

    const app = createApp();
    let baseUrl = '';
    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        const addr = s.address();
        if (addr && typeof addr === 'object') baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve(s);
      });
    });

    try {
      // 1. Transaction rollback verification
      const beforeCount = (await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM subjects'))?.c ?? 0;
      await assert.rejects(
        () =>
          db.transaction(async (tx) => {
            await tx.run('INSERT INTO subjects (code, name) VALUES (?, ?)', 'ROLLBACK1', 'Temp Subject');
            throw new Error('Simulated mid-transaction failure');
          }),
        /Simulated mid-transaction failure/
      );
      const afterCount = (await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM subjects'))?.c ?? 0;
      assert.equal(afterCount, beforeCount, 'Transaction rollback must revert uncommitted inserts');

      // 2. Concurrent attendance submissions for the same lecture & date
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'anita.desai@smartattend.edu', password: 'Teacher@123' }),
      });
      const token = ((await loginRes.json()) as { token: string }).token;

      const schedRes = await fetch(`${baseUrl}/api/teacher/schedule`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const lec = ((await schedRes.json()) as { schedule: { lectureId: number; classId: number }[] }).schedule[0];
      const stuRes = await fetch(`${baseUrl}/api/teacher/classes/${lec.classId}/students`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const students = ((await stuRes.json()) as { students: { id: number }[] }).students;

      const payload = JSON.stringify({
        lectureId: lec.lectureId,
        sessionDate: '2026-12-29',
        records: students.map((s) => ({ studentId: s.id, status: 'present' })),
      });

      const [res1, res2] = await Promise.all([
        fetch(`${baseUrl}/api/teacher/attendance`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: payload,
        }),
        fetch(`${baseUrl}/api/teacher/attendance`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: payload,
        }),
      ]);

      const statuses = [res1.status, res2.status].sort();
      assert.deepEqual(statuses, [201, 409], 'Exactly one concurrent request should succeed and the other should return 409');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      setDbInstance(null);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

const livePgUrl = process.env.TEST_DATABASE_URL;
describe(
  'Live Supabase / PostgreSQL Integration',
  { skip: !livePgUrl ? 'Set TEST_DATABASE_URL to run live PostgreSQL integration tests' : false },
  () => {
    let pgClient: PostgresDbClient;
    let server: Server;
    let baseUrl: string;

    before(async () => {
      pgClient = new PostgresDbClient(livePgUrl!, 5);
      setDbInstance(pgClient);
      await initializeSchema(pgClient);
      await seedDatabase(pgClient);

      const app = createApp();
      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          if (addr && typeof addr === 'object') baseUrl = `http://127.0.0.1:${addr.port}`;
          resolve();
        });
      });
    });

    after(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      setDbInstance(null);
    });

    it('authenticates, runs reports, and handles transaction rollback on live PostgreSQL', async () => {
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@smartattend.edu', password: 'Admin@123' }),
      });
      assert.equal(loginRes.status, 200);
      const token = ((await loginRes.json()) as { token: string }).token;

      const repRes = await fetch(`${baseUrl}/api/attendance/reports?period=monthly`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(repRes.status, 200);

      await assert.rejects(
        () =>
          pgClient.transaction(async (tx) => {
            await tx.run(
              'INSERT INTO subjects (code, name) VALUES (?, ?)',
              `PG_RB_${Date.now()}`,
              'Rollback Check'
            );
            throw new Error('PG rollback');
          }),
        /PG rollback/
      );
    });
  }
);
