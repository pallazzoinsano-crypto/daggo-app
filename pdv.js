(() => {
  'use strict';

  // =====================================================================
  // Constantes e estado
  // =====================================================================
  const TOKEN_KEY = 'daggo:pdvToken';
  const CART_KEY = 'daggo:pdvCart';
  const PENDING_KEY = 'daggo:pdvPending';
  const CACHE_KEY = 'daggo:pdvCatalog';
  const CUSTOMER_KEY = 'daggo:pdvCustomer';
  const CUSTOMERS_CACHE_KEY = 'daggo:pdvCustomersCache'; // Novo cache
  const VIEW_KEY = 'daggo:pdvView';
  const SELLER_KEY = 'daggo:pdvSeller';
  const SELLER_TOKEN_KEY = 'daggo:pdvSellerToken';
  const SELLER_SESSION_KEY = 'daggo:pdvSellerSession';
  const OPERATOR_KEY = 'daggo:pdvOperator';
  const REMEMBER_SELLER_KEY = 'daggo:pdvRememberSeller';
  const REMEMBER_ADMIN_KEY = 'daggo:pdvRememberAdmin';

  const $ = (id) => document.getElementById(id);

  const PAY_METHODS = {
    dinheiro: { label: 'Dinheiro', icon: 'payments', sub: 'Troco automático' },
    cheque: { label: 'Cheque', icon: 'receipt_long', sub: 'Cheque à vista ou pré-datado' },
    boleto: { label: 'Boleto bancário', icon: 'request_quote', sub: 'Gera boleto para pagamento' },
    credito_loja: { label: 'Crédito / Devolução', icon: 'swap_horiz', sub: 'Crédito de troca ou devolução' },
    cartao_debito: { label: 'Cartão de Débito', icon: 'credit_card', sub: 'Débito à vista' },
    cartao_credito: { label: 'Cartão de Crédito', icon: 'credit_card', sub: 'À vista ou parcelado' },
    pix_m: { label: 'PIX (M)', icon: 'qr_code_scanner', sub: 'PIX pela maquininha / link' },
    pix: { label: 'PIX', icon: 'qr_code_2', sub: 'Gera QR Code para pagamento' },
    pix_pos: { label: 'PIX (POS)', icon: 'point_of_sale', sub: 'PIX pelo terminal' },
    transferencia: { label: 'Transferência', icon: 'account_balance', sub: 'TED / transferência bancária' },
    vale: { label: 'Vale-presente', icon: 'card_giftcard', sub: 'Vale ou cupom' },
    crediario: { label: 'Crediário', icon: 'receipt_long', sub: 'Carteira própria (parcelado)' },
    a_prazo: { label: 'A prazo', icon: 'event_available', sub: 'Gera 1 boleto com prazo em dias' },
    pontos: { label: 'Pontos / Fidelidade', icon: 'card_giftcard', sub: 'Resgate de pontos' },
    outro: { label: 'Outro', icon: 'more_horiz', sub: 'Outra forma de recebimento' }
  };
  const PAY_MAIN = ['pix', 'boleto', 'a_prazo'];
  const PAY_EXTRA = [];
  const PAY_ORDER = [...PAY_MAIN, ...PAY_EXTRA];
  const PAY_ICON = Object.fromEntries(Object.keys(PAY_METHODS).map((k) => [k, PAY_METHODS[k].icon]));
  // Mesmo valor usado pelo ERP em fiscalDocs/invoiceSeries (ex.: "NFC-e").
  const NFCE_KIND = 'NFC-e';
  const isNfceKind = (k) => norm(k) === 'nfc-e' || norm(k) === 'nfce';

  function emptyInfo() {
    return {
      storeName: 'Daggo Química', groups: [], priceTables: [], sellers: [],
      loyaltyConfig: { enabled: false, pointsPerReal: 0, cashbackPct: 0, expiryDays: 0, minRedeem: 0 },
      loyaltyEvents: []
    };
  }

  function normalizeView(v) {
    return ['1', '2', '3'].includes(String(v)) ? String(v) : '3';
  }

  const cached = loadCache();
  const state = {
    token: localStorage.getItem(TOKEN_KEY) || '',
    catalog: cached.products,
    catalogRaw: [],
    catalogReady: cached.products.length > 0,
    catalogLoading: true,
    catalogError: '',
    cacheAt: cached.at || 0,
    erpInfo: cached.info || emptyInfo(),
    erpOnline: false,
    erpError: '',
    erpAuthOk: null,
    // Comeca com carrinho vazio ao abrir o PDV (evita itens antigos reaparecendo).
    cart: [],
    customer: loadCustomer(),
    seller: localStorage.getItem(SELLER_KEY) || '',
    sellerToken: localStorage.getItem(SELLER_TOKEN_KEY) || '',
    sellerSession: loadSellerSession(),
    loggingIn: false,
    priceTable: '',
    viewMode: normalizeView(localStorage.getItem(VIEW_KEY)),
    category: null,
    screen: 'home',
    prevScreen: 'home',
    payments: [],
    showAllPay: false,
    pd: null,
    salesDate: todaySP(),
    sales: [],
    resumo: null,
    fiscalBySale: {},
    pendingSales: loadPending(),
    lastSale: null,
    expandedSales: new Set(),
    customers: loadCustomersCache(),
    customersLoaded: false,
    selectedCustIdx: -1,
    saving: false,
    savingClosing: false,
    syncingPending: false,
    scan: { active: false, stream: null, timer: null, detector: null, lastCode: '', lastAt: 0 },
    closingDate: todaySP(),
    closingData: null
  };

  let salesSeq = 0;
  let custLoadSeq = 0;
  let confirmResolver = null;
  let wedgeBuf = '';
  let wedgeAt = 0;
  let wedgeTimer = null;

  // =====================================================================
  // Utilidades
  // =====================================================================
  function todaySP() {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    } catch {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
  }

  function money(value) {
    return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function round3(n) { return Math.round((Number(n) || 0) * 1000) / 1000; }
  function uid() { try { if (crypto?.randomUUID) return crypto.randomUUID(); } catch { /* fallback abaixo */ } return Date.now().toString(36) + Math.random().toString(36).slice(2, 12); }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function norm(v) {
    return String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  }

  function fmtQty(n) {
    const num = Number(n) || 0;
    return num.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  }

  function fmtPhone(raw) {
    const d = String(raw || '').replace(/\D/g, '');
    if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return String(raw || '').trim();
  }

  function formatDateTime(iso) {
    try {
      return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch { return String(iso || ''); }
  }

  function formatTime(iso) {
    try {
      return new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
    } catch { return ''; }
  }

  function payLabel(metodo) {
    return PAY_METHODS[metodo]?.label || String(metodo || 'Outro');
  }

  function payIcon(metodo) {
    return PAY_METHODS[metodo]?.icon || 'payments';
  }

  function readNum(el) {
    if (!el) return 0;
    const raw = String(el.value ?? '').replace(',', '.').trim();
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function apiBase() {
    if (window.DAGGO_SERVER) return String(window.DAGGO_SERVER).replace(/\/+$/, '');
    if (window.location.protocol === 'file:') return 'http://localhost:3109';
    return window.location.origin;
  }

  function hasAdminAuth() { return !!state.token; }
  function hasSellerAuth() { return !state.token && !!state.sellerToken; }
  function hasPdvAuth() { return hasAdminAuth() || hasSellerAuth(); }
  function accessHeaders(extra = {}) {
    const headers = { ...extra };
    if (state.token) headers['x-admin-token'] = state.token;
    else if (state.sellerToken) headers['x-seller-token'] = state.sellerToken;
    return headers;
  }

  async function lookupCepRaw(cep) {
    const digits = String(cep || '').replace(/\D/g, '');
    if (digits.length !== 8) return null;
    const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
    if (!res.ok) throw new Error('Falha ao consultar CEP.');
    const data = await res.json();
    if (data && data.erro) return null;
    return {
      cep: data.cep || digits,
      address: data.logradouro || '',
      neighborhood: data.bairro || '',
      city: data.localidade || '',
      state: data.uf || '',
      complement: data.complemento || ''
    };
  }

  async function api(path, options = {}) {
    const headers = accessHeaders(options.headers || {});
    if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    const res = await fetch(apiBase() + path, { ...options, headers });
    const data = await res.json().catch(() => null);
    
    // Se for clientes, cacheia
    if (res.ok && path === '/api/customers' && data && Array.isArray(data.customers)) {
      saveCustomersCache(data.customers);
    }

    if (!res.ok) {
      const msg = data?.error || `Erro ${res.status}`;
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  // =====================================================================
  // Persistência local
  // =====================================================================
  function loadCart() {
    try {
      const raw = localStorage.getItem(CART_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((it) => it && typeof it.nome === 'string').map((it) => ({
        id: String(it.id || uid()),
        code: String(it.code || ''),
        nome: it.nome,
        qtd: Number(it.qtd) > 0 ? round3(it.qtd) : 1,
        precoUnit: Math.max(0, Number(it.precoUnit) || 0),
        manual: !!it.manual,
        step: Number(it.step) > 0 ? Number(it.step) : 1
      }));
    } catch { return []; }
  }

  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(state.cart)); } catch { /* ignore */ }
  }

  function loadCustomer() {
    try {
      const raw = localStorage.getItem(CUSTOMER_KEY);
      const c = raw ? JSON.parse(raw) : null;
      if (!c || !c.nome) return null;
      const nome = String(c.nome).trim();
      if (nome.toLowerCase() === 'consumidor final') return null;
      return { nome: nome.slice(0, 120), telefone: String(c.telefone || '').slice(0, 30) };
    } catch { return null; }
  }

  function loadPending() {
    try {
      const raw = localStorage.getItem(PENDING_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((p) => p && p.localId && p.payload) : [];
    } catch { return []; }
  }

  function saveCustomersCache(customers) {
    try { localStorage.setItem(CUSTOMERS_CACHE_KEY, JSON.stringify(customers)); } catch { /* ignore */ }
  }

  function loadCustomersCache() {
    try {
      const raw = localStorage.getItem(CUSTOMERS_CACHE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  }

  function savePending() {
    try { localStorage.setItem(PENDING_KEY, JSON.stringify(state.pendingSales)); } catch { /* ignore */ }
  }

  function loadCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || !Array.isArray(parsed.products)) return { products: [], info: null, at: 0 };
      const info = parsed.info && typeof parsed.info === 'object' ? parsed.info : null;
      if (info) {
        info.groups = Array.isArray(info.groups) ? info.groups : [];
        info.priceTables = Array.isArray(info.priceTables) ? info.priceTables : [];
        info.sellers = Array.isArray(info.sellers) ? info.sellers : [];
        info.storeName = info.storeName || 'Daggo Química';
      }
      return { products: parsed.products.filter((p) => p && p.name), info, at: Number(parsed.at) || 0 };
    } catch { return { products: [], info: null, at: 0 }; }
  }

  function loadSellerSession() {
    try {
      const raw = localStorage.getItem(SELLER_SESSION_KEY);
      const s = raw ? JSON.parse(raw) : null;
      return s && s.name ? { id: String(s.id || ''), name: String(s.name || '').slice(0, 120) } : null;
    } catch { return null; }
  }

  function setSellerSession(seller) {
    if (!seller || !seller.name) return;
    state.sellerSession = { id: String(seller.id || ''), name: String(seller.name).trim().slice(0, 120) };
    state.seller = state.sellerSession.name;
    try { localStorage.setItem(SELLER_SESSION_KEY, JSON.stringify(state.sellerSession)); } catch { /* ignore */ }
  }

  function saveCache() {
    state.cacheAt = Date.now();
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        products: state.catalog,
        info: state.erpInfo,
        at: state.cacheAt
      }));
    } catch { /* ignore */ }
  }

  // =====================================================================
  // Toasts, modais, confirmação
  // =====================================================================
  function toast(message, type = 'info', icon) {
    const wrap = $('toastWrap');
    if (!wrap) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (type || 'info');
    const ic = icon || (type === 'success' ? 'check_circle' : type === 'error' ? 'error' : 'info');
    el.innerHTML = `<span class="mi">${ic}</span><span>${escapeHtml(message)}</span>`;
    wrap.appendChild(el);
    while (wrap.children.length > 3) wrap.removeChild(wrap.firstChild);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity .2s';
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  function refreshLock() {
    const any = document.querySelector('.modal.open')
      || $('cartOverlay')?.classList.contains('open')
      || $('drawer')?.classList.contains('open')
      || !!($('loginGate') && !$('loginGate').hidden);
    document.body.classList.toggle('lock', !!any);
  }

  function openModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
    refreshLock();
  }

  function closeModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    refreshLock();
  }

  function anyModalOpen() {
    return !!document.querySelector('.modal.open');
  }

  function askConfirm({ title = 'Confirmar', text = '', okLabel = 'Confirmar', danger = true } = {}) {
    $('confirmTitle').textContent = title;
    $('confirmText').textContent = text;
    $('btnConfirmOk').textContent = okLabel;
    $('btnConfirmOk').classList.toggle('danger', !!danger);
    $('btnConfirmCancel').textContent = 'Cancelar';
    openModal('confirmModal');
    return new Promise((resolve) => { confirmResolver = resolve; });
  }

  function resolveConfirm(value) {
    closeModal('confirmModal');
    const r = confirmResolver;
    confirmResolver = null;
    if (r) r(!!value);
  }

  // =====================================================================
  // Navegação, drawer e carrinho (overlay)
  // =====================================================================
  function showScreen(name) {
    if (name === 'payment' && (state.screen === 'home' || state.screen === 'category')) state.prevScreen = state.screen;
    state.screen = name;
    const app = $('app');
    if (app) app.setAttribute('data-screen', name);
    document.querySelectorAll('.screen').forEach((sec) => {
      sec.classList.toggle('active', sec.id === 'screen-' + name);
    });
    if (name !== 'home' && name !== 'category') stopScan();
    if ($('topbarTitle')) $('topbarTitle').textContent = screenTitle();
    renderChrome();
    try { window.scrollTo(0, 0); } catch { /* ignore */ }
  }

  function openDrawer() {
    $('drawer').classList.add('open');
    $('drawer').setAttribute('aria-hidden', 'false');
    $('drawerBackdrop').classList.add('open');
    renderChrome();
    refreshLock();
  }

  function closeDrawer() {
    $('drawer').classList.remove('open');
    $('drawer').setAttribute('aria-hidden', 'true');
    $('drawerBackdrop').classList.remove('open');
    refreshLock();
  }

  function openCart() {
    $('cartOverlay').classList.add('open');
    $('cartOverlay').setAttribute('aria-hidden', 'false');
    renderCart();
    refreshLock();
  }

  function closeCart() {
    $('cartOverlay').classList.remove('open');
    $('cartOverlay').setAttribute('aria-hidden', 'true');
    refreshLock();
  }

  // =====================================================================
  // Catálogo + ERP (grupos, estoque, promoção, atacado, tabelas de preço)
  // =====================================================================
  function extractInfo(erp) {
    const sellers = [];
    for (const s of (erp?.sellers || [])) {
      if (s && s.name && s.active !== false) {
        const n = String(s.name).trim();
        if (n && !sellers.includes(n)) sellers.push(n);
      }
    }
    for (const u of (erp?.users || [])) {
      if (u && u.name && u.active !== false) {
        const n = String(u.name).trim();
        if (n && !sellers.includes(n)) sellers.push(n);
      }
    }
    return {
      storeName: erp?.settings?.storeName || 'Daggo Química',
      groups: (erp?.groups || []).filter((g) => g && g.id && g.active !== false).map((g) => ({ id: String(g.id), name: String(g.name || 'Grupo') })),
      priceTables: (erp?.priceTables || []).filter((t) => t && t.active !== false && t.name).map((t) => ({
        name: String(t.name),
        calcType: String(t.calcType || 'percentual'),
        percent: Number(t.percent) || 0,
        items: Array.isArray(t.items) ? t.items.map((x) => String(x)) : []
      })),
      sellers,
      loyaltyConfig: (() => {
        const lc = erp?.loyaltyConfig || {};
        return {
          enabled: lc.enabled === true,
          pointsPerReal: Math.max(0, Number(lc.pointsPerReal) || 0),
          cashbackPct: Math.max(0, Number(lc.cashbackPct) || 0),
          expiryDays: Math.max(0, Number(lc.expiryDays) || 0),
          minRedeem: Math.max(0, Number(lc.minRedeem) || 0)
        };
      })(),
      loyaltyEvents: Array.isArray(erp?.loyaltyEvents)
        ? erp.loyaltyEvents.filter(Boolean).map((ev) => ({
            id: String(ev.id || ''),
            date: String(ev.date || ''),
            customer: String(ev.customer || ''),
            type: String(ev.type || 'acumulo'),
            points: Number(ev.points) || 0,
            saleId: String(ev.saleId || ''),
            note: String(ev.note || '')
          }))
        : []
    };
  }

  function makeDefaultProduct(c) {
    return {
      code: String(c.code || ''), name: String(c.name || 'Produto'), price: round2(c.price), active: true, inCatalog: true,
      stock: 0, hasStock: false, minStock: 0, promoPrice: 0, wholesalePrice: 0, wholesaleMinQty: 0, cost: 0,
      groupId: '', groupName: '', brandName: '', unit: 'Un', type: 'simples', image: String(c.image || '')
    };
  }

  function mergeCatalog(rawList, erp) {
    const extras = Array.isArray(erp?.products) ? erp.products : [];
    const groups = Array.isArray(erp?.groups) ? erp.groups : [];
    const brands = Array.isArray(erp?.brands) ? erp.brands : [];
    const units = Array.isArray(erp?.productUnits) ? erp.productUnits : [];
    const byCode = new Map();
    const byName = new Map();
    const hiddenCodes = new Set();
    const hiddenNames = new Set();
    for (const ex of extras) {
      if (!ex) continue;
      if (ex.productionStock === true) {
        const c = norm(ex.code || ''); if (c) hiddenCodes.add(c);
        const n = norm(ex.name || ''); if (n) hiddenNames.add(n);
      }
      if (ex.code) byCode.set(norm(ex.code), ex);
      if (ex.name) byName.set(norm(ex.name), ex);
    }
    const isProductionStock = (item) => {
      if (!item) return false;
      if (item.productionStock === true) return true;
      const c = norm(item.code || ''); const n = norm(item.name || '');
      return Boolean((c && hiddenCodes.has(c)) || (n && hiddenNames.has(n)));
    };
    const used = new Set();
    const build = (base, ex, inCatalog) => {
      if (ex) used.add(ex);
      const group = ex?.groupId ? groups.find((g) => g && String(g.id) === String(ex.groupId)) : null;
      const brand = ex?.brandId ? brands.find((b) => b && String(b.id) === String(ex.brandId)) : null;
      const unitRec = ex?.unitId ? units.find((u) => u && String(u.id) === String(ex.unitId)) : null;
      const unit = unitRec ? (unitRec.abbr || unitRec.abbreviation || unitRec.symbol || unitRec.code || unitRec.name || 'Un') : 'Un';
      const price = round2(base.price);
      const promoRaw = round2(ex?.promoPrice);
      const promoPrice = promoRaw > 0 && promoRaw < price ? promoRaw : 0;
      return {
        code: String(base.code || ex?.code || ''), name: String(base.name || ex?.name || 'Produto'),
        price, active: base.active !== false && ex?.active !== false, inCatalog: !!inCatalog,
        stock: round2(ex?.stock), hasStock: !!ex, minStock: round2(ex?.minStock),
        promoPrice, wholesalePrice: round2(ex?.wholesalePrice), wholesaleMinQty: round2(ex?.wholesaleMinQty),
        cost: round2(ex?.cost), groupId: String(ex?.groupId || ''), groupName: String(group?.name || ''),
        brandName: String(brand?.name || ''), unit: String(unit || 'Un'), type: ex?.type || 'simples',
        image: String(base.image || ex?.image || '')
      };
    };
    const out = [];
    for (const p of rawList) {
      if (!p || !p.name) continue;
      if (isProductionStock(p)) continue;
      const ex = (p.code && byCode.get(norm(p.code))) || byName.get(norm(p.name)) || null;
      if (isProductionStock(ex)) continue;
      out.push(build(p, ex, true));
    }
    for (const ex of extras) {
      if (!ex || !ex.name || used.has(ex)) continue;
      if (isProductionStock(ex)) continue;
      out.push(build({ code: ex.code || '', name: ex.name, price: ex.price, active: ex.active !== false }, ex, false));
    }
    return out.filter((p) => p.active !== false && p.name);
  }

  function applyCatalogToExisting(rawList) {
    const prev = new Map();
    for (const p of state.catalog) prev.set(norm(p.code) || ('n:' + norm(p.name)), p);
    const seen = new Set();
    const out = [];
    for (const c of rawList) {
      if (c.active === false) continue;
      const key = norm(c.code) || ('n:' + norm(c.name));
      const old = prev.get(key);
      seen.add(key);
      if (old) out.push({ ...old, price: round2(c.price), active: true, image: String(c.image || old.image || '') });
      else out.push(makeDefaultProduct(c));
    }
    for (const p of state.catalog) {
      const key = norm(p.code) || ('n:' + norm(p.name));
      if (!seen.has(key) && p.inCatalog === false) out.push(p);
    }
    return out;
  }

  async function refreshData(opts = {}) {
    const had = state.catalog.length > 0;
    state.catalogLoading = true;
    if (!had) {
      state.catalogError = '';
      if (state.screen === 'home') renderHome();
    }
    const sellerMode = !state.token && !!state.sellerToken;
    const [catRes, erpRes] = await Promise.allSettled([
      api('/api/catalog'),
      state.token ? api('/api/erp') : (sellerMode ? api('/api/seller/data') : Promise.resolve(null))
    ]);
    state.catalogLoading = false;
    let ok = false;
    const handleAuthFailure = () => {
      state.erpAuthOk = false;
      state.erpError = sellerMode ? 'Código de vendedor inválido' : 'Token inválido';
      if (sellerMode) {
        clearSellerSession(false);
        showLogin('Seu código de vendedor não é mais válido ou o vendedor foi desativado. Entre novamente com seu código.');
      } else if (state.token && state.erpAuthOk !== false && !opts.silent) {
        toast('Token de administração inválido. Confira nas configurações.', 'error', 'key');
      }
    };
    if (catRes.status === 'fulfilled') {
      ok = true;
      const rawList = Array.isArray(catRes.value?.produtos) ? catRes.value.produtos : [];
      state.catalogRaw = rawList.map((p) => ({
        code: String(p?.code || ''), name: String(p?.name || ''), price: Number(p?.price) || 0, active: p?.active !== false,
        image: String(p?.image || '')
      }));
      if (erpRes.status === 'fulfilled' && erpRes.value) {
        if (sellerMode && erpRes.value.seller?.name) setSellerSession(erpRes.value.seller);
        const erpObj = sellerMode ? (erpRes.value.erp || {}) : erpRes.value;
        state.erpInfo = extractInfo(erpObj);
        state.erpOnline = true;
        state.erpError = '';
        state.erpAuthOk = true;
        state.catalog = mergeCatalog(state.catalogRaw, erpObj);
        saveCache();
      } else if (!hasPdvAuth()) {
        state.erpInfo = emptyInfo();
        state.erpOnline = false;
        state.erpError = '';
        state.erpAuthOk = null;
        state.catalog = mergeCatalog(state.catalogRaw, null);
        saveCache();
      } else {
        const err = erpRes.status === 'rejected' ? erpRes.reason : null;
        const unauth = !!(err && (err.status === 401 || err.status === 403));
        if (unauth) { handleAuthFailure(); return false; }
        state.erpError = sellerMode ? 'Acesso do vendedor indisponível' : 'ERP indisponível';
        state.erpOnline = false;
        if (sellerMode) state.erpInfo = emptyInfo();
        state.catalog = applyCatalogToExisting(state.catalogRaw);
      }
      state.catalogError = '';
      state.catalogReady = true;
    } else {
      const err = catRes.reason;
      state.catalogError = err?.message || 'Falha ao carregar o catálogo.';
      if (hasPdvAuth() && erpRes.status === 'rejected') {
        const e2 = erpRes.reason;
        if (e2 && (e2.status === 401 || e2.status === 403)) {
          handleAuthFailure();
          return false;
        }
      }
    }
    recalcCartPrices();
    saveCart();
    renderSelects();
    renderCart();
    renderChrome();
    if (state.screen === 'home') renderHome();
    else if (state.screen === 'category') renderCategory();
    else if (state.screen === 'payment') renderPaymentScreen();
    return ok;
  }

  function priceTableByName(name) {
    if (!name) return null;
    return (state.erpInfo.priceTables || []).find((t) => t.name === name) || null;
  }

  function adjustedUnitPrice(prod, qty, tableName) {
    if (!prod) return null;
    let price = Number(prod.price) || 0;
    if (prod.promoPrice > 0 && prod.promoPrice < price) price = prod.promoPrice;
    if (prod.wholesalePrice > 0 && prod.wholesaleMinQty > 0 && Number(qty) >= prod.wholesaleMinQty) {
      price = Math.min(price, prod.wholesalePrice);
    }
    const t = priceTableByName(tableName);
    if (t && Number(t.percent)) {
      const only = (t.items || []).map(norm).filter(Boolean);
      const applies = !only.length || only.includes(norm(prod.code)) || only.includes(norm(prod.name));
      if (applies) {
        const pct = Number(t.percent) || 0;
        if (t.calcType === 'desconto') price = price * (1 - pct / 100);
        else if (t.calcType === 'margem') { if (prod.cost > 0) price = prod.cost * (1 + pct / 100); }
        else price = price * (1 + pct / 100);
      }
    }
    return Math.max(0, round2(price));
  }

  function findByCode(code, name) {
    const c = norm(code);
    const n = norm(name);
    if (c) {
      const byCode = state.catalog.find((p) => norm(p.code) === c);
      if (byCode) return byCode;
    }
    if (!n) return null;
    return state.catalog.find((p) => norm(p.name) === n) || null;
  }

  function unitStep(prod) {
    return /^(kg|quilo|quilos|g|grama|gramas|l|litro|litros|m|mt|metro|metros)$/i.test(String(prod?.unit || '').trim()) ? 0.1 : 1;
  }

  function recalcLinePrice(item) {
    if (!item || item.manual) return;
    const prod = findByCode(item.code, item.nome);
    if (!prod) return;
    const price = adjustedUnitPrice(prod, item.qtd, state.priceTable);
    if (price != null) item.precoUnit = price;
    item.step = unitStep(prod);
  }

  function recalcCartPrices() {
    for (const item of state.cart) recalcLinePrice(item);
  }

  // =====================================================================
  // Carrinho
  // =====================================================================
  function pulseFab() {
    const fab = $('cartFab');
    if (!fab) return;
    fab.classList.remove('pulse');
    void fab.offsetWidth;
    fab.classList.add('pulse');
  }

  function addProduct(prod, qty = 1) {
    if (!prod) return;
    const existing = state.cart.find((it) => !it.manual && norm(it.code) === norm(prod.code) && norm(it.nome) === norm(prod.name));
    if (existing) {
      existing.qtd = round3((Number(existing.qtd) || 0) + qty);
      recalcLinePrice(existing);
    } else {
      state.cart.push({
        id: uid(), code: prod.code || '', nome: prod.name, qtd: round3(qty),
        precoUnit: adjustedUnitPrice(prod, qty, state.priceTable) ?? round2(prod.price),
        manual: false, step: unitStep(prod)
      });
    }
    saveCart();
    renderCart();
    pulseFab();
    if (prod.hasStock && Number(prod.stock) <= 0) toast(`Atenção: "${prod.name}" está sem estoque no ERP.`, 'info', 'warning');
  }

  function addManual({ nome, qtd, precoUnit }) {
    const name = String(nome || '').trim();
    const qty = round3(qtd);
    const price = round2(precoUnit);
    if (!name || !(qty > 0)) return;
    const existing = state.cart.find((it) => it.manual && norm(it.nome) === norm(name) && Number(it.precoUnit) === price);
    if (existing) existing.qtd = round3((Number(existing.qtd) || 0) + qty);
    else state.cart.push({ id: uid(), code: '', nome: name, qtd: qty, precoUnit: price, manual: true, step: 1 });
    saveCart();
    renderCart();
    pulseFab();
    toast(`${name} adicionado ao pedido.`, 'success', 'add_shopping_cart');
  }

  function updateQty(id, dir) {
    const item = state.cart.find((it) => it.id === id);
    if (!item) return;
    const step = item.manual ? 1 : (Number(item.step) > 0 ? Number(item.step) : 1);
    const next = round3((Number(item.qtd) || 0) + dir * step);
    if (next <= 0) {
      state.cart = state.cart.filter((it) => it.id !== id);
    } else {
      item.qtd = next;
      recalcLinePrice(item);
    }
    saveCart();
    renderCart();
  }

  function removeCartItem(id) {
    state.cart = state.cart.filter((it) => it.id !== id);
    saveCart();
    renderCart();
  }

  function setCartQty(id, qty) {
    const item = state.cart.find((it) => it.id === id);
    if (!item) return;
    const next = round3(qty);
    if (!(next > 0)) {
      state.cart = state.cart.filter((it) => it.id !== id);
    } else {
      item.qtd = next;
      recalcLinePrice(item);
    }
    saveCart();
    renderCart();
  }

  function clearCartState() {
    state.cart = [];
    state.payments = [];
    state.pd = null;
    state.pendingCharge = null;
    state.payInstallments = 1;
    saveCart();
    if ($('discountInput')) $('discountInput').value = '0';
    if ($('freightInput')) $('freightInput').value = '0';
    if ($('saleNote')) $('saleNote').value = '';
    applyCustomer(null);
    renderCart();
  }

  function cartTotals() {
    const subtotal = round2(state.cart.reduce((sum, it) => sum + (Number(it.qtd) || 0) * (Number(it.precoUnit) || 0), 0));
    const discount = round2(Math.min(subtotal, readNum($('discountInput'))));
    const freight = round2(readNum($('freightInput')));
    const total = Math.max(0, round2(subtotal - discount + freight));
    const units = round3(state.cart.reduce((sum, it) => sum + (Number(it.qtd) || 0), 0));
    return { subtotal, discount, freight, total, units, lines: state.cart.length };
  }

  function renderCartChrome() {
    const t = cartTotals();
    const badge = $('cartBadge');
    if (badge) badge.textContent = fmtQty(t.units);
    const cnt = $('cartFabCount');
    if (cnt) cnt.textContent = `${fmtQty(t.units)} ${t.units === 1 ? 'item' : 'itens'}`;
    const tot = $('cartFabTotal');
    if (tot) tot.textContent = money(t.total);
    const itemCount = $('cartItemCount');
    if (itemCount) itemCount.textContent = `${t.lines} ${t.lines === 1 ? 'item' : 'itens'}`;
  }

  function renderCartTotals() {
    const t = cartTotals();
    if ($('subtotalValue')) $('subtotalValue').textContent = money(t.subtotal);
    if ($('discountValue')) $('discountValue').textContent = `- ${money(t.discount)}`;
    if ($('freightValue')) $('freightValue').textContent = money(t.freight);
    if ($('totalValue')) $('totalValue').textContent = money(t.total);
    if ($('btnChargeTotal')) $('btnChargeTotal').textContent = money(t.total);
    const btn = $('btnCharge');
    if (btn) btn.disabled = t.lines === 0;
    renderCartChrome();
  }

  function renderCustomerLabel() {
    const nome = state.customer?.nome || '';
    if ($('customerLabel')) $('customerLabel').textContent = nome || 'Consumidor final';
    if ($('customerSub')) {
      $('customerSub').textContent = state.customer?.telefone
        ? fmtPhone(state.customer.telefone)
        : (nome ? 'Cliente identificado' : 'Toque para identificar o cliente');
    }
  }

  function renderCart() {
    const wrap = $('cartItems');
    if (!wrap) return;
    if (!state.cart.length) {
      wrap.innerHTML = `<div class="cart-empty"><span class="mi">shopping_cart</span><p>Nenhum item no pedido</p><p>Toque em um produto do catálogo para adicionar.</p></div>`;
    } else {
      wrap.innerHTML = state.cart.map((it) => {
        const lineTotal = round2((Number(it.qtd) || 0) * (Number(it.precoUnit) || 0));
        return `<div class="cart-row" data-id="${escapeHtml(it.id)}">
          <div class="cr-info">
            <span class="cr-name">${escapeHtml(it.nome)}</span>
            <span class="cr-meta">${it.code ? escapeHtml(it.code) + ' · ' : ''}${money(it.precoUnit)}${it.manual ? ' · manual' : ''}</span>
          </div>
          <div class="qty" aria-label="Quantidade">
            <button class="qty-btn" type="button" data-action="dec" aria-label="Diminuir"><span class="mi">remove</span></button>
            <input class="qty-val qty-input" type="number" min="0" step="${Number(it.step) > 0 ? Number(it.step) : 1}" value="${Number(it.qtd) || 0}" data-qty-id="${escapeHtml(it.id)}" aria-label="Quantidade do item" />
            <button class="qty-btn" type="button" data-action="inc" aria-label="Aumentar"><span class="mi">add</span></button>
          </div>
          <div class="cr-total">${money(lineTotal)}</div>
          <button class="cr-remove" type="button" data-action="remove" aria-label="Remover item"><span class="mi">delete</span></button>
        </div>`;
      }).join('');
    }
    renderCustomerLabel();
    renderCartTotals();
  }

  function applyCustomer(customer) {
    state.customer = customer && customer.nome ? { nome: String(customer.nome).slice(0, 120), telefone: String(customer.telefone || '').slice(0, 30) } : null;
    try {
      if (state.customer) localStorage.setItem(CUSTOMER_KEY, JSON.stringify(state.customer));
      else localStorage.removeItem(CUSTOMER_KEY);
    } catch { /* ignore */ }
    renderCustomerLabel();
    if (state.screen === 'payment') renderPaymentScreen();
  }

  function currentCustomerRecord() {
    const c = state.customer || {};
    const phone = String(c.telefone || '').replace(/\D/g, '');
    const nameKey = norm(c.nome || '');
    const list = Array.isArray(state.customers) ? state.customers : [];
    if (phone) {
      const byPhone = list.find((x) => String(x?.telefone || x?.phone || '').replace(/\D/g, '') === phone);
      if (byPhone) return byPhone;
    }
    if (nameKey) return list.find((x) => norm(x?.nome || x?.name || '') === nameKey) || null;
    return null;
  }
  function customerCreditLimit() {
    const c = currentCustomerRecord();
    return c ? Math.max(0, Number(c.limiteCredito) || 0) : 0;
  }

  function loyaltyEnabled() {
    const lc = state.erpInfo.loyaltyConfig || {};
    return lc.enabled === true && Number(lc.pointsPerReal) > 0;
  }

  // Saldo de pontos do cliente: pontos pelas compras registradas no histórico
  // + eventos de acúmulo lançados pelo PDV - resgates. 1 ponto = R$ 1,00.
  function customerPoints(customerName) {
    const lc = state.erpInfo.loyaltyConfig || {};
    const perReal = Math.max(0, Number(lc.pointsPerReal) || 0);
    const minRedeem = Math.max(0, Number(lc.minRedeem) || 0);
    const nameKey = norm(customerName || state.customer?.nome || '');
    if (!nameKey) return { earned: 0, spent: 0, available: 0, perReal, minRedeem };
    const rec = currentCustomerRecord();
    const total = rec ? Number((rec.historicoCompras || rec.histricoCompras || {}).total) || 0 : 0;
    const events = Array.isArray(state.erpInfo.loyaltyEvents) ? state.erpInfo.loyaltyEvents : [];
    const evs = events.filter((ev) => norm(ev.customer) === nameKey);
    const earnedEv = evs.filter((ev) => norm(ev.type || 'acumulo') === 'acumulo').reduce((a, ev) => a + (Number(ev.points) || 0), 0);
    const usedEv = evs.filter((ev) => norm(ev.type || '') === 'resgate').reduce((a, ev) => a + (Number(ev.points) || 0), 0);
    const earned = Math.floor(total * perReal) + earnedEv;
    return { earned, spent: usedEv, available: Math.max(0, Math.floor(earned - usedEv)), perReal, minRedeem };
  }

  function syncViewSelects() {
    if ($('viewMode')) $('viewMode').value = state.viewMode;
    if ($('viewModeCat')) $('viewModeCat').value = state.viewMode;
  }

  function renderSelects() {
    const sellerSel = $('sellerSelect');
    if (sellerSel) {
      if (hasSellerAuth()) {
        const name = state.sellerSession?.name || state.seller || '';
        sellerSel.innerHTML = `<option value="${escapeHtml(name)}">${escapeHtml(name || 'Vendedor')} (você)</option>`;
        sellerSel.value = name;
        sellerSel.disabled = true;
        state.seller = name;
      } else {
        sellerSel.disabled = false;
        const sellers = state.erpInfo.sellers || [];
        const prev = state.seller;
        const opts = ['<option value="">Sem vendedor</option>'];
        for (const n of sellers) opts.push(`<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`);
        if (prev && !sellers.includes(prev)) opts.push(`<option value="${escapeHtml(prev)}">${escapeHtml(prev)} (salvo)</option>`);
        sellerSel.innerHTML = opts.join('');
        sellerSel.value = prev || '';
      }
    }
    const ptSel = $('priceTableSelect');
    if (ptSel) {
      const tables = state.erpInfo.priceTables || [];
      const opts = ['<option value="">Tabela padrão</option>'];
      for (const t of tables) opts.push(`<option value="${escapeHtml(t.name)}">${escapeHtml(t.name)}</option>`);
      ptSel.innerHTML = opts.join('');
      if (state.priceTable && !tables.some((t) => t.name === state.priceTable)) state.priceTable = '';
      ptSel.value = state.priceTable || '';
    }
  }

  // =====================================================================
  // Catálogo (tela inicial, grupos e produtos)
  // =====================================================================
  function groupsWithCounts() {
    const counts = new Map();
    for (const p of state.catalog) {
      if (p.groupId) counts.set(p.groupId, (counts.get(p.groupId) || 0) + 1);
    }
    const list = (state.erpInfo.groups || [])
      .map((g) => ({ id: g.id, name: g.name, count: counts.get(g.id) || 0 }))
      .filter((g) => g.count > 0);
    return [{ id: '__all__', name: 'Todos os produtos', count: state.catalog.length }, ...list];
  }

  function filterProducts(list, q) {
    const terms = norm(q).split(/\s+/).filter(Boolean);
    if (!terms.length) return list;
    return list.filter((p) => {
      const hay = norm(`${p.name} ${p.code} ${p.brandName} ${p.groupName}`);
      return terms.every((t) => hay.includes(t));
    });
  }

  function productPriceDisplay(p) {
    const price = round2(p.price);
    const promo = p.promoPrice > 0 && p.promoPrice < price ? p.promoPrice : 0;
    const now = adjustedUnitPrice(p, 1, state.priceTable);
    return { now: now == null ? (promo || price) : now, old: promo ? price : 0 };
  }

  function stockSpan(p, cls) {
    if (!p.hasStock) return '';
    const stock = Number(p.stock) || 0;
    let extra = '';
    if (stock <= 0) extra = ' stock-zero';
    else if (p.minStock > 0 && stock <= p.minStock) extra = ' stock-low';
    return `<span class="${cls}${extra}">Estoque: ${fmtQty(stock)} ${escapeHtml(p.unit || 'Un')}</span>`;
  }

  // No APK (arquivo local file://) as fotos ficam no servidor do PC, em
  // /fotos-produtos/...; no navegador/PC o caminho relativo já funciona.
  function productImageUrl(image) {
    const raw = String(image || '').trim();
    if (!raw) return '';
    // Se tem protocolo http/https/data:blob, usa como está
    if (/^(https?:|data:|blob:)/i.test(raw)) return raw;
    // Tenta usar o servidor configurado (se existir)
    if (window.DAGGO_SERVER) {
      return String(window.DAGGO_SERVER).replace(/\/+$/, '') + '/' + raw.replace(/^\/+/, '');
    }
    // Fallback: caminho relativo (funciona se servidor rodar depois)
    return raw;
  }

  function productCard(p) {
    const sp = productPriceDisplay(p);
    const wholesale = p.wholesalePrice > 0 && p.wholesaleMinQty > 0
      ? `<span class="prod-stock">Atacado ${money(p.wholesalePrice)} c/ ${fmtQty(p.wholesaleMinQty)} ${escapeHtml(p.unit || 'Un')}</span>`
      : '';
    return `<div class="prod-card" role="button" tabindex="0" data-add-code="${escapeHtml(p.code)}" data-add-name="${escapeHtml(p.name)}" aria-label="Adicionar ${escapeHtml(p.name)}">
      ${sp.old ? '<span class="promo-tag">OFERTA</span>' : ''}
      <div class="prod-thumb">${p.image ? `<img src="${escapeHtml(productImageUrl(p.image))}" alt="${escapeHtml(p.name)}" loading="lazy" style="width:100%;height:100%;object-fit:contain;display:block;background:#fff;">` : `<span class="mi">inventory_2</span>`}</div>
      <div class="prod-main">
        <span class="prod-name">${escapeHtml(p.name)}</span>
        <span class="prod-code">${escapeHtml(p.code || 'Sem código')}</span>
        <span class="prod-price">${money(sp.now)}</span>
        ${sp.old ? `<span class="prod-old">${money(sp.old)}</span>` : ''}
        ${stockSpan(p, 'prod-stock')}
        ${wholesale}
      </div>
      <button class="prod-add" type="button" tabindex="-1" aria-label="Adicionar ${escapeHtml(p.name)}"><span class="mi">add</span></button>
    </div>`;
  }

  function productRow(p) {
    const sp = productPriceDisplay(p);
    return `<button type="button" class="prod-row" data-add-code="${escapeHtml(p.code)}" data-add-name="${escapeHtml(p.name)}" aria-label="Adicionar ${escapeHtml(p.name)}">
      <span class="pr-thumb">${p.image ? `<img src="${escapeHtml(productImageUrl(p.image))}" alt="${escapeHtml(p.name)}" loading="lazy" style="width:100%;height:100%;object-fit:contain;display:block;background:#fff;">` : `<span class="mi">inventory_2</span>`}</span>
      <span class="pr-info">
        <span class="pr-name">${escapeHtml(p.name)}</span>
        <span class="pr-code">${escapeHtml(p.code || 'Sem código')}</span>
        ${stockSpan(p, 'pr-stock')}
      </span>
      <span class="pr-price-wrap">
        <span class="pr-price">${money(sp.now)}</span>
        ${sp.old ? `<span class="pr-old">${money(sp.old)}</span>` : ''}
      </span>
      <span class="pr-add" aria-hidden="true"><span class="mi">add</span></span>
    </button>`;
  }

  function renderProductCollection(items, mode) {
    if (mode === '1') return `<div class="prod-list">${items.map(productRow).join('')}</div>`;
    return `<div class="prod-grid cols-${mode}">${items.map(productCard).join('')}</div>`;
  }

  function renderHome() {
    const box = $('homeContent');
    if (!box) return;
    const q = String($('searchInput')?.value || '').trim();
    const items = filterProducts(state.catalog, q);
    if ($('homeCount')) {
      $('homeCount').textContent = state.catalogReady || state.catalog.length
        ? `${items.length} produto${items.length === 1 ? '' : 's'}`
        : 'Carregando...';
    }
    if (!state.catalog.length && (!state.catalogReady || state.catalogLoading)) {
      if (state.catalogError && !state.catalogLoading) {
        box.innerHTML = `<div class="empty"><span class="mi">wifi_off</span><strong>Não foi possível carregar o catálogo</strong><small>${escapeHtml(state.catalogError)}</small><button class="btn-line" type="button" data-retry-catalog="1" style="margin-top:8px"><span class="mi">refresh</span>Tentar novamente</button></div>`;
      } else {
        box.innerHTML = `<div class="empty"><span class="mi">sync</span><strong>Carregando catálogo...</strong><small>Sincronizando produtos, preços e estoque.</small></div>`;
      }
      return;
    }
    let html = '';
    const groups = groupsWithCounts();
    if (!q && groups.length > 1) {
      html += `<div class="home-heading"><span class="mi">category</span> Grupos</div>
        <div class="tile-grid cols-${state.viewMode}">${groups.map((g) => `
          <button type="button" class="cat-tile" data-group-id="${escapeHtml(g.id)}">
            <span class="cat-tile-ico"><span class="mi">${g.id === '__all__' ? 'storefront' : 'category'}</span></span>
            <span class="cat-tile-name">${escapeHtml(g.name)}</span>
            <span class="cat-tile-count">${g.count} ${g.count === 1 ? 'produto' : 'produtos'}</span>
          </button>`).join('')}</div>`;
    }
    html += `<div class="home-heading"><span class="mi">${q ? 'search' : 'inventory_2'}</span> ${q ? `Resultados para "${escapeHtml(q)}"` : 'Produtos'}</div>`;
    if (!items.length) {
      html += state.catalog.length
        ? `<div class="empty"><span class="mi">search</span><strong>Nenhum produto encontrado</strong><small>Tente outro nome, código ou código de barras.</small></div>`
        : `<div class="empty"><span class="mi">inventory_2</span><strong>Nenhum produto no catálogo</strong><small>Cadastre produtos no ERP ou sincronize o catálogo nas configurações.</small></div>`;
    } else {
      html += renderProductCollection(items, state.viewMode);
    }
    box.innerHTML = html;
  }

  function openCategory(groupId) {
    const g = groupsWithCounts().find((x) => x.id === groupId);
    state.category = { id: groupId, name: groupId === '__all__' ? 'Todos os produtos' : (g?.name || 'Produtos') };
    if ($('catSearchInput')) $('catSearchInput').value = '';
    if ($('categoryTitle')) $('categoryTitle').textContent = state.category.name;
    showScreen('category');
    renderCategory();
  }

  function renderCategory() {
    if (!state.category) { showScreen('home'); renderHome(); return; }
    const q = String($('catSearchInput')?.value || '').trim();
    const base = state.category.id === '__all__'
      ? state.catalog
      : state.catalog.filter((p) => p.groupId === state.category.id);
    const items = filterProducts(base, q);
    if ($('categoryTitle')) $('categoryTitle').textContent = state.category.name;
    if ($('catCount')) $('catCount').textContent = `${items.length} produto${items.length === 1 ? '' : 's'}`;
    const box = $('catContent');
    if (!box) return;
    if (!items.length) {
      box.innerHTML = `<div class="empty"><span class="mi">search</span><strong>Nenhum produto encontrado</strong><small>${base.length ? 'Tente outro nome, código ou código de barras.' : 'Este grupo ainda não tem produtos cadastrados.'}</small></div>`;
      return;
    }
    box.innerHTML = renderProductCollection(items, state.viewMode);
  }

  function setViewMode(mode) {
    state.viewMode = normalizeView(mode);
    try { localStorage.setItem(VIEW_KEY, state.viewMode); } catch { /* ignore */ }
    syncViewSelects();
    if (state.category && state.screen === 'category') renderCategory();
    else renderHome();
  }

  function handleAddFromEl(el) {
    const code = el.getAttribute('data-add-code') || '';
    const name = el.getAttribute('data-add-name') || '';
    const prod = findByCode(code, name);
    if (!prod) { toast('Produto não encontrado no catálogo.', 'error', 'search'); return; }
    addProduct(prod);
  }

  // =====================================================================
  // Código de barras / busca
  // =====================================================================
  function matchBarcode(raw) {
    const q = norm(raw);
    if (!q) return null;
    const exact = state.catalog.find((p) => p.code && norm(p.code) === q);
    if (exact) return exact;
    if (/^\d+$/.test(q)) {
      const qn = q.replace(/^0+/, '');
      return state.catalog.find((p) => {
        const c = norm(p.code);
        return /^\d+$/.test(c) && c.replace(/^0+/, '') === qn;
      }) || null;
    }
    return null;
  }

  function handleBarcode(raw) {
    const code = String(raw || '').trim();
    if (!code) return false;
    const prod = matchBarcode(code);
    if (!prod) {
      toast(`Código "${code}" não encontrado no catálogo.`, 'error', 'search');
      return false;
    }
    addProduct(prod);
    toast(`${prod.name} adicionado.`, 'success', 'add_shopping_cart');
    return true;
  }

  function handleSearchEnter(input) {
    const raw = String(input?.value || '').trim();
    if (!raw) return;
    const isCat = input === $('catSearchInput');
    const base = isCat && state.category
      ? (state.category.id === '__all__' ? state.catalog : state.catalog.filter((p) => p.groupId === state.category.id))
      : state.catalog;
    const list = filterProducts(base, raw);
    let prod = matchBarcode(raw);
    if (!prod) {
      if (list.length === 1) prod = list[0];
      else prod = list.find((p) => norm(p.name) === norm(raw) || norm(p.code) === norm(raw)) || null;
    }
    if (!prod) {
      if (list.length > 1) toast('Vários produtos encontrados. Refine a busca ou toque em um produto.', 'info', 'search');
      else toast(`Nenhum produto encontrado para "${raw}".`, 'error', 'search');
      return;
    }
    input.value = '';
    addProduct(prod);
    toast(`${prod.name} adicionado.`, 'success', 'add_shopping_cart');
    if (isCat) renderCategory(); else renderHome();
  }

  // =====================================================================
  // Leitor por câmera (BarcodeDetector) + leitor tipo teclado
  // =====================================================================
  async function openScan() {
    openModal('scanModal');
    const status = $('scanStatus');
    const video = $('scanVideo');
    state.scan.lastCode = '';
    state.scan.lastAt = 0;
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      if (status) status.textContent = 'Câmera indisponível neste aparelho. Digite o código na busca e pressione Enter.';
      return;
    }
    if (!('BarcodeDetector' in window)) {
      if (status) status.textContent = 'Leitura por câmera não suportada neste navegador. Digite o código na busca e pressione Enter.';
      return;
    }
    if (status) status.textContent = 'Solicitando acesso à câmera...';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (!$('scanModal')?.classList.contains('open')) {
        try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
        return;
      }
      state.scan.stream = stream;
      if (video) {
        video.srcObject = stream;
        try { await video.play(); } catch { /* ignore */ }
      }
      let formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'itf', 'codabar', 'qr_code'];
      try {
        if (typeof BarcodeDetector.getSupportedFormats === 'function') {
          const supported = await BarcodeDetector.getSupportedFormats();
          if (Array.isArray(supported) && supported.length) {
            const filtered = formats.filter((f) => supported.includes(f));
            if (filtered.length) formats = filtered;
          }
        }
      } catch { /* ignore */ }
      state.scan.detector = new BarcodeDetector({ formats });
      state.scan.active = true;
      if (status) status.textContent = 'Aponte a câmera para o código de barras do produto.';
      scanTick();
    } catch (err) {
      stopScan();
      if (status) status.textContent = 'Não foi possível acessar a câmera. Verifique a permissão ou digite o código na busca.';
    }
  }

  async function scanTick() {
    if (!state.scan.active) return;
    const video = $('scanVideo');
    const detector = state.scan.detector;
    try {
      if (video && detector && video.readyState >= 2) {
        const codes = await detector.detect(video);
        if (codes && codes.length) {
          const raw = String(codes[0].rawValue || '').trim();
          const now = Date.now();
          if (raw && !(raw === state.scan.lastCode && now - state.scan.lastAt < 1600)) {
            state.scan.lastCode = raw;
            state.scan.lastAt = now;
            if (handleBarcode(raw)) {
              closeScan();
              return;
            }
            if ($('scanStatus')) $('scanStatus').textContent = `Código ${raw} não encontrado. Tentando novamente...`;
          }
        }
      }
    } catch { /* mantém tentando */ }
    if (state.scan.active) state.scan.timer = setTimeout(scanTick, 260);
  }

  function stopScan() {
    state.scan.active = false;
    if (state.scan.timer) { clearTimeout(state.scan.timer); state.scan.timer = null; }
    const stream = state.scan.stream;
    state.scan.stream = null;
    if (stream) { try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ } }
    const video = $('scanVideo');
    if (video) {
      try { video.pause(); } catch { /* ignore */ }
      video.srcObject = null;
    }
    state.scan.detector = null;
  }

  function closeScan() {
    stopScan();
    closeModal('scanModal');
  }

  // =====================================================================
  // Cliente da venda
  // =====================================================================
  function renderCustomerList() {
    const box = $('custList');
    if (!box) return;
    const q = norm($('custSearch')?.value || '');
    if (!state.customers.length) {
      const msg = !state.customersLoaded
        ? 'Carregando clientes...'
        : (hasPdvAuth()
          ? 'Nenhum cliente cadastrado ainda. Use o cadastro rápido abaixo.'
          : 'Entre com seu código para buscar clientes cadastrados. Você ainda pode usar o cadastro rápido abaixo.');
      box.innerHTML = `<div class="cust-empty">${escapeHtml(msg)}</div>`;
      return;
    }
    const list = state.customers
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => !q || norm(`${c.nome || ''} ${c.telefone || ''} ${c.email || ''}`).includes(q))
      .slice(0, 40);
    if (!list.length) {
      box.innerHTML = `<div class="cust-empty">Nenhum cliente encontrado para "${escapeHtml(String($('custSearch')?.value || '').trim())}".</div>`;
      return;
    }
    box.innerHTML = list.map(({ c, i }) => {
      const initials = (String(c.nome || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2) || '?').toUpperCase();
      const hist = c.historicoCompras;
      const meta = [fmtPhone(c.telefone || ''), c.email || '', hist ? `${Number(hist.quantidade) || 0} compra(s)` : ''].filter(Boolean).join(' · ');
      return `<button type="button" class="cust-item${state.selectedCustIdx === i ? ' selected' : ''}" data-cust-idx="${i}">
        <span class="cust-av">${escapeHtml(initials)}</span>
        <div><strong>${escapeHtml(c.nome || 'Cliente')}</strong><small>${escapeHtml(meta)}</small></div>
      </button>`;
    }).join('');
  }

  async function loadCustomers() {
    state.customersLoaded = false;
    if (!hasPdvAuth()) {
      state.customers = [];
      state.customersLoaded = true;
      renderCustomerList();
      return;
    }
    const seq = ++custLoadSeq;
    try {
      const data = await api('/api/customers');
      if (seq !== custLoadSeq) return;
      state.customers = Array.isArray(data?.customers) ? data.customers : [];
      saveCustomersCache(state.customers);
      state.customersLoaded = true;
      renderCustomerList();
    } catch (err) {
      if (seq !== custLoadSeq) return;
      state.customers = loadCustomersCache();
      state.customersLoaded = true;
      renderCustomerList();
      toast('Usando lista de clientes offline.', 'info', 'cloud_off');
    }
  }

  function openCustomerModal() {
    if ($('custSearch')) $('custSearch').value = '';
    if ($('custName')) $('custName').value = state.customer?.nome || '';
    if ($('custPhone')) $('custPhone').value = state.customer?.telefone ? fmtPhone(state.customer.telefone) : '';
    if ($('custFeedback')) { $('custFeedback').textContent = ''; $('custFeedback').className = 'feedback'; }
    state.selectedCustIdx = -1;
    renderCustomerList();
    openModal('customerModal');
    loadCustomers();
  }

  function readCustomerInputs() {
    return {
      nome: String($('custName')?.value || '').trim().slice(0, 120),
      telefone: String($('custPhone')?.value || '').trim().slice(0, 30)
    };
  }

  function applyCustomerFromModal(saveToServer) {
    if (!saveToServer) {
      const c = readCustomerInputs();
      applyCustomer(c.nome ? c : null);
      closeModal('customerModal');
      toast(c.nome ? `Cliente: ${c.nome}` : 'Consumidor final selecionado.', c.nome ? 'success' : 'info', 'person');
      return;
    }
    saveCustomerFromModal();
  }

  async function saveCustomerFromModal() {
    const c = readCustomerInputs();
    const fb = $('custFeedback');
    if (fb) { fb.className = 'feedback'; fb.textContent = ''; }
    if (c.nome.length < 2) {
      if (fb) { fb.textContent = 'Informe o nome do cliente.'; fb.classList.add('error'); }
      $('custName')?.focus();
      return;
    }
    const telefone = c.telefone.replace(/\D/g, '');
    const btn = $('btnCustSave');
    const old = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Salvando...'; }
    try {
      let res;
      try {
        res = await fetch(apiBase() + '/api/customers', {
          method: 'POST',
          headers: accessHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ nome: c.nome, telefone, origem: 'pdv' })
        });
      } catch {
        if (fb) { fb.textContent = 'Sem conexão com o servidor. Use "Usar só nesta venda" para continuar offline.'; fb.classList.add('error'); }
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Não foi possível salvar o cliente.');
      const saved = data?.customer || { nome: c.nome, telefone };
      applyCustomer({ nome: saved.nome || c.nome, telefone: saved.telefone || telefone });
      closeModal('customerModal');
      toast(`Cliente ${saved.nome || c.nome} ${data?.created ? 'cadastrado' : 'atualizado'} e selecionado.`, 'success', 'person');
      loadCustomers();
    } catch (err) {
      if (fb) { fb.textContent = err.message || 'Não foi possível salvar o cliente.'; fb.classList.add('error'); }
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = old; }
    }
  }

  // =====================================================================
  // Pagamento (múltiplos pagamentos / troco / parcelas)
  // =====================================================================
  function paymentsPaid() {
    return round2(state.payments.reduce((sum, p) => sum + (Number(p.valor) || 0), 0));
  }

  function paymentDue() {
    return round2(cartTotals().total - paymentsPaid());
  }

  function renderPaymentScreen() {
    const t = cartTotals();
    const total = t.total;
    let selected = state.payments[0]?.metodo || state.selectedPayMethod || '';
    const prazoDias = Math.max(1, Math.round(Number(state.payments[0]?.prazoDias || state.payPrazoDias || 30)));
    // garante consistência (se método selecionado mas pagamento não montado)
    if (selected && !state.payments.length && selected !== 'pontos') {
      state.payments = [{ id: uid(), metodo: selected, valor: round2(total), parcelas: 1, prazoDias: selected === 'a_prazo' ? prazoDias : undefined, bandeira: '', autorizacao: '', valorRecebido: round2(total) }];
    }
    const parcelas = Math.max(1, Math.round(Number(state.payments[0]?.parcelas || state.payInstallments || 1)));
    const selectedLabels = [...new Set(state.payments.map((p) => (PAY_METHODS[p.metodo] || {}).label || p.metodo))].join(' + ');
    const dueNow = state.payments.length ? Math.max(0, round2(total - paymentsPaid())) : total;

    const summary = $('paySummary');
    if (summary) {
      summary.innerHTML = `<div class="pay-head-card">
        <div class="pay-head-top"><span>Total da venda</span><strong>${money(total)}</strong></div>
        <div class="pay-head-sub"><span class="mi">shopping_cart</span>${fmtQty(t.units)} item(ns)${state.customer?.nome ? ' • ' + escapeHtml(state.customer.nome) : ''}${state.priceTable ? ' • ' + escapeHtml(state.priceTable) : ''}</div>
        <div class="pay-entries"><span class="count-note">${selected ? ('Forma selecionada: <strong>' + escapeHtml(selectedLabels || ((PAY_METHODS[selected]||{}).label || selected)) + '</strong>') : 'Selecione a forma de pagamento para finalizar.'}</span></div>
      </div>`;
    }

    const methodsEl = $('payMethods');
    if (methodsEl) {
      const keys = state.showAllPay ? PAY_ORDER : PAY_MAIN;
      const instHtml = (selected === 'a_prazo') ? `
        <div style="margin:10px 0 4px;">
          <label style="font-size:12px;color:#666;display:block;margin-bottom:6px;">Prazo (dias) para pagamento</label>
          <div class="installments" id="payPrazoRow">${[7,15,21,30,45,60].map(n => `<button type="button" class="inst-chip${n===prazoDias?' active':''}" data-set-prazo="${n}">${n} dias</button>`).join('')}</div>
          <div style="margin-top:8px;"><input id="payPrazoCustom" class="input" type="number" min="1" step="1" value="${prazoDias}" placeholder="Dias" style="max-width:180px;" /></div>
          <div class="hint-inline" style="margin-top:6px;">Será gerado 1 boleto com vencimento em ${prazoDias} dia(s).</div>
        </div>` : '';

      const preSendHtml = (selected === 'pix' || selected === 'boleto' || selected === 'a_prazo') ? `
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn-charge" type="button" id="btnSendChargeWhats" style="width:100%;margin:0;"><span class="mi">chat</span> ${selected==='pix' ? 'Enviar PIX pro cliente (WhatsApp)' : 'Enviar boleto pro cliente (WhatsApp)'}</button>
        </div>
        <p class="hint-inline" style="margin-top:8px;">Você pode enviar antes de finalizar. O envio gera a cobrança e registra a pré-venda.</p>` : '';

      // Cartão de fidelidade: mostra os pontos do cliente identificado e permite resgatar.
      let loyaltyHtml = '';
      if (loyaltyEnabled() && state.customer?.nome) {
        const pts = customerPoints(state.customer.nome);
        const already = round2(state.payments.filter((p) => p.metodo === 'pontos').reduce((s, p) => s + (Number(p.valor) || 0), 0));
        const remainingPts = Math.max(0, pts.available - already);
        const eligible = remainingPts > 0 && (pts.minRedeem <= 0 || remainingPts >= pts.minRedeem);
        const canApply = eligible && dueNow > 0.004;
        const applyValue = round2(Math.min(remainingPts, dueNow));
        loyaltyHtml = `<div class="card" style="margin:0 0 12px;border:1px solid #f0d9c8;background:#fffaf5;">
          <div class="card-body" style="padding:12px;">
            <div style="display:flex;align-items:center;gap:10px;justify-content:space-between;flex-wrap:wrap;">
              <div>
                <strong><span class="mi" style="vertical-align:middle;">card_giftcard</span> ${escapeHtml(state.customer.nome)}</strong>
                <small style="display:block;color:#777;">Pontos disponíveis: <strong>${pts.available}</strong>${pts.minRedeem > 0 ? ` · mínimo para resgate: ${pts.minRedeem}` : ''} · 1 ponto = ${money(1)}</small>
                ${already > 0 ? `<small style="display:block;color:#2e7d32;">Resgatando ${money(already)} em pontos nesta venda${remainingPts > 0 ? ` · restam ${remainingPts} ponto(s)` : ''}.</small>` : ''}
                ${pts.available > 0 && !eligible && already === 0 ? `<small style="display:block;color:#b26a00;">Pontos insuficientes para o resgate mínimo (${pts.minRedeem}).</small>` : ''}
              </div>
              ${canApply ? `<button type="button" class="btn-soft" data-pay="pontos"><span class="mi">card_giftcard</span> Usar ${applyValue} ponto(s) (${money(applyValue)})</button>` : ''}
            </div>
          </div>
        </div>`;
      }

      methodsEl.innerHTML = loyaltyHtml + keys.map((k) => {
        const m = PAY_METHODS[k];
        const isSel = selected === k;
        return `<button type="button" class="pay-card${isSel ? ' selected' : ''}" data-pay="${k}" style="${isSel ? 'border:2px solid var(--orange,#e86a1a);background:#fff8f3;' : ''}">
          <span class="pay-ico"><span class="mi">${m.icon}</span></span>
          <span class="pay-label">${escapeHtml(m.label)}${m.sub ? `<small>${escapeHtml(m.sub)}</small>` : ''}</span>
          <span class="mi chev">${isSel ? 'check_circle' : 'chevron_right'}</span>
        </button>`;
      }).join('') + instHtml + preSendHtml;
    }

    const totals = $('payTotals');
    if (totals) {
      totals.innerHTML = `
        <div class="pt-item"><span>Total</span><strong>${money(total)}</strong></div>
        <div class="pt-item"><span>Forma</span><strong>${escapeHtml(selected ? (selectedLabels || ((PAY_METHODS[selected]||{}).label || selected)) : '—')}</strong></div>
        ${selected==='a_prazo' ? `<div class="pt-item"><span>Prazo</span><strong>${prazoDias} dia(s)</strong></div>` : ''}
        <div class="pt-item"><span>A pagar</span><strong class="pt-due">${money(dueNow)}</strong></div>`;
    }

    const btn = $('btnConfirmPay');
    if (btn) {
      const hasMethod = !!(state.payments.length && selected);
      btn.disabled = !hasMethod || state.saving;
      if (state.saving) btn.textContent = 'Processando...';
      else btn.textContent = 'Finalizar venda';
    }
  }

  function charge() {
    if (!state.cart.length) {
      toast('Adicione itens ao pedido antes de cobrar.', 'error', 'shopping_cart');
      return;
    }
    state.payments = [];
    state.showAllPay = false;
    state.pd = null;
    closeCart();
    showScreen('payment');
    renderPaymentScreen();
  }

  function renderQuickCash() {
    const quick = $('pdQuick');
    if (!quick || !state.pd) return;
    const amount = Number(state.pd.amount) || 0;
    const received = Number(state.pd.received) || 0;
    const opts = [{ label: 'Exato', value: round2(amount) }];
    if (amount > 0) {
      for (const step of [10, 50, 100]) {
        const v = Math.ceil((amount + 0.001) / step) * step;
        if (v > amount && v < 1000000 && !opts.some((o) => Math.abs(o.value - v) < 0.005)) opts.push({ label: money(v), value: v });
      }
    }
    quick.innerHTML = opts.slice(0, 4).map((o) => `<button type="button" class="inst-chip${Math.abs(received - o.value) < 0.005 ? ' active' : ''}" data-cash="${o.value.toFixed(2)}">${escapeHtml(o.label)}</button>`).join('');
  }

  function syncPayDetail() {
    const pd = state.pd;
    if (!pd) return;
    const amountEl = $('pdAmount');
    const errEl = $('pdError');
    const confirmBtn = $('pdConfirm');
    const amountRaw = Number(amountEl?.value);
    const validAmount = Number.isFinite(amountRaw) && amountRaw > 0;
    pd.amount = validAmount ? round2(amountRaw) : 0;
    let error = '';
    if (!validAmount) error = 'Informe um valor maior que zero.';
    else if (pd.amount > pd.due + 0.005) error = `O valor não pode ser maior que o restante a pagar (${money(pd.due)}).`;
    else if (pd.metodo === 'crediario') {
      const limit = customerCreditLimit();
      if (limit <= 0) error = 'Cliente sem limite de crédito. Não é possível vender no crediário para este cliente.';
      else if (pd.amount > limit + 0.005) error = `Limite de crédito insuficiente (disponível ${money(limit)}).`;
    }
    let ok = !error;
    if (pd.metodo === 'dinheiro') {
      const recEl = $('pdReceived');
      const rawStr = String(recEl?.value ?? '').trim();
      const received = Number(rawStr);
      pd.received = Number.isFinite(received) && received >= 0 ? round2(received) : 0;
      const info = $('pdCashInfo');
      if (rawStr === '' || !Number.isFinite(received)) {
        ok = false;
        if (info) info.innerHTML = 'Informe o valor recebido do cliente.';
      } else if (received < pd.amount) {
        ok = false;
        if (info) info.innerHTML = `Faltam <strong>${money(pd.amount - received)}</strong> para completar este pagamento.`;
      } else {
        if (info) info.innerHTML = `Troco: <strong>${money(received - pd.amount)}</strong>`;
      }
    }
    const instInfo = $('pdInstInfo');
    if (instInfo) {
      const n = Math.max(1, Math.round(Number(pd.installments) || 1));
      const creditSuffix = pd.metodo === 'crediario' ? ` • Limite disponível: ${money(customerCreditLimit())}` : '';
      if (pd.amount > 0) instInfo.textContent = (n > 1 ? `${n}x de ${money(pd.amount / n)} sem juros (total ${money(pd.amount)})` : `À vista — ${money(pd.amount)}`) + creditSuffix;
      else instInfo.textContent = creditSuffix ? creditSuffix.replace(/^ • /, '') : '';
    }
    if (errEl) errEl.textContent = error;
    if (confirmBtn) confirmBtn.disabled = !ok;
  }

  function openPayDetail(metodo) {
    const m = PAY_METHODS[metodo];
    if (!m) return;
    const due = paymentDue();
    if (due <= 0.005) {
      toast('O pagamento já está completo. Remova um pagamento para alterar.', 'info', 'check_circle');
      return;
    }
    if (metodo === 'crediario') {
      if (!state.customer?.nome) {
        toast('Selecione o cliente para vender no crediário.', 'error', 'person');
        openCustomerModal();
        return;
      }
      const cust = currentCustomerRecord();
      const limit = cust ? Math.max(0, Number(cust.limiteCredito) || 0) : 0;
      if (!cust || cust.bloqueado || limit <= 0) {
        toast(`Cliente sem limite de crédito. Não é possível vender no crediário para ${state.customer?.nome || 'este cliente'}.`, 'error', 'warning');
        return;
      }
    }
    const isCash = metodo === 'dinheiro';
    const isCredit = metodo === 'cartao_credito';
    const isInst = isCredit || metodo === 'crediario' || metodo === 'a_prazo';
    const isCard = isCredit || metodo === 'cartao_debito';
    state.pd = { metodo, due, amount: due, received: due, installments: 1, prevAmount: due };
    $('pdTitle').textContent = m.label;
    $('pdConfirm').textContent = 'Adicionar pagamento';
    $('pdConfirm').disabled = false;
    const brands = ['Visa', 'Mastercard', 'Elo', 'American Express', 'Hipercard', 'Diners', 'Outra'];
    $('pdBody').innerHTML = `
      <div class="pd-head">
        <span class="pay-ico"><span class="mi">${m.icon}</span></span>
        <div><strong>${escapeHtml(m.label)}</strong><small>${escapeHtml(m.sub || '')} • Restante: ${money(due)}</small></div>
      </div>
      <div class="field">
        <label for="pdAmount">Valor deste pagamento (R$)</label>
        <input id="pdAmount" class="input" type="number" inputmode="decimal" min="0.01" step="0.01" max="${due}" value="${due.toFixed(2)}">
      </div>
      ${isCash ? `
        <div class="field" style="margin-top:10px">
          <label for="pdReceived">Valor recebido do cliente (R$)</label>
          <input id="pdReceived" class="input" type="number" inputmode="decimal" min="0" step="0.01" value="${due.toFixed(2)}">
          <div class="installments" id="pdQuick"></div>
        </div>
        <div class="pd-info" id="pdCashInfo"></div>` : ''}
      ${isInst ? `
        <div class="field" style="margin-top:12px">
          <label>Parcelas</label>
          <div class="installments" id="pdInstallments">${[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => `<button type="button" class="inst-chip${n === 1 ? ' active' : ''}" data-inst="${n}">${n}x</button>`).join('')}</div>
          <p class="hint-inline" id="pdInstInfo"></p>
        </div>` : ''}
      ${isCard ? `
        <div class="form-grid" style="margin-top:6px">
          <div class="field"><label for="pdBrand">Bandeira</label><select id="pdBrand" class="input"><option value="">Selecione</option>${brands.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('')}</select></div>
          <div class="field"><label for="pdAuth">Autorização (opcional)</label><input id="pdAuth" class="input" type="text" maxlength="40" placeholder="Código / NSU" autocomplete="off"></div>
        </div>` : ''}
      <p class="feedback error" id="pdError" role="alert"></p>`;
    openModal('payDetailModal');
    if (isCash) renderQuickCash();
    syncPayDetail();
    setTimeout(() => { const a = $('pdAmount'); if (a) { a.focus(); try { a.select(); } catch { /* ignore */ } } }, 70);
  }

  function confirmPayDetail() {
    const pd = state.pd;
    if (!pd) return;
    syncPayDetail();
    if ($('pdConfirm')?.disabled) return;
    const entry = {
      id: uid(), metodo: pd.metodo, valor: round2(pd.amount), parcelas: 1,
      bandeira: '', autorizacao: '', valorRecebido: round2(pd.amount)
    };
    if (pd.metodo === 'dinheiro') {
      entry.valorRecebido = round2(pd.received);
      entry.troco = round2(Math.max(0, pd.received - pd.amount));
    }
    if (pd.metodo === 'cartao_credito' || pd.metodo === 'crediario' || pd.metodo === 'a_prazo') entry.parcelas = Math.max(1, Math.round(Number(pd.installments) || 1));
    if (pd.metodo === 'cartao_credito' || pd.metodo === 'cartao_debito') {
      entry.bandeira = String($('pdBrand')?.value || '').trim().slice(0, 30);
      entry.autorizacao = String($('pdAuth')?.value || '').trim().slice(0, 40);
    }
    state.payments.push(entry);
    state.pd = null;
    closeModal('payDetailModal');
    renderPaymentScreen();
    if (paymentDue() <= 0.005) toast('Pagamento completo. Toque em Confirmar pagamento.', 'success', 'check_circle');
  }

  // =====================================================================
  // Finalização da venda (online, offline e sucesso)
  // =====================================================================
  function buildSalePayload() {
    const t = cartTotals();
    const pontosResgatados = round2(state.payments.filter((p) => p.metodo === 'pontos').reduce((sum, p) => sum + (Number(p.valor) || 0), 0));
    return {
      // Gerado antes da primeira tentativa: se o servidor gravar e a resposta
      // se perder, o reenvio usa o mesmo código e não duplica a venda.
      localId: uid(),
      criadoEm: new Date().toISOString(),
      itens: state.cart.map((it) => ({ code: it.code || '', nome: it.nome, qtd: round3(it.qtd), precoUnit: round2(it.precoUnit) })),
      desconto: t.discount,
      frete: t.freight,
      pontosResgatados,
      pagamentos: state.payments.map((p) => ({
        metodo: p.metodo, valor: round2(p.valor), parcelas: Math.max(1, Math.round(Number(p.parcelas) || 1)),
        prazoDias: Math.max(1, Math.round(Number(p.prazoDias || state.payPrazoDias || 30))),
        bandeira: p.bandeira || '', autorizacao: p.autorizacao || '',
        valorRecebido: round2(p.valorRecebido != null ? p.valorRecebido : p.valor)
      })),
      cliente: { nome: state.customer?.nome || 'Consumidor final', telefone: state.customer?.telefone || '' },
      vendedor: hasSellerAuth() ? (state.sellerSession?.name || state.seller || '') : (state.seller || ''),
      tabelaPreco: state.priceTable || '',
      observacao: String($('saleNote')?.value || '').trim().slice(0, 500),
      charge: state.pendingCharge || undefined
    };
  }

  function queuePendingSale(payload, reason) {
    const localId = String(payload.localId || '').trim() || uid();
    payload.localId = localId;
    payload.criadoEm = payload.criadoEm || new Date().toISOString();
    const subtotal = round2(payload.itens.reduce((sum, it) => sum + (Number(it.qtd) || 0) * (Number(it.precoUnit) || 0), 0));
    const total = Math.max(0, round2(subtotal - (Number(payload.desconto) || 0) + (Number(payload.frete) || 0)));
    const pending = { localId, criadoEm: payload.criadoEm, payload, total, reason: reason || '' };
    state.pendingSales.unshift(pending);
    savePending();

    const pagamentos = (payload.pagamentos || []).map((p) => {
      const isCash = p.metodo === 'dinheiro';
      const recebido = isCash ? Math.max(Number(p.valor) || 0, Number(p.valorRecebido) || 0) : Number(p.valor) || 0;
      return {
        metodo: p.metodo, valor: round2(p.valor), parcelas: Number(p.parcelas) || 1,
        bandeira: p.bandeira || '', autorizacao: p.autorizacao || '',
        valorRecebido: round2(recebido), troco: isCash ? round2(Math.max(0, recebido - (Number(p.valor) || 0))) : 0
      };
    });
    const principal = pagamentos.slice().sort((a, b) => b.valor - a.valor)[0] || { metodo: 'dinheiro' };
    const troco = round2(pagamentos.reduce((sum, p) => sum + (Number(p.troco) || 0), 0));
    const temDinheiro = pagamentos.some((p) => p.metodo === 'dinheiro');
    const valorRecebido = round2(temDinheiro ? pagamentos.reduce((sum, p) => sum + (p.metodo === 'dinheiro' ? p.valorRecebido : p.valor), 0) : total);
    return {
      id: 'PDV-OFF-' + localId.toUpperCase().slice(0, 6),
      criadoEm: pending.criadoEm,
      itens: payload.itens.map((it) => ({ ...it, subtotal: round2((Number(it.qtd) || 0) * (Number(it.precoUnit) || 0)) })),
      subtotal, desconto: round2(payload.desconto), frete: round2(payload.frete), total,
      pagamento: principal.metodo || 'dinheiro', pagamentos, valorRecebido, troco,
      cliente: payload.cliente, vendedor: payload.vendedor, tabelaPreco: payload.tabelaPreco, observacao: payload.observacao,
      origem: 'pdv', status: 'concluida', pending: true, localId, pendingReason: reason || ''
    };
  }

  async function sendChargeOnly() {
    if (state.saving) return;
    if (!state.cart.length) { toast('Adicione itens ao pedido antes de enviar a cobrança.', 'error', 'shopping_cart'); return; }
    if (!state.payments.length) { toast('Selecione a forma de pagamento.', 'error', 'payments'); return; }
    const metodo = state.payments[0]?.metodo;
    if (!['pix','pix_m','pix_pos','boleto','a_prazo'].includes(metodo)) { toast('Selecione PIX, boleto ou a prazo para enviar cobrança.', 'error'); return; }
    if (!state.customer?.nome) { toast('Selecione/identifique o cliente para enviar a cobrança.', 'error', 'person'); openCustomerModal(); return; }
    if (!String(state.customer?.telefone || '').replace(/\D/g,'')) { toast('Informe o WhatsApp/telefone do cliente para enviar a cobrança.', 'error', 'person'); openCustomerModal(); return; }
    const t = cartTotals();
    const btn = document.getElementById('btnSendChargeWhats');
    const old = btn ? btn.innerHTML : '';
    // abre janela no gesto do clique para não ser bloqueado; redireciona após gerar
    let waWin = null;
    try { waWin = window.open('', '_blank'); } catch {}
    state.saving = true;
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="mi">hourglass_top</span>Gerando cobrança...'; }
    try {
      const data = await api('/api/pdv/charge', {
        method: 'POST',
        body: JSON.stringify({ metodo, valor: t.total, parcelas: 1, prazoDias: Math.max(1, Math.round(Number(state.payments[0]?.prazoDias || state.payPrazoDias || 30))), cliente: { nome: state.customer?.nome || '', telefone: state.customer?.telefone || '' } })
      });
      const charge = data?.charge || null;
      if (!charge) throw new Error('Não foi possível gerar a cobrança.');
      state.pendingCharge = charge;

      const charges = Array.isArray(charge?.charges) && charge.charges.length ? charge.charges : [charge];
      const pixPayload = charge?.pix?.payload || '';
      const boletoUrl = charge?.bankSlipUrl || charge?.invoiceUrl || '';
      const boletoDig = charge?.boleto?.linha || charge?.boleto?.digits || '';
      const waPhone = String(state.customer?.telefone || '').replace(/\D/g,'');
      const base = `Olá${state.customer?.nome ? ' ' + state.customer.nome : ''}! Segue o pagamento da sua compra no valor de ${money(t.total)}.`;
      let waMsg = base;
      if (pixPayload) waMsg = base + `\n\nPIX (copia e cola):\n${pixPayload}`;
      else if (charges.length > 1) {
        waMsg = base + '\n\n' + charges.map((c,i) => {
          const link = c.bankSlipUrl || c.invoiceUrl || '';
          const dig = c.boleto?.linha || c.boleto?.digits || '';
          return `Boleto ${i+1}/${charges.length} (${money(c.value||0)} - venc. ${c.dueDate||''}): ${link}${dig ? '\nLinha digitável: ' + dig : ''}`;
        }).join('\n\n');
      } else if (boletoUrl) waMsg = base + `\n\nBoleto: ${boletoUrl}${boletoDig ? '\nLinha digitável: ' + boletoDig : ''}`;
      const waLink = waPhone ? `https://wa.me/55${waPhone}?text=${encodeURIComponent(waMsg)}` : `https://wa.me/?text=${encodeURIComponent(waMsg)}`;

      // mostra resumo rápido no painel de pagamento
      const methodsEl = $('payMethods');
      if (methodsEl) {
        const infoId = 'chargePreviewBox';
        let box = document.getElementById(infoId);
        const html = `<div class="success-card" id="${infoId}" style="margin-top:12px;text-align:left;">
          <div style="font-weight:700;margin-bottom:8px;display:flex;align-items:center;gap:8px;"><span class="mi" style="color:var(--orange);">payments</span>Cobrança gerada (ainda não finalizada)</div>
          ${charge?.pix?.encodedImage ? `<div style="text-align:center;margin:8px 0;"><img alt="QR Code PIX" src="data:image/png;base64,${escapeHtml(charge.pix.encodedImage)}" style="width:220px;max-width:100%;border:1px solid #eee;border-radius:12px;padding:8px;background:#fff;"/></div>` : ''}
          ${pixPayload ? `<div style="margin:8px 0;"><label style="font-size:12px;color:#666;display:block;margin-bottom:4px;">PIX copia e cola</label><textarea id="pixCopyTextPrev" readonly style="width:100%;min-height:72px;font-size:12px;padding:8px;border:1px solid #ddd;border-radius:8px;">${escapeHtml(pixPayload)}</textarea></div>` : ''}
          ${charges.length > 1 ? charges.map((c,i)=>{ const link=c.bankSlipUrl||c.invoiceUrl||''; const dig=c.boleto?.linha||c.boleto?.digits||''; return `<div style="border:1px solid #eee;border-radius:10px;padding:10px;margin:8px 0;"><div style="font-weight:700;margin-bottom:6px;">Boleto ${i+1}/${charges.length} — ${money(c.value||0)}</div>${link?`<a href="${escapeHtml(link)}" target="_blank" rel="noopener">Abrir boleto ${i+1}</a>`:''}${dig?`<div style="margin-top:6px;font-size:12px;color:#555;"><strong>Linha digitável:</strong><br>${escapeHtml(dig)}</div>`:''}</div>`; }).join('') : (boletoUrl ? `<div style="margin:8px 0;"><a href="${escapeHtml(boletoUrl)}" target="_blank" rel="noopener">Abrir boleto</a>${boletoDig?`<div style="margin-top:6px;font-size:12px;color:#555;"><strong>Linha digitável:</strong><br>${escapeHtml(boletoDig)}</div>`:''}</div>` : '')}
          <a class="btn-success primary" href="${escapeHtml(waLink)}" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;margin-top:10px;"><span class="mi">chat</span> Abrir WhatsApp</a>
          <p class="hint-inline" style="margin-top:8px;">Cobrança enviada/gerada. Agora clique em <strong>Finalizar venda</strong> para registrar a venda.</p>
        </div>`;
        if (box) box.outerHTML = html; else methodsEl.insertAdjacentHTML('beforeend', html);
      }

      const waSent = !!data?.whatsapp?.sent;
      if (!waSent) {
        try {
          if (waWin && !waWin.closed) waWin.location.href = waLink;
          else window.open(waLink, '_blank');
        } catch { try { window.open(waLink, '_blank'); } catch {} }
      } else {
        try { if (waWin && !waWin.closed) waWin.close(); } catch {}
      }
      toast(waSent ? 'Cobrança gerada e enviada automaticamente no WhatsApp. Agora finalize a venda.' : ('Cobrança gerada. ' + (data?.whatsapp?.error ? ('WhatsApp não enviado automaticamente: ' + data.whatsapp.error) : 'WhatsApp aberto para envio.')), waSent ? 'success' : 'info', 'check_circle');
    } catch (err) {
      toast(err?.message || 'Erro ao gerar cobrança.', 'error');
    } finally {
      state.saving = false;
      if (btn) { btn.disabled = false; btn.innerHTML = old; }
      renderPaymentScreenTotalsOnly();
    }
  }

  function renderPaymentScreenTotalsOnly() {
    // atualiza só o botão sem re-render completo (preserva preview)
    const selected = state.payments[0]?.metodo || state.selectedPayMethod || '';
    const parcelas = Math.max(1, Math.round(Number(state.payments[0]?.parcelas || state.payInstallments || 1)));
    const btn = $('btnConfirmPay');
    if (btn) {
      const hasMethod = !!(state.payments.length && selected);
      btn.disabled = !hasMethod || state.saving;
      if (state.saving) btn.textContent = 'Processando...';
      else btn.textContent = 'Finalizar venda';
    }
  }

  async function finalizeSale() {
    if (state.saving) return;
    if (!state.cart.length) { toast('Adicione itens ao pedido antes de confirmar.', 'error', 'shopping_cart'); return; }
    if (!state.payments.length) { toast('Escolha uma forma de pagamento para continuar.', 'error', 'payments'); return; }
    const t = cartTotals();
    const due = round2(t.total - paymentsPaid());
    if (due > 0.005) { toast(`Ainda faltam ${money(due)} para completar o pagamento.`, 'error', 'payments'); return; }
    if (due < -0.005) { toast('Os pagamentos informados ultrapassam o total da venda.', 'error', 'payments'); return; }
    const hasOnlineCharge = state.payments.some((p) => ['pix', 'pix_m', 'pix_pos', 'boleto'].includes(p.metodo));
    const hasPrazo = state.payments.some((p) => ['a_prazo', 'crediario'].includes(p.metodo));
    if ((hasOnlineCharge || hasPrazo) && !state.customer?.nome) {
      toast('Selecione/identifique o cliente para finalizar com boleto, PIX ou a prazo.', 'error', 'person');
      openCustomerModal();
      return;
    }
    if (hasOnlineCharge && !String(state.customer?.telefone || '').replace(/\D/g,'')) {
      toast('Informe o WhatsApp/telefone do cliente para enviar a cobrança.', 'error', 'person');
      openCustomerModal();
      return;
    }
    const crediarioTotal = round2(state.payments.filter((p) => p.metodo === 'crediario').reduce((sum, p) => sum + (Number(p.valor) || 0), 0));
    if (crediarioTotal > 0) {
      const cust = currentCustomerRecord();
      const limit = cust ? Math.max(0, Number(cust.limiteCredito) || 0) : 0;
      if (!cust || cust.bloqueado || limit <= 0) {
        toast('Cliente sem limite de crédito. Não é possível vender no crediário para este cliente.', 'error', 'warning');
        return;
      }
      if (crediarioTotal > limit + 0.005) {
        toast(`Limite de crédito insuficiente: disponível ${money(limit)}, crediário ${money(crediarioTotal)}.`, 'error', 'warning');
        return;
      }
    }
    const pontosTotal = round2(state.payments.filter((p) => p.metodo === 'pontos').reduce((sum, p) => sum + (Number(p.valor) || 0), 0));
    if (pontosTotal > 0) {
      if (!loyaltyEnabled() || !state.customer?.nome) {
        toast('O resgate de pontos requer cliente identificado e programa de fidelidade ativo.', 'error', 'card_giftcard');
        return;
      }
      const pts = customerPoints(state.customer.nome);
      if (pontosTotal > pts.available + 0.005) {
        toast(`Pontos insuficientes: disponível ${pts.available}, resgate solicitado ${pontosTotal}.`, 'error', 'card_giftcard');
        return;
      }
    }
    const payload = buildSalePayload();
    state.saving = true;
    const btn = $('btnConfirmPay');
    if (btn) { btn.disabled = true; btn.textContent = 'Processando...'; }
    try {
      let venda = null;
      let data = null;
      if (hasPdvAuth() && navigator.onLine !== false) {
        try {
          data = await api('/api/sales', { method: 'POST', body: JSON.stringify(payload) });
          if (!data || !data.venda) throw new Error('Resposta inválida do servidor.');
          venda = data.venda;
        } catch (err) {
          if (err.status === 400) { toast(err.message || 'Não foi possível registrar a venda.', 'error'); return; }
          if (err.status === 401 || err.status === 403) {
            if (hasSellerAuth()) {
              clearSellerSession(false);
              showLogin('Seu código de vendedor não é mais válido. Entre novamente para continuar vendendo.');
              toast('Código de vendedor inválido. Entre novamente.', 'error', 'key');
            } else {
              toast('Token de administração inválido. Confira nas configurações.', 'error', 'key');
              openConfig();
            }
            return;
          }
          if (!err.status) {
            venda = queuePendingSale(payload, 'Sem conexão com o servidor');
          } else {
            throw err;
          }
        }
      } else {
        venda = queuePendingSale(payload, hasPdvAuth() ? 'Sem conexão com o servidor' : 'Acesso não configurado');
      }
      if (data && data.whatsapp) venda._whatsapp = data.whatsapp;
      onSaleDone(venda);
    } catch (err) {
      toast(err?.message || 'Erro ao registrar a venda.', 'error');
    } finally {
      state.saving = false;
      if (state.screen === 'payment') renderPaymentScreen();
    }
  }

  function recordLoyaltyEvents(venda) {
    try {
      if (!venda || !loyaltyEnabled() || !hasAdminAuth()) return;
      const custName = String(venda?.cliente?.nome || state.customer?.nome || '').trim();
      if (!custName) return;
      const lc = state.erpInfo.loyaltyConfig || {};
      const perReal = Math.max(0, Number(lc.pointsPerReal) || 0);
      const total = Number(venda?.total) || 0;
      const fromPays = Array.isArray(venda?.pagamentos)
        ? venda.pagamentos.filter((p) => p && p.metodo === 'pontos').reduce((s, p) => s + (Number(p.valor) || 0), 0)
        : 0;
      const resgatados = round2(Number(venda?.pontosResgatados) || fromPays);
      const acumulo = Math.max(0, Math.floor(total * perReal));
      if (acumulo <= 0 && resgatados <= 0) return;
      const date = todaySP();
      const saleId = String(venda?.id || '');
      const newEvents = [];
      if (resgatados > 0) newEvents.push({ id: 'le-' + uid(), date, customer: custName, type: 'resgate', points: resgatados, saleId, note: 'Resgate no PDV' });
      if (acumulo > 0) newEvents.push({ id: 'le-' + uid(), date, customer: custName, type: 'acumulo', points: acumulo, saleId, note: 'Acúmulo no PDV' });
      if (!newEvents.length) return;
      const merge = (list) => {
        const out = Array.isArray(list) ? list.slice() : [];
        for (const ev of newEvents) {
          const dup = out.some((x) => (ev.saleId && String(x?.saleId || '') === ev.saleId && norm(x?.type) === norm(ev.type))
            || String(x?.id || '') === ev.id);
          if (!dup) out.push(ev);
        }
        return out;
      };
      api('/api/erp').then((erp) => {
        if (!erp || typeof erp !== 'object') return null;
        erp.loyaltyEvents = merge(erp.loyaltyEvents);
        return api('/api/erp', { method: 'POST', body: JSON.stringify(erp) }).then(() => {
          state.erpInfo.loyaltyEvents = merge(state.erpInfo.loyaltyEvents);
        });
      }).catch(() => {});
    } catch { /* não bloqueia a venda */ }
  }

  function onSaleDone(venda) {
    const wasOffline = !!venda.pending;
    state.lastSale = venda;
    clearCartState();
    if (wasOffline) state.pendingSales = loadPending();
    showSuccess(venda);
    closeCart();
    renderChrome();
    recordLoyaltyEvents(venda);
    if (!wasOffline) refreshData({ silent: true }).catch(() => {});
  }

  function sendSaleWhatsApp(venda) {
    if (!venda) return;
    const waPhone = String(venda?.cliente?.telefone || '').replace(/\D/g,'');
    const items = (Array.isArray(venda.itens) ? venda.itens : []).slice(0, 20);
    const lines = items.map((it) => `- ${fmtQty(it.qtd)}x ${it.nome} (${money((Number(it.qtd)||0)*(Number(it.precoUnit)||0))})`).join('\n');
    const base = `Olá${venda?.cliente?.nome ? ' ' + venda.cliente.nome : ''}! Segue o pedido ${venda.id || ''}.\n\n${lines}\n\nTotal: ${money(venda.total)}`;
    const charge = venda.charge || null;
    const charges = Array.isArray(charge?.charges) && charge.charges.length ? charge.charges : (charge ? [charge] : []);
    const pixPayload = charge?.pix?.payload || '';
    let extra = '';
    if (pixPayload) extra = `\n\nPIX (copia e cola):\n${pixPayload}`;
    else if (charges.length > 1) extra = '\n\n' + charges.map((c,i)=>{ const link=c.bankSlipUrl||c.invoiceUrl||''; const dig=c.boleto?.linha||c.boleto?.digits||''; return `Boleto ${i+1}/${charges.length} (${money(c.value||0)}): ${link}${dig?'\nLinha digitável: '+dig:''}`; }).join('\n\n');
    else if (charge?.bankSlipUrl || charge?.invoiceUrl) { const link=charge.bankSlipUrl||charge.invoiceUrl; const dig=charge?.boleto?.linha||charge?.boleto?.digits||''; extra = `\n\nBoleto: ${link}${dig?'\nLinha digitável: '+dig:''}`; }
    const waMsg = base + extra;
    const waLink = waPhone ? `https://wa.me/55${waPhone}?text=${encodeURIComponent(waMsg)}` : `https://wa.me/?text=${encodeURIComponent(waMsg)}`;
    try { window.open(waLink, '_blank'); } catch { location.href = waLink; }
  }

  function showSuccess(venda) {
    state.lastSale = venda;
    const pending = !!venda.pending;
    const troco = round2(venda.troco);
    const pays = Array.isArray(venda.pagamentos) && venda.pagamentos.length
      ? venda.pagamentos
      : [{ metodo: venda.pagamento || 'outro', valor: venda.total, parcelas: 1, valorRecebido: venda.valorRecebido }];
    const doc = venda._nfce || ((state.fiscalBySale[venda.id] || []).find((d) => isNfceKind(d.kind))) || null;
    const hasCash = pays.some((p) => p.metodo === 'dinheiro');
    const cashRec = round2(pays.filter((p) => p.metodo === 'dinheiro').reduce((sum, p) => sum + (Number(p.valorRecebido) || Number(p.valor) || 0), 0));
    const payRows = pays.map((p) => `<div><span>${escapeHtml(payLabel(p.metodo))}${Number(p.parcelas) > 1 ? ` (${Number(p.parcelas)}x)` : ''}</span><strong>${money(p.valor)}</strong></div>`).join('');

    const charge = venda.charge || null;
    const awaitingPayment = String(venda.status || '') === 'aguardando_pagamento';
    const awaitingApproval = String(venda.status || '') === 'aguardando_aprovacao';
    const approvedPrazo = String(venda.status || '') === 'aprovado' || String(venda.fulfillmentStatus || '') === 'liberado';
    const isPreVenda = awaitingPayment || awaitingApproval || approvedPrazo;

    const charges = Array.isArray(charge?.charges) && charge.charges.length ? charge.charges : (charge ? [charge] : []);
    const pixPayload = charge?.pix?.payload || '';
    const pixImg = charge?.pix?.encodedImage || '';
    const boletoUrl = charge?.bankSlipUrl || charge?.invoiceUrl || '';
    const boletoDig = charge?.boleto?.linha || charge?.boleto?.digits || '';
    const chargeReason = charge?.reason || venda?.chargeError || '';

    const waPhone = String(venda?.cliente?.telefone || '').replace(/\D/g,'');
    const waMsg = (() => {
      const base = `Olá${venda?.cliente?.nome ? ' ' + venda.cliente.nome : ''}! Segue o pagamento da sua compra (${venda.id}) no valor de ${money(venda.total)}.`;
      if (pixPayload) return base + `\n\nPIX (copia e cola):\n${pixPayload}`;
      if (charges.length > 1) {
        const lines = charges.map((c, i) => {
          const link = c.bankSlipUrl || c.invoiceUrl || '';
          const dig = c.boleto?.linha || c.boleto?.digits || '';
          return `Boleto ${i+1}/${charges.length} (${money(c.value || 0)} - venc. ${escapeHtml(c.dueDate || '')}): ${link}${dig ? '\nLinha digitável: ' + dig : ''}`;
        }).join('\n\n');
        return base + `\n\n${lines}`;
      }
      if (boletoUrl) return base + `\n\nBoleto: ${boletoUrl}${boletoDig ? '\nLinha digitável: ' + boletoDig : ''}`;
      if (charge?.invoiceUrl) return base + `\n\nLink de pagamento: ${charge.invoiceUrl}`;
      return base;
    })();
    const waLink = waPhone ? `https://wa.me/55${waPhone}?text=${encodeURIComponent(waMsg)}` : `https://wa.me/?text=${encodeURIComponent(waMsg)}`;

    const multiBoletoHtml = (charges.length > 1) ? `
      <div style="margin:8px 0;display:grid;gap:10px;">
        ${charges.map((c,i) => {
          const url = c.bankSlipUrl || c.invoiceUrl || '';
          const dig = c.boleto?.linha || c.boleto?.digits || '';
          return `<div style="border:1px solid #eee;border-radius:10px;padding:10px;">
            <div style="font-weight:700;margin-bottom:6px;">Boleto ${i+1}/${charges.length} — ${money(c.value || 0)} ${c.dueDate ? `(venc. ${escapeHtml(c.dueDate)})` : ''}</div>
            ${url ? `<a class="btn-success ghost" href="${escapeHtml(url)}" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;"><span class="mi">open_in_new</span> Abrir boleto ${i+1}</a>` : ''}
            ${dig ? `<div style="margin-top:8px;font-size:12px;color:#555;"><strong>Linha digitável:</strong><br>${escapeHtml(dig)}</div>` : ''}
          </div>`;
        }).join('')}
      </div>` : '';

    const chargeHtml = awaitingPayment ? `
      <div class="success-card" style="margin-top:12px;text-align:left;">
        <div style="font-weight:700;margin-bottom:8px;display:flex;align-items:center;gap:8px;"><span class="mi" style="color:var(--orange);">payments</span>Cobrança gerada</div>
        ${pixImg ? `<div style="text-align:center;margin:8px 0;"><img alt="QR Code PIX" src="data:image/png;base64,${escapeHtml(pixImg)}" style="width:220px;max-width:100%;border:1px solid #eee;border-radius:12px;padding:8px;background:#fff;"/></div>` : ''}
        ${pixPayload ? `<div style="margin:8px 0;"><label style="font-size:12px;color:#666;display:block;margin-bottom:4px;">PIX copia e cola</label><textarea id="pixCopyText" readonly style="width:100%;min-height:72px;font-size:12px;padding:8px;border:1px solid #ddd;border-radius:8px;">${escapeHtml(pixPayload)}</textarea><button class="btn-success ghost" type="button" id="btnCopyPix" style="margin-top:8px;"><span class="mi">content_copy</span> Copiar PIX</button></div>` : ''}
        ${multiBoletoHtml}
        ${charges.length <= 1 && boletoUrl ? `<div style="margin:8px 0;"><a class="btn-success ghost" href="${escapeHtml(boletoUrl)}" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;"><span class="mi">open_in_new</span> Abrir boleto</a></div>` : ''}
        ${charges.length <= 1 && boletoDig ? `<div style="margin:8px 0;font-size:12px;color:#555;"><strong>Linha digitável:</strong><br>${escapeHtml(boletoDig)}</div>` : ''}
        ${!pixPayload && !boletoUrl && !boletoDig && !multiBoletoHtml ? `<div class="hint-box" style="margin:0;"><span class="mi">info</span><div>${escapeHtml(chargeReason || 'Cobrança não gerada automaticamente. Confira o cadastro do cliente (CPF/CNPJ) e a configuração do Asaas.')}</div></div>` : ''}
        <a class="btn-success primary" href="${escapeHtml(waLink)}" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;margin-top:10px;"><span class="mi">chat</span> Enviar no WhatsApp</a>
      </div>` : '';

    const wrap = $('successContent');
    if (!wrap) return;
    wrap.innerHTML = `<div class="success-wrap">
      <div class="success-check"><span class="mi">${pending ? 'cloud_off' : (awaitingPayment ? 'hourglass_top' : 'check_circle')}</span></div>
      <h2>${pending ? 'Venda salva offline' : (awaitingPayment ? 'Pré-venda gerada (aguardando pagamento)' : (awaitingApproval ? 'Pré-venda enviada para aprovação' : (approvedPrazo ? 'Pedido aprovado (a prazo)' : 'Venda concluída!')))}</h2>
      <p>${pending
        ? 'Sem conexão com o servidor: a venda ficou salva neste aparelho e será enviada ao sincronizar.'
        : (awaitingPayment
          ? 'A venda foi enviada ao ERP como pré-venda. Ela só será concluída automaticamente quando o pagamento do PIX/boleto for confirmado.'
          : (awaitingApproval
            ? 'A venda foi enviada ao ERP como pré-venda e aguarda aprovação.'
            : (approvedPrazo
              ? 'Cliente a prazo: pedido liberado automaticamente e enviado para a lista de entrega.'
              : 'Venda registrada.')))}</p>
      ${(!isPreVenda && !pending) ? `<div class="success-troco"><span>Troco</span><strong>${money(troco)}</strong></div>` : ''}
      <div class="success-card">
        <div><span>Venda</span><strong>${escapeHtml(venda.id)}</strong></div>
        <div><span>Status</span><strong>${escapeHtml(venda.status || (pending ? 'offline' : 'concluida'))}</strong></div>
        <div><span>Total</span><strong>${money(venda.total)}</strong></div>
        ${payRows}
        ${hasCash ? `<div><span>Valor recebido</span><strong>${money(cashRec)}</strong></div>` : ''}
        <div><span>Cliente</span><strong>${escapeHtml(venda.cliente?.nome || 'Consumidor final')}</strong></div>
        ${venda.vendedor ? `<div><span>Vendedor</span><strong>${escapeHtml(venda.vendedor)}</strong></div>` : ''}
        <div><span>Data</span><strong>${escapeHtml(formatDateTime(venda.criadoEm))}</strong></div>
        ${doc ? `<div><span>NFC-e</span><strong>nº ${escapeHtml(doc.number || '—')} · ${escapeHtml(doc.status || 'pendente')}</strong></div>` : ''}
      </div>
      ${chargeHtml}
      <div class="success-actions">
        <button class="btn-success primary" type="button" data-success-action="new"><span class="mi">add</span> Iniciar nova venda</button>
        <button class="btn-success ghost" type="button" data-success-action="whatsapp"><span class="mi">chat</span> Enviar pedido pelo WhatsApp</button>
        <button class="btn-success ghost" type="button" data-success-action="print"><span class="mi">print</span> Imprimir pedido</button>
        ${pending
          ? `<button class="btn-success ghost" type="button" data-success-action="sync"><span class="mi">cloud_upload</span> Sincronizar venda</button>`
          : (doc
            ? `<button class="btn-success ghost" type="button" disabled><span class="mi">receipt_long</span> NFC-e registrada (pendente SEFAZ)</button>`
            : (hasAdminAuth() && !isPreVenda ? `<button class="btn-success ghost" type="button" data-success-action="nfce"><span class="mi">receipt_long</span> Emitir NFC-e (local)</button>` : ''))}
      </div>
      <div class="success-note">
        <span class="mi">${pending ? 'info' : (awaitingPayment ? 'schedule' : 'verified')}</span>
        <div>
          <strong>${pending ? 'Aguardando sincronização' : (awaitingPayment ? 'Aguardando confirmação do pagamento' : (approvedPrazo ? 'Pedido liberado para entrega' : 'Estoque e caixa atualizados'))}</strong>
          <small>${pending
            ? 'A venda será enviada e o estoque baixado no ERP quando houver conexão com o servidor.'
            : (awaitingPayment
              ? 'Quando o Asaas confirmar o pagamento (webhook), o ERP conclui a venda, baixa o estoque e cria a entrega automaticamente.'
              : (approvedPrazo
                ? 'A venda foi liberada automaticamente e a entrega foi criada na lista de entregas.'
                : 'O estoque dos produtos foi baixado no ERP. A NFC-e é registrada apenas localmente como pendente até a configuração do certificado e da SEFAZ.'))}</small>
        </div>
      </div>
    </div>`;

    // copiar PIX
    setTimeout(() => {
      const btn = document.getElementById('btnCopyPix');
      const ta = document.getElementById('pixCopyText');
      if (btn && ta) btn.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(ta.value || ''); toast('Código PIX copiado.'); }
        catch { ta.select(); document.execCommand('copy'); toast('Código PIX copiado.'); }
      }, { once: true });
    }, 0);

    showScreen('success');

    // Abre WhatsApp automaticamente para envio da cobrança (PIX/Boleto) apenas se o servidor não enviou
    const waSent = !!(venda?._whatsapp?.sent || venda?.whatsappCharge?.sent);
    if (!waSent && awaitingPayment && (pixPayload || boletoUrl || boletoDig || charge?.invoiceUrl)) {
      setTimeout(() => {
        try {
          const a = document.querySelector('#successContent a.btn-success.primary[href*="wa.me"]');
          if (a) { a.click(); return; }
        } catch {}
        try { window.open(waLink, '_blank'); } catch {}
      }, 300);
    }
  }

  // =====================================================================
  // Recibo (impressão)
  // =====================================================================
  function buildReceiptHtml(venda) {
    const itemsHtml = (venda.itens || []).map((it) => `
      <div class="receipt-item">
        <div class="receipt-item-name">${escapeHtml(it.nome)}</div>
        <div class="receipt-item-calc">
          <span>${fmtQty(it.qtd)} x ${money(it.precoUnit)}</span>
          <strong>${money(it.subtotal != null ? it.subtotal : (Number(it.qtd) || 0) * (Number(it.precoUnit) || 0))}</strong>
        </div>
      </div>`).join('');
    const cliente = venda.cliente?.nome ? `
      <div class="receipt-row"><span>Cliente</span><strong>${escapeHtml(venda.cliente.nome)}</strong></div>
      ${venda.cliente.telefone ? `<div class="receipt-row"><span>Telefone</span><strong>${escapeHtml(fmtPhone(venda.cliente.telefone))}</strong></div>` : ''}
      <hr class="receipt-divider">` : '';
    const pays = Array.isArray(venda.pagamentos) && venda.pagamentos.length
      ? venda.pagamentos
      : [{ metodo: venda.pagamento || 'outro', valor: venda.total, parcelas: 1, valorRecebido: venda.valorRecebido }];
    const payRows = pays.map((p) => `<div class="receipt-row"><span>${escapeHtml(payLabel(p.metodo))}${Number(p.parcelas) > 1 ? ` ${Number(p.parcelas)}x` : ''}${p.bandeira ? ` · ${escapeHtml(p.bandeira)}` : ''}</span><strong>${money(p.valor)}</strong></div>`).join('');
    const cashRec = round2(pays.filter((p) => p.metodo === 'dinheiro').reduce((sum, p) => sum + (Number(p.valorRecebido) || Number(p.valor) || 0), 0));
    const hasCash = pays.some((p) => p.metodo === 'dinheiro');
    return `<div class="receipt">
      <div class="receipt-center">
        <div class="receipt-brand">Daggo Química</div>
        <div class="receipt-sub">Recibo de venda (não fiscal)</div>
        <div class="receipt-sub">${escapeHtml(formatDateTime(venda.criadoEm))}</div>
        <div class="receipt-sub">Venda: ${escapeHtml(venda.id || '')}</div>
        ${venda.pending ? '<div class="receipt-sub">Venda offline — aguardando sincronização</div>' : ''}
      </div>
      <hr class="receipt-divider">
      ${cliente}
      <div class="receipt-items">${itemsHtml}</div>
      <hr class="receipt-divider">
      <div class="receipt-row"><span>Subtotal</span><strong>${money(venda.subtotal)}</strong></div>
      ${Number(venda.desconto) > 0 ? `<div class="receipt-row"><span>Desconto</span><strong>- ${money(venda.desconto)}</strong></div>` : ''}
      ${Number(venda.frete) > 0 ? `<div class="receipt-row"><span>Frete</span><strong>${money(venda.frete)}</strong></div>` : ''}
      <div class="receipt-row receipt-total"><span>Total</span><strong>${money(venda.total)}</strong></div>
      <hr class="receipt-divider">
      ${payRows}
      ${hasCash && cashRec > 0 ? `<div class="receipt-row"><span>Valor recebido</span><strong>${money(cashRec)}</strong></div>` : ''}
      ${Number(venda.troco) > 0 ? `<div class="receipt-row"><span>Troco</span><strong>${money(venda.troco)}</strong></div>` : ''}
      ${venda.vendedor ? `<div class="receipt-row"><span>Vendedor</span><strong>${escapeHtml(venda.vendedor)}</strong></div>` : ''}
      ${venda.tabelaPreco ? `<div class="receipt-row"><span>Tabela</span><strong>${escapeHtml(venda.tabelaPreco)}</strong></div>` : ''}
      ${venda.observacao ? `<hr class="receipt-divider"><div class="receipt-row"><span>Obs.</span><strong>${escapeHtml(venda.observacao)}</strong></div>` : ''}
      <div class="receipt-foot">
        <p>Obrigado pela preferência!</p>
        <p>Daggo Química</p>
      </div>
    </div>`;
  }

  function showReceipt(venda) {
    if (!venda) return;
    const area = $('receiptArea');
    if (area) area.innerHTML = buildReceiptHtml(venda);
    if ($('receiptTitle')) $('receiptTitle').textContent = `Pedido ${venda.id || ''}`;
    openModal('receiptModal');
  }

  // =====================================================================
  // Vendas do dia + vendas offline pendentes + NFC-e local
  // =====================================================================
  function zeroResumo() {
    return { quantidade: 0, total: 0, desconto: 0, porPagamento: {} };
  }

  function paymentAggFromSales(sales) {
    const map = {};
    for (const s of (sales || [])) {
      const pays = Array.isArray(s.pagamentos) && s.pagamentos.length
        ? s.pagamentos
        : [{ metodo: s.pagamento || 'outro', valor: s.total }];
      for (const p of pays) {
        const k = p?.metodo || 'outro';
        const rec = map[k] || (map[k] = { total: 0, count: 0 });
        rec.total = round2(rec.total + (Number(p?.valor) || 0));
        rec.count += 1;
      }
    }
    return map;
  }

  function docsBySale(erp) {
    const map = {};
    for (const d of (erp?.fiscalDocs || [])) {
      if (!d || !d.saleId) continue;
      if (!map[d.saleId]) map[d.saleId] = [];
      map[d.saleId].push({ kind: d.kind || NFCE_KIND, number: d.number || '', status: d.status || 'pendente' });
    }
    return map;
  }

  function nfceDocFor(saleId) {
    return (state.fiscalBySale[saleId] || []).find((d) => isNfceKind(d.kind)) || null;
  }

  function renderKpis(resumo) {
    const box = $('salesKpis');
    if (!box) return;
    const r = resumo || zeroResumo();
    const por = r.porPagamento || {};
    const dinheiro = Number(por.dinheiro) || 0;
    const pix = round2((Number(por.pix) || 0) + (Number(por.pix_m) || 0) + (Number(por.pix_pos) || 0));
    const cartao = round2((Number(por.cartao_credito) || 0) + (Number(por.cartao_debito) || 0));
    const cards = [
      { label: 'Total vendido', value: money(r.total), icon: 'payments', accent: true },
      { label: 'Vendas', value: String(Number(r.quantidade) || 0), icon: 'receipt_long' },
      { label: 'Dinheiro', value: money(dinheiro), icon: 'attach_money' },
      { label: 'PIX', value: money(pix), icon: 'qr_code_2' },
      { label: 'Cartões', value: money(cartao), icon: 'credit_card' }
    ];
    box.innerHTML = cards.map((c) => `<div class="kpi${c.accent ? ' accent' : ''}">
      <div class="kpi-ico"><span class="mi">${c.icon}</span></div>
      <div class="kpi-meta"><p class="kpi-label">${c.label}</p><p class="kpi-value">${escapeHtml(c.value)}</p></div>
    </div>`).join('');
  }

  function renderPendingBox() {
    const box = $('pendingBox');
    if (!box) return;
    const list = state.pendingSales || [];
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="section-label"><span class="mi">cloud_off</span> Vendas offline pendentes (${list.length})</div>` + list.map((p) => {
      const pays = (p.payload?.pagamentos || []).map((x) => payLabel(x.metodo));
      const payTxt = [...new Set(pays)].join(' + ') || 'Pagamento';
      const errTxt = p.error ? ` · <span style="color:var(--red)">${escapeHtml(p.error)}</span>` : '';
      return `<div class="pending-item">
        <span class="mi">cloud_off</span>
        <div>
          <strong>${money(p.total)} · ${escapeHtml(payTxt)}</strong>
          <small>${escapeHtml(formatDateTime(p.criadoEm))} · ${escapeHtml(p.payload?.cliente?.nome || 'Consumidor final')}${errTxt}</small>
        </div>
        <button class="btn-line" type="button" data-sync-one="${escapeHtml(p.localId)}"><span class="mi">sync</span>Sincronizar</button>
        <button class="btn-line danger" type="button" data-discard-one="${escapeHtml(p.localId)}" aria-label="Descartar venda offline"><span class="mi">delete</span></button>
      </div>`;
    }).join('');
  }

  function saleDetailsHtml(sale) {
    const pays = Array.isArray(sale.pagamentos) && sale.pagamentos.length
      ? sale.pagamentos
      : [{ metodo: sale.pagamento || 'outro', valor: sale.total, parcelas: 1 }];
    const rows = pays.map((p) => `<div class="bd-row">
      <span><span class="mi">${payIcon(p.metodo)}</span>${escapeHtml(payLabel(p.metodo))}${Number(p.parcelas) > 1 ? ` ${Number(p.parcelas)}x` : ''}${p.bandeira ? ` · ${escapeHtml(p.bandeira)}` : ''}${p.autorizacao ? ` · ${escapeHtml(p.autorizacao)}` : ''}</span>
      <strong>${money(p.valor)}</strong>
    </div>`).join('');
    return `<div class="breakdown" style="margin-bottom:8px">
      ${rows}
      ${Number(sale.frete) > 0 ? `<div class="bd-row"><span>Frete</span><strong>${money(sale.frete)}</strong></div>` : ''}
      ${Number(sale.troco) > 0 ? `<div class="bd-row"><span>Troco</span><strong>${money(sale.troco)}</strong></div>` : ''}
      ${sale.cliente?.telefone ? `<div class="bd-row"><span>Telefone</span><strong>${escapeHtml(fmtPhone(sale.cliente.telefone))}</strong></div>` : ''}
      ${sale.tabelaPreco ? `<div class="bd-row"><span>Tabela de preço</span><strong>${escapeHtml(sale.tabelaPreco)}</strong></div>` : ''}
      ${sale.observacao ? `<div class="bd-row"><span>Observação</span><strong>${escapeHtml(sale.observacao)}</strong></div>` : ''}
    </div>`;
  }

  function renderSalesList() {
    const list = $('salesList');
    if (!list) return;
    if (!state.sales.length) {
      list.innerHTML = `<div class="empty"><span class="mi">receipt_long</span><strong>Nenhuma venda nesta data</strong><small>As vendas registradas no PDV para o dia selecionado aparecem aqui.</small></div>`;
      return;
    }
    list.innerHTML = state.sales.map((sale) => {
      const pays = Array.isArray(sale.pagamentos) && sale.pagamentos.length
        ? sale.pagamentos
        : [{ metodo: sale.pagamento || 'outro', valor: sale.total, parcelas: 1 }];
      const payBadges = [...new Set(pays.map((p) => p.metodo))].map((k) => `<span class="badge orange">${escapeHtml(payLabel(k))}</span>`).join('');
      const doc = nfceDocFor(sale.id);
      const expanded = state.expandedSales.has(sale.id);
      const itemsTxt = (sale.itens || []).map((it) => `${fmtQty(it.qtd)}x ${escapeHtml(it.nome)}`).join(' · ') || 'Sem itens';
      return `<article class="sale-card">
        <div class="sc-head">
          <div>
            <div class="sc-id">${escapeHtml(sale.id)}</div>
            <div class="sc-time">${escapeHtml(formatTime(sale.criadoEm))}${sale.vendedor ? ' · ' + escapeHtml(sale.vendedor) : ''}</div>
          </div>
          <div class="sc-total">${money(sale.total)}</div>
        </div>
        <div class="sc-meta">
          ${payBadges}
          ${sale.cliente?.nome ? `<span class="badge">${escapeHtml(sale.cliente.nome)}</span>` : ''}
          ${Number(sale.desconto) > 0 ? `<span class="badge">Desc. ${money(sale.desconto)}</span>` : ''}
          ${doc ? `<span class="badge amber">NFC-e ${escapeHtml(doc.number || '')} · ${escapeHtml(doc.status || 'pendente')}</span>` : ''}
        </div>
        <div class="sc-items">${itemsTxt}</div>
        ${expanded ? saleDetailsHtml(sale) : ''}
        <div class="sc-actions">
          <button class="btn-line" type="button" data-sale-action="details" data-sale-id="${escapeHtml(sale.id)}"><span class="mi">${expanded ? 'expand_less' : 'info'}</span>${expanded ? 'Ocultar' : 'Detalhes'}</button>
          <button class="btn-line" type="button" data-sale-action="reprint" data-sale-id="${escapeHtml(sale.id)}"><span class="mi">print</span>Reimprimir</button>
          ${!doc && hasAdminAuth() ? `<button class="btn-line" type="button" data-sale-action="nfce" data-sale-id="${escapeHtml(sale.id)}"><span class="mi">receipt_long</span>Emitir NFC-e</button>` : ''}
        </div>
      </article>`;
    }).join('');
  }

  async function loadSales() {
    renderPendingBox();
    const list = $('salesList');
    for (const id of ['salesDate']) {
      const el = $(id);
      if (el && el.value !== state.salesDate) el.value = state.salesDate;
    }
    if (!hasPdvAuth()) {
      state.sales = [];
      state.resumo = zeroResumo();
      state.fiscalBySale = {};
      renderKpis(zeroResumo());
      if (list) {
        list.innerHTML = `<div class="empty"><span class="mi">key</span><strong>Entre com seu código de vendedor</strong><small>As vendas registradas no servidor aparecem aqui depois de entrar. As vendas offline continuam salvas neste aparelho.</small><button class="btn-line" type="button" data-open-login="1" style="margin-top:8px"><span class="mi">login</span>Entrar</button></div>`;
      }
      return;
    }
    const date = state.salesDate || todaySP();
    const seq = ++salesSeq;
    if (list) list.innerHTML = `<div class="empty"><span class="mi">sync</span><strong>Carregando vendas...</strong><small>Buscando as vendas do dia no servidor.</small></div>`;
    try {
      const [salesData, erpData] = await Promise.all([
        api(`/api/sales?date=${encodeURIComponent(date)}`),
        hasAdminAuth() ? api('/api/erp').catch(() => null) : Promise.resolve(null)
      ]);
      if (seq !== salesSeq) return;
      state.sales = Array.isArray(salesData?.vendas) ? salesData.vendas : [];
      state.resumo = salesData?.resumo || zeroResumo();
      if (erpData) state.fiscalBySale = docsBySale(erpData);
      renderKpis(state.resumo);
      renderSalesList();
    } catch (err) {
      if (seq !== salesSeq) return;
      state.sales = [];
      state.resumo = zeroResumo();
      surfaceSalesError(err, list);
    }
  }

  function surfaceSalesError(err, list) {
    renderKpis(zeroResumo());
    if (!list) return;
    const unauth = err && (err.status === 401 || err.status === 403);
    if (unauth) {
      const seller = hasSellerAuth();
      if (seller) {
        clearSellerSession(false);
        showLogin('Seu código de vendedor não é mais válido. Entre novamente com seu código.');
      }
      list.innerHTML = `<div class="empty"><span class="mi">key</span><strong>${seller ? 'Código de vendedor inválido' : 'Token de administração inválido'}</strong><small>Entre novamente para ver as vendas do dia.</small><button class="btn-line" type="button" ${seller ? 'data-open-login="1"' : 'data-open-config="1"'} style="margin-top:8px"><span class="mi">login</span>Entrar novamente</button></div>`;
    } else {
      list.innerHTML = `<div class="empty"><span class="mi">wifi_off</span><strong>Não foi possível carregar as vendas</strong><small>${escapeHtml(err?.message || 'Verifique a conexão com o servidor.')} As vendas offline pendentes continuam salvas neste aparelho.</small><button class="btn-line" type="button" data-reload-sales="1" style="margin-top:8px"><span class="mi">refresh</span>Tentar novamente</button></div>`;
    }
  }

  function goToSales(focusPending) {
    showScreen('sales');
    if ($('salesDate')) $('salesDate').value = state.salesDate || todaySP();
    loadSales().catch(() => {}).then(() => {
      if (!focusPending) return;
      if (!state.pendingSales.length) {
        toast('Nenhuma venda offline pendente.', 'info', 'cloud_done');
        return;
      }
      setTimeout(() => {
        const box = $('pendingBox');
        if (box) { try { box.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { /* ignore */ } }
      }, 80);
    });
  }

  async function syncPending(onlyLocalId, opts = {}) {
    if (state.syncingPending) return;
    let list = state.pendingSales.slice();
    if (onlyLocalId) list = list.filter((p) => p.localId === onlyLocalId);
    if (!list.length) {
      if (!opts.auto) toast('Nenhuma venda pendente para sincronizar.', 'info', 'cloud_done');
      return;
    }
    if (!hasPdvAuth()) {
      if (!opts.auto) { toast('Entre com seu código de vendedor para sincronizar as vendas.', 'error', 'key'); showLogin(); }
      return;
    }
    if (navigator.onLine === false) {
      if (!opts.auto) toast('Sem conexão. As vendas continuam salvas neste aparelho.', 'error', 'wifi_off');
      return;
    }
    state.syncingPending = true;
    renderChrome();
    let ok = 0;
    let failed = 0;
    let lastErr = '';
    const synced = {};
    for (const p of list) {
      try {
        const data = await api('/api/sales', { method: 'POST', body: JSON.stringify({ ...p.payload, localId: p.localId, criadoEm: p.payload.criadoEm || p.criadoEm }) });
        if (!data || !data.venda) throw new Error('Resposta inválida do servidor.');
        state.pendingSales = state.pendingSales.filter((x) => x.localId !== p.localId);
        savePending();
        synced[p.localId] = data.venda;
        ok += 1;
      } catch (err) {
        failed += 1;
        if (err.status === 401 || err.status === 403) { lastErr = hasSellerAuth() ? 'Código de vendedor inválido. Entre novamente.' : 'Token de administração inválido. Confira nas configurações.'; break; }
        if (err.status === 400) { p.error = err.message || 'Venda rejeitada pelo servidor.'; savePending(); lastErr = 'Venda não aceita: ' + p.error; continue; }
        lastErr = 'Sem conexão com o servidor. As vendas continuam salvas neste aparelho.';
        break;
      }
    }
    state.syncingPending = false;
    renderChrome();
    if (state.screen === 'sales') renderPendingBox();
    if (ok > 0) {
      toast(`${ok} venda${ok === 1 ? '' : 's'} sincronizada${ok === 1 ? '' : 's'} com sucesso!`, 'success', 'cloud_done');
      if (state.lastSale && state.lastSale.pending && state.lastSale.localId && synced[state.lastSale.localId]) {
        state.lastSale = synced[state.lastSale.localId];
        if (state.screen === 'success') showSuccess(state.lastSale);
      }
      refreshData({ silent: true }).catch(() => {});
      if (state.screen === 'sales') loadSales().catch(() => {});
      else if (state.screen === 'closing') loadClosing().catch(() => {});
    } else if (failed > 0 && !opts.auto) {
      toast(lastErr || 'Não foi possível sincronizar agora. Tente novamente.', 'error', 'sync_problem');
      if (/Código de vendedor inválido/.test(lastErr)) { clearSellerSession(false); showLogin(lastErr); }
      else if (/Token de administração inválido/.test(lastErr)) openConfig();
    }
  }

  function markNfce(saleId, doc) {
    const arr = state.fiscalBySale[saleId] || [];
    if (!arr.some((d) => isNfceKind(d.kind) && String(d.number) === String(doc.number))) {
      arr.push({ kind: NFCE_KIND, number: doc.number || '', status: doc.status || 'pendente' });
    }
    state.fiscalBySale[saleId] = arr;
    if (state.lastSale && state.lastSale.id === saleId) {
      state.lastSale._nfce = { number: doc.number || '', status: doc.status || 'pendente', kind: NFCE_KIND };
      if (state.screen === 'success') showSuccess(state.lastSale);
    }
    if (state.screen === 'sales') renderSalesList();
  }

  async function issueNfce(venda) {
    if (!venda || !venda.id) return;
    if (venda.pending) { toast('Sincronize a venda antes de emitir a NFC-e.', 'error', 'sync_problem'); return; }
    if (!hasAdminAuth()) { toast('A emissão da NFC-e local requer acesso administrativo no PDV.', 'error', 'key'); return; }
    if (navigator.onLine === false) { toast('Sem conexão. Conecte-se ao servidor para registrar a NFC-e local.', 'error', 'wifi_off'); return; }
    try {
      const erp = await api('/api/erp');
      const docs = Array.isArray(erp.fiscalDocs) ? erp.fiscalDocs : [];
      const existing = docs.find((d) => d && d.saleId === venda.id && isNfceKind(d.kind) && d.status !== 'cancelada');
      if (existing) {
        markNfce(venda.id, existing);
        toast(`NFC-e ${existing.number || ''} já registrada (${existing.status || 'pendente'}).`, 'info', 'receipt_long');
        return;
      }
      const sameKind = docs.filter((d) => d && isNfceKind(d.kind));
      const nextNumber = sameKind.length ? Math.max(...sameKind.map((d) => parseInt(String(d.number || '0'), 10) || 0)) + 1 : 1;
      const seriesCfg = (erp.invoiceSeries || []).find((x) => x && norm(x.kind) === norm(NFCE_KIND) && x.active !== false);
      const series = seriesCfg?.series || '1';
      const doc = {
        id: 'fd-' + uid(), kind: NFCE_KIND, number: String(nextNumber), series: String(series),
        date: todaySP(), saleId: venda.id, customer: venda.cliente?.nome || 'Consumidor final',
        total: round2(venda.total), status: 'pendente',
        note: 'Registro local do PDV — envio à SEFAZ pendente de certificado digital e configuração fiscal.'
      };
      erp.fiscalDocs = [doc, ...docs];
      await api('/api/erp', { method: 'POST', body: JSON.stringify(erp) });
      markNfce(venda.id, doc);
      toast(`NFC-e ${nextNumber} registrada localmente (pendente de envio à SEFAZ).`, 'success', 'receipt_long');
    } catch (err) {
      if (err.status === 401 || err.status === 403) { toast('Token de administração inválido. Confira nas configurações.', 'error', 'key'); openConfig(); return; }
      toast(err?.message || 'Não foi possível registrar a NFC-e local.', 'error');
    }
  }

  // =====================================================================
  // Fechamento de caixa (espelho no ERP)
  // =====================================================================
  function parseMoneyState(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? round2(v) : null;
    const s = String(v ?? '').trim().replace(/\s/g, '');
    if (!s) return null;
    const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
    const n = Number(normalized);
    return Number.isFinite(n) ? round2(n) : null;
  }

  function closingStats() {
    const date = state.closingDate || todaySP();
    const data = state.closingData && state.closingData.date === date ? state.closingData : { date, sales: [], closings: [], cashMovements: [] };
    const sales = Array.isArray(data.sales) ? data.sales : [];
    const agg = paymentAggFromSales(sales);
    const sum = (keys) => round2(keys.reduce((s, k) => s + (Number(agg[k]?.total) || 0), 0));
    const dinheiro = sum(['dinheiro']);
    const pix = sum(['pix', 'pix_m', 'pix_pos']);
    const credito = sum(['cartao_credito']);
    const debito = sum(['cartao_debito']);
    const total = round2(sales.reduce((s, x) => s + (Number(x.total) || 0), 0));
    const outros = Math.max(0, round2(total - dinheiro - pix - credito - debito));
    const moves = (Array.isArray(data.cashMovements) ? data.cashMovements : [])
      .filter((m) => m && String(m.date || '') === date && norm(m.account) === 'caixa')
      .slice()
      .sort((a, b) => String(b.id || '').localeCompare(String(a.id || '')));
    const cashIn = round2(moves.filter((m) => norm(m.type) === 'entrada').reduce((s, m) => s + (Number(m.amount) || 0), 0));
    const cashOut = round2(moves.filter((m) => norm(m.type) === 'saida').reduce((s, m) => s + (Number(m.amount) || 0), 0));
    return { data, sales, closings: Array.isArray(data.closings) ? data.closings : [], moves, cashIn, cashOut, dinheiro, pix, credito, debito, outros, total };
  }

  function goToClosing() {
    if (!hasAdminAuth()) {
      toast('Fechar caixa requer acesso administrativo no PDV.', 'info', 'lock');
      return;
    }
    state.closingDate = todaySP();
    state.closingOpening = '';
    state.closingCounted = '';
    state.closingNote = '';
    state.closingError = '';
    state.closingData = null;
    showScreen('closing');
    loadClosing();
  }

  let closingSeq = 0;

  async function loadClosing() {
    const date = state.closingDate || todaySP();
    state.closingLoading = true;
    state.closingError = '';
    if (!state.closingData || state.closingData.date !== date) {
      state.closingData = { date, sales: [], closings: [], cashMovements: [] };
    }
    renderClosing();
    if (!hasAdminAuth()) {
      state.closingLoading = false;
      state.closingData = { date, sales: [], closings: [], cashMovements: [] };
      renderClosing();
      return;
    }
    const seq = ++closingSeq;
    try {
      const [salesData, erpData] = await Promise.all([
        api(`/api/sales?date=${encodeURIComponent(date)}`),
        api('/api/erp')
      ]);
      if (seq !== closingSeq) return;
      state.closingLoading = false;
      state.closingData = {
        date,
        sales: Array.isArray(salesData?.vendas) ? salesData.vendas : [],
        closings: Array.isArray(erpData?.cashClosings) ? erpData.cashClosings : [],
        cashMovements: Array.isArray(erpData?.cashMovements) ? erpData.cashMovements : []
      };
      renderClosing();
    } catch (err) {
      if (seq !== closingSeq) return;
      state.closingLoading = false;
      state.closingError = err && (err.status === 401 || err.status === 403)
        ? 'Token de administração inválido. Confira nas configurações.'
        : (err?.message || 'Falha ao carregar os dados do caixa.');
      renderClosing();
    }
  }

  function renderClosing() {
    const wrap = $('closingWrap');
    if (!wrap) return;
    const date = state.closingDate || todaySP();
    const st = closingStats();
    const closings = st.closings
      .filter((c) => c && String(c.date || '') === date)
      .slice()
      .sort((a, b) => String(b.id || '').localeCompare(String(a.id || '')));
    const errorHtml = state.closingError
      ? `<div class="card"><div class="card-body"><div class="hint-box"><span class="mi">error</span><div>${escapeHtml(state.closingError)}</div></div><button class="btn-line" type="button" data-open-config="1" style="margin-top:8px"><span class="mi">settings</span>Configurar token</button></div></div>`
      : '';
    wrap.innerHTML = `
      <div class="date-row">
        <input type="date" id="closingDate" class="input" value="${escapeHtml(date)}" aria-label="Data do caixa">
        <button class="btn-soft" id="btnClosingToday" type="button">Hoje</button>
        <button class="btn-soft" id="btnReloadClosing" type="button" aria-label="Recarregar caixa"><span class="mi">refresh</span></button>
      </div>
      ${errorHtml}
      <div class="card">
        <div class="card-head"><h3><span class="mi">summarize</span> Resumo do dia</h3></div>
        <div class="card-body">
          ${state.closingLoading
            ? `<div class="empty" style="padding:20px 10px"><span class="mi">sync</span><strong>Carregando vendas do dia...</strong></div>`
            : `<div class="breakdown">
                <div class="bd-row"><span><span class="mi">receipt_long</span>Vendas</span><strong>${st.sales.length} · ${money(st.total)}</strong></div>
                <div class="bd-row"><span><span class="mi">payments</span>Dinheiro</span><strong>${money(st.dinheiro)}</strong></div>
                <div class="bd-row"><span><span class="mi">qr_code_2</span>PIX</span><strong>${money(st.pix)}</strong></div>
                <div class="bd-row"><span><span class="mi">credit_card</span>Cartão de crédito</span><strong>${money(st.credito)}</strong></div>
                <div class="bd-row"><span><span class="mi">credit_card</span>Cartão de débito</span><strong>${money(st.debito)}</strong></div>
                ${st.outros > 0.004 ? `<div class="bd-row"><span><span class="mi">more_horiz</span>Outros meios</span><strong>${money(st.outros)}</strong></div>` : ''}
                <div class="bd-row"><span><span class="mi">south_west</span>Suprimentos (entradas)</span><strong>${money(st.cashIn)}</strong></div>
                <div class="bd-row"><span><span class="mi">north_east</span>Sangrias (saídas)</span><strong>${money(st.cashOut)}</strong></div>
              </div>`}
        </div>
      </div>
      ${hasAdminAuth() ? `<div class="card">
        <div class="card-head"><h3><span class="mi">swap_vert</span> Sangria / Suprimento</h3></div>
        <div class="card-body">
          <div class="form-grid">
            <div class="field"><label for="cashMoveType">Tipo</label><select id="cashMoveType" class="input">
              <option value="suprimento">Suprimento (entrada de dinheiro)</option>
              <option value="sangria">Sangria (retirada de dinheiro)</option>
            </select></div>
            <div class="field"><label for="cashMoveAmount">Valor (R$)</label><input id="cashMoveAmount" class="input" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0,00"></div>
            <div class="field"><label for="cashMoveDesc">Descrição</label><input id="cashMoveDesc" class="input" type="text" maxlength="160" placeholder="Ex.: troco, depósito, pagamento" autocomplete="off"></div>
          </div>
          <button class="btn-soft" id="btnAddCashMove" type="button"><span class="mi">add</span> Registrar movimentação</button>
        </div>
      </div>` : ''}
      ${!state.token ? `<div class="card"><div class="card-body"><div class="hint-box"><span class="mi">key</span><div>Configure o token de administração para carregar as vendas do dia e registrar o fechamento no ERP.</div></div><button class="btn-line" type="button" data-open-config="1" style="margin-top:8px"><span class="mi">settings</span>Configurar token</button></div></div>` : ''}
      <div class="card closing-form">
        <div class="card-head"><h3><span class="mi">point_of_sale</span> Fechamento de caixa</h3></div>
        <div class="card-body">
          <div class="form-grid">
            <div class="field"><label for="closingOpening">Abertura (fundo de troco)</label><input id="closingOpening" class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0,00" value="${escapeHtml(state.closingOpening || '')}"></div>
            <div class="field"><label for="closingCounted">Dinheiro contado (R$)</label><input id="closingCounted" class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0,00" value="${escapeHtml(state.closingCounted || '')}"></div>
            <div class="field"><label for="closingOperator">Operador</label><input id="closingOperator" class="input" type="text" maxlength="60" value="${escapeHtml(state.closingOperator || 'PDV')}" autocomplete="off"></div>
            <div class="field"><label for="closingNote">Observação</label><input id="closingNote" class="input" type="text" maxlength="300" placeholder="Opcional" value="${escapeHtml(state.closingNote || '')}" autocomplete="off"></div>
          </div>
          <div class="breakdown" id="closingPreview" style="margin-top:12px"></div>
          <button class="btn-primary" id="btnRegisterClosing" type="button"><span class="mi">lock</span> Registrar fechamento</button>
        </div>
      </div>
      ${st.moves.length ? `<div class="section-label"><span class="mi">receipt_long</span> Sangrias e suprimentos do dia (${st.moves.length})</div>
      <div class="closing-list">
        ${st.moves.map((m) => {
          const isIn = norm(m.type) === 'entrada';
          const amt = round2(Number(m.amount) || 0);
          return `<div class="cl-row">
            <span class="mi" style="${isIn ? 'color:#2e7d32;' : 'color:#c62828;'}">${isIn ? 'south_west' : 'north_east'}</span>
            <div>
              <strong>${escapeHtml(m.category || (isIn ? 'Suprimento' : 'Sangria'))} · ${isIn ? '+' : '−'} ${money(amt)}</strong>
              <small>${escapeHtml(m.description || m.note || 'Sem descrição')}${m.user ? ' · ' + escapeHtml(m.user) : ''}</small>
            </div>
          </div>`;
        }).join('')}
      </div>` : ''}
      <div class="section-label"><span class="mi">history</span> Fechamentos do dia (${closings.length})</div>
      <div class="closing-list">
        ${closings.length ? closings.map((c) => {
          const ab = round2(Number(c.opening) || 0);
          const vendas = round2(Number(c.sales ?? 0) || 0);
          const entradas = round2(Number(c.cashIn) || 0);
          const saidas = round2(Number(c.cashOut) || 0);
          const close = round2(Number(c.closing ?? 0) || 0);
          const expected = round2(ab + vendas + entradas - saidas);
          const diff = round2(close - expected);
          const countTxt = c.salesCount != null ? `${Number(c.salesCount) || 0} venda(s) · ` : '';
          return `<div class="cl-row">
            <span class="mi">${String(c.status || '').toLowerCase() === 'divergente' ? 'error' : 'check_circle'}</span>
            <div>
              <strong>Abertura ${money(ab)} · Contado ${money(close)} · ${escapeHtml(c.status || (Math.abs(diff) < 0.005 ? 'conferido' : 'divergente'))}</strong>
              <small>${escapeHtml(c.user || 'PDV')} · ${countTxt}vendas em dinheiro ${money(vendas)}${entradas ? ` · entradas ${money(entradas)}` : ''}${saidas ? ` · saídas ${money(saidas)}` : ''} · esperado ${money(expected)} · diferença ${money(diff)}${c.note ? ' · ' + escapeHtml(c.note) : ''}</small>
            </div>
          </div>`;
        }).join('') : `<div class="empty"><span class="mi">history</span><strong>Nenhum fechamento neste dia</strong><small>Informe a abertura e o dinheiro contado para registrar o fechamento.</small></div>`}
      </div>`;
    bindClosingEvents();
  }

  function updateClosingPreview() {
    const box = $('closingPreview');
    if (!box) return;
    const st = closingStats();
    const opening = parseMoneyState(state.closingOpening) ?? 0;
    const countedRaw = String(state.closingCounted ?? '').trim();
    const counted = countedRaw === '' ? null : parseMoneyState(countedRaw);
    const expected = round2(opening + st.dinheiro + st.cashIn - st.cashOut);
    const diff = counted == null ? null : round2(counted - expected);
    box.innerHTML = `
      <div class="bd-row"><span><span class="mi">payments</span>Vendas em dinheiro</span><strong>${money(st.dinheiro)}</strong></div>
      <div class="bd-row"><span><span class="mi">account_balance_wallet</span>Abertura</span><strong>${money(opening)}</strong></div>
      <div class="bd-row"><span><span class="mi">south_west</span>Suprimentos (entradas)</span><strong>${money(st.cashIn)}</strong></div>
      <div class="bd-row"><span><span class="mi">north_east</span>Sangrias (saídas)</span><strong>${money(st.cashOut)}</strong></div>
      <div class="bd-row"><span><span class="mi">calculate</span>Esperado na gaveta</span><strong>${money(expected)}</strong></div>
      <div class="bd-row"><span><span class="mi">attach_money</span>Contado</span><strong>${counted == null ? '—' : money(counted)}</strong></div>
      <div class="bd-row"><span><span class="mi">balance</span>Diferença</span><strong>${diff == null ? '—' : money(diff)}</strong></div>`;
    const btn = $('btnRegisterClosing');
    if (btn) {
      const openingRaw = String(state.closingOpening ?? '').trim();
      const openingOk = openingRaw === '' || parseMoneyState(openingRaw) != null;
      btn.disabled = !!state.savingClosing || !state.token || !!state.closingError || !!state.closingLoading || counted == null || counted < 0 || !openingOk;
    }
  }

  function bindClosingEvents() {
    const dateEl = $('closingDate');
    if (dateEl) {
      dateEl.addEventListener('change', () => {
        state.closingDate = dateEl.value || todaySP();
        loadClosing();
      });
    }
    const todayBtn = $('btnClosingToday');
    if (todayBtn) todayBtn.addEventListener('click', () => { state.closingDate = todaySP(); loadClosing(); });
    const reloadBtn = $('btnReloadClosing');
    if (reloadBtn) reloadBtn.addEventListener('click', () => loadClosing());
    const bind = (id, key) => {
      const el = $(id);
      if (el) el.addEventListener('input', () => { state[key] = el.value; updateClosingPreview(); });
    };
    bind('closingOpening', 'closingOpening');
    bind('closingCounted', 'closingCounted');
    bind('closingOperator', 'closingOperator');
    bind('closingNote', 'closingNote');
    const reg = $('btnRegisterClosing');
    if (reg) reg.addEventListener('click', registerClosing);
    const addMove = $('btnAddCashMove');
    if (addMove) addMove.addEventListener('click', addCashMovement);
    updateClosingPreview();
  }

  async function addCashMovement() {
    if (!hasAdminAuth() || !state.token) {
      toast('Registrar sangria/suprimento requer acesso administrativo no PDV.', 'error', 'lock');
      return;
    }
    const type = $('cashMoveType')?.value === 'sangria' ? 'sangria' : 'suprimento';
    const amount = parseMoneyState($('cashMoveAmount')?.value);
    const desc = String($('cashMoveDesc')?.value || '').trim().slice(0, 160);
    if (amount == null || amount <= 0) {
      toast('Informe um valor maior que zero.', 'error', 'edit');
      $('cashMoveAmount')?.focus();
      return;
    }
    if (!desc) {
      toast('Informe a descrição da movimentação.', 'error', 'edit');
      $('cashMoveDesc')?.focus();
      return;
    }
    const date = state.closingDate || todaySP();
    const btn = $('btnAddCashMove');
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="mi">hourglass_top</span> Registrando...'; }
    try {
      const erp = await api('/api/erp');
      if (!erp || typeof erp !== 'object') throw new Error('Resposta inválida do ERP.');
      const user = String(state.closingOperator || state.sellerSession?.name || localStorage.getItem(OPERATOR_KEY) || 'PDV').trim().slice(0, 60) || 'PDV';
      const entry = {
        id: 'cm-' + uid(),
        date,
        type: type === 'sangria' ? 'saída' : 'entrada',
        account: 'Caixa',
        category: type === 'sangria' ? 'Sangria' : 'Suprimento',
        description: desc,
        amount: round2(amount),
        user,
        note: ''
      };
      const list = Array.isArray(erp.cashMovements) ? erp.cashMovements.slice() : [];
      list.push(entry);
      erp.cashMovements = list;
      await api('/api/erp', { method: 'POST', body: JSON.stringify(erp) });
      if (state.closingData && state.closingData.date === date) {
        const cur = Array.isArray(state.closingData.cashMovements) ? state.closingData.cashMovements.slice() : [];
        cur.push(entry);
        state.closingData = { ...state.closingData, cashMovements: cur };
      }
      toast(`${entry.category} de ${money(entry.amount)} registrada no caixa.`, 'success', 'swap_vert');
      renderClosing();
    } catch (err) {
      if (btn) { btn.disabled = false; btn.innerHTML = '<span class="mi">add</span> Registrar movimentação'; }
      if (err && (err.status === 401 || err.status === 403)) {
        toast('Token de administração inválido. Confira nas configurações.', 'error', 'key');
        openConfig();
        return;
      }
      toast(err?.message || 'Não foi possível registrar a movimentação.', 'error');
    }
  }

  async function registerClosing() {
    const readInput = (id, key) => { const el = $(id); if (el) state[key] = el.value; };
    readInput('closingOpening', 'closingOpening');
    readInput('closingCounted', 'closingCounted');
    readInput('closingOperator', 'closingOperator');
    readInput('closingNote', 'closingNote');
    if (!state.token) {
      toast('Configure o token de administração para registrar o fechamento no ERP.', 'error', 'key');
      openConfig();
      return;
    }
    const date = state.closingDate || todaySP();
    const opening = parseMoneyState(state.closingOpening);
    const counted = parseMoneyState(state.closingCounted);
    if (opening == null || opening < 0) {
      toast('Informe o valor de abertura (ou zero).', 'error', 'edit');
      $('closingOpening')?.focus();
      return;
    }
    if (counted == null || counted < 0) {
      toast('Informe o dinheiro contado na gaveta.', 'error', 'edit');
      $('closingCounted')?.focus();
      return;
    }
    if (state.closingLoading) {
      toast('Aguarde o carregamento das vendas do dia para registrar o fechamento.', 'info', 'hourglass_top');
      return;
    }
    if (state.closingError) {
      toast('Não foi possível carregar as vendas do dia. Recarregue antes de fechar o caixa.', 'error', 'sync_problem');
      return;
    }
    if (state.savingClosing) return;
    state.savingClosing = true;
    updateClosingPreview();
    const btn = $('btnRegisterClosing');
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="mi">hourglass_top</span> Registrando...'; }
    try {
      const erp = await api('/api/erp');
      if (!erp || typeof erp !== 'object') throw new Error('Resposta inválida do ERP.');
      const st = closingStats();
      const closeVal = round2(counted);
      const expected = round2(st.dinheiro + round2(opening) + st.cashIn - st.cashOut);
      const entry = {
        id: 'cx-' + uid(),
        date,
        user: (String(state.closingOperator || 'PDV').trim() || 'PDV').slice(0, 60),
        opening: round2(opening),
        // O ERP soma vendas + entradas - saídas à abertura para conferir o caixa.
        sales: st.dinheiro,
        salesCount: st.sales.length,
        cashIn: st.cashIn,
        cashOut: st.cashOut,
        closing: closeVal,
        status: Math.abs(closeVal - expected) < 0.005 ? 'conferido' : 'divergente',
        note: String(state.closingNote || '').trim().slice(0, 300)
      };
      const list = (Array.isArray(erp.cashClosings) ? erp.cashClosings.slice() : []);
      list.push(entry);
      erp.cashClosings = list;
      await api('/api/erp', { method: 'POST', body: JSON.stringify(erp) });
      try { localStorage.setItem(OPERATOR_KEY, entry.user); } catch { /* ignore */ }
      state.closingData = {
        date,
        sales: state.closingData && state.closingData.date === date ? state.closingData.sales : st.sales,
        closings: list,
        cashMovements: state.closingData && state.closingData.date === date && Array.isArray(state.closingData.cashMovements) ? state.closingData.cashMovements : []
      };
      state.closingOpening = '';
      state.closingCounted = '';
      state.closingNote = '';
      state.savingClosing = false;
      toast(`Fechamento registrado: contado ${money(entry.closing)} · esperado ${money(expected)} · ${entry.status}.`, 'success', 'lock');
      renderClosing();
    } catch (err) {
      state.savingClosing = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<span class="mi">lock</span> Registrar fechamento';
      }
      updateClosingPreview();
      if (err && (err.status === 401 || err.status === 403)) {
        toast('Token de administração inválido. Confira nas configurações.', 'error', 'key');
        openConfig();
        return;
      }
      toast(err?.message || 'Não foi possível registrar o fechamento.', 'error');
    }
  }

  // =====================================================================
  // Login (vendedor / administrador), configurações e barra superior
  // =====================================================================
  function accessLabel() {
    if (hasAdminAuth()) return 'Administrador';
    if (hasSellerAuth()) return `Vendedor: ${state.sellerSession?.name || 'identificando...'}`;
    return 'Sem acesso';
  }

  function renderConfigInfo() {
    const info = $('configInfo');
    if (!info) return;
    const updated = state.cacheAt ? formatDateTime(new Date(state.cacheAt).toISOString()) : 'ainda não sincronizado';
    const erpTxt = hasPdvAuth()
      ? (state.erpOnline ? 'conectado' : 'acesso salvo, sem conexão com o servidor agora')
      : 'sem acesso — entre com seu código de vendedor ou token de administração';
    info.innerHTML = `
      <p><strong>Acesso atual:</strong> ${escapeHtml(accessLabel())}</p>
      <p><strong>Servidor:</strong> ${escapeHtml(apiBase())}</p>
      <p><strong>Catálogo em cache:</strong> ${state.catalog.length} produto(s) · atualizado em ${escapeHtml(updated)}</p>
      <p><strong>ERP:</strong> ${escapeHtml(erpTxt)}</p>
      <p><strong>Vendas offline pendentes:</strong> ${state.pendingSales.length}</p>
      ${state.erpError ? `<p class="cfg-warn">${escapeHtml(state.erpError)}. Confira seu acesso.</p>` : ''}`;
  }

  function openConfig() {
    closeDrawer();
    if ($('tokenInput')) $('tokenInput').value = state.token || '';
    if ($('tokenRemember')) $('tokenRemember').checked = Boolean(readRememberedCredential(REMEMBER_ADMIN_KEY));
    renderConfigInfo();
    openModal('configModal');
  }

  function readRememberedCredential(key) {
    try { return String(localStorage.getItem(key) || '').trim(); } catch { return ''; }
  }
  function saveRememberedCredential(key, value, remember) {
    try {
      if (remember && value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch { /* ignore */ }
  }
  function applyRememberedLogins() {
    const sellerCode = readRememberedCredential(REMEMBER_SELLER_KEY);
    const adminToken = readRememberedCredential(REMEMBER_ADMIN_KEY);
    if ($('sellerLoginCode')) $('sellerLoginCode').value = sellerCode;
    if ($('sellerRemember')) $('sellerRemember').checked = Boolean(sellerCode);
    if ($('adminLoginToken')) $('adminLoginToken').value = adminToken;
    if ($('adminRemember')) $('adminRemember').checked = Boolean(adminToken);
    if ($('sellerLoginToggle') && $('sellerLoginCode')) {
      $('sellerLoginCode').type = 'password';
      $('sellerLoginToggle').innerHTML = '<span class="mi">visibility</span>';
    }
    if ($('adminLoginToggle') && $('adminLoginToken')) {
      $('adminLoginToken').type = 'password';
      $('adminLoginToggle').innerHTML = '<span class="mi">visibility</span>';
    }
  }

  function showLogin(message = '') {
    const gate = $('loginGate');
    if (!gate) return;
    gate.hidden = false;
    closeDrawer();
    refreshLock();
    applyRememberedLogins();
    if (message) showSellerLoginError(message);
    setTimeout(() => { if (gate.hidden === false) $('sellerLoginCode')?.focus(); }, 60);
  }

  function hideLogin() {
    const gate = $('loginGate');
    if (gate) gate.hidden = true;
    refreshLock();
  }

  function showSellerLoginError(msg) {
    const el = $('sellerLoginError');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function showAdminLoginError(msg) {
    const el = $('adminLoginError');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function setLoginBusy(btn, busy, label) {
    if (!btn) return;
    btn.disabled = busy;
    btn.innerHTML = busy ? '<span class="mi">hourglass_top</span> Verificando...' : label;
  }

  function clearSellerSession(notify = true) {
    try {
      localStorage.removeItem(SELLER_TOKEN_KEY);
      localStorage.removeItem(SELLER_SESSION_KEY);
    } catch { /* ignore */ }
    state.sellerToken = '';
    state.sellerSession = null;
    state.seller = '';
    state.erpOnline = false;
    state.erpAuthOk = null;
    state.erpError = '';
    state.erpInfo = emptyInfo();
    if (state.catalogRaw.length) {
      state.catalog = mergeCatalog(state.catalogRaw, null);
      saveCache();
    }
    recalcCartPrices();
    saveCart();
    renderSelects();
    renderCart();
    renderChrome();
    if (notify) toast('Acesso de vendedor encerrado.', 'info', 'logout');
  }

  async function applyAdminAccess(raw, { offlineOk = false, fromModal = false } = {}) {
    state.token = raw;
        syncManualUi();
    state.erpAuthOk = null;
    state.erpError = '';
    try {
      localStorage.setItem(TOKEN_KEY, raw);
      localStorage.removeItem(SELLER_TOKEN_KEY);
      localStorage.removeItem(SELLER_SESSION_KEY);
    } catch { /* ignore */ }
    state.sellerToken = '';
    state.sellerSession = null;
    hideLogin();
    if (fromModal) closeModal('configModal');
    toast(offlineOk ? 'Sem conexão para validar agora. Acesso salvo para quando conectar.' : 'Acesso administrativo ativo. Sincronizando catálogo e ERP...', offlineOk ? 'info' : 'success', offlineOk ? 'wifi_off' : 'key');
    await refreshData({ silent: true });
    renderConfigInfo();
    if (state.screen === 'sales') loadSales().catch(() => {});
    else if (state.screen === 'closing') loadClosing().catch(() => {});
    if (state.pendingSales.length && navigator.onLine !== false) syncPending(null, { auto: true });
  }

  async function handleSellerLogin(ev) {
    ev.preventDefault();
    if (state.loggingIn) return;
    const code = String($('sellerLoginCode')?.value || '').trim();
    if (!code) {
      showSellerLoginError('Digite o código de acesso do vendedor.');
      $('sellerLoginCode')?.focus();
      return;
    }
    const rememberLogin = Boolean($('sellerRemember')?.checked);
    const btn = $('sellerLoginBtn');
    const normalLabel = '<span class="mi">login</span><span>Entrar</span>';
    state.loggingIn = true;
    showSellerLoginError('');
    setLoginBusy(btn, true);
    try {
      const res = await fetch(apiBase() + '/api/seller/data', {
        headers: { 'x-seller-token': code },
        cache: 'no-store'
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const err = new Error(data?.error || `Erro ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const seller = data?.seller;
      if (!seller?.name || !data?.erp) throw new Error('Resposta inválida do servidor.');
      try {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.setItem(SELLER_TOKEN_KEY, code);
      } catch { /* ignore */ }
      saveRememberedCredential(REMEMBER_SELLER_KEY, code, rememberLogin);
      state.token = '';
    syncManualUi();
    syncManualUi();
      state.sellerToken = code;
      setSellerSession(seller);
      state.erpAuthOk = true;
      state.erpOnline = true;
      state.erpError = '';
      if (data.erp) {
        state.erpInfo = extractInfo(data.erp);
        saveCache();
      }
      hideLogin();
      $('sellerLoginCode').value = '';
      toast(`Olá, ${seller.name}! Acesso de vendedor ativo.`, 'success', 'verified_user');
      renderSelects();
      renderCart();
      renderChrome();
      if (state.screen === 'home') renderHome();
      else if (state.screen === 'category') renderCategory();
      await refreshData({ silent: true });
      if (state.pendingSales.length && navigator.onLine !== false) syncPending(null, { auto: true });
    } catch (err) {
      if (err.status === 401) showSellerLoginError('Código inválido ou vendedor inativo. Confira o código no ERP em Pessoas → Equipe → Vendedor.');
      else if (err.status === 503) showSellerLoginError(err.message);
      else if (!err.status) showSellerLoginError('Não foi possível conectar ao servidor. Verifique se o PC está ligado e o PDV está na mesma rede.');
      else showSellerLoginError(err.message || 'Não foi possível entrar agora. Tente novamente.');
    } finally {
      state.loggingIn = false;
      setLoginBusy(btn, false, normalLabel);
    }
  }

  async function handleAdminLogin(ev) {
    ev.preventDefault();
    if (state.loggingIn) return;
    const raw = String($('adminLoginToken')?.value || '').trim();
    if (!raw) {
      showAdminLoginError('Informe o token de administração do servidor.');
      $('adminLoginToken')?.focus();
      return;
    }
    const rememberLogin = Boolean($('adminRemember')?.checked);
    const btn = $('adminLoginBtn');
    const normalLabel = '<span class="mi">login</span> Entrar como administrador';
    state.loggingIn = true;
    showAdminLoginError('');
    setLoginBusy(btn, true);
    let valid = true;
    let offline = false;
    try {
      const res = await fetch(apiBase() + '/api/erp', { headers: { 'x-admin-token': raw }, cache: 'no-store' });
      if (res.status === 401 || res.status === 403) valid = false;
    } catch { offline = true; }
    setLoginBusy(btn, false, normalLabel);
    state.loggingIn = false;
    if (!valid) {
      showAdminLoginError('Token inválido. Use o valor de VIDEOS_ADMIN_TOKEN do servidor.');
      return;
    }
    saveRememberedCredential(REMEMBER_ADMIN_KEY, raw, rememberLogin);
    $('adminLoginToken').value = '';
    await applyAdminAccess(raw, { offlineOk: offline });
  }

  async function saveToken() {
    const raw = String($('tokenInput')?.value || '').trim();
    if (!raw) {
      toast('Informe o token de administração ou use "Sair / trocar acesso".', 'error', 'key');
      $('tokenInput')?.focus();
      return;
    }
    const rememberToken = Boolean($('tokenRemember')?.checked);
    const btn = $('btnSaveToken');
    const old = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Validando...'; }
    let valid = true;
    let offline = false;
    try {
      const res = await fetch(apiBase() + '/api/erp', { headers: { 'x-admin-token': raw } });
      if (res.status === 401 || res.status === 403) {
        valid = false;
        toast('Token inválido. Confira o token de administração configurado no servidor.', 'error', 'key');
      }
    } catch {
      offline = true;
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = old; }
    }
    if (!valid) return;
    saveRememberedCredential(REMEMBER_ADMIN_KEY, raw, rememberToken);
    await applyAdminAccess(raw, { offlineOk: offline, fromModal: true });
  }

  function clearToken() {
    state.token = '';
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
    if ($('tokenInput')) $('tokenInput').value = '';
    clearSellerSession(false);
    state.erpInfo = emptyInfo();
    state.erpOnline = false;
    state.erpAuthOk = null;
    state.erpError = '';
    recalcCartPrices();
    saveCart();
    renderSelects();
    renderCart();
    renderChrome();
    closeModal('configModal');
    showLogin();
    toast('Acesso encerrado. Entre com o código do vendedor ou o token de administração.', 'info', 'logout');
  }

  function screenTitle() {
    if (state.screen === 'category') return state.category?.name || 'Produtos';
    if (state.screen === 'payment') return 'Pagamento';
    if (state.screen === 'success') return 'Venda concluída';
    if (state.screen === 'sales') return 'Vendas do dia';
    if (state.screen === 'customers') return 'Cadastrar clientes';
    if (state.screen === 'closing') return 'Fechar caixa';
    return 'Daggo PDV';
  }

  function renderChrome() {
    const online = navigator.onLine !== false;
    const pill = $('netPill');
    if (pill) {
      const linked = online && state.erpOnline;
      pill.classList.toggle('off', !linked);
      const ic = !online ? 'wifi_off' : (state.erpOnline ? 'wifi' : 'sync_problem');
      const txt = !online ? 'Offline' : (state.erpOnline ? 'Online' : 'ERP');
      pill.innerHTML = `<span class="mi">${ic}</span><span class="net-txt">${txt}</span>`;
      pill.title = !online
        ? 'Sem internet — vendas ficam salvas neste aparelho'
        : (state.erpOnline ? 'Conectado ao servidor' : (hasPdvAuth() ? 'Acesso salvo, mas o servidor não respondeu' : 'Sem acesso — entre com seu código'));
    }
    const navClosing = $('navClosing');
    if (navClosing) navClosing.hidden = !hasAdminAuth();
    if ($('topbarTitle')) $('topbarTitle').textContent = screenTitle();
    if ($('drawerCompany')) $('drawerCompany').textContent = state.erpInfo.storeName || 'Daggo Química';
    if ($('pendingCount')) $('pendingCount').textContent = String(state.pendingSales.length);
    const foot = $('drawerFoot');
    if (foot) {
      const updated = state.cacheAt ? formatTime(new Date(state.cacheAt).toISOString()) : '—';
      const statusTxt = !hasPdvAuth() ? 'Sem acesso' : (state.erpOnline ? 'ERP conectado' : 'Sem conexão agora');
      foot.innerHTML = `<strong>${escapeHtml(state.erpInfo.storeName || 'Daggo Química')}</strong>
        <span>${escapeHtml(accessLabel())} · ${statusTxt} · ${state.pendingSales.length} venda(s) pendente(s)</span>
        <span>Catálogo: ${state.catalog.length} produto(s) · atualizado ${escapeHtml(updated)}</span>
        <span>Servidor: <code>${escapeHtml(apiBase())}</code></span>`;
    }
  }

  // =====================================================================
  // Ações diversas (manual, cliente, drawer, confirmações)
  // =====================================================================
  function syncManualUi() {
    const on = !!state.token;
    const a = $('btnManualTop');
    const b = $('btnManualCart');
    if (a) a.style.display = on ? '' : 'none';
    if (b) b.style.display = on ? '' : 'none';
  }

  function openManual() {
    if (!state.token) {
      toast('Adicionar item manual ? permitido apenas para administrador.', 'info', 'lock');
      return;
    }
    if ($('manualName')) $('manualName').value = '';
    if ($('manualQty')) $('manualQty').value = '1';
    if ($('manualPrice')) $('manualPrice').value = '';
    openModal('manualModal');
    setTimeout(() => $('manualName')?.focus(), 70);
  }

  function submitManual() {
    const nome = String($('manualName')?.value || '').trim();
    const qtd = parseMoneyState($('manualQty')?.value);
    const preco = parseMoneyState($('manualPrice')?.value);
    if (!nome) { toast('Informe o nome do item manual.', 'error', 'edit'); $('manualName')?.focus(); return; }
    if (qtd == null || qtd <= 0) { toast('Informe uma quantidade maior que zero.', 'error', 'edit'); $('manualQty')?.focus(); return; }
    if (preco == null || preco < 0) { toast('Informe o preço unitário (pode ser zero).', 'error', 'edit'); $('manualPrice')?.focus(); return; }
    addManual({ nome, qtd, precoUnit: preco });
    closeModal('manualModal');
  }

  async function clearCartWithConfirm() {
    if (!state.cart.length) { closeCart(); return; }
    const ok = await askConfirm({ title: 'Limpar pedido?', text: 'Todos os itens do pedido serão removidos.', okLabel: 'Limpar pedido' });
    if (!ok) return;
    clearCartState();
    toast('Pedido limpo.', 'info', 'delete_sweep');
  }

  function goHome() {
    closeDrawer();
    if (state.scan.active) stopScan();
    showScreen('home');
    renderHome();
  }

  function renderCustomersScreen() {
    const box = $('customersContent');
    if (!box || box.getAttribute('data-rendered') === '1') return;
    box.setAttribute('data-rendered', '1');
    const tipoOpts = ['Pessoa física', 'Pessoa jurídica', 'Estrangeiro']
      .map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
    const tipoTelOpts = ['Celular', 'Comercial', 'Residencial', 'WhatsApp', 'Outro']
      .map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
    box.innerHTML = `
      <div class="card pdv-customer-card">
        <div class="card-body">
          <div class="cust-card-head">
            <h3><span class="mi">person</span>Novo cliente</h3>
            <p>O cadastro entra com situação Pendente e será ativado pelo ERP após a consulta.</p>
          </div>
          <div class="section-label"><span class="mi">badge</span>Informações gerais</div>
          <form id="pdvCustForm" novalidate>
            <div class="form-grid">
              <div class="field">
                <label for="pcCodigo">Código</label>
                <input class="input" id="pcCodigo" type="text" placeholder="Automático" autocomplete="off">
              </div>
              <div class="field">
                <label for="pcTipo">Tipo de cliente</label>
                <select class="input" id="pcTipo">${tipoOpts}</select>
              </div>
              <div class="field">
                <label for="pcCpfCnpj" id="pcDocLabel">CPF</label>
                <input class="input" id="pcCpfCnpj" type="text" placeholder="000.000.000-00" autocomplete="off">
              </div>
              <div class="field">
                <label>Situação</label>
                <div style="display:flex;align-items:center;min-height:42px"><span class="badge amber" title="O cadastro será analisado e ativado no ERP"><span class="mi" style="font-size:14px">hourglass_top</span>Pendente</span></div>
              </div>
              <div class="field span2">
                <label for="pcNome">Nome <b class="req">*</b></label>
                <input class="input" id="pcNome" type="text" placeholder="Nome do cliente" autocomplete="off" maxlength="120">
              </div>
              <div class="field">
                <label for="pcApelido">Apelido</label>
                <input class="input" id="pcApelido" type="text" placeholder="Apelido" autocomplete="off" maxlength="120">
              </div>
              <div class="field">
                <label for="pcNasc" id="pcNascLabel">Data de nascimento</label>
                <input class="input" id="pcNasc" type="date">
              </div>
              <div class="field">
                <label for="pcRg">RG</label>
                <input class="input" id="pcRg" type="text" placeholder="RG" autocomplete="off" maxlength="30">
              </div>
              <div class="field">
                <label for="pcIE">Inscrição estadual</label>
                <input class="input" id="pcIE" type="text" placeholder="Inscrição estadual" autocomplete="off" maxlength="40">
              </div>
              <div class="field">
                <label for="pcTipoTel">Tipo tel.</label>
                <select class="input" id="pcTipoTel">${tipoTelOpts}</select>
              </div>
              <div class="field">
                <label for="pcTelefone">Telefone</label>
                <input class="input" id="pcTelefone" type="tel" inputmode="tel" placeholder="Somente números" autocomplete="off" maxlength="40">
              </div>
              <div class="field">
                <label for="pcEmail">E-mail</label>
                <input class="input" id="pcEmail" type="email" placeholder="email@exemplo.com" autocomplete="off" maxlength="160">
              </div>
              <div class="field">
                <label for="pcContato">Contato</label>
                <input class="input" id="pcContato" type="text" placeholder="Pessoa de contato" autocomplete="off" maxlength="120">
              </div>
            </div>
            <div class="section-label section-label-row">
              <span class="mi">location_on</span>
              <span>Endereço <small>(opcional)</small></span>
              <button class="geo-btn" id="pcGeoBtn" type="button" aria-label="Usar minha localização atual" title="Usar minha localização atual"><span class="mi">my_location</span></button>
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="pcCep">CEP</label>
                <input class="input" id="pcCep" type="text" inputmode="numeric" placeholder="00000-000" autocomplete="off" maxlength="9">
              </div>
              <div class="field">
                <label for="pcNumero">Número</label>
                <input class="input" id="pcNumero" type="text" placeholder="Nº" autocomplete="off" maxlength="30">
              </div>
              <div class="field span2">
                <label for="pcEndereco">Endereço</label>
                <input class="input" id="pcEndereco" type="text" placeholder="Rua, Avenida..." autocomplete="off" maxlength="200">
              </div>
              <div class="field">
                <label for="pcComplemento">Complemento</label>
                <input class="input" id="pcComplemento" type="text" placeholder="Apto, sala..." autocomplete="off" maxlength="120">
              </div>
              <div class="field">
                <label for="pcBairro">Bairro</label>
                <input class="input" id="pcBairro" type="text" placeholder="Bairro" autocomplete="off" maxlength="100">
              </div>
              <div class="field">
                <label for="pcCidade">Cidade</label>
                <input class="input" id="pcCidade" type="text" placeholder="Cidade" autocomplete="off" maxlength="100">
              </div>
              <div class="field">
                <label for="pcEstado">Estado</label>
                <input class="input" id="pcEstado" type="text" placeholder="UF" autocomplete="off" maxlength="2">
              </div>
              <div class="field span2">
                <label for="pcReferencia">Referência</label>
                <input class="input" id="pcReferencia" type="text" placeholder="Ponto de referência" autocomplete="off" maxlength="200">
              </div>
            </div>
            <p class="feedback" id="pcFeedback" role="status" aria-live="polite"></p>
            <div class="customer-form-actions">
              <button class="btn-primary" type="submit" id="pcSave"><span class="mi">save</span>Salvar cliente</button>
            </div>
          </form>
        </div>
      </div>`;

    const form = box.querySelector('#pdvCustForm');
    const q = (id) => box.querySelector('#' + id);
    const tipo = q('pcTipo');
    const docLabel = q('pcDocLabel');
    const docInput = q('pcCpfCnpj');
    const nascLabel = q('pcNascLabel');
    const syncTipo = () => {
      const v = tipo ? tipo.value : 'Pessoa física';
      const isPF = v === 'Pessoa física';
      const isPJ = v === 'Pessoa jurídica';
      if (docLabel) docLabel.textContent = isPF ? 'CPF' : (isPJ ? 'CNPJ' : 'Documento');
      if (docInput) docInput.placeholder = isPF ? '000.000.000-00' : (isPJ ? '00.000.000/0000-00' : 'Documento');
      if (nascLabel) nascLabel.textContent = isPJ ? 'Data de fundação' : 'Data de nascimento';
    };
    if (tipo) tipo.addEventListener('change', syncTipo);
    syncTipo();

    const cepEl = q('pcCep');
    if (cepEl) {
      let lastCep = '';
      const runCep = async () => {
        const digits = String(cepEl.value || '').replace(/\D/g, '');
        if (digits.length !== 8 || digits === lastCep) return;
        lastCep = digits;
        try {
          const data = await lookupCepRaw(digits);
          if (!data) { toast('CEP não encontrado.', 'warn'); return; }
          const setVal = (id, val, force = false) => {
            if (!val) return;
            const el = q(id);
            if (el && (force || !el.value)) el.value = val;
          };
          if (data.cep) cepEl.value = data.cep;
          setVal('pcEndereco', data.address, true);
          setVal('pcBairro', data.neighborhood, true);
          setVal('pcCidade', data.city, true);
          setVal('pcEstado', data.state, true);
          setVal('pcComplemento', data.complement, false);
          toast('Endereço preenchido pelo CEP.', 'success');
        } catch {
          toast('Não foi possível buscar o CEP.', 'error');
        }
      };
      cepEl.addEventListener('blur', runCep);
      cepEl.addEventListener('change', runCep);
      cepEl.addEventListener('input', () => {
        const digits = String(cepEl.value || '').replace(/\D/g, '');
        if (digits.length === 8) runCep();
      });
      const estadoEl = q('pcEstado');
      if (estadoEl) estadoEl.addEventListener('input', () => { estadoEl.value = estadoEl.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2); });
    }

    const geoBtn = q('pcGeoBtn');
    if (geoBtn) {
      geoBtn.addEventListener('click', () => {
        const fb = q('pcFeedback');
        if (fb) { fb.className = 'feedback'; fb.textContent = ''; }
        if (!navigator.geolocation) {
          toast('Localização não disponível neste dispositivo.', 'error');
          return;
        }
        if (!window.isSecureContext) {
          toast('A localização precisa de conexão segura (HTTPS ou localhost).', 'error');
          return;
        }
        const old = geoBtn.innerHTML;
        geoBtn.disabled = true;
        geoBtn.innerHTML = '<span class="mi spin">sync</span>';
        if (fb) fb.textContent = 'Calibrando localização...';
        const setFb = (msg, isError = false) => {
          if (!fb) return;
          fb.className = isError ? 'feedback error' : 'feedback';
          fb.textContent = msg || '';
        };
        const finishBtn = () => {
          geoBtn.disabled = false;
          geoBtn.innerHTML = old;
        };
        const fail = (msg) => {
          finishBtn();
          setFb(msg, true);
          toast(msg, 'error');
        };
        // Coleta várias leituras (watchPosition) e usa a de melhor precisão,
        // evitando posições antigas em cache ou leituras imprecisas por rede.
        const getBestPosition = () => new Promise((resolve, reject) => {
          let best = null;
          let done = false;
          let watchId = null;
          let timer = null;
          const cleanup = () => {
            if (watchId != null) { try { navigator.geolocation.clearWatch(watchId); } catch { /* ignore */ } }
            if (timer != null) clearTimeout(timer);
          };
          const finish = (err) => {
            if (done) return;
            done = true;
            cleanup();
            if (err) reject(err); else resolve(best);
          };
          const consider = (pos) => {
            if (!pos || !pos.coords) return;
            const acc = Number(pos.coords.accuracy) || Infinity;
            if (!best || acc < (Number(best.coords.accuracy) || Infinity)) best = pos;
            const label = Number.isFinite(acc)
              ? (acc < 1000 ? `${Math.round(acc)} m` : `${(acc / 1000).toFixed(1).replace('.', ',')} km`)
              : '?';
            if (fb && !fb.classList.contains('error')) fb.textContent = `Calibrando localização... precisão ~${label}`;
            if (acc <= 25) finish();
          };
          timer = setTimeout(() => {
            if (best) finish();
            else finish(new Error('Tempo esgotado ao obter a localização. Vá para um local aberto e tente novamente.'));
          }, 9000);
          try {
            watchId = navigator.geolocation.watchPosition(consider, (err) => {
              if (err && err.code === 1) {
                const e = new Error('Permita o acesso à localização para preencher o endereço.');
                e.code = 1;
                finish(e);
              } else if (!best) {
                const e = new Error('Não foi possível obter sua localização. Verifique se o GPS/localização está ativo.');
                e.code = err?.code;
                finish(e);
              }
            }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
          } catch (err) {
            finish(err);
          }
        });
        (async () => {
          try {
            const pos = await getBestPosition();
            const { latitude, longitude } = pos.coords;
            const accuracy = Number(pos.coords.accuracy) || 0;
            console.debug('PDV geolocalização', { latitude, longitude, accuracy });
            if (accuracy > 2000) {
              const label = `${(accuracy / 1000).toFixed(1).replace('.', ',')} km`;
              fail(`Localização muito imprecisa (precisão ~${label}). Ative o GPS/localização precisa do aparelho e tente novamente.`);
              return;
            }
            if (fb) fb.textContent = 'Buscando endereço da localização...';
            const data = await api(`/api/geo/reverse?lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`);
            const setGeo = (id, val) => { const el = q(id); if (el) el.value = val || ''; };
            setGeo('pcCep', data?.cep || '');
            setGeo('pcEndereco', data?.endereco || '');
            setGeo('pcBairro', data?.bairro || '');
            setGeo('pcCidade', data?.cidade || '');
            setGeo('pcEstado', String(data?.estado || '').toUpperCase().slice(0, 2));
            if (data?.cep || data?.endereco || data?.cidade) {
              finishBtn();
              if (accuracy > 300) {
                const label = `${Math.round(accuracy)} m`;
                setFb(`Endereço preenchido, mas a localização está aproximada (precisão ~${label}). Confira os dados.`);
                toast('Endereço preenchido. Confira os dados pela precisão da localização.', 'info');
              } else {
                setFb('');
                toast('Endereço preenchido pela localização.', 'success');
              }
              q('pcNumero')?.focus();
            } else {
              fail('Não foi possível identificar o endereço da localização.');
            }
          } catch (err) {
            fail(err?.message || 'Não foi possível obter o endereço da localização.');
          }
        })();
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fb = q('pcFeedback');
      if (fb) { fb.className = 'feedback'; fb.textContent = ''; }
      const nome = String(q('pcNome')?.value || '').trim();
      if (nome.length < 2) {
        if (fb) { fb.textContent = 'Informe o nome do cliente.'; fb.classList.add('error'); }
        q('pcNome')?.focus();
        return;
      }
      const payload = {
        nome,
        codigo: String(q('pcCodigo')?.value || '').trim(),
        tipoCliente: String(q('pcTipo')?.value || 'Pessoa física').trim(),
        cpfCnpj: String(q('pcCpfCnpj')?.value || '').trim(),
        situacao: 'Pendente',
        apelido: String(q('pcApelido')?.value || '').trim(),
        dataNascimento: String(q('pcNasc')?.value || '').trim(),
        rg: String(q('pcRg')?.value || '').trim(),
        inscricaoEstadual: String(q('pcIE')?.value || '').trim(),
        tipoTel: String(q('pcTipoTel')?.value || 'Celular').trim(),
        telefone: String(q('pcTelefone')?.value || '').trim(),
        email: String(q('pcEmail')?.value || '').trim(),
        contato: String(q('pcContato')?.value || '').trim(),
        cep: String(q('pcCep')?.value || '').trim(),
        endereco: String(q('pcEndereco')?.value || '').trim(),
        numero: String(q('pcNumero')?.value || '').trim(),
        complemento: String(q('pcComplemento')?.value || '').trim(),
        bairro: String(q('pcBairro')?.value || '').trim(),
        cidade: String(q('pcCidade')?.value || '').trim(),
        estado: String(q('pcEstado')?.value || '').trim().toUpperCase(),
        referencia: String(q('pcReferencia')?.value || '').trim(),
        origem: 'pdv'
      };
      payload.telefones = (payload.telefone || payload.contato)
        ? [{ tipo: payload.tipoTel, numero: payload.telefone, contato: payload.contato }]
        : [];
      payload.emails = payload.email
        ? [{ email: payload.email, contato: payload.contato }]
        : [];
      payload.enderecos = (payload.cep || payload.endereco || payload.cidade || payload.bairro || payload.numero)
        ? [{
            cep: payload.cep,
            estado: payload.estado,
            cidade: payload.cidade,
            endereco: payload.endereco,
            numero: payload.numero,
            complemento: payload.complemento,
            bairro: payload.bairro,
            referencia: payload.referencia
          }]
        : [];
      const btn = q('pcSave');
      const old = btn ? btn.innerHTML : '';
      if (btn) { btn.disabled = true; btn.innerHTML = '<span class="mi spin">sync</span>Salvando...'; }
      try {
        await api('/api/customers/upsert', { method: 'POST', body: JSON.stringify({ cliente: payload }) });
        state.customersLoaded = false;
        toast('Cliente cadastrado como Pendente. Aguardando aprovação no ERP.', 'success', 'person_add');
        form.reset();
        if (q('pcTipo')) q('pcTipo').value = 'Pessoa física';
        if (q('pcTipoTel')) q('pcTipoTel').value = 'Celular';
        syncTipo();
        q('pcNome')?.focus();
      } catch (err) {
        if (fb) { fb.textContent = err?.message || 'Não foi possível salvar o cliente.'; fb.classList.add('error'); }
      } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = old; }
      }
    });
  }

  function goToCustomers() {
    closeDrawer();
    if (state.scan.active) stopScan();
    renderCustomersScreen();
    showScreen('customers');
  }

  // =====================================================================
  // Eventos
  // =====================================================================
  function bindEvents() {
    syncManualUi();
    // --- alteração de quantidade no carrinho / prazo ---
    document.addEventListener('change', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      const qtyInput = t.closest('[data-qty-id]');
      if (qtyInput && qtyInput.closest('#cartItems')) {
        const id = qtyInput.getAttribute('data-qty-id');
        const val = parseFloat(String(qtyInput.value).replace(',', '.'));
        if (id) setCartQty(id, val);
        return;
      }
      if (t.id === 'payPrazoCustom') {
        const n = Math.max(1, Math.round(Number(t.value) || 30));
        state.payPrazoDias = n;
        if (state.payments[0]) state.payments[0].prazoDias = n;
        state.pendingCharge = null;
        renderPaymentScreen();
      }
    });

    // --- clique global (delegação) ---
    document.addEventListener('click', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;

      const nav = t.closest('[data-nav]');
      if (nav) {
        const dest = nav.getAttribute('data-nav');
        closeDrawer();
        if (dest === 'home') { goHome(); return; }
        if (dest === 'sales') { state.salesDate = todaySP(); goToSales(false); return; }
        if (dest === 'customers') { goToCustomers(); return; }
        if (dest === 'closing') { goToClosing(); return; }
        if (dest === 'pending') { state.salesDate = todaySP(); goToSales(true); return; }
        if (dest === 'sync') { refreshData().then((ok) => { toast(ok ? 'Catálogo e ERP sincronizados.' : 'Não foi possível sincronizar o catálogo agora.', ok ? 'success' : 'error', 'sync'); if (state.screen === 'home') renderHome(); else if (state.screen === 'category') renderCategory(); }).catch(() => {}); return; }
        if (dest === 'config') { openConfig(); return; }
        return;
      }

      if (t.closest('[data-close-cart]')) { closeCart(); return; }

      const addEl = t.closest('[data-add-code]');
      if (addEl) { handleAddFromEl(addEl); return; }

      const groupEl = t.closest('[data-group-id]');
      if (groupEl) { openCategory(groupEl.getAttribute('data-group-id') || '__all__'); return; }

      if (t.closest('[data-retry-catalog]')) { refreshData().catch(() => {}); return; }

      const cartAction = t.closest('[data-action]');
      if (cartAction && cartAction.closest('#cartItems')) {
        const row = cartAction.closest('[data-id]');
        const id = row?.getAttribute('data-id');
        const action = cartAction.getAttribute('data-action');
        if (id) {
          if (action === 'inc') updateQty(id, 1);
          else if (action === 'dec') updateQty(id, -1);
          else if (action === 'remove') removeCartItem(id);
        }
        return;
      }

      const instBtn = t.closest('[data-set-inst]');
      if (instBtn) {
        const n = Math.max(1, Math.round(Number(instBtn.getAttribute('data-set-inst')) || 1));
        state.payInstallments = n;
        if (state.payments[0]) state.payments[0].parcelas = n;
        state.pendingCharge = null;
        renderPaymentScreen();
        return;
      }

      const prazoBtn = t.closest('[data-set-prazo]');
      if (prazoBtn) {
        const n = Math.max(1, Math.round(Number(prazoBtn.getAttribute('data-set-prazo')) || 30));
        state.payPrazoDias = n;
        if (state.payments[0]) state.payments[0].prazoDias = n;
        state.pendingCharge = null;
        renderPaymentScreen();
        return;
      }

      if (t.closest('#btnSendChargeWhats')) {
        sendChargeOnly();
        return;
      }

      const payBtn = t.closest('[data-pay]');
      if (payBtn) {
        const metodo = payBtn.getAttribute('data-pay') || '';
        if (PAY_METHODS[metodo]) {
          const total = cartTotals().total;
          const parcelas = 1;
          const prazoDias = metodo === 'a_prazo' ? Math.max(1, Math.round(Number(state.payPrazoDias) || 30)) : undefined;
          const others = state.payments.filter((p) => p.metodo !== 'pontos');
          if (metodo === 'pontos') {
            if (!loyaltyEnabled() || !state.customer?.nome) {
              toast('Identifique o cliente para resgatar pontos.', 'error', 'card_giftcard');
              return;
            }
            const pts = customerPoints(state.customer.nome);
            const already = round2(state.payments.filter((p) => p.metodo === 'pontos').reduce((s, p) => s + (Number(p.valor) || 0), 0));
            const remainingPts = Math.max(0, pts.available - already);
            if (remainingPts <= 0 || (pts.minRedeem > 0 && already === 0 && remainingPts < pts.minRedeem)) {
              toast(`Pontos insuficientes para resgate${pts.minRedeem > 0 ? ` (mínimo ${pts.minRedeem})` : ''}.`, 'error', 'card_giftcard');
              return;
            }
            const otherTotal = round2(others.reduce((s, p) => s + (Number(p.valor) || 0), 0));
            const due = Math.max(0, round2(total - otherTotal));
            const valor = round2(Math.min(remainingPts, due));
            if (valor <= 0.004) { toast('Não há valor em aberto para aplicar os pontos.', 'info', 'card_giftcard'); return; }
            const pontosEntry = { id: uid(), metodo: 'pontos', valor, parcelas: 1, prazoDias: undefined, bandeira: '', autorizacao: '', valorRecebido: valor };
            state.payments = [pontosEntry, ...others];
            state.selectedPayMethod = 'pontos';
          } else {
            const pointsPaid = round2(state.payments.filter((p) => p.metodo === 'pontos').reduce((s, p) => s + (Number(p.valor) || 0), 0));
            const valor = round2(Math.max(0, total - pointsPaid));
            const entry = { id: uid(), metodo, valor, parcelas, prazoDias, bandeira: '', autorizacao: '', valorRecebido: valor };
            state.payments = pointsPaid > 0 && valor > 0.004
              ? [state.payments.find((p) => p.metodo === 'pontos'), entry]
              : [entry];
            state.selectedPayMethod = metodo;
          }
          state.pendingCharge = null;
          renderPaymentScreen();
        }
        return;
      }

      if (t.closest('[data-tog-more]')) { state.showAllPay = !state.showAllPay; renderPaymentScreen(); return; }

      const rmPay = t.closest('[data-remove-pay]');
      if (rmPay) {
        const id = rmPay.getAttribute('data-remove-pay');
        state.payments = state.payments.filter((p) => p.id !== id);
        renderPaymentScreen();
        return;
      }

      const cashChip = t.closest('[data-cash]');
      if (cashChip && state.pd) {
        const v = Number(cashChip.getAttribute('data-cash')) || 0;
        if ($('pdReceived')) $('pdReceived').value = v.toFixed(2);
        state.pd.received = round2(v);
        renderQuickCash();
        syncPayDetail();
        return;
      }

      const instChip = t.closest('[data-inst]');
      if (instChip && state.pd) {
        const n = Math.max(1, Math.round(Number(instChip.getAttribute('data-inst')) || 1));
        state.pd.installments = n;
        document.querySelectorAll('#pdInstallments .inst-chip').forEach((b) => b.classList.toggle('active', Number(b.getAttribute('data-inst')) === n));
        syncPayDetail();
        return;
      }

      const succ = t.closest('[data-success-action]');
      if (succ) {
        const act = succ.getAttribute('data-success-action');
        if (act === 'new') { state.lastSale = null; showScreen('home'); renderHome(); }
        else if (act === 'print') showReceipt(state.lastSale);
        else if (act === 'whatsapp') sendSaleWhatsApp(state.lastSale);
        else if (act === 'nfce') issueNfce(state.lastSale);
        else if (act === 'sync' && state.lastSale?.localId) syncPending(state.lastSale.localId);
        return;
      }

      const saleBtn = t.closest('[data-sale-action]');
      if (saleBtn) {
        const act = saleBtn.getAttribute('data-sale-action');
        const id = saleBtn.getAttribute('data-sale-id');
        const sale = state.sales.find((s) => s.id === id) || (state.lastSale && state.lastSale.id === id ? state.lastSale : null);
        if (!sale) return;
        if (act === 'details') {
          if (state.expandedSales.has(id)) state.expandedSales.delete(id); else state.expandedSales.add(id);
          renderSalesList();
        } else if (act === 'reprint') showReceipt(sale);
        else if (act === 'nfce') issueNfce(sale);
        return;
      }

      const syncOne = t.closest('[data-sync-one]');
      if (syncOne) { syncPending(syncOne.getAttribute('data-sync-one')); return; }

      const discardOne = t.closest('[data-discard-one]');
      if (discardOne) {
        const id = discardOne.getAttribute('data-discard-one');
        const item = state.pendingSales.find((p) => p.localId === id);
        if (!item) return;
        askConfirm({ title: 'Descartar venda offline?', text: `A venda de ${money(item.total)} será removida deste aparelho sem ser enviada ao servidor.`, okLabel: 'Descartar' }).then((ok) => {
          if (!ok) return;
          state.pendingSales = state.pendingSales.filter((p) => p.localId !== id);
          savePending();
          renderChrome();
          renderPendingBox();
          if (state.screen === 'success' && state.lastSale && state.lastSale.localId === id) { state.lastSale = null; showScreen('home'); renderHome(); }
          toast('Venda offline descartada.', 'info', 'delete');
        });
        return;
      }

      if (t.closest('[data-open-login]')) { showLogin(); return; }
      if (t.closest('[data-open-config]')) { openConfig(); return; }
      if (t.closest('[data-reload-sales]')) { loadSales().catch(() => {}); return; }

      const custItem = t.closest('[data-cust-idx]');
      if (custItem) {
        const idx = Number(custItem.getAttribute('data-cust-idx'));
        const c = state.customers[idx];
        if (!c) return;
        state.selectedCustIdx = idx;
        if ($('custName')) $('custName').value = c.nome || '';
        if ($('custPhone')) $('custPhone').value = c.telefone ? fmtPhone(c.telefone) : '';
        const fb = $('custFeedback'); if (fb) { fb.className = 'feedback'; fb.textContent = ''; }
        renderCustomerList();
        return;
      }
    });

    // --- inputs / selects (delegação) ---
    document.addEventListener('input', (e) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      switch (t.id) {
        case 'searchInput': renderHome(); break;
        case 'catSearchInput': renderCategory(); break;
        case 'custSearch': renderCustomerList(); break;
        case 'discountInput':
        case 'freightInput':
          renderCartTotals();
          break;
        case 'pdAmount':
        case 'pdReceived':
          syncPayDetail();
          break;
        default: break;
      }
    });

    document.addEventListener('change', (e) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      switch (t.id) {
        case 'viewMode':
        case 'viewModeCat':
          setViewMode(t.value);
          break;
        case 'salesDate':
          state.salesDate = (t.value || todaySP());
          loadSales().catch(() => {});
          break;
        case 'sellerSelect':
          state.seller = t.value || '';
          try { if (state.seller) localStorage.setItem(SELLER_KEY, state.seller); else localStorage.removeItem(SELLER_KEY); } catch { /* ignore */ }
          break;
        case 'priceTableSelect':
          state.priceTable = t.value || '';
          recalcCartPrices();
          saveCart();
          renderCart();
          if (state.screen === 'home') renderHome();
          else if (state.screen === 'category') renderCategory();
          break;
        default: break;
      }
    });

    // --- teclado ---
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if ($('confirmModal')?.classList.contains('open')) { resolveConfirm(false); return; }
        if ($('scanModal')?.classList.contains('open')) { closeScan(); return; }
        const openM = document.querySelector('.modal.open');
        if (openM) { closeModal(openM.id); return; }
        if ($('cartOverlay')?.classList.contains('open')) { closeCart(); return; }
        if ($('drawer')?.classList.contains('open')) { closeDrawer(); return; }
        return;
      }
      const t = e.target;
      if (t && (t.id === 'searchInput' || t.id === 'catSearchInput')) {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleSearchEnter(t);
        }
        return;
      }
      if (t && t.id === 'pdAmount' || (t && t.id === 'pdReceived')) {
        if (e.key === 'Enter') { e.preventDefault(); confirmPayDetail(); }
        return;
      }
      const ae = document.activeElement;
      const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable);
      if (typing || anyModalOpen() || $('cartOverlay')?.classList.contains('open') || $('drawer')?.classList.contains('open')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.key === 'Enter' || e.key === ' ') && ae && ae.classList && ae.classList.contains('prod-card')) {
        if (ae.hasAttribute('data-add-code')) { e.preventDefault(); handleAddFromEl(ae); return; }
      }
      if (e.key && e.key.length === 1) {
        const now = Date.now();
        if (now - wedgeAt > 600) wedgeBuf = '';
        wedgeAt = now;
        wedgeBuf += e.key;
        if (wedgeTimer) clearTimeout(wedgeTimer);
        wedgeTimer = setTimeout(() => { wedgeBuf = ''; }, 800);
      } else if (e.key === 'Enter' && wedgeBuf.length >= 4) {
        const raw = wedgeBuf;
        wedgeBuf = '';
        if (wedgeTimer) { clearTimeout(wedgeTimer); wedgeTimer = null; }
        e.preventDefault();
        handleBarcode(raw);
      }
    });

    // --- botões fixos ---
    const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };

    on('btnMenu', openDrawer);
    on('btnCloseDrawer', closeDrawer);
    on('drawerBackdrop', closeDrawer);
    on('btnCustomersBack', goHome);
    on('btnConfigTop', openConfig);
    on('btnManualTop', openManual);
    on('btnManualCart', openManual);
    on('btnCloseManual', () => closeModal('manualModal'));
    on('btnCancelManual', () => closeModal('manualModal'));
    on('manualBackdrop', () => closeModal('manualModal'));
    on('btnAddManual', submitManual);
    on('btnClearCart', clearCartWithConfirm);
    on('btnCustomer', openCustomerModal);
    on('custBackdrop', () => closeModal('customerModal'));
    on('btnCustClose', () => closeModal('customerModal'));
    on('btnCustClear', () => { applyCustomer(null); closeModal('customerModal'); toast('Consumidor final selecionado.', 'info', 'person_off'); });
    on('btnCustApply', () => applyCustomerFromModal(false));
    on('btnCustSave', () => applyCustomerFromModal(true));

    on('cartFab', () => { if (state.cart.length) openCart(); else { toast('Pedido vazio. Toque em um produto para adicionar.', 'info', 'shopping_cart'); } });
    on('btnCharge', charge);
    on('btnPayBack', () => {
      state.payments = [];
      state.pd = null;
      closeModal('payDetailModal');
      const back = state.prevScreen === 'category' && state.category ? 'category' : 'home';
      showScreen(back);
      if (back === 'category') renderCategory(); else renderHome();
    });
    on('btnConfirmPay', finalizeSale);

    on('pdBackdrop', () => { state.pd = null; closeModal('payDetailModal'); });
    on('pdClose', () => { state.pd = null; closeModal('payDetailModal'); });
    on('pdCancel', () => { state.pd = null; closeModal('payDetailModal'); });
    on('pdConfirm', confirmPayDetail);

    on('receiptBackdrop', () => closeModal('receiptModal'));
    on('btnCloseReceipt', () => closeModal('receiptModal'));
    on('btnCloseReceiptFoot', () => closeModal('receiptModal'));
    on('btnPrintReceipt', () => { try { window.print(); } catch { /* ignore */ } });

    on('configBackdrop', () => closeModal('configModal'));
    on('btnCloseConfig', () => closeModal('configModal'));
    on('btnSaveToken', saveToken);
    on('btnClearToken', clearToken);
    on('tokenInput', () => { /* nada */ });

    // --- login ---
    $('sellerLoginForm')?.addEventListener('submit', handleSellerLogin);
    $('adminLoginForm')?.addEventListener('submit', handleAdminLogin);
    on('sellerLoginToggle', () => {
      const inp = $('sellerLoginCode');
      if (!inp) return;
      inp.type = inp.type === 'password' ? 'text' : 'password';
      inp.focus();
    });
    on('adminLoginToggle', () => {
      const inp = $('adminLoginToken');
      if (!inp) return;
      inp.type = inp.type === 'password' ? 'text' : 'password';
      inp.focus();
    });
    on('btnAdminLoginToggle', () => {
      const form = $('adminLoginForm');
      if (!form) return;
      form.hidden = !form.hidden;
      if (!form.hidden) {
        $('btnAdminLoginToggle').innerHTML = '<span class="mi">expand_less</span> Ocultar acesso administrativo';
        $('adminLoginToken')?.focus();
        showAdminLoginError('');
      } else {
        $('btnAdminLoginToggle').innerHTML = '<span class="mi">admin_panel_settings</span> Entrar como administrador';
      }
    });

    on('btnScan', () => { if (state.scan.active) closeScan(); else openScan(); });
    on('btnScanCat', () => { if (state.scan.active) closeScan(); else openScan(); });
    on('scanBackdrop', closeScan);
    on('btnCloseScan', closeScan);

    on('btnConfirmOk', () => resolveConfirm(true));
    on('btnConfirmCancel', () => resolveConfirm(false));
    on('btnConfirmX', () => resolveConfirm(false));
    on('confirmBackdrop', () => resolveConfirm(false));

    on('btnCatBack', () => { state.category = null; showScreen('home'); renderHome(); });
    on('btnCatClose', () => { state.category = null; showScreen('home'); renderHome(); });
    on('btnSalesBack', goHome);
    on('btnSalesToday', () => { state.salesDate = todaySP(); loadSales().catch(() => {}); });
    on('btnSyncPending', () => syncPending(null));
    on('btnClosingBack', goHome);

    // --- rede ---
    window.addEventListener('online', () => {
      renderChrome();
      refreshData({ silent: true }).then((ok) => {
        if (ok && hasPdvAuth() && state.pendingSales.length) syncPending(null, { auto: true });
      }).catch(() => {});
    });
    window.addEventListener('offline', () => {
      renderChrome();
      toast('Sem conexão. As vendas ficarão salvas neste aparelho até sincronizar.', 'info', 'wifi_off');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && hasPdvAuth() && state.pendingSales.length && navigator.onLine !== false && !state.syncingPending) {
        syncPending(null, { auto: true });
      }
    });
  }

  // =====================================================================
  // Inicialização
  // =====================================================================
  async function initAppUpdates() {
    const statusEl = document.getElementById('updateStatus');
    const btn = document.getElementById('btnAppUpdate');
    const labelEl = document.getElementById('btnAppUpdateLabel');
    if (!statusEl || !btn) return;
    const setStatus = (text, color) => { statusEl.textContent = text; statusEl.style.color = color || '#bdbdbd'; };
    async function check() {
      try {
        const res = await fetch('/api/app/version', { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        const serverVersion = String(data.version || 'dev');
        const remoteVersion = String(data.remoteVersion || '');
        const updateAvailable = !!data.updateAvailable || (!!remoteVersion && remoteVersion !== serverVersion);
        const current = localStorage.getItem('daggo_app_current_version') || '';
        if (!current) localStorage.setItem('daggo_app_current_version', serverVersion);
        if (updateAvailable || (current && serverVersion !== current)) {
          setStatus(`Atualização disponível (${remoteVersion || serverVersion})`, '#f6c26b');
          if (labelEl) labelEl.textContent = 'Atualizar agora';
        } else {
          setStatus(`App atualizado (${serverVersion})`, '#9ad29a');
          if (labelEl) labelEl.textContent = 'Verificar novamente';
          localStorage.setItem('daggo_app_current_version', serverVersion);
        }
      } catch { setStatus('Não foi possível verificar atualizações.', '#d8a0a0'); }
    }
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      if (labelEl) labelEl.textContent = 'Atualizando...';
      setStatus('Atualizando o aplicativo...', '#f6c26b');
      try {
        let versionInfo = null;
        try { const vr = await fetch('/api/app/version', { cache: 'no-store' }); versionInfo = await vr.json().catch(() => null); } catch {}
        if (versionInfo && versionInfo.githubRepo) {
          setStatus('Baixando atualização do GitHub...', '#f6c26b');
          const ur = await fetch('/api/app/update', { method: 'POST' });
          const ud = await ur.json().catch(() => ({}));
          if (!ur.ok || !ud.ok) throw new Error(ud.error || 'Falha ao baixar/instalar atualização.');
        }
        try { const res = await fetch('/api/app/version', { cache: 'no-store' }); const data = await res.json().catch(() => ({})); localStorage.setItem('daggo_app_current_version', String(data.version || 'dev')); } catch {}
        if ('serviceWorker' in navigator) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister().catch(() => {}))); }
        if (window.caches && caches.keys) { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k).catch(() => {}))); }
      } catch (e) { setStatus((e && e.message) ? e.message : 'Erro ao atualizar.', '#d8a0a0'); if (labelEl) labelEl.textContent = 'Tentar novamente'; btn.disabled = false; return; }
      location.reload(true);
    });
    check();
    setInterval(check, 60000);
  }

  function init() {
    initAppUpdates().catch(() => {});
    // Limpa carrinho persistido antigo para nao reaparecer ao abrir.
    try { localStorage.removeItem(CART_KEY); } catch {}
    state.cart = [];
    state.closingData = null;
    state.closingLoading = false;
    state.closingError = '';
    state.closingOpening = '';
    state.closingCounted = '';
    state.closingNote = '';
    state.closingOperator = localStorage.getItem(OPERATOR_KEY) || 'PDV';
    state.closingDate = todaySP();
    bindEvents();
    syncViewSelects();
    if ($('salesDate')) $('salesDate').value = state.salesDate || todaySP();
    renderSelects();
    renderCart();
    showScreen('home');
    renderChrome();
    renderHome();
    if (!hasPdvAuth()) showLogin();
    refreshData().then((ok) => {
      if (hasPdvAuth() && state.pendingSales.length && navigator.onLine !== false) syncPending(null, { auto: true });
      else if (hasPdvAuth() && state.pendingSales.length && navigator.onLine === false) renderChrome();
    }).catch(() => {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
