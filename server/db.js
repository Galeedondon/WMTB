import pg from 'pg';
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://wmtb:wmtb_local@127.0.0.1:55439/wmtb',
  max: 10,
  connectionTimeoutMillis: 5000
});
pool.on('error', (error) => console.error('PostgreSQL pool error:', error.message));
