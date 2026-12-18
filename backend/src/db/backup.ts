import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { getDb, resolveDbPath } from './database';

dotenv.config();

export function createDatabaseBackup(customBackupDir?: string): string {
  const dbPath = resolveDbPath();
  if (dbPath === ':memory:') {
    throw new Error('Cannot backup an in-memory database');
  }
  const backupDir = customBackupDir || path.resolve(path.dirname(dbPath), 'backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `smartattend-${timestamp}.db`);

  const db = getDb();
  // Ensure WAL changes are checkpointed and write a consistent snapshot using VACUUM INTO
  db.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
  return backupPath;
}

if (require.main === module) {
  const out = createDatabaseBackup();
  console.log(`Database backup created: ${out}`);
}
