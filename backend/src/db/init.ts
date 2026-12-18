import dotenv from 'dotenv';
import { getDb, initializeSchema, resolveDbPath } from './database';
import { seedDatabase } from './seed';

dotenv.config();

function main(): void {
  const dbPath = resolveDbPath();
  const db = getDb();
  initializeSchema(db);
  if (process.argv.includes('--seed')) {
    seedDatabase(db);
    console.log(`Database initialized and seeded at ${dbPath}`);
  } else {
    console.log(`Database schema initialized at ${dbPath}`);
  }
  db.close();
}

main();
