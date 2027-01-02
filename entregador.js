(() => {
  'use strict';

  // =====================================================================
  // Constantes e estado
  // =====================================================================
  const TOKEN_KEY = 'daggo:driverToken';
  const CACHE_KEY = 'daggo:driverData';
  const OUTBOX_KEY = 'daggo:driverOutbox';
  const ROUTE_KEY = 'daggo:driverRoute';
  const REMEMBER_KEY = 'daggo:driverRemember';
  const ROUTE_COLOR = '#9a3412';
  const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
  const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

  const STATUS = {
    preparando: { label: 'Preparando', short: 'Preparando', icon: 'local_shipping', sub: 'Aguardando saída' },
    em_rota: { label: 'Em rota', short: 'Em rota', icon: 'local_shipping', sub: 'Saiu da fábrica' },
    finalizada: { label: 'Entrega finalizada', short: 'Finalizada', icon: 'check_circle', sub: 'Recebida pelo cliente' }
  };
  const STATUS_ORDER = ['preparando', 'em_rota', 'finalizada'];

  const PAY_LABELS = {
    dinheiro: 'Dinheiro',
    cheque: 'Cheque',
    boleto: 'Boleto bancário',
    credito_loja: 'Crédito / devolução',
    cartao_debito: 'Cartão de débito',
    cartao_credito: 'Cartão de crédito',
    pix: 'PIX',
    pix_m: 'PIX (maquininha)',
    pix_pos: 'PIX (POS)',
    transferencia: 'Transferência',
    vale: 'Vale-presente',
    crediario: 'Crediário',
    outro: 'Outro'
  };

  const $ = (id) => document.getElementById(id);

  function readRememberedLogin() {
    try { return String(localStorage.getItem(REMEMBER_KEY) || '').trim(); } catch { return ''; }
  }
  function applyRememberedLogin() {
    const code = readRememberedLogin();
    const input = $('loginCode');
    const check = $('loginRemember');
    if (input) input.value = code;
    if (check) check.checked = Boolean(code);
  }
  function saveRememberedLogin(code, remember) {
    try {
      if (remember && code) localStorage.setItem(REMEMBER_KEY, code);
      else localStorage.removeItem(REMEMBER_KEY);
    } catch { /* ignore */ }
  }

  const state = {
    token: '',
    data: null,
    fromCache: false,
    serverOffline: !navigator.onLine,
    loggingIn: false,
    tab: 'route',
    listFilter: 'all',
    listSearch: '',
    selected: new Set(),
    selectionInit: false,
    route: { data: null, key: '', error: '', loading: false },
    planMap: null,
    detailId: null,
    detailRoute: null,
    detailMap: null,
    detailFocusRoute: false,
    invoiceId: null,
    busyId: '',
    refreshing: false,
    outbox: loadOutbox(),
    syncingOutbox: false,
    confirmResolver: null
  };
  let toastTimer = null;

  // =====================================================================
  // Utilidades
  // =====================================================================
  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function norm(value) {
    return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  }

  function normalizeStatus(value) {
    const t = norm(value).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (/(finaliz|entregue|conclu)/.test(t)) return 'finalizada';
    if (/(rota|saiu|transito)/.test(t)) return 'em_rota';
    return 'preparando';
  }

  function money(value) {
    return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function fmtDist(meters) {
    const m = Number(meters) || 0;
    if (m >= 1000) {
      const km = m / 1000;
      return `${km.toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: km >= 100 ? 0 : 1 })} km`;
    }
    return `${Math.round(m)} m`;
  }

  function fmtDur(seconds) {
    const mins = Math.max(1, Math.round((Number(seconds) || 0) / 60));
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60);
    const r = mins % 60;
    return r ? `${h} h ${r} min` : `${h} h`;
  }

  function dateTimeBR(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    try {
      return d.toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    } catch {
      return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    }
  }

  function dateOnlyBR(value) {
    const s = String(value || '').trim();
    if (!s) return '—';
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    return dateTimeBR(s);
  }

  function dateShortBR(value) {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    try {
      return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: '2-digit' });
    } catch {
      return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
    }
  }

  function phoneDigits(phone) {
    let digits = String(phone || '').replace(/\D/g, '');
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) digits = digits.slice(2);
    return digits;
  }

  function displayPhone(phone) {
    const d = phoneDigits(phone);
    if (!d) return String(phone || '').trim();
    if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return String(phone || '').trim();
  }

  function telHref(phone) {
    const d = phoneDigits(phone);
    if (!d) return '';
    return `tel:+${d.length === 10 || d.length === 11 ? '55' : ''}${d}`;
  }

  function waHref(phone, customer) {
    const d = phoneDigits(phone);
    if (!d) return '';
    const number = d.length === 10 || d.length === 11 ? `55${d}` : d;
    const company = state.data?.company?.name || 'Daggo Química';
    const msg = `Olá, ${customer || 'tudo bem'}! Sou o entregador da ${company} e estou a caminho da sua entrega.`;
    return `https://wa.me/${number}?text=${encodeURIComponent(msg)}`;
  }

  function paymentLabel(value) {
    const raw = String(value || '').trim();
    if (!raw) return 'Não informado';
    const key = norm(raw).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (PAY_LABELS[key]) return PAY_LABELS[key];
    const spaced = norm(raw).replace(/\s+/g, ' ');
    if (spaced === 'pix') return 'PIX';
    if (/^pix/.test(spaced) && /(maquin|pos|m$)/.test(spaced)) return 'PIX (maquininha)';
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }

  function mapPlace(text) {
    const s = String(text || '').trim();
    if (!s) return '';
    return /brasil/i.test(s) ? s : `${s}, Brasil`;
  }

  function statusBadge(status) {
    const st = normalizeStatus(status);
    const info = STATUS[st];
    return `<span class="status-badge ${st}"><span class="mi">${info.icon}</span>${esc(info.label)}</span>`;
  }

  function statusOf(d) {
    return normalizeStatus(d?.status);
  }

  function deliveryDestination(d) {
    const direct = String(d?.destination || '').trim();
    if (direct) return direct;
    const parts = [d?.address, d?.city].map((x) => String(x || '').trim()).filter(Boolean);
    const cep = String(d?.cep || '').replace(/\D/g, '');
    if (cep.length === 8 && !parts.some((p) => p.replace(/\D/g, '').includes(cep))) {
      parts.push(`CEP ${cep.slice(0, 5)}-${cep.slice(5)}`);
    }
    return parts.join(', ');
  }

  // Endereço para o Google Maps: logradouro + cidade/UF + CEP (sem número/complemento/bairro,
  // que costumam impedir o Google de localizar ruas recém-cadastradas).
  function googleAddressText(d) {
    const direct = String(d?.googleAddress || '').trim();
    if (direct) return direct;
    const address = String(d?.address || '').trim();
    const street = String(d?.street || '').trim() || (address ? address.split(',')[0].trim() : '');
    const city = String(d?.city || '').trim();
    if (!street) return deliveryDestination(d);
    const parts = [street, city].filter(Boolean);
    const cep = String(d?.cep || '').replace(/\D/g, '');
    if (cep.length === 8) parts.push(`${cep.slice(0, 5)}-${cep.slice(5)}`);
    return parts.join(', ');
  }

  function normalizeDelivery(raw) {
    const d = raw && typeof raw === 'object' ? { ...raw } : {};
    d.id = String(d.id || '');
    d.customer = String(d.customer || d.customerName || '').trim() || 'Cliente';
    d.phone = String(d.phone || '').trim();
    d.address = String(d.address || '').trim();
    d.street = String(d.street || '').trim();
    d.city = String(d.city || '').trim();
    d.cep = String(d.cep || '').trim();
    d.neighborhood = String(d.neighborhood || '').trim();
    d.number = String(d.number || '').trim();
    d.complement = String(d.complement || '').trim();
    d.note = String(d.note || '').trim();
    d.status = normalizeStatus(d.status);
    d.saleId = String(d.saleId || '').trim();
    d.destination = deliveryDestination(d);
    d.googleAddress = googleAddressText(d);
    d.sale = d.sale && typeof d.sale === 'object' ? d.sale : null;
    if (d.sale) {
      d.sale.itens = Array.isArray(d.sale.itens) ? d.sale.itens : [];
      d.sale.total = Number(d.sale.total) || 0;
    }
    d.fiscalDocs = Array.isArray(d.fiscalDocs) ? d.fiscalDocs : [];
    return d;
  }

  function normalizeData(raw) {
    const data = raw && typeof raw === 'object' ? raw : {};
    const deliveries = (Array.isArray(data.deliveries) ? data.deliveries : [])
      .filter((d) => d && typeof d === 'object' && d.id)
      .map(normalizeDelivery)
      .filter((d) => statusOf(d) !== 'finalizada');
    return {
      ok: true,
      company: { name: String(data.company?.name || 'Daggo Química').trim() || 'Daggo Química' },
      origin: { address: String(data.origin?.address || '').trim() },
      driver: data.driver && typeof data.driver === 'object'
        ? { id: String(data.driver.id || ''), name: String(data.driver.name || '').trim() }
        : null,
      deliveries,
      generatedAt: String(data.generatedAt || '')
    };
  }

  // =====================================================================
  // Cache local / sessão
  // =====================================================================
  function loadCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (!raw || !raw.data || !Array.isArray(raw.data.deliveries)) return null;
      return { data: normalizeData(raw.data), at: Number(raw.at) || 0 };
    } catch {
      return null;
    }
  }

  function saveCache() {
    if (!state.data) return;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data: state.data }));
    } catch {
      /* armazenamento cheio ou indisponível */
    }
  }


  function newClientActionId() {
    try {
      if (crypto?.randomUUID) return crypto.randomUUID();
    } catch { /* fallback abaixo */ }
    return `drv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }

  function loadOutbox() {
    try {
      const parsed = JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item) => item && item.clientActionId && item.deliveryId && ['start', 'finish', 'reopen'].includes(item.action))
        .map((item) => ({
          clientActionId: String(item.clientActionId),
          deliveryId: String(item.deliveryId),
          action: item.action,
          createdAt: String(item.createdAt || new Date().toISOString()),
          // Se o app fechou no meio do envio, volta para pendente e reenvia
          // com o mesmo código; o backend reconhece e não duplica.
          status: item.status === 'confirmado' ? 'confirmado' : (item.status === 'erro' ? 'erro' : 'pendente'),
          attempts: Math.max(0, Number(item.attempts) || 0),
          lastError: String(item.lastError || ''),
          retryable: item.retryable !== false,
          token: String(item.token || ''),
          confirmedAt: String(item.confirmedAt || '')
        }));
    } catch {
      return [];
    }
  }

  function saveOutbox() {
    const confirmed = state.outbox.filter((item) => item.status === 'confirmado').slice(-20);
    const open = state.outbox.filter((item) => item.status !== 'confirmado');
    state.outbox = [...open, ...confirmed].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(state.outbox)); } catch { /* armazenamento indisponível */ }
    updateSyncUi();
  }

  function openOutboxItems() {
    return state.outbox.filter((item) => item.status !== 'confirmado' && (!item.token || item.token === state.token));
  }

  function outboxCounts() {
    const counts = { pendente: 0, enviando: 0, erro: 0, confirmado: 0 };
    for (const item of state.outbox) {
      if (!item.token || item.token === state.token) counts[item.status] = (counts[item.status] || 0) + 1;
    }
    return counts;
  }

  function removeFinishedDelivery(id) {
    const key = String(id || '');
    if (!key || !state.data) return;
    state.data.deliveries = (state.data.deliveries || []).filter((d) => d.id !== key);
    state.selected.delete(key);
    const route = state.route.data;
    if (route && Array.isArray(route.stops)) {
      route.stops = route.stops.map((s) => (String(s.deliveryId || '') === key ? { ...s, status: 'finalizada' } : s));
      state.route.key = selectionKeyFor(selectedActiveDeliveries());
      saveRouteCache();
    }
    if (state.invoiceId === key) hideInvoice();
    if (state.detailId === key) hideDetail();
    if ($('detailSheet').hidden && $('invoiceSheet').hidden && $('sheetBackdrop')) $('sheetBackdrop').hidden = true;
    updateBodyLock();
    saveCache();
  }

  function applyOptimisticAction(item) {
    const d = findDelivery(item.deliveryId);
    if (item.action === 'finish') {
      removeFinishedDelivery(item.deliveryId);
      return;
    }
    if (!d) return;
    if (item.action === 'start') {
      d.status = 'em_rota';
      d.startedAt = d.startedAt || item.createdAt;
      d.deliveredAt = '';
    } else if (item.action === 'reopen') {
      d.status = 'preparando';
      d.startedAt = '';
      d.deliveredAt = '';
    }
  }

  function applyOutboxOverlay() {
    for (const item of openOutboxItems()) applyOptimisticAction(item);
  }

  function enqueueStatusAction(deliveryId, action) {
    const open = openOutboxItems().filter((item) => item.deliveryId === deliveryId);
    const last = open[open.length - 1];
    if (last && last.action === action) return last;
    const item = {
      clientActionId: newClientActionId(),
      deliveryId: String(deliveryId),
      action,
      createdAt: new Date().toISOString(),
      status: 'pendente',
      attempts: 0,
      lastError: '',
      retryable: true,
      token: state.token,
      confirmedAt: ''
    };
    state.outbox.push(item);
    saveOutbox();
    applyOptimisticAction(item);
    saveCache();
    return item;
  }

  function updateSyncUi() {
    const bar = $('syncBar');
    if (!bar) return;
    const counts = outboxCounts();
    const open = counts.pendente + counts.enviando + counts.erro;
    bar.hidden = open <= 0 || $('appView').hidden;
    const text = $('syncText');
    if (text) {
      if (counts.enviando) text.textContent = `Sincronizando ${counts.enviando} ação(ões) do entregador...`;
      else if (counts.erro && !counts.pendente) text.textContent = `${counts.erro} ação(ões) com erro de sincronização. Toque em tentar novamente.`;
      else text.textContent = `${open} ação(ões) aguardando sincronização. Elas estão salvas neste aparelho.`;
    }
    const btn = $('btnSyncOutbox');
    if (btn) btn.disabled = state.syncingOutbox;
  }

  function saveRouteCache() {
    try {
      if (state.route.data) {
        localStorage.setItem(ROUTE_KEY, JSON.stringify({ token: state.token, key: state.route.key, data: state.route.data }));
      } else {
        localStorage.removeItem(ROUTE_KEY);
      }
    } catch { /* armazenamento indisponível */ }
  }

  function restoreRouteCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(ROUTE_KEY) || 'null');
      if (!raw || raw.token !== state.token || !raw.data || !Array.isArray(raw.data.stops)) return false;
      state.route = { data: raw.data, key: String(raw.key || ''), error: '', loading: false };
      state.selected = new Set(raw.data.stops.map((stop) => String(stop.deliveryId || '')).filter(Boolean));
      state.selectionInit = true;
      return true;
    } catch {
      return false;
    }
  }

  function findDelivery(id) {
    const key = String(id || '');
    return (state.data?.deliveries || []).find((d) => d.id === key) || null;
  }

  function activeDeliveries() {
    return (state.data?.deliveries || []).filter((d) => statusOf(d) !== 'finalizada');
  }

  function pruneSelection() {
    const active = activeDeliveries();
    const valid = new Set(active.map((d) => d.id));
    for (const id of [...state.selected]) {
      if (!valid.has(id)) state.selected.delete(id);
    }
    if (!state.selectionInit) {
      active.forEach((d) => state.selected.add(d.id));
      state.selectionInit = true;
    }
  }

  function applyData(raw, { resetSelection = false } = {}) {
    state.data = normalizeData(raw);
    if (resetSelection) {
      state.selected.clear();
      state.selectionInit = false;
    }
    applyOutboxOverlay();
    pruneSelection();
    saveCache();
  }

  function clearSession({ clearOutbox = false } = {}) {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(CACHE_KEY);
      if (clearOutbox) localStorage.removeItem(OUTBOX_KEY);
      localStorage.removeItem(ROUTE_KEY);
    } catch {
      /* ignora */
    }
    state.token = '';
    state.data = null;
    state.fromCache = false;
    state.loggingIn = false;
    state.busyId = '';
    state.refreshing = false;
    if (clearOutbox) state.outbox = [];
    state.listFilter = 'all';
    state.listSearch = '';
    state.selected.clear();
    state.selectionInit = false;
    state.route = { data: null, key: '', error: '', loading: false };
    if ($('listSearch')) $('listSearch').value = '';
    closeAllOverlays();
  }

  // =====================================================================
  // API
  // =====================================================================
  function getApiBase() {
    if (window.DAGGO_SERVER) return String(window.DAGGO_SERVER).replace(/\/+$/, '');
    return window.location.protocol === 'file:' ? 'http://localhost:3000' : window.location.origin;
  }

  async function driverRequest(path, { method = 'GET', body, token, timeout = 25000 } = {}) {
    const apiBase = getApiBase();
    const fullPath = path.startsWith('http://') || path.startsWith('https://') ? path : apiBase + path;
    const useToken = token === undefined ? state.token : token;
    const headers = { 'x-driver-token': useToken };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    let res;
    try {
      res = await fetch(fullPath, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
        cache: 'no-store'
      });
    } catch (err) {
      const e = new Error(err?.name === 'AbortError'
        ? 'O servidor demorou para responder. Verifique a internet e tente novamente.'
        : 'Sem conexão com o servidor. Verifique a internet e tente novamente.');
      e.offline = true;
      e.code = 'offline';
      throw e;
    } finally {
      clearTimeout(timer);
    }
    let payload = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
    if (!res.ok) {
      const e = new Error(payload?.error || `Falha na comunicação com o servidor (HTTP ${res.status}).`);
      e.status = res.status;
      throw e;
    }
    if (!payload || typeof payload !== 'object') {
      const e = new Error('Resposta inválida do servidor. Tente novamente.');
      e.status = 502;
      throw e;
    }
    return payload;
  }

  function fetchDriverData(token) {
    return driverRequest('/api/driver/data', { token, timeout: 20000 });
  }

  function requestStatus(id, action, item = null) {
    return driverRequest(`/api/driver/deliveries/${encodeURIComponent(id)}/status`, {
      method: 'POST',
      body: {
        action,
        clientActionId: item?.clientActionId || '',
        createdAt: item?.createdAt || ''
      },
      timeout: 25000
    });
  }

  function applyStatusResult(id, result) {
    if (!result) return;
    if (normalizeStatus(result.status) === 'finalizada') {
      removeFinishedDelivery(id);
      return;
    }
    const d = findDelivery(id);
    if (!d) return;
    d.status = normalizeStatus(result.status);
    d.startedAt = String(result.startedAt || '');
    d.deliveredAt = String(result.deliveredAt || '');
    if (d.status === 'finalizada') state.selected.delete(id);
    saveCache();
  }

  async function syncOutbox({ silent = true, retryErrors = false } = {}) {
    if (state.syncingOutbox || !state.token) return { confirmed: 0, failed: 0, pending: openOutboxItems().length };
    if (!navigator.onLine) {
      updateSyncUi();
      return { confirmed: 0, failed: 0, pending: openOutboxItems().length, offline: true };
    }
    state.syncingOutbox = true;
    updateSyncUi();
    let confirmed = 0;
    let failed = 0;
    const blockedDeliveries = new Set();
    try {
      for (const item of [...state.outbox]) {
        if (item.status === 'confirmado' || (item.token && item.token !== state.token)) continue;
        if (blockedDeliveries.has(item.deliveryId)) continue;
        if (item.status === 'erro' && !item.retryable && !retryErrors) {
          blockedDeliveries.add(item.deliveryId);
          continue;
        }
        item.status = 'enviando';
        item.attempts += 1;
        saveOutbox();
        try {
          const result = await requestStatus(item.deliveryId, item.action, item);
          item.status = 'confirmado';
          item.confirmedAt = new Date().toISOString();
          item.lastError = '';
          item.retryable = true;
          applyStatusResult(item.deliveryId, result);
          markOnline();
          confirmed += 1;
          saveOutbox();
        } catch (err) {
          failed += 1;
          item.lastError = err.message || 'Não foi possível sincronizar.';
          if (err.status === 401) {
            item.status = 'pendente';
            item.retryable = true;
            saveOutbox();
            handleAuthExpired();
            break;
          }
          if (err.offline || !navigator.onLine || err.status >= 500) {
            item.status = 'pendente';
            item.retryable = true;
            markOffline();
            saveOutbox();
            break;
          }
          item.status = 'erro';
          item.retryable = false;
          blockedDeliveries.add(item.deliveryId);
          saveOutbox();
        }
      }
    } finally {
      state.syncingOutbox = false;
      saveOutbox();
      updateNetworkUi();
    }
    const pending = openOutboxItems().length;
    if (!silent && confirmed) toast(`${confirmed} ação(ões) sincronizada(s) com o ERP.`, 'success', 'cloud_done');
    if (!silent && failed && pending) toast('Algumas ações continuam salvas neste aparelho aguardando sincronização.', 'error', 'sync_problem');
    return { confirmed, failed, pending };
  }

  function markOffline() {
    state.serverOffline = true;
  }

  function markOnline() {
    state.serverOffline = false;
    state.fromCache = false;
  }

  function isDisconnected() {
    return state.serverOffline || !navigator.onLine;
  }

  function handleAuthExpired() {
    clearSession();
    showLogin('Seu acesso expirou ou o código do entregador foi alterado. Entre novamente com o código atual.');
  }

  // =====================================================================
  // Toast / confirmação / overlays
  // =====================================================================
  function toast(message, type = '', icon = '') {
    const el = $('toast');
    if (!el) return;
    const ico = icon || (type === 'success' ? 'check_circle' : type === 'error' ? 'error' : 'info');
    el.className = `toast show${type ? ` ${type}` : ''}`;
    el.innerHTML = `<span class="mi">${esc(ico)}</span><span>${esc(message)}</span>`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast'; }, 3800);
  }

  function updateBodyLock() {
    const locked = !$('detailSheet').hidden || !$('invoiceSheet').hidden || !$('confirmBox').hidden;
    document.body.classList.toggle('lock', locked);
  }

  function finishConfirm(result) {
    const box = $('confirmBox');
    if (box.hidden) return;
    box.hidden = true;
    const resolver = state.confirmResolver;
    state.confirmResolver = null;
    updateBodyLock();
    if (resolver) resolver(Boolean(result));
  }

  function confirmDialog({ title = 'Confirmar', text = '', icon = 'help', confirmText = 'Confirmar', cancelText = 'Cancelar', danger = false }) {
    if (state.confirmResolver) finishConfirm(false);
    $('confirmIcon').textContent = icon;
    $('confirmTitle').textContent = title;
    $('confirmText').textContent = text;
    $('confirmYes').textContent = confirmText;
    $('confirmNo').textContent = cancelText;
    $('confirmYes').className = `btn ${danger ? 'danger' : 'primary'}`;
    $('confirmBox').hidden = false;
    updateBodyLock();
    try { $('confirmNo').focus({ preventScroll: true }); } catch { /* ignora */ }
    return new Promise((resolve) => { state.confirmResolver = resolve; });
  }

  function closeAllOverlays() {
    if (!$('confirmBox').hidden) finishConfirm(false);
    hideInvoice();
    hideDetail();
    $('sheetBackdrop').hidden = true;
    updateBodyLock();
  }

  function hideDetail() {
    $('detailSheet').hidden = true;
    state.detailId = null;
    state.detailRoute = null;
    state.detailFocusRoute = false;
    if (state.detailMap) {
      try { state.detailMap.remove(); } catch { /* ignora */ }
      state.detailMap = null;
    }
  }

  function hideInvoice() {
    $('invoiceSheet').hidden = true;
    state.invoiceId = null;
  }

  function closeTopOverlay() {
    if (!$('confirmBox').hidden) { finishConfirm(false); return; }
    if (!$('invoiceSheet').hidden) { hideInvoice(); if ($('detailSheet').hidden) $('sheetBackdrop').hidden = true; updateBodyLock(); return; }
    if (!$('detailSheet').hidden) { hideDetail(); $('sheetBackdrop').hidden = true; updateBodyLock(); }
  }

  // =====================================================================
  // Vistas / login
  // =====================================================================
  function showView(name) {
    $('loginView').hidden = name !== 'login';
    $('bootView').hidden = name !== 'boot';
    $('appView').hidden = name !== 'app';
  }

  function showLoginError(message) {
    const box = $('loginError');
    if (!message) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.innerHTML = `<span class="mi">error</span><span>${esc(message)}</span>`;
    box.hidden = false;
  }

  function showLogin(message = '') {
    showView('login');
    showLoginError(message);
    setLoginBusy(false);
    applyRememberedLogin();
    updateNetworkUi();
  }

  function setLoginBusy(busy) {
    const btn = $('loginBtn');
    btn.disabled = Boolean(busy);
    $('loginCode').disabled = Boolean(busy);
    btn.innerHTML = busy
      ? '<span class="mi spin">progress_activity</span><span>Entrando...</span>'
      : '<span class="mi">login</span><span>Entrar</span>';
  }

  async function handleLoginSubmit(ev) {
    ev.preventDefault();
    if (state.loggingIn) return;
    const code = $('loginCode').value.trim();
    if (!code) {
      showLoginError('Digite o código de acesso do entregador.');
      $('loginCode').focus();
      return;
    }
    const rememberLogin = Boolean($('loginRemember')?.checked);
    state.loggingIn = true;
    showLoginError('');
    setLoginBusy(true);
    try {
      const data = await fetchDriverData(code);
      state.loggingIn = false;
      setLoginBusy(false);
      try {
        localStorage.removeItem(CACHE_KEY);
        localStorage.setItem(TOKEN_KEY, code);
      } catch { /* ignora */ }
      saveRememberedLogin(code, rememberLogin);
      state.token = code;
      state.serverOffline = false;
      state.fromCache = false;
      state.route = { data: null, key: '', error: '', loading: false };
      restoreRouteCache();
      state.listFilter = 'all';
      state.listSearch = '';
      $('listSearch').value = '';
      applyData(data, { resetSelection: true });
      $('loginCode').value = '';
      showView('app');
      switchTab('route');
      renderAll();
      syncOutbox({ silent: false }).then((r) => { if (r.confirmed) refreshData({ silent: true }); });
    } catch (err) {
      state.loggingIn = false;
      setLoginBusy(false);
      if (err.status === 401) showLoginError('Código inválido ou entregador inativo. Confira o código em Pessoas → Equipe → Entregador no ERP.');
      else if (err.status === 503) showLoginError(err.message);
      else if (err.offline) showLoginError('Não foi possível conectar ao servidor. Verifique a internet do aparelho e tente novamente.');
      else showLoginError(err.message || 'Não foi possível entrar agora. Tente novamente.');
    }
  }

  async function boot() {
    let stored = '';
    try { stored = localStorage.getItem(TOKEN_KEY) || ''; } catch { stored = ''; }
    state.token = stored.trim();
    if (!state.token) {
      showView('login');
      applyRememberedLogin();
      updateNetworkUi();
      return;
    }
    showView('boot');
    try {
      const data = await fetchDriverData(state.token);
      markOnline();
      state.route = { data: null, key: '', error: '', loading: false };
      restoreRouteCache();
      applyData(data, { resetSelection: !state.route.data });
      showView('app');
      switchTab('route');
      renderAll();
      syncOutbox({ silent: false }).then((r) => { if (r.confirmed) refreshData({ silent: true }); });
    } catch (err) {
      if (err.status === 401) {
        clearSession();
        showView('login');
        applyRememberedLogin();
        showLoginError('Seu acesso não é mais válido. Entre novamente com o código do entregador.');
        updateNetworkUi();
        return;
      }
      const cached = loadCache();
      if (cached && (err.offline || !navigator.onLine || err.status >= 500)) {
        markOffline();
        state.fromCache = true;
        restoreRouteCache();
        applyData(cached.data, { resetSelection: !state.route.data });
        showView('app');
        switchTab('route');
        renderAll();
        toast('Sem conexão com o servidor. Exibindo os últimos dados salvos.', 'error', 'cloud_off');
      } else {
        showView('login');
        applyRememberedLogin();
        showLoginError(err.message || 'Não foi possível carregar suas entregas. Tente novamente.');
        updateNetworkUi();
      }
    }
  }

  async function handleLogout() {
    const pending = openOutboxItems().length;
    const ok = await confirmDialog({
      title: 'Sair do app',
      text: pending
        ? `Há ${pending} ação(ões) ainda não sincronizada(s). Se sair agora, elas serão apagadas deste aparelho e não chegarão ao ERP.`
        : 'Será necessário digitar o código do entregador novamente. Os dados salvos para uso offline neste aparelho serão apagados.',
      icon: 'logout',
      confirmText: 'Sair',
      danger: true
    });
    if (!ok) return;
    clearSession({ clearOutbox: true });
    showLogin();
  }

  // =====================================================================
  // Rede / atualização de dados
  // =====================================================================
  function updateNetworkUi() {
    const pill = $('netPill');
    const text = $('netText');
    const icon = pill?.querySelector('.mi');
    const offlineBar = $('offlineBar');
    const disconnected = isDisconnected();
    if (pill) pill.classList.toggle('offline', disconnected);
    if (text) text.textContent = disconnected ? 'Offline' : 'Online';
    if (icon) icon.textContent = disconnected ? 'wifi_off' : 'wifi';
    if (offlineBar) offlineBar.hidden = !disconnected || $('appView').hidden;
    updateSyncUi();
  }

  function setRefreshSpinning(on) {
    $('btnRefresh')?.classList.toggle('spinning', Boolean(on));
  }

  async function refreshData({ silent = false, afterDetail = true, deferRender = false } = {}) {
    if (state.refreshing || !state.token) return false;
    if (openOutboxItems().length && navigator.onLine) {
      await syncOutbox({ silent: true, retryErrors: !silent });
      if (!state.token) return false;
    }
    state.refreshing = true;
    setRefreshSpinning(true);
    try {
      const data = await fetchDriverData(state.token);
      markOnline();
      applyData(data, { resetSelection: false });
      if (!deferRender) {
        renderAll();
        if (afterDetail) {
          if (state.detailId) {
            if (findDelivery(state.detailId)) renderDetail(true);
            else closeTopOverlay();
          }
        }
        if (!silent) toast('Entregas atualizadas.', 'success', 'sync');
      }
      return true;
    } catch (err) {
      if (err.status === 401) {
        handleAuthExpired();
        return false;
      }
      if (err.offline || !navigator.onLine) markOffline();
      updateNetworkUi();
      if (!silent) {
        toast(err.offline
          ? 'Sem conexão com o servidor. Exibindo os últimos dados salvos.'
          : err.message || 'Não foi possível atualizar as entregas.', 'error', err.offline ? 'cloud_off' : 'error');
      }
      return false;
    } finally {
      state.refreshing = false;
      setRefreshSpinning(false);
    }
  }

  // =====================================================================
  // Navegação
  // =====================================================================
  function switchTab(tab) {
    const target = tab === 'list' ? 'list' : 'route';
    state.tab = target;
    $('tabRoute').hidden = target !== 'route';
    $('tabList').hidden = target !== 'list';
    $('navRoute').classList.toggle('active', target === 'route');
    $('navList').classList.toggle('active', target === 'list');
    window.scrollTo(0, 0);
    if (target === 'route' && state.planMap) {
      setTimeout(() => { try { state.planMap.invalidateSize(); } catch { /* ignora */ } }, 60);
    }
  }

  // =====================================================================
  // Mapas (Leaflet + OpenStreetMap)
  // =====================================================================
  function initMap(containerId, { geometry, origin, stops = [] }) {
    const el = $(containerId);
    if (!el || !window.L) return null;
    let map;
    try {
      map = L.map(el, { zoomControl: true, scrollWheelZoom: false, attributionControl: true });
    } catch {
      return null;
    }
    map.attributionControl.setPrefix(false);
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTR }).addTo(map);

    const latlngs = (geometry?.coordinates || [])
      .map((c) => [Number(c?.[1]), Number(c?.[0])])
      .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    let line = null;
    if (latlngs.length > 1) {
      line = L.polyline(latlngs, {
        color: ROUTE_COLOR, weight: 6, opacity: 1, lineJoin: 'round', lineCap: 'round'
      }).addTo(map);
    }

    const bounds = L.latLngBounds([]);
    const addMarker = (lat, lon, cls, badgeHtml, popupHtml) => {
      const la = Number(lat);
      const lo = Number(lon);
      if (!Number.isFinite(la) || !Number.isFinite(lo)) return;
      const icon = L.divIcon({
        className: 'drv-pin',
        html: `<span class="drv-pin-badge ${cls}">${badgeHtml}</span>`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
        popupAnchor: [0, -20]
      });
      const marker = L.marker([la, lo], { icon, keyboard: false }).addTo(map);
      if (popupHtml) marker.bindPopup(popupHtml, { closeButton: true, autoPanPadding: [24, 24] });
      bounds.extend([la, lo]);
    };

    if (origin && Number.isFinite(Number(origin.lat)) && Number.isFinite(Number(origin.lon))) {
      addMarker(origin.lat, origin.lon, 'origin', '<span class="mi">factory</span>',
        `<strong>${esc(origin.title || 'Fábrica')}</strong>${esc(origin.popup || '')}`);
    }
    stops.forEach((stop) => {
      let cls = 'dest';
      let badge = `<span class="mi">location_on</span>`;
      if (stop.order !== 'dest') {
        if (stop.done) { cls = 'done'; badge = '<span class="mi">check</span>'; }
        else { cls = 'num'; badge = esc(String(stop.order ?? '')); }
      }
      if (stop.approximate) cls += ' approx';
      const title = stop.customer
        ? `${stop.order !== 'dest' ? `${stop.order}. ` : ''}${stop.customer}`
        : 'Parada';
      const extra = stop.done ? '<br>Entrega finalizada' : (stop.approximate ? '<br>Local aproximado (centro da cidade)' : '');
      addMarker(stop.lat, stop.lon, cls, badge, `<strong>${esc(title)}</strong>${esc(stop.address || '')}${extra}`);
    });

    if (line) bounds.extend(line.getBounds());
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 15 });
    } else if (origin && Number.isFinite(Number(origin.lat)) && Number.isFinite(Number(origin.lon))) {
      map.setView([Number(origin.lat), Number(origin.lon)], 13);
    } else {
      map.setView([-15.78, -47.93], 4);
    }
    setTimeout(() => { try { map.invalidateSize(); } catch { /* ignora */ } }, 140);
    return map;
  }

  function removePlanMap() {
    if (state.planMap) {
      try { state.planMap.remove(); } catch { /* ignora */ }
      state.planMap = null;
    }
  }

  function removeDetailMap() {
    if (state.detailMap) {
      try { state.detailMap.remove(); } catch { /* ignora */ }
      state.detailMap = null;
    }
  }

  function mountPlanMap(stops) {
    removePlanMap();
    const route = state.route.data;
    if (!route || !window.L) return;
    state.planMap = initMap('planMap', {
      geometry: route.geometry,
      origin: {
        lat: route.origin?.lat, lon: route.origin?.lon,
        title: `${state.data?.company?.name || 'Daggo Química'} · Fábrica`,
        popup: route.origin?.label || route.origin?.query || state.data?.origin?.address || ''
      },
      stops: stops.map((s) => ({
        lat: s.lat, lon: s.lon, order: s.order, customer: s.customer,
        address: s.address, approximate: s.approximate, done: s.done
      }))
    });
  }

  function mountDetailMap() {
    removeDetailMap();
    const dr = state.detailRoute;
    if (!dr || dr.status !== 'ok' || !dr.data || !window.L || state.detailId !== dr.id) return;
    const d = findDelivery(dr.id);
    const data = dr.data;
    const dest = data.destination || {};
    if (!Number.isFinite(Number(dest.lat)) || !Number.isFinite(Number(dest.lon))) return;
    state.detailMap = initMap('detailMap', {
      geometry: data.geometry,
      origin: {
        lat: data.origin?.lat, lon: data.origin?.lon,
        title: `${state.data?.company?.name || 'Daggo Química'} · Fábrica`,
        popup: data.origin?.label || data.origin?.query || state.data?.origin?.address || ''
      },
      stops: [{
        lat: dest.lat, lon: dest.lon, order: 'dest',
        customer: d?.customer || 'Cliente',
        address: d ? deliveryDestination(d) : (dest.label || data.destination?.query || ''),
        approximate: Boolean(dest.approximate),
        done: statusOf(d) === 'finalizada'
      }]
    });
  }

  // =====================================================================
  // Renderização: topo / KPIs / origem
  // =====================================================================
  function renderHeader() {
    const company = state.data?.company?.name || 'Daggo Química';
    const el = $('companyName');
    const driver = state.data?.driver?.name || '';
    if (el) el.textContent = driver ? `${company} · ${driver}` : company;
    document.title = `Daggo Entregas | ${company}`;
  }

  function renderKpis() {
    const ds = state.data?.deliveries || [];
    const counts = { preparando: 0, em_rota: 0, finalizada: 0 };
    ds.forEach((d) => { counts[statusOf(d)] += 1; });
    const card = (tone, filter, icon, label, value, sub) => `
      <button type="button" class="kpi-card ${tone}" data-action="kpi" data-filter="${filter}" aria-label="Ver entregas ${label.toLowerCase()}">
        <div class="kpi-top"><span class="kpi-ico"><span class="mi">${icon}</span></span><span class="kpi-label">${label}</span></div>
        <div class="kpi-value">${value}</div>
        <div class="kpi-sub">${sub}</div>
      </button>`;
    $('routeKpis').innerHTML = [
      card('amber', 'preparando', 'local_shipping', 'Preparando', counts.preparando, 'Aguardando saída'),
      card('blue', 'em_rota', 'local_shipping', 'Em rota', counts.em_rota, 'Na estrada')
    ].join('');
  }

  function renderOrigin() {
    const address = state.data?.origin?.address || '';
    const has = Boolean(address);
    $('originCard').innerHTML = `
      <div class="card origin-card${has ? '' : ' warn'}">
        <span class="origin-ico"><span class="mi">${has ? 'warehouse' : 'location_off'}</span></span>
        <div>
          <small>${has ? 'Origem da rota · Fábrica' : 'Origem da rota não configurada'}</small>
          <strong>${has ? esc(address) : 'Endereço da fábrica não informado'}</strong>
          <div class="origin-sub">${has ? 'Todas as rotas partem daqui.' : 'Peça ao gestor para preencher o endereço da fábrica em Configurações gerais do ERP.'}</div>
        </div>
      </div>`;
  }

  // =====================================================================
  // Renderização: seleção de entregas e rota otimizada
  // =====================================================================
  function selectedActiveDeliveries() {
    return activeDeliveries().filter((d) => state.selected.has(d.id));
  }

  function selectionKeyFor(deliveries) {
    return deliveries.map((d) => d.id).sort().join(',');
  }

  function renderSelection() {
    const active = activeDeliveries();
    const selected = selectedActiveDeliveries();
    const key = selectionKeyFor(selected);
    const routeReady = Boolean(state.route.data) && state.route.key === key;
    const orderMap = new Map();
    if (routeReady) {
      (state.route.data.stops || []).forEach((s) => orderMap.set(s.deliveryId, s.order));
    }
    const loading = state.route.loading;

    if (!active.length) {
      $('selectionCard').innerHTML = `
        <div class="sec-head">
          <div><h2 class="sec-title"><span class="mi">playlist_add_check</span> Entregas da rota</h2></div>
        </div>
        <div class="empty-box">
          <span class="mi">task_alt</span>
          <strong>Nenhuma entrega pendente</strong>
          <p>Todas as entregas foram finalizadas ou ainda não foram cadastradas. Puxe para atualizar ou toque no botão abaixo.</p>
          <button type="button" class="btn soft sm" data-action="refresh"><span class="mi">refresh</span>Atualizar entregas</button>
        </div>`;
      return;
    }

    const rows = active.map((d) => {
      const checked = state.selected.has(d.id);
      const order = orderMap.get(d.id);
      const saleLine = d.sale ? `Venda ${esc(d.sale.id || d.saleId)} · ${esc(money(d.sale.total))}` : 'Sem venda vinculada';
      return `
        <label class="select-row${checked ? ' checked' : ''}">
          <input type="checkbox" data-select="${esc(d.id)}"${checked ? ' checked' : ''} aria-label="Selecionar ${esc(d.customer)}">
          <span class="select-info">
            <span class="select-line">
              <strong>${esc(d.customer)}</strong>
              ${statusBadge(d.status)}
              ${order ? `<span class="select-order" title="Ordem na rota">${order}º</span>` : ''}
            </span>
            <small>${esc(d.destination || 'Endereço não informado')}</small>
            <small>${saleLine}</small>
          </span>
        </label>`;
    }).join('');

    const tools = [];
    if (selected.length < active.length) tools.push('<button type="button" class="link-btn" data-action="select-all">Selecionar todas</button>');
    if (selected.length > 0) tools.push('<button type="button" class="link-btn" data-action="clear-selection">Limpar seleção</button>');

    const btnLabel = loading ? 'Calculando rota...' : (routeReady ? 'Recalcular rota' : (state.route.data ? 'Calcular rota' : 'Calcular melhor rota'));
    const hint = selected.length
      ? `${selected.length} de ${active.length} entrega(s) selecionada(s). A rota é otimizada por distância de carro.`
      : 'Selecione ao menos uma entrega acima para calcular a rota.';

    $('selectionCard').innerHTML = `
      <div class="sec-head">
        <div>
          <h2 class="sec-title"><span class="mi">playlist_add_check</span> Entregas da rota</h2>
          <p class="sec-sub">Marque os clientes que serão atendidos nesta viagem. O app calcula a melhor ordem para visitar todos.</p>
        </div>
      </div>
      <div class="select-list">${rows}</div>
      ${tools.length ? `<div class="selection-tools">${tools.join('')}</div>` : ''}
      <div class="calc-bar">
        <button type="button" class="btn primary big" data-action="calc-route"${(!selected.length || loading) ? ' disabled' : ''}>
          <span class="mi${loading ? ' spin' : ''}">${loading ? 'progress_activity' : 'route'}</span><span>${btnLabel}</span>
        </button>
        <p class="calc-hint">${esc(hint)}</p>
      </div>`;
  }

  function renderRouteError() {
    const box = $('routeError');
    const message = state.route.error;
    if (!message) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.innerHTML = `<span class="mi">error</span><div><strong>Não foi possível calcular a rota</strong><br>${esc(message)}</div>`;
  }

  // O Google Maps localiza bem logradouro + cidade/UF + CEP. Número, complemento e bairro
  // em ruas novas fazem o Google responder "endereço não encontrado".
  function googleOriginText(value, fallbackText = '') {
    let text = '';
    if (value && typeof value === 'object') {
      text = String(value.query || value.address || state.data?.origin?.address || fallbackText || '').trim();
      if (!text) {
        const lat = Number(value.lat);
        const lon = Number(value.lon ?? value.lng);
        if (Number.isFinite(lat) && Number.isFinite(lon)) return mapPlace(`${lat.toFixed(7)},${lon.toFixed(7)}`);
      }
    } else {
      text = String(value || fallbackText || '').trim();
    }
    return mapPlace(text);
  }

  function googleSingleUrl(d, data) {
    const origin = googleOriginText(data?.origin, state.data?.origin?.address || '');
    const destText = d?.googleAddress || data?.destination?.googleAddress || googleAddressText(d) || data?.destination?.query || d?.destination || '';
    const destination = mapPlace(destText);
    if (!origin || !destination) return '';
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=driving`;
  }

  function googleMultiUrl(origin, stops) {
    if (!origin || !stops.length || stops.length > 10) return '';
    const originPoint = googleOriginText(origin, state.data?.origin?.address || '');
    const stopPoints = stops.map((s) => mapPlace(googleAddressText(s) || s?.address || ''));
    const dest = stopPoints[stopPoints.length - 1] || '';
    if (!originPoint || !dest) return '';
    const params = new URLSearchParams();
    params.set('api', '1');
    params.set('origin', originPoint);
    params.set('destination', dest);
    if (stops.length > 1) params.set('waypoints', stopPoints.slice(0, -1).join('|'));
    params.set('travelmode', 'driving');
    return `https://www.google.com/maps/dir/?${params.toString()}`;
  }

  // Abre direto no app Waze (link universal). O Waze navega até uma parada por vez;
  // por isso usamos as coordenadas/localização da próxima parada.
  function wazeUrl(place, fallbackAddress) {
    const lat = Number(place?.lat);
    const lon = Number(place?.lon);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lon);
    if (hasCoords && !place?.approximate) {
      return `https://waze.com/ul?ll=${encodeURIComponent(`${lat},${lon}`)}&navigate=yes`;
    }
    const q = mapPlace(fallbackAddress || '');
    if (q) return `https://waze.com/ul?q=${encodeURIComponent(q)}&navigate=yes`;
    if (hasCoords) return `https://waze.com/ul?ll=${encodeURIComponent(`${lat},${lon}`)}&navigate=yes`;
    return '';
  }

  function renderPlan() {
    removePlanMap();
    const container = $('planContainer');

    if (state.route.loading) {
      container.innerHTML = `
        <div class="card plan-loading">
          <span class="mi spin">progress_activity</span>
          <div>
            <strong>Calculando a melhor rota...</strong>
            <small>Localizando endereços e otimizando a ordem das paradas por distância de carro.</small>
          </div>
        </div>`;
      return;
    }

    const route = state.route.data;
    if (!route) {
      container.innerHTML = `
        <div class="card empty-box">
          <span class="mi">alt_route</span>
          <strong>Monte a rota da viagem</strong>
          <p>Marque acima os clientes que serão atendidos e toque em <strong>Calcular melhor rota</strong> para ver o mapa, a ordem ideal das paradas e iniciar a viagem.</p>
        </div>`;
      return;
    }

    const busy = Boolean(state.busyId);
    const stops = (route.stops || []).map((s) => {
      const live = findDelivery(s.deliveryId);
      const status = live ? statusOf(live) : 'finalizada';
      return { ...s, status, done: status === 'finalizada' };
    });
    const activeStops = stops.filter((s) => !s.done);
    const doneCount = stops.length - activeStops.length;
    const allDone = stops.length > 0 && activeStops.length === 0;
    const anyStart = activeStops.some((s) => s.status === 'preparando');
    const selectedActive = selectedActiveDeliveries();
    const canRecalc = selectedActive.length > 0;
    const skipped = Array.isArray(route.skipped) ? route.skipped : [];
    const approxStops = activeStops.filter((s) => s.approximate);
    const provider = String(route.provider || 'OSRM');
    const isEstimate = /proximidade|estimativa/i.test(provider);

    const mapHtml = window.L
      ? '<div class="plan-map-wrap"><div class="plan-map" id="planMap"></div></div>'
      : '<div class="notice-box" style="margin:0 11px"><span class="mi">map</span><span>Mapa indisponível neste aparelho. A ordem das paradas está na lista abaixo.</span></div>';

    const stopCards = activeStops.map((s) => {
      const info = STATUS[normalizeStatus(s.status)];
      const legLabel = s.order === 1 ? 'Da fábrica' : 'Do ponto anterior';
      const actBtn = s.done
        ? '<span class="mini-btn done-chip"><span class="mi">check_circle</span>Entregue</span>'
        : (s.status === 'em_rota'
          ? `<button type="button" class="mini-btn primary" data-action="finish" data-id="${esc(s.deliveryId)}"${busy ? ' disabled' : ''}><span class="mi">task_alt</span>Finalizar</button>`
          : `<button type="button" class="mini-btn primary" data-action="start" data-id="${esc(s.deliveryId)}"${busy ? ' disabled' : ''}><span class="mi">play_arrow</span>Iniciar</button>`);
      const call = s.phone ? `<a class="icon-link" href="${esc(telHref(s.phone))}" aria-label="Ligar para ${esc(s.customer)}" title="Ligar"><span class="mi">call</span></a>` : '';
      const wa = s.phone ? `<a class="icon-link wa" href="${esc(waHref(s.phone, s.customer))}" target="_blank" rel="noopener" aria-label="WhatsApp para ${esc(s.customer)}" title="WhatsApp"><span class="mi">chat</span></a>` : '';
      return `
        <div class="stop-card${s.done ? ' done' : ''}">
          <span class="stop-order">${s.done ? '<span class="mi">check</span>' : esc(String(s.order))}</span>
          <div class="stop-main">
            <div class="stop-top">
              <span class="stop-customer">${esc(s.customer)}</span>
              ${statusBadge(s.status)}
            </div>
            <div class="stop-addr"><span class="mi">location_on</span><span>${esc(s.address || 'Endereço não informado')}</span></div>
            <div class="stop-leg"><span class="mi">trending_flat</span><span>${legLabel}: ${esc(fmtDist(s.legDistance))} · ${esc(fmtDur(s.legDuration))}</span></div>
            <div class="stop-actions">
              ${call}${wa}
              ${actBtn}
              <button type="button" class="mini-btn" data-action="detail" data-id="${esc(s.deliveryId)}"><span class="mi">receipt_long</span>Detalhes</button>
            </div>
          </div>
        </div>`;
    }).join('');

    const actions = [];
    if (allDone) {
      actions.push(`<button type="button" class="btn primary" data-action="new-route"${busy ? ' disabled' : ''}><span class="mi">add_road</span>Nova rota</button>`);
    } else {
      if (anyStart) {
        const pending = stops.filter((s) => s.status === 'preparando').length;
        actions.push(`<button type="button" class="btn primary" data-action="plan-start"${busy ? ' disabled' : ''}><span class="mi${busy && state.busyId === '__batch' ? ' spin' : ''}">${busy && state.busyId === '__batch' ? 'progress_activity' : 'local_shipping'}</span>Iniciar rota${pending > 1 ? ` (${pending})` : ''}</button>`);
      }
      if (canRecalc) {
        actions.push(`<button type="button" class="btn ${anyStart ? 'ghost' : 'primary'}" data-action="calc-route"${busy ? ' disabled' : ''}><span class="mi">route</span>Recalcular rota</button>`);
      }
      const gUrl = googleMultiUrl(route.origin || { query: state.data?.origin?.address || '' }, activeStops);
      if (gUrl) {
        actions.push(`<a class="btn ghost" href="${esc(gUrl)}" target="_blank" rel="noopener" title="Abrir a rota no app Google Maps"><span class="mi">map</span>Google Maps</a>`);
      }
      const nextStop = activeStops[0];
      const wUrl = nextStop
        ? wazeUrl(
            { lat: nextStop.lat, lon: nextStop.lon, approximate: nextStop.approximate },
            nextStop.address || [nextStop.address, nextStop.city].filter(Boolean).join(', ')
          )
        : '';
      if (wUrl) {
        actions.push(`<a class="btn ghost" href="${esc(wUrl)}" target="_blank" rel="noopener" title="Abrir a próxima parada no app Waze"><span class="mi">near_me</span>Waze</a>`);
      }
    }

    const progress = allDone
      ? `<div class="progress-banner"><span class="mi">verified</span><span>Rota concluída! Todas as ${stops.length} entrega(s) desta viagem foram finalizadas.</span></div>`
      : `<div class="progress-banner route"><span class="mi">local_shipping</span><span>${doneCount} de ${stops.length} entrega(s) finalizada(s) nesta rota. ${anyStart ? 'Toque em Iniciar rota ou inicie cada parada.' : 'Finalize cada entrega ao chegar no cliente.'}</span></div>`;

    const approxHtml = approxStops.length
      ? `<div class="plan-warn"><span class="mi">warning_amber</span><div><strong>Endereço aproximado:</strong> não foi possível localizar o número exato de ${esc(approxStops.map((s) => s.customer).join(', '))}. A rota considera o centro da cidade (marcador tracejado). Confirme o endereço com o cliente.<ul>${approxStops.map((s) => `<li>${esc(s.customer)} — ${esc(s.address)}</li>`).join('')}</ul></div></div>`
      : '';

    const skippedHtml = skipped.length
      ? `<div class="plan-warn"><span class="mi">report_problem</span><div><strong>Fora da rota (endereço não localizado):</strong><ul>${skipped.map((s) => `<li>${esc(s.customer)} — ${esc(s.address || 'Endereço não informado')}</li>`).join('')}</ul>Revise o endereço no ERP e calcule novamente.</div></div>`
      : '';

    container.innerHTML = `
      <div class="card plan-card">
        <div class="plan-head">
          <div class="plan-head-main">
            <h2 class="plan-title"><span class="mi">alt_route</span> ${allDone ? 'Rota concluída' : 'Rota otimizada'}</h2>
            <p class="plan-note"><span class="mi">route</span><span>${activeStops.length} parada(s) · ${esc(provider)}</span></p>
          </div>
          <span class="plan-badge"><span class="mi">${isEstimate ? 'info' : 'auto_awesome'}</span>${isEstimate ? 'Estimativa' : 'Melhor ordem'}</span>
        </div>
        ${mapHtml}
        <div class="plan-body">
          <div class="route-stats">
            <span class="route-chip"><span class="mi">route</span>Distância total: <strong>${esc(fmtDist(route.distance))}</strong></span>
            <span class="route-chip"><span class="mi">schedule</span>Tempo estimado: <strong>${esc(fmtDur(route.duration))}</strong></span>
            <span class="route-chip"><span class="mi">pin_drop</span><strong>${activeStops.length}</strong> parada(s)</span>
          </div>
          ${progress}
          ${approxHtml}
          ${skippedHtml}
          <h3 class="stops-title"><span class="mi">format_list_numbered</span> Paradas na ordem</h3>
          <div class="route-stops">${stopCards}</div>
          ${actions.length ? `<div class="plan-actions">${actions.join('')}</div>` : ''}
          <p class="plan-note"><span class="mi">info</span><span>Rota calculada a partir do endereço da fábrica usando OpenStreetMap/OSRM. Distâncias e tempos são estimativas de carro, sem trânsito. Toque em uma parada no mapa para ver o cliente.</span></p>
        </div>
      </div>`;

    mountPlanMap(activeStops);
  }

  // =====================================================================
  // Renderização: lista de entregas
  // =====================================================================
  function renderListFilters() {
    const ds = state.data?.deliveries || [];
    const counts = { all: ds.length, preparando: 0, em_rota: 0, finalizada: 0 };
    ds.forEach((d) => { counts[statusOf(d)] += 1; });
    const filters = [
      { v: 'all', l: 'Todas' },
      { v: 'preparando', l: 'Preparando' },
      { v: 'em_rota', l: 'Em rota' }
    ];
    if (!filters.some((f) => f.v === state.listFilter)) state.listFilter = 'all';
    $('listFilters').innerHTML = filters.map((f) => `
      <button type="button" class="filter-chip${state.listFilter === f.v ? ' active' : ''}" role="tab" aria-selected="${state.listFilter === f.v}" data-action="filter" data-filter="${f.v}">
        ${esc(f.l)} <em>${counts[f.v]}</em>
      </button>`).join('');
  }

  function renderList() {
    const all = state.data?.deliveries || [];
    const q = norm(state.listSearch);
    const filtered = all.filter((d) => {
      if (state.listFilter !== 'all' && statusOf(d) !== state.listFilter) return false;
      if (!q) return true;
      const hay = norm([
        d.customer, d.address, d.city, d.destination, d.phone, phoneDigits(d.phone),
        d.saleId, d.sale?.id, d.note, STATUS[statusOf(d)].label
      ].filter(Boolean).join(' '));
      return hay.includes(q);
    });

    $('listCount').textContent = all.length
      ? `${filtered.length} de ${all.length} entrega(s)${q ? ` para "${state.listSearch.trim()}"` : ''}`
      : '';

    if (!all.length) {
      $('deliveriesList').innerHTML = `
        <div class="card empty-box">
          <span class="mi">local_shipping</span>
          <strong>Nenhuma entrega cadastrada</strong>
          <p>As entregas criadas no ERP em <strong>Vendas → Entregas</strong> aparecem aqui automaticamente. Toque abaixo para atualizar.</p>
          <button type="button" class="btn soft sm" data-action="refresh"><span class="mi">refresh</span>Atualizar entregas</button>
        </div>`;
      return;
    }
    if (!filtered.length) {
      $('deliveriesList').innerHTML = `
        <div class="card empty-box">
          <span class="mi">search_off</span>
          <strong>Nenhuma entrega encontrada</strong>
          <p>Ajuste a busca ou escolha outro filtro de status.</p>
        </div>`;
      return;
    }

    $('deliveriesList').innerHTML = filtered.map((d) => {
      const st = statusOf(d);
      const call = d.phone ? `<a class="icon-link" href="${esc(telHref(d.phone))}" aria-label="Ligar para ${esc(d.customer)}" title="Ligar"><span class="mi">call</span></a>` : '';
      const wa = d.phone ? `<a class="icon-link wa" href="${esc(waHref(d.phone, d.customer))}" target="_blank" rel="noopener" aria-label="WhatsApp para ${esc(d.customer)}" title="WhatsApp"><span class="mi">chat</span></a>` : '';
      const saleLine = d.sale
        ? `Venda ${esc(d.sale.id || d.saleId)} · ${esc(money(d.sale.total))}`
        : 'Sem venda vinculada';
      const meta = [];
      if (d.phone) meta.push(`<span class="meta-chip"><span class="mi">call</span>${esc(displayPhone(d.phone))}</span>`);
      if (d.sale) meta.push(`<span class="meta-chip"><span class="mi">shopping_bag</span>${d.sale.itens.length} item(ns)</span>`);
      if (d.fiscalDocs.length) meta.push(`<span class="meta-chip"><span class="mi">receipt_long</span>${d.fiscalDocs.length} doc. fiscal(is)</span>`);
      if (d.createdAt) meta.push(`<span class="meta-chip"><span class="mi">event</span>${esc(dateShortBR(d.createdAt))}</span>`);
      if (d.note) meta.push(`<span class="meta-chip"><span class="mi">sticky_note_2</span>${esc(d.note)}</span>`);
      return `
        <article class="card delivery-card">
          <div class="dc-head">
            <div>
              <div class="dc-name">${esc(d.customer)}</div>
              <span class="dc-sale">${saleLine}</span>
            </div>
            ${statusBadge(st)}
          </div>
          <div class="dc-addr"><span class="mi">location_on</span><span>${esc(d.destination || 'Endereço não informado')}</span></div>
          ${meta.length ? `<div class="dc-meta">${meta.join('')}</div>` : ''}
          <div class="dc-actions">
            <button type="button" class="btn ghost sm" data-action="detail" data-id="${esc(d.id)}"><span class="mi">receipt_long</span>Detalhes</button>
            <button type="button" class="btn soft sm" data-action="detail-route" data-id="${esc(d.id)}"><span class="mi">route</span>Rota</button>
            ${call}${wa}
          </div>
        </article>`;
    }).join('');
  }

  function renderNav() {
    const pending = activeDeliveries().length;
    const badge = $('navPending');
    badge.hidden = pending <= 0;
    badge.textContent = pending > 9 ? '9+' : String(pending);
  }

  function renderAll() {
    if (!state.data) return;
    renderHeader();
    renderKpis();
    renderOrigin();
    renderSelection();
    renderRouteError();
    renderPlan();
    renderListFilters();
    renderList();
    renderNav();
    updateNetworkUi();
  }

  // =====================================================================
  // Detalhe da entrega + rota individual
  // =====================================================================
  function openDetail(id, { focusRoute = false } = {}) {
    const d = findDelivery(id);
    if (!d) {
      toast('Entrega não encontrada. Atualize a lista.', 'error');
      return;
    }
    state.detailId = d.id;
    state.detailFocusRoute = Boolean(focusRoute);
    state.detailRoute = { id: d.id, status: 'loading', data: null, error: '' };
    renderDetail(false);
    $('sheetBackdrop').hidden = false;
    $('detailSheet').hidden = false;
    updateBodyLock();
    try { $('detailSheet').scrollTop = 0; const body = $('detailSheet').querySelector('.sheet-body'); if (body) body.scrollTop = 0; } catch { /* ignora */ }
    loadDetailRoute(d.id);
  }

  function detailRouteHtml(d) {
    const dr = state.detailRoute && state.detailRoute.id === d.id ? state.detailRoute : { status: 'loading' };
    if (dr.status === 'loading') {
      return `
        <div class="detail-map-wrap">
          <div class="detail-map" id="detailMap"></div>
          <div class="map-overlay">
            <span class="mi spin">progress_activity</span>
            <strong>Traçando rota até o cliente...</strong>
            <p>Calculando o melhor caminho de carro a partir da fábrica.</p>
          </div>
        </div>`;
    }
    if (dr.status === 'error') {
      return `
        <div class="detail-map-wrap">
          <div class="detail-map" id="detailMap"></div>
          <div class="map-overlay error">
            <span class="mi">error</span>
            <strong>Rota indisponível</strong>
            <p>${esc(dr.error || 'Não foi possível calcular a rota até este cliente.')}</p>
            <button type="button" class="btn ghost sm" data-action="detail-route-retry"><span class="mi">refresh</span>Tentar novamente</button>
          </div>
        </div>`;
    }
    const data = dr.data || {};
    const approx = Boolean(data.destination?.approximate);
    const mapHtml = window.L
      ? '<div class="detail-map-wrap"><div class="detail-map" id="detailMap"></div></div>'
      : '<div class="notice-box"><span class="mi">map</span><span>Mapa indisponível neste aparelho. Use o link do Google Maps abaixo.</span></div>';
    const gUrl = googleSingleUrl(d, data);
    const wUrl = wazeUrl(
      { lat: data.destination?.lat, lon: data.destination?.lon, approximate: approx },
      data.destination?.query || d?.destination || ''
    );
    return `
      ${mapHtml}
      <div class="detail-route-meta">
        <div class="route-stats">
          <span class="route-chip"><span class="mi">route</span>Distância: <strong>${esc(fmtDist(data.distance))}</strong></span>
          <span class="route-chip"><span class="mi">schedule</span>Tempo estimado: <strong>${esc(fmtDur(data.duration))}</strong></span>
        </div>
        ${approx ? '<div class="plan-warn"><span class="mi">warning_amber</span><span>O endereço exato não foi localizado no mapa; a rota vai até o centro da cidade (marcador tracejado). Confirme o endereço com o cliente.</span></div>' : ''}
        ${(gUrl || wUrl) ? `<div class="route-app-btns">
          ${gUrl ? `<a class="btn ghost" href="${esc(gUrl)}" target="_blank" rel="noopener" title="Abrir a rota no app Google Maps"><span class="mi">map</span>Google Maps</a>` : ''}
          ${wUrl ? `<a class="btn ghost" href="${esc(wUrl)}" target="_blank" rel="noopener" title="Abrir a rota no app Waze"><span class="mi">near_me</span>Waze</a>` : ''}
        </div>` : ''}
      </div>`;
  }

  function updateDetailRouteSection() {
    const wrap = $('detailRouteSection');
    if (!wrap || !state.detailId) return;
    const d = findDelivery(state.detailId);
    if (!d) return;
    wrap.innerHTML = detailRouteHtml(d);
    mountDetailMap();
  }

  async function loadDetailRoute(id) {
    if (state.detailId !== id) return;
    state.detailRoute = { id, status: 'loading', data: null, error: '' };
    updateDetailRouteSection();
    try {
      const data = await driverRequest(`/api/driver/route?deliveryId=${encodeURIComponent(id)}`, { timeout: 60000 });
      markOnline();
      if (state.detailId !== id || state.detailRoute?.id !== id) return;
      state.detailRoute = { id, status: 'ok', data, error: '' };
      updateDetailRouteSection();
      updateNetworkUi();
      if (state.detailFocusRoute) {
        state.detailFocusRoute = false;
        setTimeout(() => {
          const sec = $('detailRouteSection');
          if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 90);
      }
    } catch (err) {
      if (err.status === 401) { handleAuthExpired(); return; }
      if (err.status === 404) {
        if (state.detailId !== id) return;
        // Entrega removida no ERP: atualiza a base e fecha o detalhe.
        await refreshData({ silent: true, afterDetail: true });
        return;
      }
      if (err.offline) { markOffline(); updateNetworkUi(); }
      if (state.detailId !== id || state.detailRoute?.id !== id) return;
      state.detailRoute = {
        id, status: 'error', data: null,
        error: err.offline ? 'Sem conexão com o servidor para calcular a rota agora. Conecte-se e tente novamente.' : (err.message || 'Não foi possível calcular a rota.')
      };
      updateDetailRouteSection();
    }
  }

  function renderDetail(preserveScroll = false) {
    const d = state.detailId ? findDelivery(state.detailId) : null;
    if (!d) return;
    const sheet = $('detailSheet');
    let scrollTop = 0;
    if (preserveScroll) {
      const oldBody = sheet.querySelector('.sheet-body');
      if (oldBody) scrollTop = oldBody.scrollTop;
    }

    const st = statusOf(d);
    const idx = STATUS_ORDER.indexOf(st);
    const steps = STATUS_ORDER.map((key, i) => {
      const info = STATUS[key];
      const cls = key === st ? ' active' : (i < idx ? ' done' : '');
      return `<div class="d-step${cls}"><span class="mi">${i < idx ? 'check_circle' : info.icon}</span><span>${esc(key === 'finalizada' ? 'Finalizada' : info.label)}</span></div>`;
    }).join('');

    const phone = d.phone;
    const tel = telHref(phone);
    const wa = waHref(phone, d.customer);
    const quick = `
      <div class="quick-grid">
        ${tel ? `<a class="quick-btn call" href="${esc(tel)}"><span class="mi">call</span><strong>Ligar</strong><small>${esc(displayPhone(phone))}</small></a>` : '<button type="button" class="quick-btn call" disabled><span class="mi">call</span><strong>Ligar</strong><small>Sem telefone</small></button>'}
        ${wa ? `<a class="quick-btn wa" href="${esc(wa)}" target="_blank" rel="noopener"><span class="mi">chat</span><strong>WhatsApp</strong><small>Enviar mensagem</small></a>` : '<button type="button" class="quick-btn wa" disabled><span class="mi">chat</span><strong>WhatsApp</strong><small>Sem telefone</small></button>'}
        <button type="button" class="quick-btn copy" data-action="copy-address" data-id="${esc(d.id)}"${d.destination ? '' : ' disabled'}><span class="mi">content_copy</span><strong>Copiar</strong><small>Endereço</small></button>
      </div>`;

    const sale = d.sale;
    const saleValue = sale ? `${sale.id || d.saleId} · ${money(sale.total)}` : (d.saleId || 'Sem venda vinculada');
    const saleSub = sale ? `${sale.itens.length} item(ns) · ${paymentLabel(sale.pagamento)}` : 'Nenhuma venda vinculada no ERP';
    const info = `
      <div class="info-card">
        <div class="info-line"><span class="mi">location_on</span><div><small>Endereço de entrega</small><strong>${esc(d.destination || 'Endereço não informado')}</strong>${d.address && d.city ? `<span>Cidade: ${esc(d.city)}</span>` : ''}</div></div>
        <div class="info-line"><span class="mi">call</span><div><small>Telefone do cliente</small><strong>${esc(phone ? displayPhone(phone) : 'Não informado')}</strong>${phone ? `<span>Toque em Ligar ou WhatsApp para falar com o cliente.</span>` : ''}</div></div>
        <div class="info-line"><span class="mi">shopping_bag</span><div><small>Venda vinculada</small><strong>${esc(saleValue)}</strong><span>${esc(saleSub)}</span></div></div>
        <div class="info-line"><span class="mi">event</span><div><small>Registro</small><strong>Criada em ${esc(dateTimeBR(d.createdAt))}</strong><span>Rota iniciada: ${d.startedAt ? esc(dateTimeBR(d.startedAt)) : '—'} · Finalizada: ${d.deliveredAt ? esc(dateTimeBR(d.deliveredAt)) : '—'}</span></div></div>
      </div>`;

    const note = d.note
      ? `<div class="note-box"><span class="mi">sticky_note_2</span><div><strong>Observação da entrega:</strong> ${esc(d.note)}</div></div>`
      : '';

    const docsHtml = d.fiscalDocs.length
      ? d.fiscalDocs.map((doc) => `
          <div class="inv-doc">
            <span class="mi">receipt_long</span>
            <div>
              <strong>${esc(doc.kind || 'Documento fiscal')}${doc.number ? ` nº ${esc(doc.number)}` : ''}${doc.series ? ` · Série ${esc(doc.series)}` : ''}</strong>
              <small>Emissão: ${esc(dateOnlyBR(doc.date))}${doc.status ? ` · Status: ${esc(doc.status)}` : ''}</small>
            </div>
          </div>`).join('')
      : '<div class="inv-empty">Nenhum documento fiscal eletrônico vinculado a esta venda no ERP. O comprovante da venda continua disponível para conferência e impressão.</div>';

    const invoicePreview = `
      <div class="invoice-preview">
        <h3 class="section-title"><span class="mi">receipt_long</span> Nota fiscal e comprovante</h3>
        ${docsHtml}
        ${sale ? `<div class="inv-summary"><span class="meta-chip"><span class="mi">shopping_bag</span>${sale.itens.length} item(ns)</span><span class="meta-chip"><span class="mi">payments</span>${esc(paymentLabel(sale.pagamento))}</span><span class="meta-chip"><span class="mi">receipt</span>Total ${esc(money(sale.total))}</span></div>` : ''}
        <button type="button" class="btn soft full" data-action="open-invoice" data-id="${esc(d.id)}"><span class="mi">receipt_long</span>Abrir nota fiscal / comprovante</button>
      </div>`;

    const routeSection = `
      <h3 class="section-title"><span class="mi">route</span> Rota até o cliente</h3>
      <div id="detailRouteSection">${detailRouteHtml(d)}</div>`;

    const busy = state.busyId === d.id || Boolean(state.busyId);
    let statusBtn = '';
    let invoiceBtnClass = 'ghost';
    if (st === 'preparando') {
      statusBtn = `<button type="button" class="btn primary" data-action="start" data-id="${esc(d.id)}"${busy ? ' disabled' : ''}><span class="mi${busy ? ' spin' : ''}">${busy ? 'progress_activity' : 'play_arrow'}</span>Iniciar rota</button>`;
    } else if (st === 'em_rota') {
      statusBtn = `<button type="button" class="btn primary" data-action="finish" data-id="${esc(d.id)}"${busy ? ' disabled' : ''}><span class="mi${busy ? ' spin' : ''}">${busy ? 'progress_activity' : 'task_alt'}</span>Finalizar entrega</button>`;
    } else {
      statusBtn = `<button type="button" class="btn ghost" data-action="reopen" data-id="${esc(d.id)}"${busy ? ' disabled' : ''}><span class="mi">undo</span>Reabrir entrega</button>`;
      invoiceBtnClass = 'primary';
    }
    const invoiceBtn = `<button type="button" class="btn ${invoiceBtnClass}" data-action="open-invoice" data-id="${esc(d.id)}"><span class="mi">receipt_long</span>Nota fiscal</button>`;

    sheet.innerHTML = `
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <div class="sheet-title">
          <small>Entrega</small>
          <h2>${esc(d.customer)}</h2>
          <div class="sheet-badges">${statusBadge(st)}${sale ? `<span class="meta-chip"><span class="mi">receipt</span>${esc(money(sale.total))}</span>` : ''}</div>
        </div>
        <button type="button" class="icon-btn" data-action="close-detail" aria-label="Fechar detalhes"><span class="mi">close</span></button>
      </div>
      <div class="sheet-body">
        <div class="detail-steps">${steps}</div>
        ${quick}
        ${info}
        ${note}
        ${invoicePreview}
        ${routeSection}
      </div>
      <div class="sheet-foot">${statusBtn}${invoiceBtn}</div>`;

    if (preserveScroll) {
      const body = sheet.querySelector('.sheet-body');
      if (body) body.scrollTop = scrollTop;
    }
    mountDetailMap();
  }

  // =====================================================================
  // Nota fiscal / comprovante
  // =====================================================================
  function invoiceHtml(d) {
    const company = state.data?.company?.name || 'Daggo Química';
    const sale = d.sale;
    const items = sale?.itens || [];
    const docs = d.fiscalDocs || [];
    const parts = [];

    parts.push(`
      <div class="invoice-paper">
        <div class="inv-company">
          <strong>${esc(company)}</strong>
          <small>Comprovante de entrega e documentos fiscais</small>
        </div>
        <div class="inv-title">
          <strong>${sale ? 'Comprovante de venda' : 'Comprovante de entrega'}</strong>
          <small>${sale ? `Pedido ${esc(sale.id || d.saleId)}${sale.criadoEm ? ` · ${esc(dateTimeBR(sale.criadoEm))}` : ''}` : `Entrega ${esc(d.id)}`}</small>
        </div>`);

    if (!sale && !docs.length) {
      parts.push('<div class="inv-doc-box none"><strong>Sem venda ou nota fiscal vinculada</strong><small>Esta entrega não possui venda ou documento fiscal associado no ERP.</small></div>');
    }

    parts.push(`
        <div class="inv-section">
          <h3>Cliente</h3>
          <div class="inv-kv"><span>Nome</span><span>${esc(d.customer)}</span></div>
          <div class="inv-kv"><span>Telefone</span><span>${esc(d.phone ? displayPhone(d.phone) : 'Não informado')}</span></div>
          <div class="inv-kv"><span>Endereço</span><span>${esc(d.destination || 'Não informado')}</span></div>
          ${d.note ? `<div class="inv-kv"><span>Observação</span><span>${esc(d.note)}</span></div>` : ''}
        </div>`);

    if (sale) {
      if (items.length) {
        parts.push(`
        <div class="inv-section">
          <h3>Itens da venda</h3>
          <table class="inv-table">
            <thead><tr><th>Produto</th><th class="num">Qtd</th><th class="num">Unit.</th><th class="num">Subtotal</th></tr></thead>
            <tbody>
              ${items.map((it) => `
                <tr>
                  <td>${esc(it.nome || 'Item')}${it.code ? `<small>Cód. ${esc(it.code)}</small>` : ''}</td>
                  <td class="num">${esc(String(it.qtd ?? ''))}</td>
                  <td class="num">${esc(money(it.precoUnit))}</td>
                  <td class="num">${esc(money(it.subtotal))}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`);
      }
      const totals = [];
      if (sale.subtotal !== null && sale.subtotal !== undefined) totals.push(`<div class="inv-line"><span>Subtotal</span><span>${esc(money(sale.subtotal))}</span></div>`);
      if (Number(sale.desconto) > 0) totals.push(`<div class="inv-line"><span>Desconto</span><span>- ${esc(money(sale.desconto))}</span></div>`);
      if (Number(sale.frete) > 0) totals.push(`<div class="inv-line"><span>Frete</span><span>${esc(money(sale.frete))}</span></div>`);
      totals.push(`<div class="inv-line total"><span>Total</span><span>${esc(money(sale.total))}</span></div>`);
      parts.push(`
        <div class="inv-section">
          <h3>Pagamento</h3>
          <div class="inv-kv"><span>Forma de pagamento</span><span>${esc(paymentLabel(sale.pagamento))}</span></div>
          ${Number(sale.valorRecebido) > 0 ? `<div class="inv-kv"><span>Valor recebido</span><span>${esc(money(sale.valorRecebido))}</span></div>` : ''}
          ${Number(sale.troco) > 0 ? `<div class="inv-kv"><span>Troco</span><span>${esc(money(sale.troco))}</span></div>` : ''}
          <div class="inv-totals">${totals.join('')}</div>
        </div>`);
      if (sale.observacao) {
        parts.push(`<div class="inv-section"><h3>Observação da venda</h3><div class="inv-kv"><span>Obs.</span><span>${esc(sale.observacao)}</span></div></div>`);
      }
    }

    if (docs.length) {
      parts.push(`
        <div class="inv-section">
          <h3>Documentos fiscais vinculados</h3>
          ${docs.map((doc) => `
            <div class="inv-doc-box">
              <strong>${esc(doc.kind || 'Documento fiscal')}${doc.number ? ` nº ${esc(doc.number)}` : ''}${doc.series ? ` · Série ${esc(doc.series)}` : ''}</strong>
              <small>Emissão: ${esc(dateOnlyBR(doc.date))}${doc.status ? ` · Status: ${esc(doc.status)}` : ''}${doc.total ? ` · Total ${esc(money(doc.total))}` : ''}</small>
              ${doc.note ? `<small>${esc(doc.note)}</small>` : ''}
            </div>`).join('')}
        </div>`);
    } else {
      parts.push(`
        <div class="inv-section">
          <h3>Documento fiscal</h3>
          <div class="inv-doc-box none">
            <strong>Nenhum documento fiscal eletrônico vinculado</strong>
            <small>Se a NFC-e já foi emitida, ela aparece aqui assim que o ERP sincronizar. Apresente este comprovante ao cliente.</small>
          </div>
        </div>`);
    }

    parts.push('<p class="inv-note">Documento gerado a partir dos dados do ERP Daggo para conferência na entrega. A nota fiscal eletrônica oficial é emitida pela SEFAZ.</p></div>');
    return parts.join('');
  }

  function renderInvoice() {
    const d = state.invoiceId ? findDelivery(state.invoiceId) : null;
    if (!d) return;
    $('invoiceSheet').innerHTML = `
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <div class="sheet-title">
          <small>Daggo Entregas</small>
          <h2>Nota fiscal e comprovante</h2>
          <div class="sheet-badges">${statusBadge(d.status)}${d.sale ? `<span class="meta-chip"><span class="mi">receipt</span>${esc(money(d.sale.total))}</span>` : ''}</div>
        </div>
        <button type="button" class="icon-btn" data-action="close-invoice" aria-label="Fechar nota fiscal"><span class="mi">close</span></button>
      </div>
      <div class="sheet-body">${invoiceHtml(d)}</div>
      <div class="sheet-foot">
        <button type="button" class="btn ghost" data-action="close-invoice"><span class="mi">arrow_back</span>Voltar</button>
        <button type="button" class="btn primary" data-action="print-invoice"><span class="mi">print</span>Imprimir / PDF</button>
      </div>`;
  }

  function openInvoice(id) {
    const d = findDelivery(id || state.invoiceId || state.detailId);
    if (!d) {
      toast('Entrega não encontrada para abrir a nota fiscal.', 'error');
      return;
    }
    state.invoiceId = d.id;
    renderInvoice();
    $('sheetBackdrop').hidden = false;
    if (state.detailId) $('detailSheet').hidden = false;
    $('invoiceSheet').hidden = false;
    updateBodyLock();
    const body = $('invoiceSheet').querySelector('.sheet-body');
    if (body) body.scrollTop = 0;
    try { $('invoiceSheet').querySelector('[data-action="close-invoice"]')?.focus({ preventScroll: true }); } catch { /* ignora */ }
  }

  function closeInvoice() {
    hideInvoice();
    if ($('detailSheet').hidden) $('sheetBackdrop').hidden = true;
    updateBodyLock();
  }

  // =====================================================================
  // Ações: rota, status, cópia
  // =====================================================================
  async function calculateRoute() {
    if (state.route.loading) return;
    const selected = selectedActiveDeliveries();
    if (!selected.length) {
      toast('Selecione ao menos uma entrega para calcular a rota.', 'error');
      return;
    }
    if (isDisconnected()) {
      toast('Sem conexão com o servidor. Conecte-se para calcular a rota.', 'error', 'cloud_off');
      return;
    }
    const prev = state.route.data;
    const prevKey = state.route.key;
    state.route = { data: prev, key: prevKey, loading: true, error: '' };
    renderSelection();
    renderRouteError();
    renderPlan();
    try {
      const data = await driverRequest('/api/driver/route/optimize', {
        method: 'POST',
        body: { deliveryIds: selected.map((d) => d.id) },
        timeout: 70000
      });
      markOnline();
      state.route = { data, key: selectionKeyFor(selected), loading: false, error: '' };
      saveRouteCache();
      renderSelection();
      renderRouteError();
      renderPlan();
      updateNetworkUi();
      const skippedCount = Array.isArray(data.skipped) ? data.skipped.length : 0;
      const stopCount = Array.isArray(data.stops) ? data.stops.length : 0;
      if (skippedCount) toast(`Rota calculada com ${stopCount} parada(s). ${skippedCount} endereço(s) não foram localizados.`, 'success', 'alt_route');
      else toast(stopCount === 1 ? 'Rota calculada para 1 parada.' : `Melhor rota calculada para ${stopCount} paradas.`, 'success', 'alt_route');
      setTimeout(() => {
        const target = $('planContainer');
        if (target && !$('tabRoute').hidden) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    } catch (err) {
      if (err.status === 401) {
        state.route = { data: null, key: '', loading: false, error: '' };
        handleAuthExpired();
        return;
      }
      if (err.offline) markOffline();
      state.route = { data: prev, key: prevKey, loading: false, error: err.message || 'Não foi possível calcular a rota.' };
      renderSelection();
      renderRouteError();
      renderPlan();
      updateNetworkUi();
      toast(err.offline ? 'Sem conexão com o servidor. Não foi possível calcular a rota.' : (err.message || 'Não foi possível calcular a rota.'), 'error', err.offline ? 'cloud_off' : 'error');
    }
  }

  async function changeStatus(id, action, btnEl) {
    if (state.busyId) return;
    const d = findDelivery(id);
    if (!d) {
      toast('Entrega não encontrada. Atualize a lista.', 'error');
      refreshData({ silent: true });
      return;
    }
    const current = statusOf(d);
    if (action === 'start' && current === 'finalizada') {
      toast('Esta entrega já foi finalizada. Reabra antes de iniciar outra rota.', 'error');
      return;
    }
    if (action === 'finish' && current === 'preparando') {
      toast('Inicie a rota antes de finalizar a entrega.', 'error');
      return;
    }
    if (action === 'finish') {
      const ok = await confirmDialog({
        title: 'Finalizar entrega',
        text: `Confirmar a entrega para "${d.customer}"? O status será atualizado no ERP como "Entrega finalizada".`,
        icon: 'task_alt',
        confirmText: 'Finalizar entrega'
      });
      if (!ok) return;
    } else if (action === 'reopen') {
      const ok = await confirmDialog({
        title: 'Reabrir entrega',
        text: `Reabrir a entrega de "${d.customer}"? Ela voltará para o status "Preparando" e sairá da lista de finalizadas.`,
        icon: 'undo',
        confirmText: 'Reabrir entrega'
      });
      if (!ok) return;
    }

    state.busyId = id;
    if (btnEl && btnEl instanceof HTMLElement) {
      btnEl.disabled = true;
      const ico = btnEl.querySelector('.mi');
      if (ico) { ico.textContent = 'progress_activity'; ico.classList.add('spin'); }
    }

    // Grava primeiro na fila local. Só depois tenta enviar: assim, mesmo se
    // o app fechar ou a resposta se perder, a ação continua salva com o
    // mesmo código único para sincronizar sem duplicar.
    const item = enqueueStatusAction(id, action);
    renderAll();
    if (state.detailId === id) renderDetail(true);
    const result = await syncOutbox({ silent: true });
    state.busyId = '';
    if (!state.token) return;
    if (item.status === 'confirmado' || item.status === 'erro') {
      await refreshData({ silent: true, afterDetail: false, deferRender: true });
      if (!state.token) return;
    }
    renderAll();
    if (state.detailId === id) renderDetail(true);
    updateNetworkUi();

    if (item.status === 'confirmado') {
      let base = 'Status atualizado.';
      let icon = 'info';
      if (action === 'start') { base = 'Rota iniciada! Status atualizado para Em rota.'; icon = 'local_shipping'; }
      else if (action === 'finish') { base = 'Entrega finalizada com sucesso!'; icon = 'task_alt'; }
      else if (action === 'reopen') { base = 'Entrega reaberta. Status: Preparando.'; icon = 'undo'; }
      const route = state.route.data;
      if (action === 'finish' && route?.stops?.length) {
        const allDone = route.stops.every((s) => normalizeStatus(s.status) === 'finalizada' || String(s.deliveryId) === String(id));
        if (allDone) base += ' Rota concluída!';
      }
      toast(base, 'success', icon);
    } else if (item.status === 'erro') {
      toast(item.lastError || 'A ação ficou salva, mas o ERP recusou a sincronização.', 'error', 'sync_problem');
    } else {
      toast('Ação salva neste aparelho. Ela será enviada ao ERP quando a conexão voltar.', 'info', 'cloud_off');
    }
    return result;
  }

  async function startPlannedRoute() {
    if (state.busyId || !state.route.data) return;
    const ids = (state.route.data.stops || [])
      .map((s) => s.deliveryId)
      .filter((id) => statusOf(findDelivery(id)) === 'preparando');
    if (!ids.length) {
      toast('As entregas desta rota já foram iniciadas.');
      return;
    }
    const ok = await confirmDialog({
      title: 'Iniciar rota',
      text: `Iniciar a rota para ${ids.length} entrega(s) com status "Preparando"? Todas serão atualizadas para "Em rota" no ERP.`,
      icon: 'local_shipping',
      confirmText: 'Iniciar rota'
    });
    if (!ok) return;

    state.busyId = '__batch';
    const items = ids.map((id) => enqueueStatusAction(id, 'start'));
    renderAll();
    await syncOutbox({ silent: true });
    state.busyId = '';
    if (!state.token) return;
    if (items.some((item) => item.status === 'confirmado')) {
      await refreshData({ silent: true, afterDetail: false, deferRender: true });
      if (!state.token) return;
    }
    renderAll();
    updateNetworkUi();

    const started = items.filter((item) => item.status === 'confirmado').length;
    const pending = items.length - started;
    if (started && pending) {
      toast(`Rota iniciada para ${started} entrega(s). ${pending} ação(ões) ficaram salvas para sincronizar.`, 'error', 'warning_amber');
    } else if (started) {
      toast(started === 1 ? 'Rota iniciada! Status atualizado para Em rota.' : `Rota iniciada para ${started} entregas!`, 'success', 'local_shipping');
    } else {
      toast('Rota salva neste aparelho. As entregas serão marcadas como Em rota no ERP quando a conexão voltar.', 'info', 'cloud_off');
    }
  }

  function startNewRoute() {
    state.route = { data: null, key: '', error: '', loading: false };
    saveRouteCache();
    state.selectionInit = false;
    state.selected.clear();
    pruneSelection();
    renderAll();
    switchTab('route');
    setTimeout(() => {
      const target = $('selectionCard');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }

  async function copyAddress(id) {
    const d = findDelivery(id);
    const text = d ? deliveryDestination(d) : '';
    if (!text) {
      toast('Esta entrega não tem endereço para copiar.', 'error');
      return;
    }
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch { ok = false; }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch { ok = false; }
    }
    if (ok) toast('Endereço copiado.', 'success', 'content_copy');
    else toast('Não foi possível copiar o endereço neste aparelho.', 'error');
  }

  // =====================================================================
  // Eventos
  // =====================================================================
  function onDocumentClick(ev) {
    const actionEl = ev.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    const id = actionEl.dataset.id || '';

    switch (action) {
      case 'tab':
        switchTab(actionEl.dataset.tab);
        break;
      case 'kpi': {
        const filter = actionEl.dataset.filter || 'all';
        state.listFilter = filter;
        switchTab('list');
        renderListFilters();
        renderList();
        break;
      }
      case 'filter':
        state.listFilter = actionEl.dataset.filter || 'all';
        renderListFilters();
        renderList();
        break;
      case 'select-all':
        activeDeliveries().forEach((d) => state.selected.add(d.id));
        renderSelection();
        break;
      case 'clear-selection':
        state.selected.clear();
        renderSelection();
        break;
      case 'calc-route':
        ev.preventDefault();
        calculateRoute();
        break;
      case 'plan-start':
        ev.preventDefault();
        startPlannedRoute();
        break;
      case 'new-route':
        ev.preventDefault();
        startNewRoute();
        break;
      case 'start':
        ev.preventDefault();
        changeStatus(id, 'start', actionEl);
        break;
      case 'finish':
        ev.preventDefault();
        changeStatus(id, 'finish', actionEl);
        break;
      case 'reopen':
        ev.preventDefault();
        changeStatus(id, 'reopen', actionEl);
        break;
      case 'detail':
        ev.preventDefault();
        openDetail(id);
        break;
      case 'detail-route':
        ev.preventDefault();
        openDetail(id, { focusRoute: true });
        break;
      case 'close-detail':
        hideDetail();
        $('sheetBackdrop').hidden = true;
        updateBodyLock();
        break;
      case 'detail-route-retry':
        ev.preventDefault();
        if (state.detailId) loadDetailRoute(state.detailId);
        break;
      case 'open-invoice':
        ev.preventDefault();
        openInvoice(id || state.detailId);
        break;
      case 'close-invoice':
        ev.preventDefault();
        closeInvoice();
        break;
      case 'print-invoice':
        ev.preventDefault();
        window.print();
        break;
      case 'copy-address':
        ev.preventDefault();
        copyAddress(id || state.detailId);
        break;
      case 'refresh':
        ev.preventDefault();
        refreshData({ silent: false });
        break;
      case 'sync-outbox':
        ev.preventDefault();
        syncOutbox({ silent: false, retryErrors: true }).then((r) => {
          if (r.confirmed) refreshData({ silent: true });
          renderAll();
        });
        break;
      default:
        break;
    }
  }

  function onSelectionChange(ev) {
    const cb = ev.target.closest('input[data-select]');
    if (!cb) return;
    const id = cb.dataset.select;
    if (cb.checked) state.selected.add(id);
    else state.selected.delete(id);
    renderSelection();
  }

  function bindEvents() {
    $('loginForm').addEventListener('submit', handleLoginSubmit);
    $('loginToggle').addEventListener('click', () => {
      const input = $('loginCode');
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      $('loginToggle').innerHTML = `<span class="mi">${show ? 'visibility_off' : 'visibility'}</span>`;
      $('loginToggle').setAttribute('aria-label', show ? 'Ocultar código' : 'Mostrar código');
    });
    $('btnRefresh').addEventListener('click', () => refreshData({ silent: false }));
    $('btnLogout').addEventListener('click', handleLogout);
    $('selectionCard').addEventListener('change', onSelectionChange);
    $('listSearch').addEventListener('input', (ev) => {
      state.listSearch = String(ev.target.value || '');
      renderList();
    });
    $('confirmYes').addEventListener('click', () => finishConfirm(true));
    $('confirmNo').addEventListener('click', () => finishConfirm(false));
    $('sheetBackdrop').addEventListener('click', closeTopOverlay);
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') closeTopOverlay();
    });
    window.addEventListener('online', () => {
      state.serverOffline = false;
      updateNetworkUi();
      if (state.token && state.data && !$('appView').hidden) {
        syncOutbox({ silent: false }).then(() => refreshData({ silent: true }));
      }
    });
    window.addEventListener('offline', () => {
      markOffline();
      updateNetworkUi();
      if (state.token && state.data && !$('appView').hidden) toast('Você está offline. As ações serão salvas neste aparelho e sincronizadas depois.', 'error', 'cloud_off');
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.token && state.data && !state.refreshing && !$('appView').hidden) {
        syncOutbox({ silent: true }).then(() => refreshData({ silent: true }));
      }
    });
  }

  // =====================================================================
  // Início
  // =====================================================================
  bindEvents();
  boot();
})();


// ---------- Atualizações (GitHub) ----------
(function initAppUpdates(){
  const statusEl = document.getElementById('updateStatus');
  const btn = document.getElementById('btnAppUpdate');
  const labelEl = document.getElementById('btnAppUpdateLabel');
  if (!statusEl || !btn) return;
  const setStatus = (text, color) => { statusEl.textContent = text; statusEl.style.color = color || '#666'; };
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
        setStatus(`Atualização disponível (${remoteVersion || serverVersion})`, '#b86a00');
        if (labelEl) labelEl.textContent = 'Atualizar agora';
      } else {
        setStatus(`App atualizado (${serverVersion})`, '#2e7d5b');
        if (labelEl) labelEl.textContent = 'Verificar novamente';
        localStorage.setItem('daggo_app_current_version', serverVersion);
      }
    } catch { setStatus('Não foi possível verificar atualizações.', '#b44'); }
  }
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    if (labelEl) labelEl.textContent = 'Atualizando...';
    setStatus('Atualizando o aplicativo...', '#b86a00');
    try {
      let versionInfo = null;
      try { const vr = await fetch('/api/app/version', { cache: 'no-store' }); versionInfo = await vr.json().catch(() => null); } catch {}
      if (versionInfo && versionInfo.githubRepo) {
        setStatus('Baixando atualização do GitHub...', '#b86a00');
        const ur = await fetch('/api/app/update', { method: 'POST' });
        const ud = await ur.json().catch(() => ({}));
        if (!ur.ok || !ud.ok) throw new Error(ud.error || 'Falha ao baixar/instalar atualização.');
      }
      try { const res = await fetch('/api/app/version', { cache: 'no-store' }); const data = await res.json().catch(() => ({})); localStorage.setItem('daggo_app_current_version', String(data.version || 'dev')); } catch {}
      if ('serviceWorker' in navigator) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister().catch(() => {}))); }
      if (window.caches && caches.keys) { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k).catch(() => {}))); }
    } catch (e) { setStatus((e && e.message) ? e.message : 'Erro ao atualizar.', '#b44'); if (labelEl) labelEl.textContent = 'Tentar novamente'; btn.disabled = false; return; }
    location.reload(true);
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check); else check();
  setInterval(check, 60000);
})();
