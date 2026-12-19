import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export interface DbClient {
  exec(sql: string): void;
  get<T = Record<string, unknown>>(sql: string, ...params: SQLInputValue[]): T | undefined;
  all<T = Record<string, unknown>>(sql: string, ...params: SQLInputValue[]): T[];
  run(sql: string, ...params: SQLInputValue[]): { lastInsertRowid: number | bigint; changes: number | bigint };
  transaction<T>(fn: () => T): T;
  close(): void;
  getRaw(): DatabaseSync;
}

class SqliteDbClient implements DbClient {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec('PRAGMA synchronous = NORMAL;');
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  get<T = Record<string, unknown>>(sql: string, ...params: SQLInputValue[]): T | undefined {
    const stmt = this.db.prepare(sql);
    return stmt.get(...params) as T | undefined;
  }

  all<T = Record<string, unknown>>(sql: string, ...params: SQLInputValue[]): T[] {
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as T[];
  }

  run(sql: string, ...params: SQLInputValue[]): { lastInsertRowid: number | bigint; changes: number | bigint } {
    const stmt = this.db.prepare(sql);
    return stmt.run(...params);
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  close(): void {
    this.db.close();
  }

  getRaw(): DatabaseSync {
    return this.db;
  }
}

let singletonDb: DbClient | null = null;

export function resolveDbPath(): string {
  const configured = process.env.SQLITE_DB_PATH || '../database/smartattend.db';
  if (configured === ':memory:') return ':memory:';
  return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
}

export function getDb(customPath?: string): DbClient {
  if (customPath) {
    return new SqliteDbClient(customPath);
  }
  if (!singletonDb) {
    singletonDb = new SqliteDbClient(resolveDbPath());
  }
  return singletonDb;
}

export function setDbInstance(client: DbClient | null): void {
  if (singletonDb && singletonDb !== client) {
    try {
      singletonDb.close();
    } catch {
      // ignore if already closed
    }
  }
  singletonDb = client;
}

export function initializeSchema(db: DbClient): void {
  const schemaPath = path.resolve(__dirname, '../../../database/schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSql);

  // Idempotent Phase 4 migrations for existing SQLite databases
  const auditCols = db.all<{ name: string }>('PRAGMA table_info(attendance_audit_logs)');
  const colNames = new Set(auditCols.map((c) => c.name));
  if (!colNames.has('teacher_id')) {
    db.exec('ALTER TABLE attendance_audit_logs ADD COLUMN teacher_id INTEGER REFERENCES teachers(id)');
  }
  if (!colNames.has('action')) {
    db.exec("ALTER TABLE attendance_audit_logs ADD COLUMN action TEXT NOT NULL DEFAULT 'correction_approved'");
  }

  // Idempotent Phase 5 migrations for whatsapp_notifications
  const waCols = db.all<{ name: string }>('PRAGMA table_info(whatsapp_notifications)');
  const waColNames = new Set(waCols.map((c) => c.name));
  if (!waColNames.has('next_retry_at')) {
    db.exec('ALTER TABLE whatsapp_notifications ADD COLUMN next_retry_at TEXT');
  }
  if (!waColNames.has('message_text')) {
    db.exec('ALTER TABLE whatsapp_notifications ADD COLUMN message_text TEXT');
  }
  if (!waColNames.has('is_mock')) {
    db.exec('ALTER TABLE whatsapp_notifications ADD COLUMN is_mock INTEGER NOT NULL DEFAULT 0');
  }
  if (!waColNames.has('delivered_at')) {
    db.exec('ALTER TABLE whatsapp_notifications ADD COLUMN delivered_at TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_whatsapp_retry ON whatsapp_notifications(status, next_retry_at)');

  // Default configurable attendance thresholds
  db.run("INSERT OR IGNORE INTO system_settings (key, value) VALUES ('attendance_threshold_percent', '75')");
  db.run("INSERT OR IGNORE INTO system_settings (key, value) VALUES ('orange_threshold_percent', '65')");
}
