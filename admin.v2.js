/* ============================================================
   كيدز ستور — ديرمواس : صفحة الإدارة (ملف مستقل عن المتجر)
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
    0: { open: '12:00', close: '23:00', closed: false },
    1: { open: '12:00', close: '23:00', closed: false },
    2: { open: '12:00', close: '23:00', closed: false },
    3: { open: '12:00', close: '23:00', closed: false },
    4: { open: '12:00', close: '23:00', closed: false },
    5: { open: '14:00', close: '23:30', closed: false },
    6: { open: '12:00', close: '23:00', closed: false },
  },
};

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const STATUS_LABEL = { new: 'جديد', confirmed: 'متأكد', delivered: 'اتسلّم', cancelled: 'ملغي' };

const state = {
  settings: Object.assign({}, DEFAULT_SETTINGS),
  admin: { pass: sessionStorage.getItem('ks_admin') || '', tab: 'orders', orders: [], products: [], newIds: {}, poll: null, lastCheck: 0 },
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (Math.round(Number(n) || 0)).toLocaleString('en-US') + ' ج.م';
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

function normalizeProduct(p) {
  let sizes = p.sizes;
  if (typeof sizes === 'string') { try { sizes = JSON.parse(sizes); } catch (e) { sizes = sizes.split(','); } }
  if (!Array.isArray(sizes)) sizes = [];
  return Object.assign({}, p, { sizes: sizes.filter(Boolean), available: p.available !== false });
}

function catName(k){ return ({kids:'أطفال',women:'نسائي',knit:'تريكو'})[k] || k || ''; }

function logoSVG() {
  return `<svg viewBox="0 0 48 48" width="26" height="26" aria-hidden="true"><path d="M14 18a10 10 0 0 1 20 0" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><path d="M10 20h28l-2.6 18.2a4 4 0 0 1-4 3.3H16.6a4 4 0 0 1-4-3.3L10 20z" fill="#fff" opacity=".95"/><circle cx="19" cy="27" r="1.7" fill="#FF6B5A"/><circle cx="29" cy="27" r="1.7" fill="#FF6B5A"/><path d="M19 33c1.6 2 8.4 2 10 0" fill="none" stroke="#FF6B5A" stroke-width="2.4" stroke-linecap="round"/></svg>`;
}

function icon(name) {
  const P = {
    bag: '<path d="M6 8h12l-1 12H7L6 8z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    wa: '<path d="M20 12a8 8 0 0 1-11.7 7.1L4 20l1-4.1A8 8 0 1 1 20 12z"/>',
    phone: '<path d="M7 4h3l2 4-2 2a12 12 0 0 0 6 6l2-2 4 2v3a2 2 0 0 1-2 2A16 16 0 0 1 5 6a2 2 0 0 1 2-2z"/>',
    check: '<path d="M5 12l4 4 8-8"/>',
    trash: '<path d="M6 7h12M9 7V5h6v2M8 7l1 12h6l1-12"/>',
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;
}

async function loadSettings() {
  try {
    const rows = await api('/rest/v1/settings?select=*');
    const row = (rows || []).find((r) => r.key === 'store');
    const s = Object.assign({}, DEFAULT_SETTINGS, (row && row.value) || {});
    if (!s.hours) s.hours = DEFAULT_SETTINGS.hours;
    state.settings = s;
  } catch (e) { state.settings = Object.assign({}, DEFAULT_SETTINGS); }
}

async function loadData() { await loadSettings(); }

function topbarHTML() {
  const s = state.settings;
  return `
  <header class="topbar"><div class="wrap topbar-in">
    <a class="brand" href="index.html">
      <span class="brand-mark">${logoSVG()}</span>
      <span class="brand-txt"><b>${esc(s.store_name)}</b><span>لوحة الإدارة</span></span>
    </a>
    <div class="top-actions"><a class="icon-btn" href="index.html" aria-label="المتجر">${icon('back')}</a></div>
  </div></header>`;
}

function render() {
  const view = state.admin.pass ? adminShell() : adminLogin();
  app.innerHTML = topbarHTML() + `<main class="wrap">${view.main}</main>`;
  if (view.after) view.after();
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
      <div class="field"><input id="pass" class="pass-in" type="password" inputmode="text" autocapitalize="none" spellcheck="false" placeholder="كود الدخول" autocomplete="current-password"></div>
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
  <div class="page-head">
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
  }, 5000);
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
      <div class="field"><label>كود جديد (سيبيه فاضي لو مش عايز تغيّره)</label><input id="sPass" inputmode="text" autocapitalize="none" spellcheck="false" placeholder="كود جديد"></div>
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

/* ---------------- boot ---------------- */
const app = document.getElementById('app');
async function boot() {
  app.innerHTML = topbarHTML() + `<main class="wrap"><div class="skel" style="margin-top:16px"></div></main>`;
  await loadSettings();
  render();
}
document.addEventListener('DOMContentLoaded', boot);
if (document.readyState !== 'loading') boot();
