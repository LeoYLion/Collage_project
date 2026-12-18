import { env } from './config/env';
import { getDb, initializeSchema } from './db/database';
import { createApp } from './app';

const db = getDb();
initializeSchema(db);

const app = createApp();

if (require.main === module) {
  app.listen(env.port, '0.0.0.0', () => {
    console.log(`SmartAttend backend listening on http://0.0.0.0:${env.port}`);
  });
}

export default app;
