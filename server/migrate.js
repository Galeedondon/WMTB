import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';

export async function migrate() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(921774)');
    await client.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
    const products = [
      ['NU1718-2FH', 'Midnight Check', 'woven'],
      ['NU1718-CI1', 'Classic Plaid', 'woven'],
      ['NU1718-FD8', 'Blue Windowpane', 'woven'],
      ['U1029-1KE', 'Everyday Stripe', 'woven'],
      ['U1029-6UR', 'Soft Cotton', 'knit'],
      ['U1029-GE6', 'Weekend Jersey', 'knit'],
      ['U1513-GP8', 'Essential Knit', 'knit'],
      ['NU1718-CI1-SET', 'Classic Comfort', 'knit']
    ];
    for (const [index, [sku, name, category]] of products.entries()) {
      const asset = sku.replace('-SET', '');
      await client.query(`INSERT INTO products(id, sku, name, category, price, image, back_image, description, featured)
        VALUES($1,$2,$3,$4,200,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
      [index + 1, sku, name, category, `/ck/${asset}-ITEM-1.jpg`, `/ck/${asset}-ITEM-2.jpg`,
        'A relaxed everyday boxer with a button fly and signature elastic waistband. 60% cotton, 40% polyester. Hand wash with similar colours.', index < 5]);
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { await migrate(); console.log('Database schema and original catalogue ready.'); }
  finally { await pool.end(); }
}
