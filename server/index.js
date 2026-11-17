import { createApp } from './app.js';
import { migrate } from './migrate.js';
import { pool } from './db.js';

try {
  await migrate();
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  const server = createApp().listen(port, host, () => console.log(`WMTB ready at http://${host}:${port}`));
  const shutdown = () => server.close(async () => { await pool.end(); process.exit(0); });
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} catch (error) {
  console.error('Could not start WMTB:', error.message);
  console.error('Start PostgreSQL with npm run db:local or docker compose up -d db, then check DATABASE_URL.');
  await pool.end(); process.exitCode = 1;
}
