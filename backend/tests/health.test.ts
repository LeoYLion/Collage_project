import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key-for-health-suite';

import { getDb, initializeSchema, setDbInstance } from '../src/db/database';
import { createApp } from '../src/app';

describe('Health Check Endpoint (/api/health)', () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartattend-health-'));
    const db = getDb(path.join(tmpDir, 'health.db'));
    setDbInstance(db);
    await initializeSchema(db);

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
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns 200 with server status, uptime, environment, and connected DB status without secrets', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, any>;

    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'smartattend-backend');
    assert.equal(typeof body.uptime, 'number');
    assert.ok(body.environment);
    assert.equal(body.database.status, 'connected');
    assert.equal(body.database.dialect, 'sqlite');

    const raw = JSON.stringify(body);
    assert.ok(!raw.includes('JWT_SECRET'));
    assert.ok(!raw.includes('DATABASE_URL'));
  });

  it('returns 503 and disconnected status when database connection is unavailable', async () => {
    const db = getDb();
    await db.close();

    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 503);
    const body = (await res.json()) as Record<string, any>;

    assert.equal(body.status, 'degraded');
    assert.equal(body.database.status, 'disconnected');
  });
});
