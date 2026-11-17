const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const csrf = $('meta[name="csrf-token"]').content;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const money = value => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'TWD', maximumFractionDigits: 0 }).format(value);
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

async function api(url, data, method = 'POST') {
  const response = await fetch(url, { method, headers: { 'Content-Type':'application/json', 'X-CSRF-Token':csrf }, body: data === undefined ? undefined : JSON.stringify(data) });
  const result = await response.json().catch(() => ({ error: 'The server could not respond. Please try again.' }));
  if (!response.ok) throw new Error(result.error || 'Unable to complete this request.');
  return result;
}
let toastTimeout;
function toast(message) {
  clearTimeout(toastTimeout);
  const element = $('#toast'); element.textContent = message; element.hidden = false;
  toastTimeout = setTimeout(() => { element.hidden = true; }, 4500);
}
function status(form, message, error = false) {
  const target = $('.form-status', form);
  if (target) { target.textContent = message; target.dataset.error = String(error); }
}
const menuButton = $('[data-menu]');
menuButton?.addEventListener('click', () => {
  const nav = $('#mobile-nav'); nav.hidden = !nav.hidden;
  if (!nav.hidden) nav.style.top = `${$('.site-header').getBoundingClientRect().bottom}px`;
  menuButton.setAttribute('aria-expanded', String(!nav.hidden));
  menuButton.setAttribute('aria-label', nav.hidden ? 'Open navigation' : 'Close navigation');
});
window.addEventListener('scroll', () => {
  if (!$('#mobile-nav').hidden) $('#mobile-nav').style.top = `${$('.site-header').getBoundingClientRect().bottom}px`;
}, { passive:true });
window.addEventListener('resize', () => {
  if (innerWidth > 800) { $('#mobile-nav').hidden = true; menuButton.setAttribute('aria-expanded','false'); menuButton.setAttribute('aria-label','Open navigation'); }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('#mobile-nav').hidden) { $('#mobile-nav').hidden = true; menuButton.setAttribute('aria-expanded','false'); menuButton.setAttribute('aria-label','Open navigation'); menuButton.focus(); }
});
document.addEventListener('click', event => {
  if (!$('#mobile-nav').hidden && !event.target.closest('#mobile-nav') && !event.target.closest('[data-menu]')) { $('#mobile-nav').hidden = true; menuButton.setAttribute('aria-expanded','false'); menuButton.setAttribute('aria-label','Open navigation'); }
});

for (const form of $$('form[data-api]')) {
  if (form.hasAttribute('data-confirm-password')) {
    const confirm = $('[name=confirmPassword]', form);
    const validate = () => confirm.setCustomValidity(confirm.value && confirm.value !== $('[name=password]', form).value ? 'Passwords must match.' : '');
    form.addEventListener('input', validate);
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('button[type=submit]', form);
    if (button.disabled) return;
    button.disabled = true; form.setAttribute('aria-busy','true'); status(form,'Saving…');
    try {
      const data = Object.fromEntries(new FormData(form));
      delete data.confirmPassword;
      const result = await api(form.dataset.api, data, form.dataset.method || 'POST');
      status(form, result.message || 'Saved.');
      if (result.resetUrl) { $('#reset-preview').href = result.resetUrl; $('#reset-preview').hidden = false; }
      else if ($('#reset-preview', form)) $('#reset-preview').hidden = true;
      if (result.redirect) { location.assign(result.redirect); return; }
      if (['/api/subscribe','/api/contact'].includes(form.dataset.api)) form.reset();
    } catch (error) { status(form, error.message, true); }
    finally { button.disabled = false; form.removeAttribute('aria-busy'); }
  });
}
$('[data-logout]')?.addEventListener('click', async event => {
  event.currentTarget.disabled = true;
  try { const result = await api('/api/auth/logout', {}); location.assign(result.redirect); }
  catch (error) { toast(error.message); event.currentTarget.disabled = false; }
});

// Keep the drawer's position and velocity alive across interruptions and gestures.
const bag = $('#bag-dialog');
let position = 0, velocity = 0, target = 0, frame = 0, lastTime = 0, closing = false, dragging = false, cartChanged = false;
function paint() { bag.style.transform = `translateX(${position}px)`; }
function settle(time) {
  const dt = Math.min((time - (lastTime || time)) / 1000, .032) || .016;
  lastTime = time;
  // Critically damped spring: response ~0.35s, no decorative overshoot.
  const stiffness = 300, damping = 2 * Math.sqrt(stiffness);
  velocity += ((target - position) * stiffness - velocity * damping) * dt;
  position += velocity * dt;
  paint();
  if (Math.abs(target - position) < .4 && Math.abs(velocity) < 3) {
    position = target; velocity = 0; paint(); frame = 0; lastTime = 0;
    if (closing) finishClose();
    return;
  }
  frame = requestAnimationFrame(settle);
}
function springTo(next, initialVelocity) {
  target = next;
  if (initialVelocity !== undefined) velocity = initialVelocity;
  if (reducedMotion.matches) {
    cancelAnimationFrame(frame); frame = 0; position = target; velocity = 0; lastTime = 0; paint();
    if (closing) finishClose();
  } else if (!frame) { lastTime = 0; frame = requestAnimationFrame(settle); }
}
function finishClose() {
  bag.close(); closing = false; dragging = false;
  if (cartChanged && location.pathname === '/checkout') location.reload();
}
function closeBag() {
  if (!bag.open) return;
  closing = true; dragging = false; springTo(bag.getBoundingClientRect().width);
}
let fetchSequence = 0;
async function openBag() {
  closing = false;
  if (!bag.open) { bag.showModal(); position = bag.getBoundingClientRect().width; velocity = 0; paint(); }
  springTo(0);
  const sequence = ++fetchSequence;
  try { const result = await api('/api/cart', undefined, 'GET'); if (sequence === fetchSequence) renderCart(result); }
  catch (error) { $('#bag-items').replaceChildren(); const p=document.createElement('p');p.className='bag-message';p.textContent=error.message;$('#bag-items').append(p); }
}
for (const button of $$('[data-open-bag]')) button.addEventListener('click', openBag);
for (const button of $$('[data-close-bag]')) button.addEventListener('click', closeBag);
bag.addEventListener('cancel', event => { event.preventDefault(); closeBag(); });
bag.addEventListener('click', event => { if (event.target === bag) { const r=bag.getBoundingClientRect(); if(event.clientX<r.left || event.clientX>r.right) closeBag(); } });

const dragHandle = $('.bag-heading');
let originX = 0, originPosition = 0, samples = [], pointerId;
dragHandle.addEventListener('pointerdown', event => {
  if (event.target.closest('button') || event.button !== 0 || reducedMotion.matches) return;
  cancelAnimationFrame(frame); frame = 0; lastTime = 0; closing = false;
  dragging = true; pointerId = event.pointerId; originX = event.clientX; originPosition = position;
  samples = [{ x:event.clientX, time:event.timeStamp }];
  dragHandle.setPointerCapture(pointerId);
});
dragHandle.addEventListener('pointermove', event => {
  if (!dragging || event.pointerId !== pointerId) return;
  const raw = originPosition + event.clientX - originX;
  position = raw < 0 ? raw * .12 : raw;
  samples.push({x:event.clientX,time:event.timeStamp});
  samples = samples.filter(sample => event.timeStamp - sample.time <= 100);
  paint();
});
function release(event) {
  if (!dragging || event.pointerId !== pointerId) return;
  dragging = false;
  if (dragHandle.hasPointerCapture(pointerId)) dragHandle.releasePointerCapture(pointerId);
  const first = samples[0], last = samples.at(-1);
  velocity = event.timeStamp - last.time > 100 ? 0 : (last.x - first.x) / Math.max(last.time - first.time,1) * 1000;
  const projected = position + velocity / 1000 * .998 / (1 - .998);
  closing = event.type !== 'pointercancel' && projected > bag.getBoundingClientRect().width * .4;
  springTo(closing ? bag.getBoundingClientRect().width : 0, velocity);
}
dragHandle.addEventListener('pointerup', release);
dragHandle.addEventListener('pointercancel', release);

function renderCart(cart) {
  $$('[data-bag-count]').forEach(element => { element.textContent = cart.count; });
  $('#bag-total').textContent = money(cart.total);
  $('#bag-checkout').hidden = !cart.items.length;
  $('#bag-items').innerHTML = cart.items.length ? cart.items.map(item => `
    <article class="bag-item" data-id="${item.id}" data-size="${escape(item.size)}" data-quantity="${item.quantity}">
      <a href="/products/${item.id}"><img src="${escape(item.image)}" alt="${escape(item.name)}" width="90" height="113"></a>
      <div><div class="bag-item-top"><a href="/products/${item.id}">${escape(item.name)}</a><span>${money(item.price * item.quantity)}</span></div>
      <p class="bag-item-size">${escape(item.category.toUpperCase())} BOXER / SIZE ${escape(item.size)}</p>
      <div class="bag-item-bottom"><div class="stepper"><button data-cart-step="-1" aria-label="Decrease ${escape(item.name)} quantity">−</button><input aria-label="${escape(item.name)} quantity" type="number" min="1" max="20" value="${item.quantity}" data-cart-quantity><button data-cart-step="1" aria-label="Increase ${escape(item.name)} quantity" ${item.quantity >= 20 ? 'disabled' : ''}>+</button></div><button class="bag-item-remove" data-cart-remove aria-label="Remove ${escape(item.name)} size ${escape(item.size)}">Remove</button></div></div>
    </article>`).join('') : '<div class="empty-state"><h2>A little room for something good.</h2><p>Your bag is empty.</p><a class="underlined" href="/shop">EXPLORE THE COLLECTION ↗</a></div>';
}
let updatingCart = false;
async function updateCart(row, quantity) {
  if (updatingCart) return;
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 20) { toast('Please choose a quantity between 1 and 20.'); $('[data-cart-quantity]',row).value = row.dataset.quantity; return; }
  updatingCart = true; ++fetchSequence;
  $$('#bag-items button, #bag-items input').forEach(el => { el.disabled = true; });
  try {
    const result = await api('/api/cart', { productId: Number(row.dataset.id), size:row.dataset.size, quantity }, 'PATCH');
    cartChanged = true; renderCart(result);
  } catch (error) {
    toast(error.message);
    try { renderCart(await api('/api/cart', undefined, 'GET')); }
    catch { $$('#bag-items button, #bag-items input').forEach(el => { el.disabled = false; }); }
  } finally { updatingCart = false; }
}
$('#bag-items').addEventListener('click', event => {
  const button = event.target.closest('[data-cart-step],[data-cart-remove]');
  if (!button) return;
  const row = button.closest('.bag-item');
  updateCart(row, button.hasAttribute('data-cart-remove') ? 0 : Number(row.dataset.quantity) + Number(button.dataset.cartStep));
});
$('#bag-items').addEventListener('change', event => {
  if (event.target.matches('[data-cart-quantity]')) updateCart(event.target.closest('.bag-item'), Number(event.target.value));
});

const productForm = $('#product-form');
productForm?.addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('button[type=submit]',productForm);
  if (button.disabled) return;
  button.disabled = true; status(productForm,'Adding to your bag…');
  try {
    const data = new FormData(productForm);
    const result = await api('/api/cart',{ productId:Number(productForm.dataset.productId), size:data.get('size'), quantity:Number(data.get('quantity')) });
    ++fetchSequence; renderCart(result); cartChanged = true; status(productForm,'Added to your bag.');
    await openBag();
  } catch (error) { status(productForm,error.message,true); }
  finally { button.disabled=false; }
});
for (const button of $$('[data-quantity]')) button.addEventListener('click', () => {
  const input = $('#quantity'); input.value = Math.max(1,Math.min(20,(Number(input.value)||1) + Number(button.dataset.quantity)));
});
for (const button of $$('[data-gallery-src]')) button.addEventListener('click', () => {
  const image = $('#main-product-image'); image.src = button.dataset.gallerySrc; image.alt = button.dataset.galleryAlt;
  $$('[data-gallery-src]').forEach(el => { el.classList.toggle('selected',el===button); el.setAttribute('aria-pressed',String(el===button)); });
});
$('[data-size-chart]')?.addEventListener('click', () => $('#size-dialog').showModal());
$('[data-close-size]')?.addEventListener('click', () => $('#size-dialog').close());
const rail = $('#product-rail');
function scrollRail(direction) { rail?.scrollBy({left: direction * (rail.firstElementChild.getBoundingClientRect().width + 22),behavior:reducedMotion.matches?'instant':'smooth'}); }
$('[data-rail-prev]')?.addEventListener('click', () => scrollRail(-1));
$('[data-rail-next]')?.addEventListener('click', () => scrollRail(1));
rail?.addEventListener('keydown', event => {
  if (event.target === rail && ['ArrowLeft','ArrowRight'].includes(event.key)) { event.preventDefault(); scrollRail(event.key==='ArrowLeft'?-1:1); }
});
function openHashDetail() {
  let hash;
  try { hash = decodeURIComponent(location.hash.slice(1)); } catch { return; }
  const detail = document.getElementById(hash);
  if (detail?.tagName === 'DETAILS') detail.open = true;
}
window.addEventListener('hashchange', openHashDetail);
openHashDetail();
