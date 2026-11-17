import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server/app.js';
import { migrate } from '../server/migrate.js';
import { pool } from '../server/db.js';

let server, base;
const prefix = `qa-${randomUUID()}`;
const testEmail = `${prefix}@example.test`;
const testPassword = 'a-test-password-123';
const createdCarts = [], sessionIds = [];
class BrowserSession {
  cookie = '';
  csrf = '';
  async request(url, body, method = body ? 'POST' : 'GET', options = {}) {
    const response = await fetch(`${base}${url}`, {
      method, redirect: options.redirect || 'follow',
      headers: { ...(body ? { 'Content-Type':'application/json' } : {}), ...(this.cookie ? { Cookie:this.cookie } : {}), ...(this.csrf && !options.noCsrf ? { 'X-CSRF-Token':this.csrf } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    const cookie = response.headers.getSetCookie()[0];
    if (cookie) { this.cookie = cookie.split(';')[0]; }
    const text = await response.text();
    if (text.includes('csrf-token')) this.csrf = /name="csrf-token" content="([^"]+)"/.exec(text)?.[1] || this.csrf;
    const data = response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : text;
    return { status:response.status, data, headers:response.headers };
  }
}
const member = new BrowserSession(), stranger = new BrowserSession();
before(async () => {
  await migrate();
  server = createApp().listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening',resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  await member.request('/'); await stranger.request('/');
});
after(async () => {
  // Remove only records created by this run; never truncate shared tables.
  const users = (await pool.query('SELECT id FROM users WHERE email LIKE $1', [`${prefix}%`])).rows.map(u => u.id);
  if (users.length) {
    await pool.query('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id=ANY($1::uuid[]))',[users]);
    await pool.query('DELETE FROM orders WHERE user_id=ANY($1::uuid[])',[users]);
    await pool.query('DELETE FROM reset_tokens WHERE user_id=ANY($1::uuid[])',[users]);
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[users]);
  }
  await pool.query('DELETE FROM subscriptions WHERE email LIKE $1',[`${prefix}%`]);
  await pool.query('DELETE FROM contact_messages WHERE email LIKE $1',[`${prefix}%`]);
  if (createdCarts.length) await pool.query('DELETE FROM cart_items WHERE cart_id=ANY($1::uuid[])',[createdCarts]);
  for (const browser of [member,stranger]) {
    if (browser.cookie) {
      const sid = decodeURIComponent(browser.cookie.split('=').slice(1).join('='));
      if (sid.startsWith('s:')) sessionIds.push(sid.slice(2,sid.lastIndexOf('.')));
    }
  }
  if (sessionIds.length) await pool.query('DELETE FROM session WHERE sid=ANY($1::text[])',[sessionIds]);
  await new Promise(resolve => server.close(resolve));
  await pool.end();
});

test('all main pages render and assets are locally available', async () => {
  for (const route of ['/', '/shop','/shop?category=knit','/shop?q=no-match','/shop?sort=price-desc','/products/1','/story','/journal','/service','/account','/forgot','/reset?token=test','/checkout']) {
    const result = await member.request(route);
    assert.equal(result.status,200,route);
    assert.match(result.data, /<main id="main">/);
    assert.match(result.data, /csrf-token/);
    const urls = [...result.data.matchAll(/(?:src|href)="(\/(?:assets|image|ck|img|video)\/[^"?#]+)"/g)].map(x=>x[1]);
    for (const url of new Set(urls)) assert.equal((await fetch(base+url)).status,200,`${route}: ${url}`);
  }
  const products = (await member.request('/api/products')).data;
  const home = await member.request('/');
  assert.match(home.headers.get('content-security-policy'), /frame-src[^;]*https:\/\/www.youtube-nocookie.com/);
  assert.equal(home.headers.get('referrer-policy'),'strict-origin-when-cross-origin');
  assert.equal(products.length,8);
  for (const product of products) for (const url of [product.image,product.back_image]) assert.equal((await fetch(base+url)).status,200,url);
  assert.equal((await member.request('/health')).data.database,'postgresql');
  const original = await member.request('/shop.html',undefined,'GET',{redirect:'manual'});
  assert.equal(original.status,301); assert.equal(original.headers.get('location'),'/shop');
});
test('CSRF, validation and private file access are enforced', async () => {
  assert.equal((await member.request('/api/cart',{ productId:1,size:'M',quantity:1 },'POST',{noCsrf:true})).status,403);
  for (const body of [{productId:1,size:'XX',quantity:1},{productId:1,size:'M',quantity:-1},{productId:1,size:'M',quantity:1.5},{productId:1,size:'M',quantity:21}]) assert.equal((await member.request('/api/cart',body)).status,400);
  assert.equal((await member.request('/api/cart',{productId:999,size:'M',quantity:1})).status,404);
  for(const url of ['/.env','/server/schema.sql','/package.json','/missing-page','/products/abc','/products/999']) assert.equal((await member.request(url)).status,404,url);
  assert.equal((await member.request('/api/account',{name:'X',email:'x@example.test'},'PATCH')).status,401);
});
test('guest shopping cart persists, remains isolated and validates limits', async () => {
  let result = await member.request('/api/cart',{productId:1,size:'M',quantity:2,price:1});
  assert.equal(result.data.total,400); assert.equal(result.data.count,2);
  assert.equal((await member.request('/api/cart')).data.count,2);
  assert.equal((await stranger.request('/api/cart')).data.count,0);
  assert.equal((await member.request('/api/cart',{productId:1,size:'M',quantity:20})).status,400);
  result = await member.request('/api/cart',{productId:2,size:'S',quantity:1});
  assert.equal(result.data.total,600);
  result = await member.request('/api/cart',{productId:2,size:'S',quantity:0},'PATCH');
  assert.equal(result.data.items.length,1);
  const rows = (await pool.query('SELECT DISTINCT cart_id FROM cart_items WHERE product_id=1 AND quantity=2')).rows;
  // Scope cleanup to session-owned cart, not other matching carts.
  const session = decodeURIComponent(member.cookie.split('=').slice(1).join('='));
  const sid = session.slice(2,session.lastIndexOf('.')); sessionIds.push(sid);
  const saved = (await pool.query('SELECT sess FROM session WHERE sid=$1',[sid])).rows[0];
  createdCarts.push(saved.sess.cartId);
  assert.ok(rows.some(row=>row.cart_id===saved.sess.cartId));
});
test('registration hashes password and rotates session while preserving guest cart', async () => {
  const oldCookie = member.cookie;
  const result = await member.request('/api/auth/register',{name:'QA Member',email:testEmail,password:testPassword});
  assert.equal(result.status,201); assert.notEqual(member.cookie,oldCookie);
  const user = (await pool.query('SELECT * FROM users WHERE email=$1',[testEmail])).rows[0];
  assert.notEqual(user.password_hash,testPassword); assert.match(user.password_hash,/^[a-f0-9]+:[a-f0-9]+$/);
  const account = await member.request('/account');
  assert.match(account.data,/QA Member/);
  assert.equal(account.headers.get('cache-control'),'no-store');
  assert.equal((await member.request('/api/cart')).data.count,2);
  const checkout = await member.request('/checkout');
  assert.equal(checkout.status,200);
  assert.match(checkout.data,/Delivery details/);
  assert.match(checkout.data,/SAVE PENDING ORDER/);
  const duplicate = await stranger.request('/api/auth/register',{name:'Duplicate',email:testEmail,password:testPassword});
  assert.equal(duplicate.status,409);
});
test('checkout computes server total, snapshots items, clears cart and is idempotent', async () => {
  const data = {requestKey:randomUUID(),recipient:'QA Member',phone:'0912345678',address:'Test only, no shipment, Taiwan',total:1};
  const [first,second] = await Promise.all([member.request('/api/orders',data),member.request('/api/orders',data)]);
  assert.equal(first.status,201); assert.equal(second.status,201); assert.equal(first.data.id,second.data.id);
  const order = (await pool.query('SELECT * FROM orders WHERE id=$1',[first.data.id])).rows[0];
  assert.equal(order.total,400); assert.equal(order.status,'pending');
  assert.equal((await pool.query('SELECT * FROM order_items WHERE order_id=$1',[order.id])).rows[0].unit_price,200);
  assert.equal((await member.request('/api/cart')).data.count,0);
  const confirmation = await member.request(`/account?order=${order.id}`);
  assert.match(confirmation.data,/Your order is saved/);
  assert.doesNotMatch((await stranger.request(`/account?order=${order.id}`)).data,/Your order is saved/);
  assert.equal((await member.request('/api/orders',{...data,requestKey:randomUUID()})).status,400);
});
test('account changes are escaped and orders remain private', async () => {
  const result = await member.request('/api/account',{name:'<script>test</script>',email:testEmail},'PATCH');
  assert.equal(result.status,200);
  const account = await member.request('/account');
  assert.match(account.data,/&lt;script&gt;test&lt;\/script&gt;/); assert.doesNotMatch(account.data,/<script>test<\/script>/);
  await member.request('/api/account',{name:'QA Member',email:testEmail},'PATCH');
});
test('subscriptions and customer messages are stored and validated', async () => {
  assert.equal((await member.request('/api/subscribe',{email:'invalid'})).status,400);
  for(let i=0;i<2;i++) assert.equal((await member.request('/api/subscribe',{email:testEmail})).status,200);
  assert.equal((await pool.query('SELECT * FROM subscriptions WHERE email=$1',[testEmail])).rowCount,1);
  assert.equal((await member.request('/api/contact',{name:'QA',email:testEmail,message:'x'})).status,400);
  assert.equal((await member.request('/api/contact',{name:'QA',email:testEmail,message:'A local test message, no email sent.'})).status,201);
  assert.equal((await pool.query('SELECT * FROM contact_messages WHERE email=$1',[testEmail])).rowCount,1);
});
test('single-use password reset invalidates prior sessions and old password', async () => {
  const forgot = await member.request('/api/auth/forgot',{email:testEmail});
  assert.equal(forgot.status,200); assert.ok(forgot.data.resetUrl);
  const token = new URL(forgot.data.resetUrl,base).searchParams.get('token');
  const result = await stranger.request('/api/auth/reset',{token,password:'a-new-password-456'});
  assert.equal(result.status,200);
  await stranger.request('/account');
  assert.equal((await stranger.request('/api/auth/reset',{token,password:'another-password-789'})).status,400);
  await member.request('/account');
  assert.equal((await member.request('/api/account',{name:'X',email:testEmail},'PATCH')).status,401);
  assert.equal((await member.request('/api/auth/login',{email:testEmail,password:testPassword})).status,401);
  assert.equal((await member.request('/api/auth/login',{email:testEmail,password:'a-new-password-456'})).status,200);
  await member.request('/account');
  assert.match((await member.request('/account')).data,/#/);
});
test('logout drops account access and creates a separate guest cart', async () => {
  assert.equal((await member.request('/api/auth/logout',{})).status,200);
  await member.request('/account');
  assert.equal((await member.request('/api/account',{name:'X',email:testEmail},'PATCH')).status,401);
  assert.equal((await member.request('/api/cart')).data.count,0);
  const missing = await member.request('/api/auth/forgot',{email:`${prefix}-missing@example.test`});
  assert.equal(missing.status,200); assert.equal(missing.data.resetUrl,undefined);
});
