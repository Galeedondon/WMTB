import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { pool } from './db.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scrypt = promisify(scryptCallback);
const email = z.email().max(254).transform(v => v.toLowerCase());
const password = z.string().min(10, 'Password must contain at least 10 characters.').max(128);
const name = z.string().trim().min(1).max(80);
const cartInput = z.object({ productId: z.number().int().positive(), size: z.enum(['S','M','L','XL']), quantity: z.number().int().min(0).max(20) });
const hashToken = token => createHash('sha256').update(token).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });
const save = req => new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
const regenerate = req => new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
async function hashPassword(value) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await scrypt(value, salt, 64)).toString('hex')}`;
}
async function checkPassword(value, hash) {
  const [salt, key] = hash.split(':');
  const actual = await scrypt(value, salt, 64);
  return timingSafeEqual(actual, Buffer.from(key, 'hex'));
}
async function cart(cartId, client = pool) {
  const { rows } = await client.query(`SELECT p.*, c.size, c.quantity FROM cart_items c
    JOIN products p ON p.id=c.product_id WHERE c.cart_id=$1 ORDER BY p.id,c.size`, [cartId]);
  return { items: rows, count: rows.reduce((n, i) => n + i.quantity, 0), total: rows.reduce((n, i) => n + i.price * i.quantity, 0) };
}
async function cartTransaction(cartId, action) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [cartId]);
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
export function createApp() {
  const app = express();
  const production = process.env.NODE_ENV === 'production';
  if (production && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) throw new Error('Set SESSION_SECRET to at least 32 random characters.');
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.set('view engine', 'ejs');
  app.set('views', path.join(root, 'views'));
  app.use(helmet({ contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'", 'https://www.youtube.com'], styleSrc: ["'self'"],
    frameSrc: ["'self'", 'https://www.youtube-nocookie.com'],
    imgSrc: ["'self'", 'data:'], mediaSrc: ["'self'"], upgradeInsecureRequests: production ? [] : null
  } }, referrerPolicy: { policy: 'strict-origin-when-cross-origin' } }));
  app.get('/health', async (req, res) => {
    try { await pool.query('SELECT 1'); res.json({ status: 'ok', database: 'postgresql' }); }
    catch { res.status(503).json({ status: 'unavailable' }); }
  });
  app.use('/assets', express.static(path.join(root, 'public')));
  for (const folder of ['image', 'ck', 'video']) app.use(`/${folder}`, express.static(path.join(root, folder)));
  app.use(express.json({ limit: '24kb' }));
  app.use(session({
    store: new (connectPgSimple(session))({ pool, createTableIfMissing: false }),
    secret: process.env.SESSION_SECRET || 'local-only-wmtb-development-secret',
    resave: false, saveUninitialized: false,
    name: 'wmtb.sid',
    cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true' || production, maxAge: 7 * 86400000 }
  }));
  app.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    req.session.csrf ||= randomBytes(24).toString('hex');
    req.session.cartId ||= randomUUID();
    res.locals.csrf = req.session.csrf;
    res.locals.user = req.session.userId ? (await pool.query('SELECT id,name,email FROM users WHERE id=$1', [req.session.userId])).rows[0] : null;
    res.locals.cart = await cart(req.session.cartId);
    res.locals.money = value => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'TWD', maximumFractionDigits: 0 }).format(value);
    res.locals.path = req.path;
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.get('x-csrf-token') !== req.session.csrf) return next(fail(403, 'Your session changed. Refresh this page and try again.'));
    next();
  });
  const requireUser = (req, res, next) => res.locals.user ? next() : next(fail(401, 'Please sign in to continue.'));
  const authLimit = rateLimit({ windowMs: 15 * 60000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many attempts. Please try again later.' } });
  const formLimit = rateLimit({ windowMs: 15 * 60000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many requests. Please try again later.' } });
  app.get('/api/products', async (req, res) => res.json((await pool.query('SELECT * FROM products ORDER BY id')).rows));
  app.get('/api/cart', (req, res) => res.json(res.locals.cart));
  app.post('/api/cart', async (req, res) => {
    const input = cartInput.extend({ quantity: z.number().int().min(1).max(20) }).parse(req.body);
    const result = await cartTransaction(req.session.cartId, async client => {
      if (!(await client.query('SELECT id FROM products WHERE id=$1', [input.productId])).rowCount) throw fail(404, 'Product not found.');
      const old = (await client.query('SELECT quantity FROM cart_items WHERE cart_id=$1 AND product_id=$2 AND size=$3', [req.session.cartId, input.productId, input.size])).rows[0]?.quantity || 0;
      if (old + input.quantity > 20) throw fail(400, 'Maximum 20 items per size.');
      await client.query(`INSERT INTO cart_items(cart_id,product_id,size,quantity) VALUES($1,$2,$3,$4)
        ON CONFLICT(cart_id,product_id,size) DO UPDATE SET quantity=EXCLUDED.quantity`, [req.session.cartId, input.productId, input.size, old + input.quantity]);
      return cart(req.session.cartId, client);
    });
    res.json(result);
  });
  app.patch('/api/cart', async (req, res) => {
    const input = cartInput.parse(req.body);
    const result = await cartTransaction(req.session.cartId, async client => {
      if (input.quantity === 0) await client.query('DELETE FROM cart_items WHERE cart_id=$1 AND product_id=$2 AND size=$3', [req.session.cartId, input.productId, input.size]);
      else await client.query('UPDATE cart_items SET quantity=$4 WHERE cart_id=$1 AND product_id=$2 AND size=$3', [req.session.cartId, input.productId, input.size, input.quantity]);
      return cart(req.session.cartId, client);
    });
    res.json(result);
  });
  app.post('/api/auth/register', authLimit, async (req, res) => {
    const data = z.object({ name, email, password }).parse(req.body);
    const id = randomUUID();
    const hash = await hashPassword(data.password);
    await pool.query('INSERT INTO users(id,name,email,password_hash) VALUES($1,$2,$3,$4)', [id, data.name, data.email, hash]);
    const cartId = req.session.cartId;
    await regenerate(req); req.session.userId = id; req.session.cartId = cartId;
    await save(req); res.status(201).json({ redirect: '/account' });
  });
  app.post('/api/auth/login', authLimit, async (req, res) => {
    const data = z.object({ email, password: z.string().min(1).max(128) }).parse(req.body);
    const user = (await pool.query('SELECT * FROM users WHERE email=$1', [data.email])).rows[0];
    // Run scrypt for unknown accounts too, so response timing does not reveal membership.
    const valid = await checkPassword(data.password, user?.password_hash || `${'0'.repeat(32)}:${'0'.repeat(128)}`);
    if (!user || !valid) throw fail(401, 'Email or password is incorrect.');
    const cartId = req.session.cartId;
    await regenerate(req); req.session.userId = user.id; req.session.cartId = cartId;
    await save(req); res.json({ redirect: '/account' });
  });
  app.post('/api/auth/logout', async (req, res) => {
    await regenerate(req); await save(req); res.json({ redirect: '/' });
  });
  app.patch('/api/account', requireUser, async (req, res) => {
    const data = z.object({ name, email }).parse(req.body);
    await pool.query('UPDATE users SET name=$2,email=$3 WHERE id=$1', [req.session.userId, data.name, data.email]);
    res.json({ message: 'Your account has been updated.' });
  });
  app.post('/api/auth/forgot', authLimit, async (req, res) => {
    const data = z.object({ email }).parse(req.body);
    if (production && !process.env.SMTP_URL) throw fail(503, 'Password recovery is not configured. Please contact customer service.');
    const user = (await pool.query('SELECT id FROM users WHERE email=$1', [data.email])).rows[0];
    let resetUrl;
    if (user) {
      const token = randomBytes(32).toString('hex');
      await pool.query('INSERT INTO reset_tokens(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'30 minutes\')', [hashToken(token), user.id]);
      const resetPath = `/reset?token=${token}`;
      if (production || process.env.SMTP_URL) {
        if (!process.env.APP_URL || !process.env.MAIL_FROM) throw fail(503, 'Password recovery is not configured.');
        const { default: nodemailer } = await import('nodemailer');
        await nodemailer.createTransport(process.env.SMTP_URL).sendMail({ from: process.env.MAIL_FROM, to: data.email, subject: 'Reset your WMTB password', text: `Reset your password within 30 minutes: ${new URL(resetPath, process.env.APP_URL)}` });
      } else resetUrl = resetPath;
    }
    res.json({ message: 'If an account exists, a reset link has been prepared. The link expires in 30 minutes.', ...(!production && resetUrl ? { resetUrl } : {}) });
  });
  app.post('/api/auth/reset', authLimit, async (req, res) => {
    const data = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/), password }).parse(req.body);
    const hash = await hashPassword(data.password);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const token = (await client.query('DELETE FROM reset_tokens WHERE token_hash=$1 AND expires_at>now() RETURNING user_id', [hashToken(data.token)])).rows[0];
      if (!token) throw fail(400, 'This reset link has expired or has already been used.');
      await client.query('UPDATE users SET password_hash=$2 WHERE id=$1', [token.user_id, hash]);
      await client.query('DELETE FROM reset_tokens WHERE user_id=$1', [token.user_id]);
      await client.query(`DELETE FROM session WHERE sess->>'userId'=$1`, [token.user_id]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    await regenerate(req); await save(req);
    res.json({ redirect: '/account', message: 'Password updated. Please sign in.' });
  });
  app.post('/api/orders', requireUser, async (req, res) => {
    const data = z.object({ requestKey: z.uuid(), recipient: name, address: z.string().trim().min(8).max(500), phone: z.string().trim().regex(/^[+\d\s()-]{7,25}$/, 'Please enter a valid phone number.') }).parse(req.body);
    const order = await cartTransaction(req.session.cartId, async client => {
      const previous = (await client.query('SELECT id,user_id FROM orders WHERE request_key=$1', [data.requestKey])).rows[0];
      if (previous) { if (previous.user_id !== req.session.userId) throw fail(409, 'Please refresh the checkout.'); return previous.id; }
      const current = await cart(req.session.cartId, client);
      if (!current.items.length) throw fail(400, 'Your shopping bag is empty.');
      const id = randomUUID();
      await client.query('INSERT INTO orders(id,user_id,request_key,total,recipient,address,phone) VALUES($1,$2,$3,$4,$5,$6,$7)', [id, req.session.userId, data.requestKey, current.total, data.recipient, data.address, data.phone]);
      for (const item of current.items) await client.query('INSERT INTO order_items(order_id,product_id,name,size,quantity,unit_price) VALUES($1,$2,$3,$4,$5,$6)', [id,item.id,item.name,item.size,item.quantity,item.price]);
      await client.query('DELETE FROM cart_items WHERE cart_id=$1', [req.session.cartId]);
      return id;
    });
    res.status(201).json({ id: order, redirect: `/account?order=${order}` });
  });
  app.post('/api/subscribe', formLimit, async (req, res) => {
    const data = z.object({ email }).parse(req.body);
    await pool.query('INSERT INTO subscriptions(email) VALUES($1) ON CONFLICT DO NOTHING', [data.email]);
    res.json({ message: "You're on the list. Thank you for subscribing." });
  });
  app.post('/api/contact', formLimit, async (req, res) => {
    const data = z.object({ name, email, message: z.string().trim().min(10).max(4000) }).parse(req.body);
    await pool.query('INSERT INTO contact_messages(id,name,email,message) VALUES($1,$2,$3,$4)', [randomUUID(), data.name, data.email, data.message]);
    res.status(201).json({ message: 'Your message has been saved. Thank you for getting in touch.' });
  });
  const page = (view, title, extra = {}) => (req, res) => res.render(view, { title, ...extra });
  app.get('/', async (req,res) => res.render('home', { title: 'Watch My Tempting Boxer', products: (await pool.query('SELECT * FROM products WHERE featured ORDER BY id')).rows }));
  app.get('/shop', async (req,res) => {
    const category = ['woven','knit'].includes(req.query.category) ? req.query.category : '';
    const search = typeof req.query.q === 'string' ? req.query.q.slice(0,100).trim() : '';
    const sort = ['price-asc','price-desc'].includes(req.query.sort) ? req.query.sort : 'featured';
    const products = (await pool.query(`SELECT * FROM products WHERE ($1='' OR category=$1) AND ($2='' OR name ILIKE '%' || $2 || '%' OR sku ILIKE '%' || $2 || '%') ORDER BY ${sort === 'price-asc' ? 'price ASC,id' : sort === 'price-desc' ? 'price DESC,id' : 'id'}`, [category,search])).rows;
    res.render('shop', { title: 'Shop the collection', products, category, search, sort });
  });
  app.get('/products/:id', async (req,res) => {
    const id = z.coerce.number().int().positive().safeParse(req.params.id);
    const product = id.success ? (await pool.query('SELECT * FROM products WHERE id=$1',[id.data])).rows[0] : null;
    if (!product) throw fail(404,'Product not found.');
    res.render('product',{ title: product.name, product });
  });
  app.get('/story', page('story','Our story'));
  app.get('/journal', page('journal','The journal'));
  app.get('/service', page('service','Customer service'));
  app.get('/account', async (req,res) => {
    const orders = res.locals.user ? (await pool.query(`SELECT o.*,COALESCE(json_agg(i ORDER BY i.id) FILTER(WHERE i.id IS NOT NULL),'[]') AS items FROM orders o LEFT JOIN order_items i ON i.order_id=o.id WHERE o.user_id=$1 GROUP BY o.id ORDER BY o.created_at DESC`,[req.session.userId])).rows : [];
    res.render('account',{ title: 'Your account', orders, confirmedOrder: typeof req.query.order === 'string' && orders.some(o => o.id === req.query.order) ? req.query.order : null });
  });
  app.get('/forgot', page('forgot','Reset your password'));
  app.get('/reset', (req,res) => res.render('reset',{title: 'Choose a new password',token: typeof req.query.token === 'string' ? req.query.token : ''}));
  app.get('/checkout', (req,res) => res.render('checkout',{ title: 'Checkout', requestKey: randomUUID() }));
  // Preserve bookmarked links from the original static site.
  const aliases = { '/index.html':'/', '/shop.html':'/shop', '/ourstory.html':'/story', '/blog.html':'/journal', '/service.html':'/service', '/signup.html':'/account', '/edit.html':'/account', '/forget.html':'/forgot', '/boxer.html':'/products/1', '/hotitem.html':'/shop' };
  for (const [old, target] of Object.entries(aliases)) app.get(old, (req,res) => res.redirect(301,target));
  app.use('/api', (req,res) => res.status(404).json({error: 'Endpoint not found.'}));
  app.use((req,res) => res.status(404).render('error',{ title: 'Page not found', message: 'This page has moved. Explore the collection or head back home.' }));
  app.use((error,req,res,next) => {
    let status = error instanceof z.ZodError ? 400 : error.status || (error.code === '23505' ? 409 : 500);
    const message = error instanceof z.ZodError ? error.issues[0].message : error.code === '23505' ? 'This email is already registered. Please sign in.' : status >= 500 ? 'Something went wrong. Please try again shortly.' : error.message;
    if (status >= 500) console.error(error);
    if (req.path.startsWith('/api/')) return res.status(status).json({ error: message });
    res.status(status).render('error',{title: 'Unable to load page', message, csrf: res.locals.csrf || '', user: res.locals.user || null, cart: res.locals.cart || { count:0,items:[],total:0 }, path:req.path, money: v => `NT$${v}`});
  });
  return app;
}
