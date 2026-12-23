/* ============================================================
   كيدز ستور — ديرمواس
   متجر ملابس أطفال ونسائي — واجهة المتجر + لوحة الإدارة
   ============================================================ */
'use strict';

const CFG = Object.assign({
  supabaseUrl: '',
  supabaseKey: '',
  phone: '01062404272',
  whatsapp: '201062404272',
}, window.KIDS_CONFIG || {});

const DEFAULT_SETTINGS = {
  store_name: 'كيدز ستور',
  store_name_en: 'Kids Store',
  tagline: 'ملابس أطفال ونسائي — ديرمواس',
  phone: '01062404272',
  whatsapp: '201062404272',
  address: 'ديرمواس، شارع مكتبة الإسكندرية، مقابل أسواق المهندس الجديد — المنيا',
  facebook: 'https://www.facebook.com/profile.php?id=61575365204069',
  hero_title: 'شغل جديد على طول',
  hero_sub: 'ملابس أطفال ونسائي في ديرمواس — اختار المقاس، واكتب عنوانك، والطلب يوصل للمحل.',
  closed_note: 'المحل مقفول دلوقتي. الطلب بيتسجل عادي، وهنبدأ ننفذه أول ما نفتح.',
  hours: {
    0: { open: '12:00', close: '23:00', closed: false }, // الأحد
    1: { open: '12:00', close: '23:00', closed: false },
    2: { open: '12:00', close: '23:00', closed: false },
    3: { open: '12:00', close: '23:00', closed: false },
    4: { open: '12:00', close: '23:00', closed: false },
    5: { open: '14:00', close: '23:30', closed: false }, // الجمعة
    6: { open: '12:00', close: '23:00', closed: false }, // السبت
  },
};

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const STATUS_LABEL = { new: 'جديد', confirmed: 'متأكد', delivered: 'اتسلّم', cancelled: 'ملغي' };

const state = {
  products: [],
  settings: Object.assign({}, DEFAULT_SETTINGS),
  cart: [],
  loaded: false,
  dbError: false,
  q: '',
  sort: 'default',
  onlyAvailable: false,
  admin: { pass: sessionStorage.getItem('ks_admin') || '', tab: 'orders', orders: [], products: [], newIds: {}, poll: null, lastCheck: 0 },
};

/* ---------------- utils ---------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (Math.round(Number(n) || 0)).toLocaleString('en-US') + ' ج.م';
const uid = () => Math.random().toString(36).slice(2, 9);
const today = () => new Date();

function toast(msg, ms = 2200) {
  const box = $('#toast');
  if (!box) return;
  box.innerHTML = `<div class="t show">${esc(msg)}</div>`;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { const t = $('.t', box); if (t) t.classList.remove('show'); }, ms);
}

function fmtDate(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleString('ar-EG', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  } catch (e) { return ''; }
}

function hoursToday(s) {
  const h = (s.hours || {})[today().getDay()];
  return h || { open: '12:00', close: '23:00', closed: false };
}

function isOpen(s) {
  const h = hoursToday(s);
  if (!h || h.closed) return false;
  const now = today();
  const [oh, om] = String(h.open || '00:00').split(':').map(Number);
  const [ch, cm] = String(h.close || '00:00').split(':').map(Number);
  const cur = now.getHours() * 60 + now.getMinutes();
  const from = oh * 60 + om;
  let to = ch * 60 + cm;
  if (to <= from) to += 24 * 60;
  return cur >= from && cur <= to;
}

/* ---------------- storage ---------------- */
function loadCart() {
  try { return JSON.parse(localStorage.getItem('ks_cart') || '[]'); } catch (e) { return []; }
}
function saveCart() {
  state.cart = state.cart.filter((l) => l && l.qty > 0);
  try { localStorage.setItem('ks_cart', JSON.stringify(state.cart)); } catch (e) { }
  paintBadge();
}
function cartCount() { return state.cart.reduce((a, l) => a + l.qty, 0); }
function cartTotal() { return state.cart.reduce((a, l) => a + l.price * l.qty, 0); }

/* ---------------- supabase ---------------- */
async function api(path, opts = {}) {
  if (!CFG.supabaseUrl || !CFG.supabaseKey) throw new Error('nodb');
  const url = CFG.supabaseUrl.replace(/\/$/, '') + path;
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: Object.assign({
      apikey: CFG.supabaseKey,
      Authorization: 'Bearer ' + CFG.supabaseKey,
      'Content-Type': 'application/json',
    }, opts.headers || {}),
    body: opts.body,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!res.ok) {
    const msg = (data && (data.message || data.hint || data.error)) || res.statusText;
    throw new Error(msg);
  }
  return data;
}
const rpc = (fn, args) => api('/rest/v1/rpc/' + fn, { method: 'POST', body: JSON.stringify(args || {}) });

async function loadData() {
  try {
    const [products, settingsRows] = await Promise.all([
      api('/rest/v1/products?select=*&order=sort.asc,created_at.desc'),
      api('/rest/v1/settings?select=*'),
    ]);
    state.products = (products || []).map(normalizeProduct);
    const s = Object.assign({}, DEFAULT_SETTINGS);
    (settingsRows || []).forEach((row) => {
      if (row.key === 'store') Object.assign(s, row.value || {});
    });
    if (!s.hours) s.hours = DEFAULT_SETTINGS.hours;
    state.settings = s;
    state.dbError = false;
  } catch (e) {
    state.dbError = true;
    state.settings = Object.assign({}, DEFAULT_SETTINGS);
  }
  state.loaded = true;
}

function normalizeProduct(p) {
  let sizes = p.sizes;
  if (typeof sizes === 'string') { try { sizes = JSON.parse(sizes); } catch (e) { sizes = sizes.split(','); } }
  if (!Array.isArray(sizes)) sizes = [];
  return Object.assign({}, p, { sizes: sizes.filter(Boolean), available: p.available !== false });
}

/* ---------------- cart ops ---------------- */
function addToCart(pid, size, qty = 1) {
  const p = state.products.find((x) => String(x.id) === String(pid));
  if (!p) return;
  const sz = size || (p.sizes[0] || '');
  const found = state.cart.find((l) => String(l.id) === String(p.id) && l.size === sz);
  if (found) found.qty += qty;
  else state.cart.push({ id: p.id, name: p.name, price: Number(p.price) || 0, image: p.image, size: sz, qty });
  saveCart();
  toast('اتضاف للسلة — ' + p.name);
}
function setQty(idx, q) {
  const l = state.cart[idx];
  if (!l) return;
  l.qty = Math.max(0, q);
  if (l.qty === 0) state.cart.splice(idx, 1);
  saveCart();
  render();
}

/* ---------------- router ---------------- */
function parseRoute() {
  const raw = (location.hash || '#/').replace(/^#/, '');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  return { parts, query: new URLSearchParams(qs || '') };
}

function go(hash) {
  if (location.hash === hash) { render(); return; }
  location.hash = hash;
}

function render() {
  state.cart = loadCart();
  const r = parseRoute();
  const p0 = r.parts[0] || '';
  let html = '';
  if (p0 === '') html = viewHome();
  else if (p0 === 'c') html = viewCategory(r.parts[1] || 'all');
  else if (p0 === 'p') html = viewProduct(r.parts[1]);
  else if (p0 === 'cart') html = viewCart();
  else if (p0 === 'checkout') html = viewCheckout();
  else if (p0 === 'done') html = viewDone(r.parts[1]);
  else if (p0 === 'orders') html = viewOrders();
  else if (p0 === 'admin') html = viewAdmin();
  else html = viewHome();

  app.innerHTML = html.topbar + `<main class="wrap">${html.main}</main>` + (html.footer || '');
  paintTabbar();
  paintBadge();
  bindGlobal();
  if (html.after) html.after();
}

/* ---------------- chrome ---------------- */
function topbarHTML() {
  const s = state.settings;
  const open = isOpen(s);
  return `
  <header class="topbar"><div class="wrap topbar-in">
    <a class="brand" href="#/">
      <span class="brand-mark">${logoSVG()}</span>
      <span class="brand-txt"><b>${esc(s.store_name)}</b><span>${esc(s.tagline)}</span></span>
    </a>
    <div class="top-actions">
      <span class="pill ${open ? 'open' : 'closed'}"><span class="dot"></span>${open ? 'مفتوح دلوقتي' : 'مقفول دلوقتي'}</span>
      <a class="icon-btn" href="#/cart" aria-label="السلة">${icon('bag')}<span class="cart-badge" id="cartBadge" hidden>0</span></a>
    </div>
  </div></header>`;
}

function logoSVG() {
  return `<svg viewBox="0 0 32 32" aria-hidden="true">
    <path d="M8 13a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v9a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2z" fill="#fff" opacity=".95"/>
    <circle cx="16" cy="7.5" r="3.2" fill="#fff" opacity=".85"/>
    <path d="M12.5 17.5h7M13 20.5h6" stroke="#FF6B5A" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`;
}

function icon(name) {
  const paths = {
    bag: '<path d="M6 8h12l-1 11H7z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
    home: '<path d="M3 11l9-7 9 7v8a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    wa: '',
  };
  if (name === 'wa') return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.5 15.2L2 22l4.9-1.4A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.2 1.2-1.7 1.2-.4 0-1 .1-3.2-.9-2.4-1.1-3.9-3.6-4-3.8-.2-.2-1-1.3-1-2.5s.6-1.7.9-2c.2-.2.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 1.9c.1.2 0 .4-.1.6l-.4.5c-.1.1-.3.3-.1.6.2.3.7 1.1 1.5 1.8 1 .9 1.5 1.1 1.8 1.2.2.1.4 0 .5-.1l.7-.8c.2-.2.3-.2.6-.1l1.8.9c.3.1.5.2.5.3.1.2.1.7-.1 1z"/></svg>';
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ''}</svg>`;
}

function paintTabbar() {
  const r = parseRoute();
  const cur = r.parts[0] || '';
  const n = cartCount();
  const items = [
    { k: '', label: 'الرئيسية', ic: 'home', href: '#/' },
    { k: 'c', label: 'الأقسام', ic: 'grid', href: '#/c/all' },
    { k: 'cart', label: 'السلة', ic: 'bag', href: '#/cart', badge: n },
    { k: 'orders', label: 'طلباتي', ic: 'receipt', href: '#/orders' },
  ];
  $('#tabbar').innerHTML = items.map((it) => `
    <a href="${it.href}" class="${cur === it.k ? 'on' : ''}">
      ${icon(it.ic)}<span>${it.label}</span>
      ${it.badge ? `<span class="tb-badge">${it.badge}</span>` : ''}
    </a>`).join('');
}

function paintBadge() {
  const b = $('#cartBadge');
  if (!b) return;
  const n = cartCount();
  b.hidden = n === 0;
  b.textContent = n;
}

function bindGlobal() {
  $$('[data-add]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      addToCart(btn.dataset.add, btn.dataset.size || '', 1);
    });
  });
}

/* ============================================================
   Views — المتجر
   ============================================================ */
function catName(k){ return ({kids:'أطفال',women:'نسائي',knit:'تريكو'})[k] || k || ''; }

function catList() {
  const names = { kids: 'أطفال', women: 'نسائي', knit: 'تريكو' };
  const imgs = { kids: 'img/kids-jacket-pink.jpg', women: 'img/blouse-satin.jpg', knit: 'img/knit-pink-cardigan.jpg' };
  return Object.keys(names).map((k) => ({ key: k, name: names[k], img: imgs[k] }));
}

function productCard(p) {
  const sizes = (p.sizes || []).slice(0, 4).join(' · ');
  return `
  <article class="card">
    <a class="card-img" href="#/p/${encodeURIComponent(p.id)}">
      <img src="${esc(p.image || 'img/kids-shelves.jpg')}" alt="${esc(p.name)}" >
      ${!p.available ? '<span class="tag out">خلص دلوقتي</span>' : (p.compare_price && Number(p.compare_price) > Number(p.price) ? '<span class="tag">عليه خصم</span>' : '')}
    </a>
    <div class="card-body">
      <a class="card-name" href="#/p/${encodeURIComponent(p.id)}">${esc(p.name)}</a>
      <div class="card-sizes">${sizes ? 'مقاسات: ' + esc(sizes) : ''}</div>
      <div class="card-price">
        <span class="price">${money(p.price)}</span>
        ${p.compare_price && Number(p.compare_price) > Number(p.price) ? `<span class="price-old">${money(p.compare_price)}</span>` : ''}
      </div>
      <button class="add-btn" data-add="${esc(p.id)}" ${!p.available ? 'disabled' : ''}>${p.available ? 'أضيفي للسلة' : 'مش متاح دلوقتي'}</button>
    </div>
  </article>`;
}

function filteredProducts() {
  let list = state.products.slice();
  const q = state.q.trim();
  if (q) {
    const words = q.split(/\s+/);
    list = list.filter((p) => words.every((w) => (p.name + ' ' + (p.description || '') + ' ' + (p.category || '')).toLowerCase().includes(w.toLowerCase())));
  }
  if (state.onlyAvailable) list = list.filter((p) => p.available);
  if (state.sort === 'price-asc') list.sort((a, b) => a.price - b.price);
  if (state.sort === 'price-desc') list.sort((a, b) => b.price - a.price);
  return list;
}

function viewHome() {
  const s = state.settings;
  const open = isOpen(s);
  const list = filteredProducts();
  const cats = catList();
  const hours = hoursToday(s);
  const main = `
  <section class="hero">
    <img src="img/store-front.jpg" alt="كيدز ستور ديرمواس">
    <div class="hero-body">
      <span class="pill">${open ? 'مفتوح دلوقتي' : 'مقفول دلوقتي'}</span>
      <h1>${esc(s.hero_title)}</h1>
      <p>${esc(s.hero_sub)}</p>
    </div>
  </section>

  <div class="searchbar">
    ${icon('search')}
    <input id="q" type="search" placeholder="دوّري على قطعة بالاسم أو النوع" value="${esc(state.q)}" autocomplete="off">
  </div>

  <div class="sec-head"><h2>الأقسام</h2><a class="link" href="#/c/all">كل القطع</a></div>
  <div class="cats">
    ${cats.map((c) => `<a class="cat" href="#/c/${c.key}"><img src="${c.img}" alt=""><span>${c.name}</span></a>`).join('')}
  </div>

  <div class="sec-head"><h2>${state.q ? 'نتايج البحث' : 'كل القطع'}</h2><span class="card-sizes">${list.length} قطعة</span></div>
  <div class="filters">
    <button class="chip ${state.sort === 'default' && !state.onlyAvailable ? 'on' : ''}" data-f="all">الكل</button>
    <button class="chip ${state.onlyAvailable ? 'on' : ''}" data-f="avail">المتاح دلوقتي</button>
    <button class="chip ${state.sort === 'price-asc' ? 'on' : ''}" data-f="asc">الأقل سعرًا</button>
    <button class="chip ${state.sort === 'price-desc' ? 'on' : ''}" data-f="desc">الأعلى سعرًا</button>
  </div>
  ${!state.loaded ? '<div class="skel"></div>' : (list.length ? `<div class="grid">${list.map(productCard).join('')}</div>` : emptyBox('مفيش قطعة بالاسم ده', 'جرّبي كلمة تانية أو اتفرجي على الأقسام.'))}

  <div class="sec-head"><h2>عن المحل</h2></div>
  <div class="block" style="padding:0;overflow:hidden">
    <img src="img/store-interior.jpg" alt="من داخل المحل" style="aspect-ratio:16/10;object-fit:cover;object-position:center 62%;width:100%">
    <div style="padding:14px">
      <h3 style="margin-bottom:6px">${esc(s.store_name)} — ${esc(s.store_name_en)}</h3>
      <p style="margin:0;color:var(--ink2);font-size:14px">${esc(s.address)}</p>
      <p style="margin:8px 0 0;font-size:13.5px;color:var(--muted)">النهارده: ${hours.closed ? 'مقفول' : 'من ' + esc(hours.open) + ' لـ ' + esc(hours.close)}</p>
      <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
        <a class="btn btn-ghost btn-sm" href="tel:${esc(s.phone)}">اتصل بالمحل</a>
        <a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="https://wa.me/${esc(s.whatsapp)}">واتساب</a>
        <a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="${esc(s.facebook)}">فيسبوك</a>
      </div>
    </div>
  </div>
  ${footerHTML()}`;

  return { topbar: topbarHTML(), main, footer: '', after: afterHome };
}

function afterHome() {
  const q = $('#q');
  if (q) {
    q.addEventListener('input', () => {
      state.q = q.value;
      const gridWrap = $('.grid') || $('.empty');
      const list = filteredProducts();
      const head = $('.sec-head span.card-sizes');
      if (head) head.textContent = list.length + ' قطعة';
      if (gridWrap) {
        if (list.length) {
          if (gridWrap.classList.contains('grid')) gridWrap.innerHTML = list.map(productCard).join('');
          else gridWrap.outerHTML = `<div class="grid">${list.map(productCard).join('')}</div>`;
        } else {
          gridWrap.outerHTML = emptyBox('مفيش قطعة بالاسم ده', 'جرّبي كلمة تانية أو اتفرجي على الأقسام.');
        }
        bindGlobal();
      }
    });
  }
  $$('.chip[data-f]').forEach((c) => c.addEventListener('click', () => {
    const f = c.dataset.f;
    state.onlyAvailable = f === 'avail';
    state.sort = f === 'asc' ? 'price-asc' : f === 'desc' ? 'price-desc' : 'default';
    render();
  }));
}

function emptyBox(title, sub) {
  return `<div class="empty"><b>${esc(title)}</b>${esc(sub)}</div>`;
}

function footerHTML(withWa = true) {
  const s = state.settings;
  return `<div class="foot">
    ${esc(s.store_name)} — ${esc(s.address)}<br>
    تليفون: <a href="tel:${esc(s.phone)}">${esc(s.phone)}</a> · <a href="#/orders">طلباتي</a> · <a href="#/admin">دخول المحل</a>
  </div>
  ${withWa ? `<a class="wa-float" href="https://wa.me/${esc(s.whatsapp)}" target="_blank" rel="noopener" aria-label="واتساب">${icon('wa')}</a>` : ''}`;
}

function viewCategory(key) {
  const cats = catList();
  const cat = cats.find((c) => c.key === key);
  const list = key === 'all' ? filteredProducts() : state.products.filter((p) => p.category === key);
  const title = key === 'all' ? 'كل القطع' : (cat ? cat.name : 'القسم');
  const main = `
  <div class="admin-head">
    <a class="icon-btn" href="#/">${icon('back')}</a>
    <h2 style="font-size:20px">${esc(title)}</h2>
    <span class="card-sizes" style="margin-inline-start:auto">${list.length} قطعة</span>
  </div>
  <div class="cats" style="margin-bottom:10px">
    <a class="cat ${key === 'all' ? 'on' : ''}" href="#/c/all"><span style="padding-inline:12px">الكل</span></a>
    ${cats.map((c) => `<a class="cat ${key === c.key ? 'on' : ''}" href="#/c/${c.key}"><img src="${c.img}" alt=""><span>${c.name}</span></a>`).join('')}
  </div>
  ${!state.loaded ? '<div class="skel"></div>' : (list.length ? `<div class="grid">${list.map(productCard).join('')}</div>` : emptyBox('القسم ده فاضي دلوقتي', 'لسه مفيش قطع فيه.'))}
  ${footerHTML()}`;
  return { topbar: topbarHTML(), main, footer: '', after: () => {} };
}

function viewProduct(id) {
  const p = state.products.find((x) => String(x.id) === String(id));
  if (!p) {
    return { topbar: topbarHTML(), main: `<div class="admin-head"><a class="icon-btn" href="#/">${icon('back')}</a><h2>القطعة دي مش موجودة</h2></div>` + emptyBox('القطعة مش موجودة', 'يمكن اتشالت من المحل.'), footer: '', after: () => {} };
  }
  const sizes = p.sizes && p.sizes.length ? p.sizes : ['مقاس واحد'];
  const related = state.products.filter((x) => x.category === p.category && String(x.id) !== String(p.id)).slice(0, 4);
  const main = `
  <div class="admin-head">
    <a class="icon-btn" href="#/c/${esc(p.category || 'all')}">${icon('back')}</a>
    <span class="card-sizes">${esc((catList().find((c) => c.key === p.category) || {}).name || '')}</span>
  </div>
  <section class="pd">
    <div class="pd-img"><img src="${esc(p.image)}" alt="${esc(p.name)}"></div>
    <div class="pd-head">
      <h1>${esc(p.name)}</h1>
    </div>
    <div class="pd-price">
      <span class="price">${money(p.price)}</span>
      ${p.compare_price && Number(p.compare_price) > Number(p.price) ? `<span class="price-old">${money(p.compare_price)}</span>` : ''}
      ${!p.available ? '<span class="status st-cancelled">خلص دلوقتي</span>' : ''}
    </div>
    ${p.description ? `<p class="pd-desc">${esc(p.description)}</p>` : ''}
    <div class="pd-meta">
      ${p.material ? `<span class="meta-pill">الخامة: ${esc(p.material)}</span>` : ''}
      <span class="meta-pill">${p.available ? 'متاح في المحل' : 'مش متاح دلوقتي'}</span>
    </div>

    <div class="block">
      <h3>اختاري المقاس</h3>
      <div class="sizes" id="sizes">
        ${sizes.map((sz, i) => `<button class="size ${i === 0 ? 'on' : ''}" data-size="${esc(sz)}">${esc(sz)}</button>`).join('')}
      </div>
      <h3 style="margin-top:16px">الكمية</h3>
      <div class="qty"><button id="qMinus">−</button><span id="qVal">1</span><button id="qPlus">+</button></div>
    </div>

    <div style="height:70px"></div>
  </section>

  ${related.length ? `<div class="sec-head"><h2>شوفي كمان</h2></div><div class="grid">${related.map(productCard).join('')}</div>` : ''}
  ${footerHTML(false)}

  <div class="sticky-buy">
    <span class="price">${money(p.price)}</span>
    <button class="btn btn-primary" id="addBtn" ${!p.available ? 'disabled' : ''}>${p.available ? 'أضيفي للسلة' : 'مش متاح دلوقتي'}</button>
  </div>`;

  const after = () => {
    let size = sizes[0];
    let qty = 1;
    $$('#sizes .size').forEach((b) => b.addEventListener('click', () => {
      $$('#sizes .size').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      size = b.dataset.size;
    }));
    const qv = $('#qVal');
    $('#qMinus') && $('#qMinus').addEventListener('click', () => { qty = Math.max(1, qty - 1); qv.textContent = qty; });
    $('#qPlus') && $('#qPlus').addEventListener('click', () => { qty = Math.min(20, qty + 1); qv.textContent = qty; });
    const add = $('#addBtn');
    add && add.addEventListener('click', () => { addToCart(p.id, size, qty); go('#/cart'); });
  };
  return { topbar: topbarHTML(), main, footer: '', after };
}

/* ============================================================
   السلة والإتمام
   ============================================================ */
function viewCart() {
  const s = state.settings;
  if (!state.cart.length) {
    return {
      topbar: topbarHTML(),
      main: `<div class="admin-head"><a class="icon-btn" href="#/">${icon('back')}</a><h2 style="font-size:20px">السلة</h2></div>
      ${emptyBox('السلة فاضية', 'اختاري القطع من الأقسام وارجعي هنا.')}
      <div style="margin-top:12px"><a class="btn btn-primary" href="#/c/all">اتفرجي على القطع</a></div>
      ${footerHTML(false)}`, footer: '', after: () => {},
    };
  }
  const main = `
  <div class="admin-head"><a class="icon-btn" href="#/">${icon('back')}</a><h2 style="font-size:20px">السلة</h2></div>
  ${state.cart.map((l, i) => `
    <div class="line">
      <img src="${esc(l.image || 'img/kids-shelves.jpg')}" alt="">
      <div class="line-info">
        <b>${esc(l.name)}</b>
        <div class="sm">${l.size ? 'مقاس ' + esc(l.size) : ''}</div>
        <button class="remove" data-del="${i}">شيلها</button>
      </div>
      <div class="line-side">
        <span class="line-price">${money(l.price * l.qty)}</span>
        <div class="mini-qty">
          <button data-dec="${i}">−</button><span>${l.qty}</span><button data-inc="${i}">+</button>
        </div>
      </div>
    </div>`).join('')}
  <div class="totals">
    <div class="row"><span>الإجمالي</span><b>${money(cartTotal())}</b></div>
    <div class="row total"><span>المطلوب</span><span>${money(cartTotal())}</span></div>
    <p class="note">مفيش دفع على الموقع. الطلب بيوصل للمحل، والمحل بيأكد معاك على واتساب أو تليفون.</p>
  </div>
  <div style="display:flex;gap:10px;margin-top:12px">
    <a class="btn btn-ghost" href="#/c/all" style="flex:0 0 auto">+ قطع تانية</a>
    <a class="btn btn-primary" href="#/checkout">كمّلي الطلب</a>
  </div>
  ${footerHTML(false)}`;
  const after = () => {
    $$('[data-inc]').forEach((b) => b.addEventListener('click', () => setQty(+b.dataset.inc, state.cart[+b.dataset.inc].qty + 1)));
    $$('[data-dec]').forEach((b) => b.addEventListener('click', () => setQty(+b.dataset.dec, state.cart[+b.dataset.dec].qty - 1)));
    $$('[data-del]').forEach((b) => b.addEventListener('click', () => setQty(+b.dataset.del, 0)));
  };
  return { topbar: topbarHTML(), main, footer: '', after };
}

function viewCheckout() {
  const s = state.settings;
  if (!state.cart.length) return viewCart();
  const saved = (() => { try { return JSON.parse(localStorage.getItem('ks_customer') || '{}'); } catch (e) { return {}; } })();
  const main = `
  <div class="admin-head"><a class="icon-btn" href="#/cart">${icon('back')}</a><h2 style="font-size:20px">إتمام الطلب</h2></div>
  <form id="checkoutForm" novalidate>
    <div class="block">
      <h3>بياناتك</h3>
      <div class="field"><label for="cname">الاسم</label><input id="cname" name="name" placeholder="اسمك بالكامل" value="${esc(saved.name || '')}" autocomplete="name"><div class="err">اكتبي الاسم.</div></div>
      <div class="field"><label for="cphone">رقم الموبايل (واتساب)</label><input id="cphone" name="phone" inputmode="numeric" placeholder="01xxxxxxxxx" value="${esc(saved.phone || '')}" autocomplete="tel"><div class="err">رقم الموبايل لازم 11 رقم ويبدأ بـ 01.</div></div>
      <div class="field"><label for="caddr">العنوان</label><textarea id="caddr" name="address" placeholder="الشارع، رقم العمارة، وعلامة مميزة">${esc(saved.address || '')}</textarea><div class="err">اكتبي العنوان بالتفصيل.</div></div>
      <div class="field"><label for="cnote">ملاحظة (اختياري)</label><textarea id="cnote" name="note" placeholder="وقت مناسب للتسليم، أو أي حاجة"></textarea></div>
    </div>
    <div class="totals">
      ${state.cart.map((l) => `<div class="row"><span>${esc(l.name)} ${l.size ? '· ' + esc(l.size) : ''} × ${l.qty}</span><span>${money(l.price * l.qty)}</span></div>`).join('')}
      <div class="row total"><span>الإجمالي</span><span>${money(cartTotal())}</span></div>
      <p class="note">${esc(s.closed_note)}</p>
    </div>
    <div style="margin-top:14px">
      <button class="btn btn-primary" type="submit" id="sendBtn" style="width:100%">أرسلي الطلب</button>
    </div>
  </form>
  ${footerHTML(false)}`;
  const after = () => {
    const form = $('#checkoutForm');
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const name = $('#cname').value.trim();
      const phone = $('#cphone').value.replace(/\s|-/g, '');
      const address = $('#caddr').value.trim();
      const note = $('#cnote').value.trim();
      let bad = false;
      setBad('#cname', !name); if (!name) bad = true;
      setBad('#cphone', !/^01\d{9}$/.test(phone)); if (!/^01\d{9}$/.test(phone)) bad = true;
      setBad('#caddr', address.length < 6); if (address.length < 6) bad = true;
      if (bad) { toast('راجعي البيانات الناقصة'); return; }
      const btn = $('#sendBtn');
      btn.disabled = true; btn.textContent = 'بنسجل الطلب…';
      try {
        const lines = state.cart.map((l) => ({ id: l.id, name: l.name, size: l.size, qty: l.qty, price: l.price }));
        const res = await rpc('create_order', { p_name: name, p_phone: phone, p_address: address, p_note: note, p_lines: lines });
        const order = Array.isArray(res) ? res[0] : res;
        localStorage.setItem('ks_customer', JSON.stringify({ name, phone, address }));
        localStorage.setItem('ks_last_order', JSON.stringify({ code: order.code, phone }));
        state.cart = []; saveCart();
        go('#/done/' + encodeURIComponent(order.code));
      } catch (e) {
        console.error(e);
        btn.disabled = false; btn.textContent = 'أرسلي الطلب';
        toast('الطلب ما اتسجلش. جرّبي تاني أو كلمي المحل على ' + s.phone, 4000);
      }
    });
  };
  return { topbar: topbarHTML(), main, footer: '', after };
}

function setBad(sel, isBad) {
  const el = $(sel);
  if (!el) return;
  const field = el.closest('.field');
  if (field) field.classList.toggle('bad', !!isBad);
}

function viewDone(code) {
  const s = state.settings;
  const last = (() => { try { return JSON.parse(localStorage.getItem('ks_last_order') || '{}'); } catch (e) { return {}; } })();
  const phone = last.phone || '';
  const waText = encodeURIComponent(`السلام عليكم، أنا عملت طلب من الموقع رقم ${code}، عايزة أتأكد منه.`);
  const main = `
  <div class="done">
    <div class="check"><svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg></div>
    <h1 style="font-size:22px">تم استلام الطلب</h1>
    <p style="color:var(--muted);margin:8px 0 0">وصلنا طلبك، والمحل هيراجعه ويبعتلك تأكيد على واتساب على الرقم اللي كتبتيه.</p>
    <div class="code">${esc(code)}</div>
    <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:8px">
      <a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="https://wa.me/${esc(s.whatsapp)}?text=${waText}">كلّمي المحل على واتساب</a>
      <a class="btn btn-ghost btn-sm" href="#/orders">تابعي حالة طلبك</a>
    </div>
    <p class="note" style="text-align:center">لو الرقم اللي كتبتيه غلط، كلمي المحل على ${esc(s.phone)}</p>
  </div>
  ${footerHTML(false)}`;
  return { topbar: topbarHTML(), main, footer: '', after: () => {} };
}

/* ============================================================
   طلباتي
   ============================================================ */
function viewOrders() {
  const s = state.settings;
  const last = (() => { try { return JSON.parse(localStorage.getItem('ks_customer') || '{}'); } catch (e) { return {}; } })();
  const main = `
  <div class="admin-head"><a class="icon-btn" href="#/">${icon('back')}</a><h2 style="font-size:20px">طلباتي</h2></div>
  <div class="block">
    <h3>اكتبي رقم الموبايل اللي طلبتي بيه</h3>
    <div class="field"><input id="ophone" inputmode="numeric" placeholder="01xxxxxxxxx" value="${esc(last.phone || '')}"><div class="err">رقم الموبايل لازم 11 رقم ويبدأ بـ 01.</div></div>
    <button class="btn btn-primary" id="oBtn" style="width:100%">اعرضي طلباتي</button>
  </div>
  <div id="oList" style="margin-top:12px"></div>
  ${footerHTML(false)}`;
  const after = () => {
    const btn = $('#oBtn');
    const input = $('#ophone');
    const run = async () => {
      const phone = input.value.replace(/\s|-/g, '');
      if (!/^01\d{9}$/.test(phone)) { setBad('#ophone', true); return; }
      setBad('#ophone', false);
      btn.disabled = true; btn.textContent = 'بندوّر…';
      try {
        const rows = await rpc('my_orders', { p_phone: phone });
        const list = rows || [];
        const box = $('#oList');
        if (!list.length) {
          box.innerHTML = `<div class="empty"><b>مفيش طلبات على الرقم ده</b>لو الرقم صح، كلمي المحل على ${esc(s.phone)}</div>`;
        } else {
          box.innerHTML = list.map(orderCard).join('');
        }
      } catch (e) {
        $('#oList').innerHTML = `<div class="empty"><b>معرفناش نجيب الطلبات دلوقتي</b>جرّبي تاني بعد شوية.</div>`;
      } finally {
        btn.disabled = false; btn.textContent = 'اعرضي طلباتي';
      }
    };
    btn.addEventListener('click', run);
    if (last.phone) run();
  };
  return { topbar: topbarHTML(), main, footer: '', after };
}

function orderCard(o) {
  const lines = (o.lines || []).map((l) => `<div>${esc(l.name)} ${l.size ? '· ' + esc(l.size) : ''} × ${l.qty}</div>`).join('');
  return `<div class="order">
    <div class="order-top">
      <span class="order-code">${esc(o.code)}</span>
      <span class="status st-${esc(o.status)}">${esc(STATUS_LABEL[o.status] || o.status)}</span>
    </div>
    <div class="order-date">${fmtDate(o.created_at)}</div>
    <div class="order-lines">${lines}</div>
    <div class="order-top"><span class="card-sizes">الإجمالي</span><b>${money(o.total)}</b></div>
  </div>`;
}

/* ============================================================
   لوحة الإدارة
   ============================================================ */
function viewAdmin() {
  if (!state.admin.pass) return adminLogin();
  return adminShell();
}

function adminLogin() {
  const main = `
  <div class="login">
    <div class="brand-mark" style="margin:0 auto 12px;width:56px;height:56px;border-radius:18px">${logoSVG()}</div>
    <h1>لوحة الإدارة</h1>
    <p>لوحة المحل: الطلبات الجديدة، المنتجات، ومواعيد العمل.</p>
    <form id="loginForm">
      <div class="field"><input id="pass" class="pass-in" type="password" inputmode="numeric" placeholder="••••••" autocomplete="current-password"></div>
      <button class="btn btn-dark" type="submit" style="width:100%">دخول</button>
    </form>
    <p class="note" style="text-align:center;margin-top:12px">الكود عند صاحب المحل بس.</p>
  </div>`;
  const after = () => {
    $('#loginForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const pass = $('#pass').value.trim();
      if (!pass) return;
      const btn = $('#loginForm button');
      btn.disabled = true; btn.textContent = 'بيدخل…';
      try {
        const ok = await rpc('admin_check', { p_pass: pass });
        if (ok) {
          state.admin.pass = pass;
          sessionStorage.setItem('ks_admin', pass);
          render();
        } else {
          toast('الكود غلط');
          btn.disabled = false; btn.textContent = 'دخول';
        }
      } catch (e) {
        toast('حصلت مشكلة في الدخول');
        btn.disabled = false; btn.textContent = 'دخول';
      }
    });
  };
  return { topbar: topbarHTML(), main, footer: '', after };
}

function adminShell() {
  const tab = state.admin.tab;
  const main = `
  <div class="admin-head">
    <h2 style="font-size:20px">لوحة الإدارة</h2>
    <button class="btn btn-ghost btn-sm" id="logoutBtn" style="margin-inline-start:auto">خروج</button>
  </div>
  <div class="admin-tabs">
    <button data-tab="orders" class="${tab === 'orders' ? 'on' : ''}">الطلبات <span id="newCount" class="new-badge" hidden>0</span></button>
    <button data-tab="products" class="${tab === 'products' ? 'on' : ''}">المنتجات</button>
    <button data-tab="settings" class="${tab === 'settings' ? 'on' : ''}">الإعدادات</button>
  </div>
  <div id="adminBody"><div class="skel" style="height:180px"></div></div>`;

  const after = () => {
    $$('.admin-tabs button').forEach((b) => b.addEventListener('click', () => {
      state.admin.tab = b.dataset.tab;
      render();
    }));
    const lo = $('#logoutBtn');
    lo && lo.addEventListener('click', () => {
      state.admin.pass = ''; sessionStorage.removeItem('ks_admin');
      stopPoll(); render();
    });
    if (state.admin.tab === 'orders') loadAdminOrders();
    if (state.admin.tab === 'products') loadAdminProducts();
    if (state.admin.tab === 'settings') loadAdminSettings();
  };
  return { topbar: topbarHTML(), main, footer: '', after };
}

/* ---------- الطلبات ---------- */
async function loadAdminOrders() {
  try {
    const rows = await rpc('admin_orders', { p_pass: state.admin.pass });
    const prev = state.admin.orders.map((o) => o.id);
    state.admin.orders = rows || [];
    paintOrders();
    if (prev.length) {
      const fresh = state.admin.orders.filter((o) => !prev.includes(o.id));
      if (fresh.length) { beep(); toast('طلب جديد وصل — راجعيه تحت'); }
    }
    startPoll();
  } catch (e) {
    const box = $('#adminBody');
    if (box) box.innerHTML = `<div class="empty"><b>معرفناش نقرأ الطلبات</b>${esc(e.message || '')}</div>`;
  }
}

function paintOrders() {
  const box = $('#adminBody');
  if (!box) return;
  const list = state.admin.orders;
  const newN = list.filter((o) => o.status === 'new').length;
  const badge = $('#newCount');
  if (badge) { badge.hidden = !newN; badge.textContent = newN; }
  if (!list.length) {
    box.innerHTML = `<div class="empty"><b>مفيش طلبات لسه</b>أول ما يجي طلب هيظهر هنا وهسمعك صوت.</div>`;
    return;
  }
  box.innerHTML = `<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
      <span class="card-sizes">${list.length} طلب</span>
      <button class="btn btn-ghost btn-sm" id="refreshOrders" style="margin-inline-start:auto">تحديث</button>
    </div>` + list.map(adminOrderCard).join('');
  $('#refreshOrders') && $('#refreshOrders').addEventListener('click', loadAdminOrders);
  $$('[data-ostatus]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.dataset.oid, st = b.dataset.ostatus;
    b.disabled = true;
    try {
      await rpc('admin_set_status', { p_pass: state.admin.pass, p_id: id, p_status: st });
      const o = state.admin.orders.find((x) => x.id === id);
      if (o) o.status = st;
      paintOrders();
      toast('اتحدث');
    } catch (e) { toast('ما اتحفظش'); b.disabled = false; }
  }));
}

function adminOrderCard(o) {
  const s = state.settings;
  const lines = (o.lines || []).map((l) => `<div><span>${esc(l.name)} ${l.size ? '· ' + esc(l.size) : ''} × ${l.qty}</span><span>${money(l.price * l.qty)}</span></div>`).join('');
  const waText = encodeURIComponent(`يا أهلاً يا ${o.customer_name} ❤️\nطلبك ${o.code} وصلنا وبنجهزه.\nهنأكده معاك على واتساب قبل ما يتبعت.\nشكراً ليك — كيدز ستور ديرمواس`);
  const phoneIntl = '2' + String(o.phone || '').replace(/^0+/, '');
  return `<div class="admin-order ${o.status === 'new' ? 'isnew' : ''}">
    <div class="order-top">
      <span class="order-code">${esc(o.code)}</span>
      <span class="status st-${esc(o.status)}">${esc(STATUS_LABEL[o.status] || o.status)}</span>
    </div>
    <div class="order-date">${fmtDate(o.created_at)}</div>
    <div class="who" style="margin-top:6px">${esc(o.customer_name)} · <a href="tel:${esc(o.phone)}" style="color:var(--coral-d)">${esc(o.phone)}</a></div>
    <div class="addr">${esc(o.address)}</div>
    ${o.note ? `<div class="addr" style="color:var(--muted)">ملاحظة: ${esc(o.note)}</div>` : ''}
    <div class="lines">${lines}<div style="border-top:1px dashed var(--line);margin-top:4px;padding-top:6px;font-weight:800"><span>الإجمالي</span><span>${money(o.total)}</span></div></div>
    <div class="acts">
      <a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="https://wa.me/${esc(phoneIntl)}?text=${waText}">أكدي على واتساب</a>
      ${o.status !== 'confirmed' ? `<button class="btn btn-ghost btn-sm" data-oid="${esc(o.id)}" data-ostatus="confirmed">متأكد</button>` : ''}
      ${o.status !== 'delivered' ? `<button class="btn btn-ghost btn-sm" data-oid="${esc(o.id)}" data-ostatus="delivered">اتسلّم</button>` : ''}
      ${o.status !== 'cancelled' ? `<button class="btn btn-ghost btn-sm" data-oid="${esc(o.id)}" data-ostatus="cancelled">إلغاء</button>` : ''}
    </div>
  </div>`;
}

function startPoll() {
  stopPoll();
  state.admin.poll = setInterval(async () => {
    if (state.admin.tab !== 'orders' || !state.admin.pass) return;
    try {
      const rows = await rpc('admin_orders', { p_pass: state.admin.pass });
      const prev = state.admin.orders.map((o) => o.id);
      const fresh = (rows || []).filter((o) => !prev.includes(o.id));
      if (fresh.length) {
        state.admin.orders = rows;
        paintOrders();
        beep();
        toast('طلب جديد وصل — راجعيه تحت', 3500);
      } else if ((rows || []).length !== state.admin.orders.length) {
        state.admin.orders = rows; paintOrders();
      }
    } catch (e) { /* silent */ }
  }, 12000);
}
function stopPoll() { if (state.admin.poll) { clearInterval(state.admin.poll); state.admin.poll = null; } }

function beep() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 880;
    g.gain.value = 0.12;
    o.connect(g); g.connect(ctx.destination);
    o.start();
    o.frequency.setValueAtTime(1180, ctx.currentTime + 0.16);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    o.stop(ctx.currentTime + 0.5);
  } catch (e) { }
}

/* ---------- المنتجات ---------- */
async function loadAdminProducts() {
  try {
    const rows = await rpc('admin_products', { p_pass: state.admin.pass });
    state.admin.products = (rows || []).map(normalizeProduct);
    paintProducts();
  } catch (e) {
    const box = $('#adminBody');
    if (box) box.innerHTML = `<div class="empty"><b>معرفناش نقرأ المنتجات</b>${esc(e.message || '')}</div>`;
  }
}

function paintProducts() {
  const box = $('#adminBody');
  if (!box) return;
  const list = state.admin.products;
  box.innerHTML = `
  <button class="btn btn-primary" id="newProd" style="width:100%;margin-bottom:12px">+ أضيفي منتج جديد</button>
  ${list.length ? list.map((p) => `
    <div class="prod-row">
      <img src="${esc(p.image || 'img/kids-shelves.jpg')}" alt="">
      <div class="pi">
        <b>${esc(p.name)}</b>
        <span>${money(p.price)} · ${esc(catName(p.category))} ${p.available ? '' : '· مش متاح'}</span>
      </div>
      <button class="btn btn-ghost btn-sm" data-edit="${esc(p.id)}">تعديل</button>
    </div>`).join('') : `<div class="empty"><b>مفيش منتجات</b>ابدأي بإضافة أول منتج.</div>`}
  <p class="note">التعديلات بتتحفظ وتظهر للعميل على طول.</p>`;
  $('#newProd') && $('#newProd').addEventListener('click', () => productForm(null));
  $$('[data-edit]').forEach((b) => b.addEventListener('click', () => {
    const p = state.admin.products.find((x) => String(x.id) === b.dataset.edit);
    productForm(p);
  }));
}

function productForm(p) {
  const isNew = !p;
  const item = p || { name: '', category: 'kids', price: '', compare_price: '', sizes: [], description: '', material: '', image: '', available: true, sort: 100 };
  const box = $('#adminBody');
  box.innerHTML = `
  <form id="prodForm" class="block">
    <h3>${isNew ? 'منتج جديد' : 'تعديل: ' + esc(item.name)}</h3>
    <div class="field"><label>اسم المنتج</label><input id="pName" value="${esc(item.name)}"></div>
    <div class="field"><label>القسم</label>
      <select id="pCat">
        <option value="kids" ${item.category === 'kids' ? 'selected' : ''}>أطفال</option>
        <option value="women" ${item.category === 'women' ? 'selected' : ''}>نسائي</option>
        <option value="knit" ${item.category === 'knit' ? 'selected' : ''}>تريكو</option>
      </select>
    </div>
    <div style="display:flex;gap:10px">
      <div class="field" style="flex:1"><label>السعر</label><input id="pPrice" inputmode="decimal" value="${esc(item.price)}"></div>
      <div class="field" style="flex:1"><label>قبل الخصم (اختياري)</label><input id="pCompare" inputmode="decimal" value="${esc(item.compare_price || '')}"></div>
    </div>
    <div class="field"><label>المقاسات (بينهم فاصلة)</label><input id="pSizes" value="${esc((item.sizes || []).join(', '))}" placeholder="2-3 سنوات, 4-5 سنوات"></div>
    <div class="field"><label>الوصف</label><textarea id="pDesc">${esc(item.description || '')}</textarea></div>
    <div class="field"><label>الخامة</label><input id="pMat" value="${esc(item.material || '')}" placeholder="قطن"></div>
    <div class="field"><label>الصورة</label>
      <input id="pImg" value="${esc(item.image || '')}" placeholder="لينك الصورة أو ارفعي صورة">
      <div class="hint">أو ارفعي صورة من الموبايل:</div>
      <input id="pFile" type="file" accept="image/*">
      <div id="pPrev" style="margin-top:8px">${item.image ? `<img src="${esc(item.image)}" style="width:90px;height:110px;border-radius:12px;object-fit:cover">` : ''}</div>
    </div>
    <div class="field"><label><input type="checkbox" id="pAvail" ${item.available ? 'checked' : ''} style="width:auto;margin-inline-end:6px">متاح في المحل</label></div>
    <div style="display:flex;gap:8px">
      <button class="btn btn-primary" type="submit" style="flex:1">حفظ</button>
      <button class="btn btn-ghost" type="button" id="cancelProd">إلغاء</button>
      ${!isNew ? '<button class="btn btn-ghost" type="button" id="delProd" style="color:#C33">مسح</button>' : ''}
    </div>
  </form>`;
  let imgData = item.image || '';
  $('#pFile').addEventListener('change', (ev) => {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    shrinkImage(f, (dataUrl) => {
      imgData = dataUrl;
      $('#pImg').value = '';
      $('#pPrev').innerHTML = `<img src="${dataUrl}" style="width:90px;height:110px;border-radius:12px;object-fit:cover">`;
    });
  });
  $('#pImg').addEventListener('input', () => { imgData = $('#pImg').value.trim(); });
  $('#cancelProd').addEventListener('click', () => { paintProducts(); });
  if (!isNew) $('#delProd').addEventListener('click', async () => {
    if (!confirm('متأكد من مسح المنتج؟')) return;
    try {
      await rpc('admin_delete_product', { p_pass: state.admin.pass, p_id: item.id });
      toast('اتمسح'); loadAdminProducts();
    } catch (e) { toast('ما اتمسحش'); }
  });
  $('#prodForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const payload = {
      id: isNew ? null : item.id,
      name: $('#pName').value.trim(),
      category: $('#pCat').value,
      price: Number($('#pPrice').value) || 0,
      compare_price: Number($('#pCompare').value) || null,
      sizes: $('#pSizes').value.split(',').map((x) => x.trim()).filter(Boolean),
      description: $('#pDesc').value.trim(),
      material: $('#pMat').value.trim(),
      image: imgData || $('#pImg').value.trim(),
      available: $('#pAvail').checked,
    };
    if (!payload.name || !payload.price) { toast('الاسم والسعر مطلوبين'); return; }
    const btn = $('#prodForm button[type=submit]');
    btn.disabled = true; btn.textContent = 'بيتحفظ…';
    try {
      await rpc('admin_save_product', { p_pass: state.admin.pass, p: payload });
      toast('اتحفظ');
      await loadData();
      loadAdminProducts();
    } catch (e) { toast('ما اتحفظش'); btn.disabled = false; btn.textContent = 'حفظ'; }
  });
  window.scrollTo(0, 0);
}

function shrinkImage(file, cb) {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const max = 900;
      let w = img.width, h = img.height;
      if (Math.max(w, h) > max) { const k = max / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      cb(c.toDataURL('image/jpeg', 0.82));
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

/* ---------- الإعدادات ---------- */
async function loadAdminSettings() {
  try {
    const rows = await rpc('admin_settings', { p_pass: state.admin.pass });
    const val = Array.isArray(rows) ? (rows[0] || {}) : (rows || {});
    state.admin.settings = Object.assign({}, state.settings, val || {});
    paintSettings();
  } catch (e) {
    const box = $('#adminBody');
    if (box) box.innerHTML = `<div class="empty"><b>معرفناش نقرأ الإعدادات</b>${esc(e.message || '')}</div>`;
  }
}

function paintSettings() {
  const s = state.admin.settings || state.settings;
  const hours = s.hours || DEFAULT_SETTINGS.hours;
  const box = $('#adminBody');
  box.innerHTML = `
  <form id="setForm">
    <div class="block">
      <h3>بيانات المحل</h3>
      <div class="field"><label>اسم المحل</label><input id="sName" value="${esc(s.store_name)}"></div>
      <div class="field"><label>الاسم بالإنجليزي</label><input id="sNameEn" value="${esc(s.store_name_en)}"></div>
      <div class="field"><label>الوصف المختصر</label><input id="sTag" value="${esc(s.tagline)}"></div>
      <div class="field"><label>التليفون</label><input id="sPhone" inputmode="numeric" value="${esc(s.phone)}"></div>
      <div class="field"><label>واتساب (بصيغة دولية بدون +)</label><input id="sWa" value="${esc(s.whatsapp)}"></div>
      <div class="field"><label>العنوان</label><textarea id="sAddr">${esc(s.address)}</textarea></div>
      <div class="field"><label>لينك فيسبوك</label><input id="sFb" value="${esc(s.facebook || '')}"></div>
    </div>
    <div class="block">
      <h3>الهيرو</h3>
      <div class="field"><label>العنوان</label><input id="sHeroT" value="${esc(s.hero_title)}"></div>
      <div class="field"><label>النص</label><textarea id="sHeroS">${esc(s.hero_sub)}</textarea></div>
      <div class="field"><label>رسالة لما المحل يكون مقفول</label><textarea id="sClosed">${esc(s.closed_note)}</textarea></div>
    </div>
    <div class="block">
      <h3>مواعيد العمل</h3>
      ${DAYS.map((d, i) => {
        const h = hours[i] || { open: '12:00', close: '23:00', closed: false };
        return `<div class="hours-row">
          <span class="d">${d}</span>
          <input type="time" data-open="${i}" value="${esc(h.open || '12:00')}">
          <input type="time" data-close="${i}" value="${esc(h.close || '23:00')}">
          <label class="off"><input type="checkbox" data-closed="${i}" ${h.closed ? 'checked' : ''} style="width:auto"> مقفول</label>
        </div>`;
      }).join('')}
    </div>
    <div class="block">
      <h3>كود الدخول</h3>
      <div class="field"><label>كود جديد (سيبيه فاضي لو مش عايز تغيّره)</label><input id="sPass" inputmode="numeric" placeholder="••••••"></div>
    </div>
    <button class="btn btn-primary" type="submit" style="width:100%">حفظ الإعدادات</button>
  </form>`;
  $('#setForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const newHours = {};
    for (let i = 0; i < 7; i++) {
      const o = $(`[data-open="${i}"]`), c = $(`[data-close="${i}"]`), cl = $(`[data-closed="${i}"]`);
      newHours[i] = { open: o.value || '12:00', close: c.value || '23:00', closed: cl.checked };
    }
    const payload = {
      store_name: $('#sName').value.trim(),
      store_name_en: $('#sNameEn').value.trim(),
      tagline: $('#sTag').value.trim(),
      phone: $('#sPhone').value.trim(),
      whatsapp: $('#sWa').value.trim(),
      address: $('#sAddr').value.trim(),
      facebook: $('#sFb').value.trim(),
      hero_title: $('#sHeroT').value.trim(),
      hero_sub: $('#sHeroS').value.trim(),
      closed_note: $('#sClosed').value.trim(),
      hours: newHours,
    };
    const np = $('#sPass').value.trim();
    if (np) payload.admin_pass = np;
    const btn = $('#setForm button[type=submit]');
    btn.disabled = true; btn.textContent = 'بيتحفظ…';
    try {
      await rpc('admin_save_settings', { p_pass: state.admin.pass, p: payload });
      if (np) { state.admin.pass = np; sessionStorage.setItem('ks_admin', np); }
      await loadData();
      toast('اتحفظ');
      btn.disabled = false; btn.textContent = 'حفظ الإعدادات';
    } catch (e) { toast('ما اتحفظش'); btn.disabled = false; btn.textContent = 'حفظ الإعدادات'; }
  });
}

/* ============================================================
   Boot
   ============================================================ */
async function boot() {
  app.innerHTML = topbarHTML() + `<main class="wrap"><div class="skel" style="margin-top:16px"></div><div class="skel" style="margin-top:12px;height:200px"></div></main>`;
  await loadData();
  if (state.dbError && !CFG.supabaseUrl) {
    app.innerHTML = topbarHTML() + `<main class="wrap"><div class="empty" style="margin-top:16px"><b>قاعدة البيانات مش متوصلة</b>لسه محتاجة ربط.</div></main>`;
    return;
  }
  render();
}

window.addEventListener('hashchange', () => { stopPoll(); render(); window.scrollTo(0, 0); });
document.addEventListener('DOMContentLoaded', boot);
if (document.readyState !== 'loading') boot();
