import { cp, mkdir, readFile, rm, writeFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ejs from 'ejs';

// Export the existing EJS design without starting Express or connecting to a database.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '_site');
const base = (process.env.BASE_PATH ?? '/WMTB').replace(/\/$/, '');
assert.match(base, /^(?:\/[A-Za-z0-9_-]+)*$/, 'BASE_PATH must be an absolute URL path');
const products = [
  ['NU1718-2FH', 'Midnight Check', 'woven'], ['NU1718-CI1', 'Classic Plaid', 'woven'],
  ['NU1718-FD8', 'Blue Windowpane', 'woven'], ['U1029-1KE', 'Everyday Stripe', 'woven'],
  ['U1029-6UR', 'Soft Cotton', 'knit'], ['U1029-GE6', 'Weekend Jersey', 'knit'],
  ['U1513-GP8', 'Essential Knit', 'knit'], ['NU1718-CI1-SET', 'Classic Comfort', 'knit']
].map(([sku, name, category], index) => ({
  id: index + 1, sku, name, category, price: 200, featured: index < 5,
  image: `/ck/${sku.replace('-SET', '')}-ITEM-1.jpg`,
  back_image: `/ck/${sku.replace('-SET', '')}-ITEM-2.jpg`,
  description: 'A relaxed everyday boxer with a button fly and signature elastic waistband. 60% cotton, 40% polyester. Hand wash with similar colours.'
}));
const routes = ['/', '/shop', '/story', '/journal', '/service', '/account', '/checkout', '/forgot', '/reset', ...products.map(p => `/products/${p.id}`)];
function url(value) {
  const [route, suffix = ''] = value.split(/(?=[?#])/s, 2);
  return base + (routes.includes(route) && route !== '/' ? `${route}/` : route) + suffix;
}
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(root, 'public'), path.join(out, 'assets'), { recursive: true });
for (const dir of ['ck', 'image', 'video']) await cp(path.join(root, dir), path.join(out, dir), { recursive: true });
const locals = { csrf: '', user: null, cart: { count: 0, total: 0, items: [] }, money: value => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'TWD', maximumFractionDigits: 0 }).format(value) };
const htmlFiles = [];
async function page(route, view, title, extra = {}) {
  let html;
  const data = { ...locals, path: route, title, ...extra };
  if (view) html = await ejs.renderFile(path.join(root, 'views', `${view}.ejs`), data);
  else {
    html = await ejs.renderFile(path.join(root, 'views/partials/head.ejs'), data);
    html += `<section class="section page-intro"><p class="eyebrow">WMTB / STATIC SHOWCASE</p><h1 class="display-title">EXPLORE THE EDIT.</h1><p>This is a static exhibition of the original WMTB project. Accounts, checkout, payments and order submission are unavailable. The shopping bag is a demo saved only in this browser; no order is created.</p><a class="button button-dark" href="/shop">EXPLORE THE COLLECTION ↗</a></section>`;
    html += await ejs.renderFile(path.join(root, 'views/partials/footer.ejs'), data);
  }
  html = html.replace(/<form\b[^>]*data-api="[^"]*"[\s\S]*?<\/form>/g, '<p class="muted">Static showcase: online messages and newsletter subscriptions are unavailable. No information is submitted.</p>');
  html = html.replace('Independent spirit. Everyday comfort.', 'STATIC SHOWCASE · No orders or account registration.');
  html = html.replace('CONTINUE TO CHECKOUT', 'ABOUT THIS DEMO');
  html = html.replace('Prices in TWD. No online payment will be collected.', 'Demo bag stored in this browser only. No orders, payments or shipments.');
  html = html.replace('Orders placed here are recorded as pending; online payment is not collected.', 'This static showcase does not accept orders, payments or arrange shipments.');
  html = html.replace('This local shop records pending orders only.', 'This static showcase does not accept orders.');
  html = html.replace('For purchases from this site, contact customer service with your order reference to request assistance.', 'This static showcase does not accept purchases. Contact the original store directly for information.');
  html = html.replace('<meta name="theme-color"', '<meta name="referrer" content="strict-origin-when-cross-origin">\n  <meta name="theme-color"');
  html = html.replace(/\b(href|src|action|data-gallery-src)="(\/(?!\/)[^"]*)"/g, (_, attr, value) => `${attr}="${url(value)}"`);
  const dest = path.join(out, route, 'index.html');
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, html);
  htmlFiles.push(dest);
}
await page('/', 'home', 'Watch My Tempting Boxer', { products: products.filter(p => p.featured) });
await page('/shop', 'shop', 'Shop the collection', { products, category: '', search: '', sort: 'featured' });
for (const view of ['story', 'journal', 'service']) await page(`/${view}`, view, ({ story: 'Our story', journal: 'The journal', service: 'Customer service' })[view]);
for (const product of products) await page(`/products/${product.id}`, 'product', product.name, { product });
for (const route of ['/account', '/checkout', '/forgot', '/reset']) await page(route, null, 'About this showcase');

let client = await readFile(path.join(root, 'public/app.js'), 'utf8');
const apiStart = client.indexOf('async function api(');
const apiEnd = client.indexOf('\nlet toastTimeout;', apiStart);
assert(apiStart >= 0 && apiEnd > apiStart, 'Expected app.js request helper');
client = client.slice(0, apiStart) + `
const catalogue = ${JSON.stringify(products.map(p => ({ ...p, image: url(p.image), back_image: url(p.back_image) })))};
const storageKey = 'wmtb-static-demo-bag-v1';
function readBag() {
  let rows = [];
  try { rows = JSON.parse(localStorage.getItem(storageKey) || '[]'); } catch {}
  if (!Array.isArray(rows)) return [];
  const valid = [];
  for (const row of rows) {
    if (!row || !catalogue.some(p => p.id === row.productId) || !['S','M','L','XL'].includes(row.size) || !Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > 20) continue;
    if (!valid.some(i => i.productId === row.productId && i.size === row.size)) valid.push({productId:row.productId, size:row.size, quantity:row.quantity});
  }
  return valid;
}
function summary(rows) {
  const items = rows.map(row => ({...catalogue.find(p => p.id === row.productId), size:row.size, quantity:row.quantity}));
  return {items, count:items.reduce((n,i) => n+i.quantity,0), total:items.reduce((n,i) => n+i.quantity*i.price,0)};
}
async function api(url, data, method = 'POST') {
  if (url !== '/api/cart') throw new Error('This static showcase does not submit data.');
  let rows = readBag();
  if (method !== 'GET') {
    if (!data || !catalogue.some(p => p.id === data.productId) || !['S','M','L','XL'].includes(data.size) || !Number.isInteger(data.quantity) || data.quantity < 0 || data.quantity > 20) throw new Error('Please choose a valid size and quantity.');
    const item = rows.find(i => i.productId === data.productId && i.size === data.size);
    const quantity = method === 'POST' ? (item?.quantity || 0) + data.quantity : data.quantity;
    if (quantity > 20) throw new Error('Maximum 20 items per size.');
    rows = rows.filter(i => i !== item);
    if (quantity) rows.push({...data, quantity});
    try { localStorage.setItem(storageKey, JSON.stringify(rows)); }
    catch { throw new Error('Browser storage is unavailable. Enable site storage to use the demo bag.'); }
  }
  return summary(rows);
}
` + client.slice(apiEnd);
client = client.replaceAll('href="/products/${item.id}"', `href="${base}/products/\${item.id}/"`).replaceAll('href="/shop"', `href="${base}/shop/"`);
client += `
renderCart(summary(readBag()));
window.addEventListener('storage', event => { if (event.key === storageKey) renderCart(summary(readBag())); });
const toolbar = $('.shop-toolbar');
if (toolbar) {
  const params = new URLSearchParams(location.search);
  const category = ['woven','knit'].includes(params.get('category')) ? params.get('category') : '';
  const query = (params.get('q') || '').slice(0,100);
  const sort = ['price-asc','price-desc'].includes(params.get('sort')) ? params.get('sort') : 'featured';
  $('[name=category]', toolbar).value = category;
  $('[name=q]', toolbar).value = query;
  $('[name=sort]', toolbar).value = sort;
  const cards = $$('.product-grid .product-card');
  const grid = $('.product-grid');
  let visible = 0;
  const ordered = cards.map(card => ({card, product:catalogue.find(p => new URL($('.product-photo',card).href).pathname.endsWith('/products/'+p.id+'/'))}));
  ordered.sort((a,b) => sort === 'price-asc' ? a.product.price-b.product.price : sort === 'price-desc' ? b.product.price-a.product.price : a.product.id-b.product.id);
  for (const {card, product} of ordered) {
    card.hidden = Boolean((category && product.category !== category) || (query && !(product.name+' '+product.sku).toLowerCase().includes(query.toLowerCase())));
    if (!card.hidden) visible++;
    grid.append(card);
  }
  $('.results-count').textContent = String(visible).padStart(2,'0')+' PIECES TO MAKE YOUR OWN';
  for (const link of $$('.category-tabs a')) {
    const value = new URL(link.href).searchParams.get('category') || '';
    if (value === category) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current');
  }
  if (!visible) {
    const message = document.createElement('p'); message.className = 'empty-state'; message.textContent = 'No matches this time. Try another name or explore all boxers.'; grid.after(message);
  }
}
`;
await writeFile(path.join(out, 'assets/app.js'), client);
const homeClient = (await readFile(path.join(root, 'public/home.js'), 'utf8')).replace('`/video/${choice}.mp4`', '`' + base + '/video/${choice}.mp4`');
await writeFile(path.join(out, 'assets/home.js'), homeClient);
await writeFile(path.join(out, 'assets/static.css'), '[hidden]{display:none!important}');
for (const file of htmlFiles) await writeFile(file, (await readFile(file, 'utf8')).replace('</head>', `<link rel="stylesheet" href="${base}/assets/static.css"></head>`));
await writeFile(path.join(out, '.nojekyll'), '');
await writeFile(path.join(out, '404.html'), (await readFile(path.join(out, 'account/index.html'), 'utf8')).replace('EXPLORE THE EDIT.', 'PAGE NOT FOUND.'));
htmlFiles.push(path.join(out, '404.html'));

// Fail the deployment before publishing any broken internal links or image paths.
let references = 0;
for (const file of htmlFiles) {
  const html = await readFile(file, 'utf8');
  assert(!html.includes('<%'), `Unrendered EJS in ${file}`);
  assert(!html.includes('data-api='), `Backend form in ${file}`);
  for (const [, value] of html.matchAll(/\b(?:href|src|action|data-gallery-src)="([^"]*)"/g)) {
    if (!value.startsWith('/')) continue;
    assert(value.startsWith(base + '/'), `Unprefixed URL ${value}`);
    let target = path.join(out, value.slice(base.length).split(/[?#]/)[0]);
    if ((await stat(target)).isDirectory()) target = path.join(target, 'index.html');
    await stat(target); references++;
  }
}
assert(!client.includes('await fetch('), 'Static client must not send backend requests');
const size = async dir => (await Promise.all((await readdir(dir, { withFileTypes: true })).map(async entry => entry.isDirectory() ? size(path.join(dir, entry.name)) : (await stat(path.join(dir, entry.name))).size))).reduce((a,b) => a+b, 0);
console.log(`Static export ready: ${htmlFiles.length} pages, ${references} local references checked, ${(await size(out)/1024/1024).toFixed(1)} MB. Base: ${base || '/'}`);
