(() => {
  'use strict';
  // ============================================================
  // Daggo ERP — menu, módulos e ícones inspirados no Velo Sistema
  // Dados locais no servidor do PC (/api/erp) + vendas/clientes/produtos reais
  // ============================================================
  const TOKEN_KEY = 'daggo:pdvToken';
  const REMEMBER_TOKEN_KEY = 'daggo_erp_remember_token';
  const REMEMBER_PASSWORDS_KEY = 'daggo_erp_remembered_passwords';
  const REMEMBER_USER_KEY = 'daggo_erp_remembered_user';
  const $ = (id) => document.getElementById(id);
  const readRememberedPasswordMap = () => {
    try {
      const raw = localStorage.getItem(REMEMBER_PASSWORDS_KEY);
      const data = raw ? JSON.parse(raw) : {};
      return data && typeof data === 'object' ? data : {};
    } catch { return {}; }
  };
  const writeRememberedPasswordMap = (map) => {
    try {
      if (map && Object.keys(map).length) localStorage.setItem(REMEMBER_PASSWORDS_KEY, JSON.stringify(map));
      else localStorage.removeItem(REMEMBER_PASSWORDS_KEY);
    } catch { /* ignore */ }
  };
  const readRememberedToken = () => {
    try { return String(localStorage.getItem(REMEMBER_TOKEN_KEY) || ''); } catch { return ''; }
  };
  const state = {
    token: localStorage.getItem(TOKEN_KEY) || '',
    erp: null,
    salesData: null,
    customersData: null,
    productsData: null,
    dashboardData: null,
    financeData: null,
    financeSummary: null,
    ui: {},
    renderSeq: 0,
    openRoots: new Set(),
    menuOpen: window.innerWidth > 900
  };

  // ---------- Utilidades ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const round2 = (v) => Math.round(num(v) * 100) / 100;
  const money = (v) => num(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const fmtNum = (v) => num(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const fmtPct = (v) => `${fmtNum(v)}%`;
  const toNumber = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    const s = String(v ?? '').trim();
    if (!s) return 0;
    const t = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
    const n = Number(t);
    return Number.isFinite(n) ? n : 0;
  };
  const todaySP = () => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); } catch { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; } };
  const spDay = (iso) => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); } catch { return String(iso || '').slice(0, 10); } };
  const dateBR = (v) => { const s = String(v || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s || '—'; const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
  const dtBR = (iso) => { if (!iso) return '—'; const d = new Date(iso); if (Number.isNaN(d.getTime())) return String(iso); try { return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return d.toLocaleString('pt-BR'); } };
  const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const digits = (s) => String(s ?? '').replace(/\D/g, '');
  const uid = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  // Código aleatório: letras (ENT / VND) + 8 dígitos aleatórios (não sequencial).
  const genAccessCode = (prefix, list) => {
    const used = new Set((list || []).map((x) => String(x.accessCode || '').trim().toUpperCase()).filter(Boolean));
    for (let i = 0; i < 200; i++) {
      const n = Math.floor(10000000 + Math.random() * 90000000); // 8 dígitos
      const code = `${prefix}${n}`;
      if (!used.has(code.toUpperCase())) return code;
    }
    return `${prefix}${String(Date.now()).slice(-8)}${Math.floor(Math.random()*90+10)}`.slice(0, 3 + 10);
  };
  const accessCodeCell = (item) => {
    const code = String(item.accessCode || '').trim();
    if (!code) return '<span class="badge amber">sem código</span>';
    return `<button type="button" class="code-copy" data-copy-code="${esc(code)}" title="Copiar código de acesso"><code>${esc(code)}</code><span class="mi">content_copy</span></button>`;
  };
  const copyTextSafe = async (text) => {
    try {
      if (navigator.clipboard.writeText) {
        await Promise.race([
          navigator.clipboard.writeText(text),
          new Promise((_, reject) => setTimeout(() => reject(new Error('tempo esgotado')), 800))
        ]);
        return true;
      }
    } catch { /* tenta fallback abaixo */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:-9999px;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) return true;
    } catch { /* ignora */ }
    return false;
  };
  const copyAccessCode = async (code) => {
    const clean = String(code || '').trim();
    if (!clean) { toast('Este cadastro ainda não tem código de acesso. Edite e salve para gerar um.', 'error'); return; }
    if (await copyTextSafe(clean)) toast(`Código ${clean} copiado.`);
    else toast(`Código ${clean} — selecione e copie na tabela.`, 'info');
  };
  const sumBy = (arr, fn) => round2((arr || []).reduce((a, x) => a + num(fn(x)), 0));
  const pad2 = (n) => String(n).padStart(2, '0');
  const monthStart = () => todaySP().slice(0, 8) + '01';
  const firstDayOfMonthOffset = (offset) => { const [y, m] = todaySP().split('-').map(Number); const d = new Date(y, m - 1 + offset, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`; };

  function toast(msg, type = 'ok') {
    const el = $('toast');
    if (!el) return;
    const icon = type === 'error' ? 'error' : type === 'info' ? 'info' : 'check_circle';
    el.className = 'toast show' + (type === 'info' ? ' info' : type === 'error' ? ' error' : '');
    el.innerHTML = `<span class="mi">${icon}</span><span>${esc(msg)}</span>`;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast'; }, 3600);
  }

  function downloadFile(name, content, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  function csvCell(v) { return '"' + String(v ?? '').replace(/"/g, '""') + '"'; }
  function toCSV(headers, rows) { return '\uFEFF' + headers.map(csvCell).join(';') + '\r\n' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n'); }

  // ---------- API ----------
  function apiBase() {
    if (window.DAGGO_SERVER) return String(window.DAGGO_SERVER).replace(/\/+$/, '');
    return window.location.protocol === 'file:' ? (state.apiBase || 'http://localhost:3000') : window.location.origin;
  }
  async function resolveApiBase() {
    if (window.location.protocol !== 'file:') return window.location.origin;
    if (state.apiBase) return state.apiBase;
    // Aberto direto pelo arquivo (file://): descobre em qual porta o servidor local está rodando.
    for (const port of [3000, 3109]) {
      const base = `http://localhost:${port}`;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1200);
        const res = await fetch(base + '/api/erp', { method: 'GET', signal: ctrl.signal });
        clearTimeout(timer);
        if (res.ok || res.status === 401 || res.status === 403 || res.status === 503) { state.apiBase = base; return base; }
      } catch { /* tenta a próxima porta */ }
    }
    return 'http://localhost:3000';
  }
  async function api(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (state.token) headers['x-admin-token'] = state.token;
    const base = await resolveApiBase();
    const res = await fetch(base + path, { ...options, headers });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error((data && data.error) || `Erro ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }
  async function ensureErp(force = false) {
    if (!state.erp || force) state.erp = await api('/api/erp');
    return state.erp;
  }
  function erp() { return state.erp || {}; }
  function arr(key) { if (!state.erp) state.erp = {}; if (!Array.isArray(state.erp[key])) state.erp[key] = []; return state.erp[key]; }
  function isAdminRecord(u) {
    if (!u) return false;
    const role = norm(u.role || '').trim();
    const perms = Array.isArray(u.permissions)
      ? u.permissions.map((x) => norm(x).trim())
      : String(u.permissions || '').split(',').map((x) => norm(x).trim()).filter(Boolean);
    return role === 'admin' || role === 'administrador' || perms.includes('*') || perms.includes('admin');
  }
  function isAdminUser() {
    try {
      const users = state.erp && Array.isArray(state.erp.users) ? state.erp.users : [];
      const id = sessionStorage.getItem('daggo_erp_user_id') || '';
      if (users.length) {
        const u = users.find((x) => String(x.id) === String(id));
        if (u) return isAdminRecord(u);
      }
      const saved = sessionStorage.getItem('daggo_erp_user_admin');
      if (saved === '1') return true;
      if (saved === '0') return false;
      return id === 'admin';
    } catch { return false; }
  }
  // ---------- Salvamento automático (fila serializada para evitar sobrescritas) ----------
  let erpSaveQueue = Promise.resolve();
  let autoSaveTimer = null;
  function setSaveStatus(status) {
    const btn = $('btnSave');
    if (!btn) return;
    const mi = btn.querySelector('.mi');
    const label = btn.querySelector('.hide-sm');
    if (status === 'saving') {
      if (mi) { mi.textContent = 'sync'; mi.classList.add('spin'); }
      btn.title = 'Salvando alterações automaticamente...';
      if (label) label.textContent = 'Salvando';
    } else if (status === 'pending') {
      if (mi) { mi.textContent = 'edit'; mi.classList.remove('spin'); }
      btn.title = 'Alterações pendentes — serão salvas automaticamente em instantes';
      if (label) label.textContent = 'Salvar';
    } else if (status === 'error') {
      if (mi) { mi.textContent = 'error'; mi.classList.remove('spin'); }
      btn.title = 'Não foi possível salvar automaticamente — toque para tentar novamente';
      if (label) label.textContent = 'Salvar';
    } else {
      if (mi) { mi.textContent = 'cloud_done'; mi.classList.remove('spin'); }
      const hhmm = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      btn.title = `Salvamento automático ativo — último salvamento às ${hhmm}`;
      if (label) label.textContent = 'Salvo';
    }
  }
  async function saveErp() {
    const payload = state.erp;
    setSaveStatus('saving');
    erpSaveQueue = erpSaveQueue.catch(() => {}).then(async () => {
      const data = await api('/api/erp', { method: 'POST', body: JSON.stringify(payload) });
      const { ok, ...rest } = data || {};
      if (state.erp === payload) state.erp = rest;
      setSaveStatus('saved');
      return state.erp;
    }).catch((err) => {
      setSaveStatus('error');
      throw err;
    });
    return erpSaveQueue;
  }
  function scheduleAutoSave(delay = 900) {
    if (!state.erp || !state.token) return;
    setSaveStatus('pending');
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => { autoSaveTimer = null; saveErp().catch(() => {}); }, delay);
  }
  function flushAutoSave() {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
    if (!state.erp || !state.token) return Promise.resolve();
    return saveErp();
  }
  async function getSales(force = false) { if (!state.salesData || force) state.salesData = await api('/api/sales'); return state.salesData; }
  async function getCustomers(force = false) { if (!state.customersData || force) state.customersData = (await api('/api/customers')).customers || []; return state.customersData; }
  async function getProducts(force = false) { if (!state.productsData || force) state.productsData = (await api('/api/products')).produtos || []; return state.productsData; }
  async function getDashboard() { if (!state.dashboardData) state.dashboardData = await api('/api/dashboard?days=30'); return state.dashboardData; }
  async function getFinance(force = false) { if (!state.financeData || force) state.financeData = await api('/api/finance'); return state.financeData; }
  async function getFinanceSummary(force = false) { if (!state.financeSummary || force) state.financeSummary = await api('/api/finance/summary'); return state.financeSummary; }
  function invalidateSales() { state.salesData = null; state.dashboardData = null; state.financeSummary = null; }
  function invalidateCustomers() { state.customersData = null; }
  function invalidateProducts() { state.productsData = null; }

  // ---------- Helpers visuais ----------
  function statusTone(status) {
    const t = norm(status).replace(/_/g, ' ');
    if (!t) return '';
    if (/(cancel|rejeit|vencid|atras|divergen|erro|inutiliz|bloquead|desconhec|inativ|nao realizada|estornad|sem estoque)/.test(t)) return 'red';
    if (/(pendente|abert|orcament|novo|aguard|andamento|prepar|gerad|ciencia|parcial|aberto)/.test(t)) return 'amber';
    if (/(pago|paga|quitad|recebid|conclu|autoriz|aprovad|entreg|conciliad|ativ|faturad|homologad|confirmad|liberad)/.test(t)) return 'green';
    if (/(enviad|saiu|transfer|consignad|pre venda|prevenda)/.test(t)) return 'blue';
    return 'orange';
  }
  function badge(value) {
    const s = String(value ?? '').trim();
    if (!s) return '<span class="badge">—</span>';
    return `<span class="badge ${statusTone(s)}">${esc(s)}</span>`;
  }
  function kpiCard(s) {
    return `<div class="kpi ${s.tone || ''}"><div class="kpi-ico"><span class="mi">${esc(s.icon || 'insights')}</span></div><div class="kpi-meta"><p class="kpi-label">${esc(s.label)}</p><p class="kpi-value">${s.value ?? '?'}</p>${s.sub ? `<p class="kpi-sub">${esc(s.sub)}</p>` : ''}</div></div>`;
  }
  function kpiGrid(stats) { return `<div class="kpi-grid">${(stats || []).filter(Boolean).map(kpiCard).join('')}</div>`; }
  function tableHtml(columns, rowsHtml, emptyText = 'Nenhum registro encontrado.', actions = true, tbodyId = '') {
    const cols = columns.length + (actions ? 1 : 0);
    const body = rowsHtml || `<tr><td colspan="${cols}"><div class="empty"><span class="mi">inbox</span><strong>${esc(emptyText)}</strong><p>Cadastre o primeiro registro pelo botão acima.</p></div></td></tr>`;
    return `<div class="table-wrap"><table class="table"><thead><tr>${columns.map((c) => `<th${c.cls ? ` class="${c.cls}"` : ''}>${esc(c.l)}</th>`).join('')}${actions ? '<th></th>' : ''}</tr></thead><tbody${tbodyId ? ` id="${tbodyId}"` : ''}>${body}</tbody></table></div>`;
  }
  function cellHtml(col, item) {
    if (col.get) { const v = col.get(item); return v == null ? '' : String(v); }
    const raw = col.k ? item[col.k] : '';
    if (col.t === 'money') return esc(money(raw));
    if (col.t === 'date') return esc(dateBR(raw));
    if (col.t === 'datetime') return esc(dtBR(raw));
    if (col.t === 'badge') return badge(raw);
    if (col.t === 'bool') return raw === false ? '<span class="badge">Não</span>' : '<span class="badge green">Sim</span>';
    if (col.t === 'pct') return esc(fmtPct(raw));
    if (col.t === 'num') return esc(fmtNum(raw));
    if (Array.isArray(raw)) return esc(raw.join(', ')) || '—';
    const text = raw == null || raw === '' ? '—' : String(raw);
    return col.strong ? `<strong>${esc(text)}</strong>` : esc(text);
  }
  function hintHtml(icon, html, cls = '') { return `<div class="hint ${cls}"><span class="mi">${esc(icon)}</span><div>${html}</div></div>`; }

  // ---------- Modal ----------
  let modalState = null;
  function onModalKey(e) { if (e.key === 'Escape' && modalState) closeModal(); }
  function closeModal() {
    const st = modalState;
    modalState = null;
    const root = $('modalRoot');
    if (root) root.innerHTML = '';
    document.removeEventListener('keydown', onModalKey);
    if (st && typeof st.onClose === 'function') { try { st.onClose(); } catch { /* ignore */ } }
  }
  function openModal({ title = '', subtitle = '', body = '', foot = '', size = '', onMount, onClose }) {
    closeModal();
    const root = $('modalRoot');
    root.innerHTML = `<div class="modal-overlay" data-overlay><div class="modal-card ${size}" role="dialog" aria-modal="true">
      <div class="modal-head"><div><h2>${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div><button class="icon-btn" type="button" data-modal-x aria-label="Fechar"><span class="mi">close</span></button></div>
      <div class="modal-body">${body}</div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
    </div></div>`;
    modalState = { onClose };
    document.addEventListener('keydown', onModalKey);
    root.querySelector('[data-overlay]').addEventListener('mousedown', (e) => { if (e.target === e.currentTarget) closeModal(); });
    root.querySelector('[data-modal-x]').addEventListener('click', closeModal);
    if (typeof onMount === 'function') onMount(root.querySelector('.modal-card'));
  }
  function confirmDialog(title, message, confirmLabel = 'Excluir', danger = true) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (val) => { if (done) return; done = true; resolve(val); };
      openModal({
        size: 'sm', title, onClose: () => finish(false),
        body: `<p style="margin:0;color:#5d4d45">${esc(message)}</p>`,
        foot: `<button class="btn" type="button" data-cancel>Cancelar</button><button class="btn ${danger ? 'danger' : 'primary'}" type="button" data-ok>${esc(confirmLabel)}</button>`,
        onMount(m) {
          m.querySelector('[data-cancel]').addEventListener('click', () => { finish(false); closeModal(); });
          m.querySelector('[data-ok]').addEventListener('click', () => { finish(true); closeModal(); });
        }
      });
    });
  }

  function alertDialog(title, message, okLabel = 'Entendi') {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (done) return; done = true; resolve(true); };
      openModal({
        size: 'sm', title, onClose: finish,
        body: `<p style="margin:0;color:#5d4d45">${esc(message)}</p>`,
        foot: `<button class="btn primary" type="button" data-ok>${esc(okLabel)}</button>`,
        onMount(m) {
          m.querySelector('[data-ok]').addEventListener('click', () => { finish(); closeModal(); });
        }
      });
    });
  }

  // Chave sim/não: atualiza o rótulo ao lado (valor/eventos do checkbox intactos)
  document.addEventListener('change', (e) => {
    const inp = e.target;
    if (!inp || inp.type !== 'checkbox' || !inp.dataset || !inp.dataset.switchLab) return;
    const lab = document.getElementById(inp.dataset.switchLab);
    if (lab) lab.textContent = inp.checked ? 'Sim' : 'Não';
  });

  // ---------- Formulários ----------
  function optionList(opts) {
    if (typeof opts === 'function') opts = opts();
    return (Array.isArray(opts) ? opts : []).map((o) => (o && typeof o === 'object' ? { value: String(o.value ?? ''), label: String(o.label ?? o.value ?? '') } : { value: String(o), label: String(o) }));
  }
  function fieldControl(f, value) {
    const id = `f_${f.k}`;
    const t = f.t || 'text';
    const req = f.req ? ' required' : '';
    if (t === 'check') {
      const checked = value === undefined ? Boolean(f.def) : (value === true || value === 'true' || value === 1);
      return `<label class="switch"><input type="checkbox" id="${id}" name="${esc(f.k)}" data-switch-lab="${id}_lab"${checked ? ' checked' : ''}${req}><span class="switch-ui"></span><span class="switch-label" id="${id}_lab">${checked ? 'Sim' : 'Não'}</span>${f.cl ? `<span class="switch-desc">${esc(f.cl)}</span>` : ''}</label>`;
    }
    if (t === 'textarea') return `<textarea class="input" id="${id}" name="${esc(f.k)}" rows="${f.rows || 3}" placeholder="${esc(f.ph || '')}"${req}>${esc(value ?? '')}</textarea>`;
    if (t === 'html') return String(f.html || '');
    if (t === 'select') {
      const opts = optionList(f.opts);
      const cur = value == null ? '' : String(value);
      let list = opts.slice();
      if (cur && !list.some((o) => o.value === cur)) list.unshift({ value: cur, label: cur });
      const blank = f.req ? '' : `<option value="">— Selecione —</option>`;
      return `<select class="select" id="${id}" name="${esc(f.k)}"${req}>${blank}${list.map((o) => `<option value="${esc(o.value)}"${o.value === cur ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
    }
    let type = 'text';
    if (t === 'number' || t === 'money') type = 'number';
    if (t === 'date') type = 'date';
    if (t === 'time') type = 'time';
    if (t === 'email') type = 'email';
    if (t === 'password') type = 'password';
    const step = t === 'money' ? ' step="0.01"' : t === 'number' ? ` step="${f.step || 'any'}"` : '';
    let v = value;
    if (Array.isArray(v)) v = v.join(', ');
    if (v === undefined || v === null) v = f.def !== undefined ? f.def : '';
    if ((t === 'number' || t === 'money') && v !== '') v = num(toNumber(v));
    return `<input class="input" id="${id}" name="${esc(f.k)}" type="${type}"${step} value="${esc(v)}" placeholder="${esc(f.ph || '')}"${req} autocomplete="off">`;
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

  function bindCepLookup(getCepEl, setFields) {
    const el = typeof getCepEl === 'function' ? getCepEl() : getCepEl;
    if (!el || el.__cepBound) return;
    el.__cepBound = true;
    let last = '';
    const run = async () => {
      const digits = String(el.value || '').replace(/\D/g, '');
      if (digits.length !== 8 || digits === last) return;
      last = digits;
      try {
        const data = await lookupCepRaw(digits);
        if (!data) { toast('CEP n?o encontrado.', 'warn'); return; }
        setFields(data);
        toast('Endere?o preenchido pelo CEP.', 'success');
      } catch (err) {
        console.warn('CEP lookup error', err);
        toast('N?o foi poss?vel buscar o CEP.', 'error');
      }
    };
    el.addEventListener('blur', run);
    el.addEventListener('change', run);
    el.addEventListener('input', () => {
      const digits = String(el.value || '').replace(/\D/g, '');
      if (digits.length === 8) run();
    });
  }

  function openForm({ title, subtitle = '', fields = [], values = {}, intro = '', submitLabel = 'Salvar', size = '', onSubmit, onMount }) {
    const body = `${intro}<form id="modalForm" class="form-grid" novalidate>
      ${fields.map((f) => f.t === 'section'
        ? `<div class="field full form-section"><div style="display:flex;align-items:center;gap:8px;font-weight:700"><span class="mi">${esc(f.icon || 'label')}</span>${esc(f.l)}</div>${f.desc ? `<div class="muted" style="margin-top:4px;font-weight:400">${esc(f.desc)}</div>` : ''}</div>`
        : `<div class="field${f.full ? ' full' : ''}">${(f.t || 'text') === 'check'
            ? `<label>${esc(f.l)}${f.req ? ' <span class="req">*</span>' : ''}</label>${fieldControl(f, values[f.k])}${f.help ? `<span class="help">${esc(f.help)}</span>` : ''}`
            : `<label for="f_${esc(f.k)}">${esc(f.l)}${f.req ? ' <span class="req">*</span>' : ''}</label>${fieldControl(f, values[f.k])}${f.help ? `<span class="help">${esc(f.help)}</span>` : ''}`}</div>`).join('')}
      <div class="field full" id="formError" style="display:none"><div class="hint" style="margin:0;background:#fef2f2;border-color:#fecaca;color:#991b1b"><span class="mi">error</span><div id="formErrorText"></div></div></div>
    </form>`;
    const foot = `<button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit" form="modalForm" data-submit><span class="mi">save</span>${esc(submitLabel)}</button>`;
    openModal({
      title, subtitle, body, foot, size,
      onMount(m) {
        const form = m.querySelector('#modalForm');
        const errBox = m.querySelector('#formError');
        const errText = m.querySelector('#formErrorText');
        m.querySelector('[data-cancel]').addEventListener('click', closeModal);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errBox.style.display = 'none';
          const out = {};
          for (const f of fields) {
            const el = form.elements[f.k];
            if (!el) continue;
            const t = f.t || 'text';
            let v;
            if (t === 'check') v = !!el.checked;
            else if (t === 'number' || t === 'money') v = el.value === '' ? 0 : Number(el.value);
            else if (t === 'csv') v = el.value.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
            else v = el.value.trim();
            if (f.req && (v === '' || v === null || (Array.isArray(v) && !v.length))) {
              errText.textContent = `Preencha o campo "${f.l}".`;
              errBox.style.display = '';
              el.focus();
              return;
            }
            if ((t === 'number' || t === 'money') && !Number.isFinite(v)) v = 0;
            out[f.k] = v;
          }
          const btn = m.querySelector('[data-submit]');
          if (btn) { btn.disabled = true; btn.innerHTML = '<span class="mi spin">sync</span>Salvando...'; }
          try {
            await onSubmit(out, values);
            closeModal();
          } catch (err) {
            errText.textContent = err.message || 'Não foi possível salvar.';
            errBox.style.display = '';
            if (btn) { btn.disabled = false; btn.innerHTML = `<span class="mi">save</span>${esc(submitLabel)}`; }
          }
        });
        // CEP -> auto-preenche endere?o (gen?rico)
        const cepEl = m.querySelector('#f_cep') || m.querySelector('[name="cep"]');
        if (cepEl) {
          bindCepLookup(cepEl, (data) => {
            const setVal = (names, val) => {
              for (const n of names) {
                const el = m.querySelector('#f_' + n) || m.querySelector('[name="' + n + '"]');
                if (el && val) { el.value = val; el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); }
              }
            };
            if (data.cep) { cepEl.value = data.cep; }
            setVal(['address','endereco','logradouro'], data.address);
            setVal(['neighborhood','bairro'], data.neighborhood);
            setVal(['city','cidade'], data.city);
            setVal(['state','uf','estado'], data.state);
            setVal(['complement','complemento'], data.complement);
          });
        }
        if (typeof onMount === 'function') onMount(m, values);
      }
    });
  }

  // ---------- Motor CRUD genérico ----------
  function buildCrudHelper(ctx, cfg) {
    const col = cfg.collection;
    return {
      route: ctx.route, cfg, collection: col,
      items: () => arr(col),
      async persist() { await saveErp(); },
      async refresh() { await renderRoute(); },
      toast,
      openForm,
      closeModal,
      confirm: confirmDialog,
      api
    };
  }
  function crudRowActionsHtml(cfg, item) {
    const ex = (cfg.rowExtra || []).filter((x) => !x.show || x.show(item));
    const html = [];
    ex.forEach((x) => {
      const title = typeof x.title === 'function' ? x.title(item) : (x.title || '');
      const icon = typeof x.icon === 'function' ? x.icon(item) : (x.icon || 'tune');
      const cls = typeof x.className === 'function' ? x.className(item) : (x.className || '');
      html.push(`<button class="icon-btn ${esc(cls)}" type="button" data-act="extra" data-extra="${cfg.rowExtra.indexOf(x)}" data-id="${esc(item.id)}" title="${esc(title)}"><span class="mi">${esc(icon)}</span></button>`);
    });
    if (cfg.canEdit !== false) html.push(`<button class="icon-btn" type="button" data-act="edit" data-id="${esc(item.id)}" title="Editar"><span class="mi">edit</span></button>`);
    if (cfg.canDelete !== false) html.push(`<button class="icon-btn danger" type="button" data-act="del" data-id="${esc(item.id)}" title="Excluir"><span class="mi">delete</span></button>`);
    return html.join('') || '?';
  }
  async function renderCrud(ctx, cfg) {
    await ensureErp();
    const col = cfg.collection;
    const items = arr(col);
    const fields = cfg.fields || [];
    const columns = cfg.columns || fields.map((f) => ({ l: f.l, k: f.k, t: f.t }));
    const hasActions = cfg.canEdit !== false || cfg.canDelete !== false || (cfg.rowExtra || []).length > 0;
    const uiKey = `${ctx.route}:${col}`;
    const ui = state.ui[uiKey] || (state.ui[uiKey] = { q: '', filters: {} });
    const actions = [];
    if (cfg.canAdd !== false) actions.push(`<button class="btn primary" type="button" data-new><span class="mi">add</span>${esc(cfg.addLabel || 'Novo')}</button>`);
    if (cfg.actionsHtml) actions.push(cfg.actionsHtml);
    const actionsEl = ctx.setActions(actions.join(''));

    ctx.root.innerHTML = `${cfg.intro ? hintHtml(cfg.introIcon || 'info', cfg.intro, cfg.introCls || '') : ''}
      ${cfg.topHtml ? cfg.topHtml(items) : ''}
      ${cfg.summary ? `<div id="crudSummary">${kpiGrid(cfg.summary(items))}</div>` : ''}
      <div class="card"><div class="card-body">
        <div class="toolbar">
          <div class="input-search"><span class="mi">search</span><input class="input" id="crudSearch" placeholder="${esc(cfg.searchPlaceholder || 'Buscar...')}" value="${esc(ui.q || '')}" autocomplete="off"></div>
          ${(cfg.filters || []).map((f) => `<select class="select" style="max-width:200px" data-filter="${esc(f.k)}"><option value="">${esc(f.l)}: todos</option>${optionList(f.opts).map((o) => `<option value="${esc(o.value)}"${String(ui.filters[f.k] || '') === o.value ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`).join('')}
          <span class="toolbar-count" id="crudCount"></span>
          ${cfg.exportCsv ? '<button class="btn sm ghost" type="button" data-export><span class="mi">download</span>CSV</button>' : ''}
        </div>
        ${cfg.extraHtml || ''}
        ${tableHtml(columns, null, cfg.emptyText || 'Nenhum registro encontrado.', hasActions, 'crudBody')}
      </div></div>`;

    const tbody = ctx.root.querySelector('#crudBody');
    const countEl = ctx.root.querySelector('#crudCount');
    const searchEl = ctx.root.querySelector('#crudSearch');
    const crudHelper = buildCrudHelper(ctx, cfg);
    const searchKeys = cfg.searchKeys || columns.map((c) => c.k).filter(Boolean);

    function filtered() {
      const q = norm(ui.q || '').trim();
      return items.filter((item) => {
        if (typeof cfg.baseFilter === 'function' && !cfg.baseFilter(item, ui)) return false;
        for (const f of (cfg.filters || [])) {
          const v = ui.filters[f.k];
          if (v && String(item[f.k] ?? '') !== String(v)) return false;
        }
        if (!q) return true;
        const hay = searchKeys.map((k) => (typeof k === 'function' ? k(item) : item[k])).map((x) => (Array.isArray(x) ? x.join(' ') : String(x ?? ''))).join(' ').toLowerCase();
        return norm(hay).includes(q);
      });
    }

    function paint() {
      const list = filtered();
      tbody.innerHTML = list.map((item) => `<tr>${columns.map((c) => `<td${c.cls ? ` class="${c.cls}"` : ''}>${cellHtml(c, item)}</td>`).join('')}${hasActions ? `<td class="actions">${crudRowActionsHtml(cfg, item)}</td>` : ''}</tr>`).join('');
      if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="${columns.length + (hasActions ? 1 : 0)}"><div class="empty"><span class="mi">inbox</span><strong>${esc(items.length ? 'Nenhum registro para o filtro.' : (cfg.emptyText || 'Nenhum registro encontrado.'))}</strong><p>${items.length ? 'Tente outro termo de busca.' : 'Cadastre o primeiro registro pelo botão acima.'}</p></div></td></tr>`;
      }
      countEl.textContent = `${list.length} de ${items.length} registro${items.length === 1 ? '' : 's'}`;
    }
    function defaultsFor() {
      const d = typeof cfg.defaults === 'function' ? cfg.defaults() : (cfg.defaults || {});
      return { ...d };
    }
    function openItemForm(item) {
      const isNew = !item;
      const values = isNew ? defaultsFor() : { ...item };
      openForm({
        title: isNew ? (cfg.formTitle || cfg.addLabel || 'Novo registro') : (cfg.editTitle || 'Editar registro'),
        subtitle: cfg.formSubtitle || '',
        intro: (typeof cfg.formIntro === 'function' ? cfg.formIntro(isNew, values) : (isNew ? (cfg.formIntro || '') : (cfg.formIntroEdit || cfg.formIntro || ''))),
        fields: cfg.formFields || fields,
        values,
        size: cfg.formSize || '',
        submitLabel: isNew ? 'Adicionar' : 'Salvar alterações',
        onSubmit: async (out) => {
          let record = isNew ? { ...defaultsFor(), ...out, id: uid(cfg.idPrefix || col) } : { ...item, ...out };
          if (typeof cfg.beforeSave === 'function') {
            const res = await cfg.beforeSave(record, isNew, crudHelper);
            if (res) record = res;
          }
          if (isNew) items.push(record);
          else { const i = items.findIndex((x) => x.id === item.id); if (i >= 0) items[i] = record; else items.push(record); }
          // Recarrega do servidor antes de salvar para não sobrescrever alterações feitas em outra aba/tela
          try {
            const fresh = await api('/api/erp');
            if (fresh && typeof fresh === 'object') {
              const { ok, ...rest } = fresh;
              fresh; // noop
              state.erp = { ...rest, [col]: items };
            }
          } catch (_) { /* mantém estado local se falhar */ }
          await saveErp();
          if (typeof cfg.afterSave === 'function') await cfg.afterSave(record, isNew, crudHelper);
          toast(isNew ? (cfg.createdMsg || 'Registro adicionado.') : (cfg.updatedMsg || 'Registro atualizado.'));
          await renderRoute();
        }
      });
    }
    async function removeItem(item) {
      const ok = await confirmDialog('Excluir registro', cfg.deleteMessage ? cfg.deleteMessage(item) : 'Tem certeza que deseja excluir este registro Esta ação não pode ser desfeita.', 'Excluir');
      if (!ok) return;
      const i = items.findIndex((x) => x.id === item.id);
      if (i >= 0) items.splice(i, 1);
      try {
        const fresh = await api('/api/erp');
        if (fresh && typeof fresh === 'object') {
          const { ok, ...rest } = fresh;
          state.erp = { ...rest, [col]: items };
        }
      } catch (_) { /* mantém estado local se falhar */ }
      await saveErp();
      toast('Registro excluído.');
      await renderRoute();
    }
    if (actionsEl) {
      const b = actionsEl.querySelector('[data-new]');
      if (b) b.addEventListener('click', () => (typeof cfg.onNew === 'function' ? cfg.onNew(crudHelper) : openItemForm(null)));
      const ah = actionsEl.querySelector('[data-custom-action]');
      if (ah && typeof cfg.onAction === 'function') ah.addEventListener('click', () => cfg.onAction(crudHelper));
    }
    searchEl.addEventListener('input', () => { ui.q = searchEl.value; paint(); });
    ctx.root.querySelectorAll('[data-filter]').forEach((sel) => sel.addEventListener('change', () => { ui.filters[sel.getAttribute('data-filter')] = sel.value; paint(); }));
    const exp = ctx.root.querySelector('[data-export]');
    if (exp) exp.addEventListener('click', () => {
      const list = filtered();
      const rows = list.map((item) => columns.map((c) => {
        if (c.get) return String(c.get(item) ?? '').replace(/<[^>]+>/g, '').trim();
        const v = item[c.k];
        if (c.t === 'money') return money(v).replace(/\u00a0/g, ' ');
        if (c.t === 'date') return dateBR(v);
        if (Array.isArray(v)) return v.join(', ');
        if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
        return v ?? '';
      }));
      downloadFile(`${col}-daggo.csv`, toCSV(columns.map((c) => c.l), rows), 'text/csv;charset=utf-8');
    });
    tbody.addEventListener('click', async (e) => {
      const copyBtn = e.target.closest('[data-copy-code]');
      if (copyBtn) { await copyAccessCode(copyBtn.getAttribute('data-copy-code')); return; }
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const item = items.find((x) => x.id === btn.getAttribute('data-id'));
      if (!item) return;
      const act = btn.getAttribute('data-act');
      try {
        if (act === 'edit') (typeof cfg.onEdit === 'function' ? cfg.onEdit(item, crudHelper) : openItemForm(item));
        else if (act === 'del') await removeItem(item);
        else if (act === 'extra') {
          const extra = (cfg.rowExtra || [])[Number(btn.getAttribute('data-extra'))];
          if (extra && typeof extra.onClick === 'function') await extra.onClick(item, crudHelper);
        }
      } catch (err) {
        if (err && err.status === 401) { openTokenModal(); return; }
        toast(err.message || 'Erro na operação.', 'error');
      }
    });
    paint();
  }


  // ============================================================
  // Usuários (cadastro ficha - estilo Velo)
  // ============================================================
  const USER_ROLE_OPTS = [
    { value: 'admin', label: 'Administrador' },
    { value: 'gerente', label: 'Gerente' },
    { value: 'vendedor', label: 'Vendedor' },
    { value: 'caixa', label: 'Caixa / operador de PDV' },
    { value: 'usuario', label: 'Usuário' }
  ];
  const USER_PERM_OPTS = [
    { value: '*', label: 'Acesso total (*)' },
    { value: 'pdv', label: 'PDV' },
    { value: 'vendas', label: 'Vendas' },
    { value: 'financeiro', label: 'Financeiro' },
    { value: 'relatorios', label: 'Relatórios' },
    { value: 'produtos', label: 'Produtos' },
    { value: 'config', label: 'Configurações' }
  ];

  function userFormDefaults() {
    return { id: '', name: '', role: 'usuario', pin: '', permissions: ['pdv'], shifts: [], active: true, production: false, accessCode: '', notes: '' };
  }

  function openUserForm(item) {
    const base = userFormDefaults();
    const src = item && typeof item === 'object' ? item : {};
    const permissions = Array.isArray(src.permissions)
      ? src.permissions.slice()
      : String(src.permissions || '').split(',').map(x => x.trim()).filter(Boolean);
    const shifts = Array.isArray(src.shifts)
      ? src.shifts.slice()
      : String(src.shifts || '').split(',').map(x => x.trim()).filter(Boolean);
    state.userForm = { ...base, ...src, permissions, shifts };
    location.hash = '#/usuario-cadastro';
  }

  async function renderUsuarioCadastro(ctx) {
    await ensureErp();
    const u = state.userForm && typeof state.userForm === 'object' ? { ...userFormDefaults(), ...state.userForm } : userFormDefaults();
    const isNew = !u.id;
    const perms = Array.isArray(u.permissions) ? u.permissions : [];
    const shifts = Array.isArray(u.shifts) ? u.shifts : [];
    const hasAll = perms.includes('*');

    const actionsEl = ctx.setActions(`
      <button class="btn" type="button" id="uBack"><span class="mi">arrow_back</span>Voltar</button>
      <button class="btn primary" type="button" id="uSave"><span class="mi">save</span>Salvar usuário</button>
    `);

    const roleOpts = USER_ROLE_OPTS.map(o => `<option value="${esc(o.value)}"${o.value===String(u.role||'usuario')?' selected':''}>${esc(o.label)}</option>`).join('');
    const permChecks = USER_PERM_OPTS.map(o => {
      const checked = hasAll ? (o.value === '*') : perms.includes(o.value);
      return `<label class="check" style="min-width:190px;"><input type="checkbox" name="uPerm" value="${esc(o.value)}"${checked ? ' checked' : ''}><span>${esc(o.label)}</span></label>`;
    }).join('');

    ctx.root.innerHTML = `
      <div class="cad-page">
        <form id="userForm" novalidate>
          <div class="card cad-card">
            <div class="cad-section-head" style="margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid #eef0f3;">
              <div>
                <h3 style="font-size:16px;color:#2f3a4a;"><span class="mi" style="font-size:18px;vertical-align:-3px;margin-right:6px;color:var(--orange);">manage_accounts</span>${isNew ? 'Novo usuário' : 'Editar usuário'}</h3>
                <p class="muted">Cadastro completo do usuário (dados pessoais, endereço, acesso e permissões), no mesmo padrão de ficha.</p>
              </div>
            </div>

            <div class="cad-grid">
              <label class="field cad-col-6"><span>Nome completo <b class="req">*</b></span><input class="input" id="uName" value="${esc(u.name||'')}" placeholder="Nome completo do usuário" autocomplete="off"></label>
              <label class="field cad-col-3"><span>CPF</span><input class="input" id="uCpf" value="${esc(u.cpf||'')}" placeholder="000.000.000-00" autocomplete="off"></label>
              <label class="field cad-col-3"><span>RG</span><input class="input" id="uRg" value="${esc(u.rg||'')}" placeholder="RG" autocomplete="off"></label>

              <label class="field cad-col-3"><span>Data de nascimento</span><input class="input" id="uBirthDate" type="date" value="${esc(String(u.birthDate||'').slice(0,10))}"></label>
              <label class="field cad-col-3"><span>Telefone / WhatsApp</span><input class="input" id="uPhone" value="${esc(u.phone||'')}" placeholder="(00) 00000-0000" autocomplete="off"></label>
              <label class="field cad-col-3"><span>E-mail</span><input class="input" id="uEmail" type="email" value="${esc(u.email||'')}" placeholder="email@exemplo.com" autocomplete="off"></label>
              <label class="field cad-col-3"><span>Perfil <b class="req">*</b></span><select class="input" id="uRole">${roleOpts}</select></label>

              <div class="field cad-col-3"><span>Situação</span>
                <label class="switch" style="margin-top:8px;"><input type="checkbox" id="uActive"${u.active!==false ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-label" id="uActiveLab">${u.active!==false ? 'Ativo' : 'Inativo'}</span></label>
              </div>
            </div>
          </div>

          <div class="card cad-card">
            <div class="cad-section-head"><div><h3>Endereço</h3><p class="muted">Dados de contato/endereço do usuário (opcional).</p></div></div>
            <div class="cad-grid">
              <label class="field cad-col-2"><span>CEP</span><input class="input" id="uCep" value="${esc(u.cep||'')}" placeholder="00000-000" autocomplete="off"></label>
              <label class="field cad-col-5"><span>Rua / Avenida</span><input class="input" id="uAddress" value="${esc(u.address||'')}" placeholder="Logradouro" autocomplete="off"></label>
              <label class="field cad-col-2"><span>Número</span><input class="input" id="uNumber" value="${esc(u.number||'')}" placeholder="N" autocomplete="off"></label>
              <label class="field cad-col-3"><span>Complemento</span><input class="input" id="uComplement" value="${esc(u.complement||'')}" placeholder="Apto, sala..." autocomplete="off"></label>

              <label class="field cad-col-4"><span>Bairro</span><input class="input" id="uNeighborhood" value="${esc(u.neighborhood||'')}" placeholder="Bairro" autocomplete="off"></label>
              <label class="field cad-col-4"><span>Cidade</span><input class="input" id="uCity" value="${esc(u.city||'')}" placeholder="Cidade" autocomplete="off"></label>
              <label class="field cad-col-2"><span>UF</span><input class="input" id="uState" value="${esc(u.state||'')}" placeholder="UF" maxlength="2" autocomplete="off"></label>
            </div>
          </div>

          <div class="card cad-card">
            <div class="cad-section-head"><div><h3><span class="mi" style="font-size:18px;vertical-align:-3px;margin-right:6px;color:var(--orange);">key</span>Acesso ao sistema</h3><p class="muted">Defina o código de acesso e se o usuário está ativo (mesmo padrão do cadastro de vendedor/entregador).</p></div></div>
            <div class="cad-grid">
              <label class="field cad-col-4"><span>Código de acesso / PIN</span><input class="input" id="uPin" type="text" value="${esc(u.pin||'')}" placeholder="Vazio = sem código" autocomplete="off"><small class="muted" style="margin-top:4px;font-size:11px;">Código usado no acesso. Copie e envie ao usuário.</small></label>
              <div class="field cad-col-4"><span>Ativo (permite acesso)</span>
                <label class="switch" style="margin-top:10px;"><input type="checkbox" id="uActiveAccess"${u.active!==false ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-desc">Usuário ativo / acesso liberado</span></label>
                <small class="muted" style="display:block;margin-top:6px;font-size:11px;">Desmarque para bloquear o acesso sem excluir o cadastro.</small>
              </div>
            </div>
          </div>

          <div class="card cad-card">
            <div class="cad-section-head"><div><h3><span class="mi" style="font-size:18px;vertical-align:-3px;margin-right:6px;color:var(--orange);">factory</span>Produção</h3><p class="muted">Marque para liberar o acesso ao app Daggo Produção. O código gerado aqui é o único jeito de entrar no app.</p></div></div>
            <div class="cad-grid">
              <div class="field cad-col-4"><span>Acesso ao app Produção</span>
                <label class="check" style="margin-top:8px;min-width:190px;"><input type="checkbox" id="uProduction"${u.production ? ' checked' : ''}><span><strong>Produção</strong></span></label>
                <small class="muted" style="display:block;margin-top:6px;font-size:11px;">Ao marcar, o código de acesso do app Produção é gerado automaticamente.</small>
              </div>
              <div class="field cad-col-8" id="uProdCodeWrap" style="${u.production ? '' : 'display:none;'}">
                <span>Código de acesso ao app Produção</span>
                <div style="display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap;">
                  <input class="input" id="uProdCode" readonly value="${esc(u.accessCode||'')}" placeholder="Gerado ao marcar Produção" style="flex:1;min-width:160px;">
                  <button type="button" class="btn" id="uProdCopy"><span class="mi">content_copy</span>Copiar</button>
                  <button type="button" class="btn" id="uProdNew" title="Gerar outro código">Gerar novo</button>
                </div>
                <small class="muted" style="display:block;margin-top:6px;font-size:11px;">Informe este código no app Daggo Produção. Sem ele o app não abre. Salve o usuário depois de copiar.</small>
              </div>
            </div>
          </div>

          <div class="card cad-card">
            <div class="cad-section-head"><div><h3>Permissões</h3><p class="muted">Marque os módulos permitidos. "Acesso total (*)" libera tudo.</p></div></div>
            <div class="cad-checks" style="gap:10px 18px;">${permChecks}</div>
            <small class="muted" style="display:block;margin-top:10px;">As permissões são salvas como lista (ex.: pdv, vendas). O controle efetivo depende do login no servidor.</small>
          </div>

          <div class="card cad-card">
            <div class="cad-section-head"><div><h3>Turnos e observações</h3></div></div>
            <div class="cad-grid">
              <label class="field cad-col-6"><span>Turnos</span><input class="input" id="uShifts" value="${esc(shifts.join(', '))}" placeholder="Ex.: Turno livre, Manh" autocomplete="off"><small class="muted" style="margin-top:4px;font-size:11px;">Separe por vírgula.</small></label>
              <label class="field cad-col-6"><span>Observações</span><textarea class="input" id="uNotes" rows="4" placeholder="Observações internas">${esc(u.notes||'')}</textarea></label>
            </div>
          </div>

          <div class="cad-footer">
            <button class="btn" type="button" id="uCancel">Cancelar</button>
            <button class="btn primary" type="submit" id="uSaveBottom"><span class="mi">save</span>Salvar usuário</button>
          </div>
        </form>
      </div>`;

    const form = ctx.root.querySelector('#userForm');
    const q = (id) => form.querySelector('#' + id);
    const active = q('uActive');
    const activeLab = q('uActiveLab');
    const activeAccess = q('uActiveAccess');
    const syncActive = (src) => {
      const val = src ? !!src.checked : !!(active && active.checked);
      if (active) active.checked = val;
      if (activeAccess) activeAccess.checked = val;
      if (activeLab) activeLab.textContent = val ? 'Ativo' : 'Inativo';
    };
    if (active) active.addEventListener('change', () => syncActive(active));
    if (activeAccess) activeAccess.addEventListener('change', () => syncActive(activeAccess));
    syncActive(active || activeAccess);

    const prodCheck = q('uProduction');
    const prodWrap = q('uProdCodeWrap');
    const prodCode = q('uProdCode');
    const prodCopy = q('uProdCopy');
    const prodNew = q('uProdNew');
    const syncProduction = () => {
      const on = !!(prodCheck && prodCheck.checked);
      if (prodWrap) prodWrap.style.display = on ? '' : 'none';
      if (on && prodCode && !String(prodCode.value || '').trim()) {
        prodCode.value = genAccessCode('PRD', arr('users'));
      }
    };
    if (prodCheck) prodCheck.addEventListener('change', syncProduction);
    if (prodNew) prodNew.addEventListener('click', () => {
      if (prodCheck && !prodCheck.checked) prodCheck.checked = true;
      if (prodCode) prodCode.value = genAccessCode('PRD', arr('users'));
      syncProduction();
    });
    if (prodCopy) prodCopy.addEventListener('click', () => copyAccessCode(prodCode ? prodCode.value : ''));
    syncProduction();

    form.querySelectorAll('input[name="uPerm"]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const all = form.querySelector('input[name="uPerm"][value="*"]');
        if (cb.value === '*' && cb.checked) {
          form.querySelectorAll('input[name="uPerm"]').forEach(x => { if (x.value !== '*') x.checked = false; });
        } else if (cb.value !== '*' && cb.checked && all) {
          all.checked = false;
        }
      });
    });

    const goBack = () => { location.hash = '#/usuarios'; };
    const backBtn = actionsEl ? actionsEl.querySelector('#uBack') : null;
    if (backBtn) backBtn.addEventListener('click', goBack);
    const cancelBtn = ctx.root.querySelector('#uCancel');
    if (cancelBtn) cancelBtn.addEventListener('click', goBack);

    // CEP -> auto-preenche endere?o (usu?rio)
    bindCepLookup(q('uCep'), (data) => {
      if (data.cep && q('uCep')) q('uCep').value = data.cep;
      if (data.address && q('uAddress')) q('uAddress').value = data.address;
      if (data.neighborhood && q('uNeighborhood')) q('uNeighborhood').value = data.neighborhood;
      if (data.city && q('uCity')) q('uCity').value = data.city;
      if (data.state && q('uState')) q('uState').value = data.state;
      if (data.complement && q('uComplement') && !q('uComplement').value) q('uComplement').value = data.complement;
    });

    async function save(e) {
      if (e && e.preventDefault) e.preventDefault();
      const name = (q('uName').value || '').trim();
      if (!name) { toast('Informe o nome do usuário.', 'error'); q('uName').focus(); return; }
      const role = (q('uRole').value || 'usuario').trim();
      const pin = (q('uPin').value || '').trim();
      let permissions = Array.from(form.querySelectorAll('input[name="uPerm"]:checked')).map(x => x.value);
      if (permissions.includes('*')) permissions = ['*'];
      if (!permissions.length) permissions = ['pdv'];
      const shifts = (q('uShifts').value || '').split(',').map(x => x.trim()).filter(Boolean);
      const notes = (q('uNotes').value || '').trim();
      const activeVal = !!(q('uActive') && q('uActive').checked);
      const production = !!(q('uProduction') && q('uProduction').checked);
      const users = arr('users');
      let accessCode = production ? String((q('uProdCode') && q('uProdCode').value) || '').trim().toUpperCase() : '';
      if (production) {
        const others = users.filter(x => x.id !== (u.id || ''));
        if (!accessCode) accessCode = genAccessCode('PRD', others);
        if (others.some(x => String(x.accessCode || '').trim().toUpperCase() === accessCode)) {
          accessCode = genAccessCode('PRD', others);
          if (q('uProdCode')) q('uProdCode').value = accessCode;
        }
      }

      const record = {
        ...u,
        id: u.id || uid('usr'),
        name,
        cpf: (q('uCpf').value || '').trim(),
        rg: (q('uRg').value || '').trim(),
        birthDate: (q('uBirthDate').value || '').trim(),
        phone: (q('uPhone').value || '').trim(),
        email: (q('uEmail').value || '').trim(),
        cep: (q('uCep').value || '').trim(),
        address: (q('uAddress').value || '').trim(),
        number: (q('uNumber').value || '').trim(),
        complement: (q('uComplement').value || '').trim(),
        neighborhood: (q('uNeighborhood').value || '').trim(),
        city: (q('uCity').value || '').trim(),
        state: (q('uState').value || '').trim().toUpperCase(),
        role,
        pin,
        permissions,
        shifts,
        active: activeVal,
        production,
        accessCode,
        notes
      };

      const i = users.findIndex(x => x.id === record.id);
      if (i >= 0) users[i] = { ...users[i], ...record }; else users.push(record);
      try {
        await saveErp();
        toast(isNew ? 'Usuário cadastrado.' : 'Usuário atualizado.');
        location.hash = '#/usuarios';
      } catch (err) {
        toast(err.message || 'Erro ao salvar usuário.', 'error');
      }
    }

    form.addEventListener('submit', save);
    const saveBtn = actionsEl ? actionsEl.querySelector('#uSave') : null;
    if (saveBtn) saveBtn.addEventListener('click', save);
  }

  // ============================================================
  // Produtos / estoque — funções compartilhadas
  // ============================================================
  const productKey = (p) => p.code || p.name;
  function mergedProducts() {
    const catalog = state.productsData || [];
    const extras = arr('products');
    const used = new Set();
    const out = [];
    for (const p of catalog) {
      const ex = extras.find((x) => norm(x.code) === norm(p.code) && norm(p.code)) || extras.find((x) => !x.code && norm(x.name) === norm(p.name));
      if (ex) used.add(ex.id);
      out.push({
        code: p.code, name: p.name, price: num(p.price), active: p.active !== false, inCatalog: true, extraId: ex?.id || '',
        stock: num(ex?.stock), cost: num(ex?.cost), minStock: num(ex?.minStock), type: ex?.type || 'simples',
        promoPrice: num(ex?.promoPrice), wholesalePrice: num(ex?.wholesalePrice), wholesaleMinQty: num(ex?.wholesaleMinQty),
        groupId: ex?.groupId || '', brandId: ex?.brandId || '', unitId: ex?.unitId || '', gradeId: ex?.gradeId || '',
        image: String(p.image || ex?.image || ''), productionStock: ex?.productionStock === true,
        barcode: String(ex?.barcode || ''), referencia: String(ex?.referencia || '')
      });
    }
    for (const ex of extras) {
      if (used.has(ex.id)) continue;
      out.push({
        code: ex.code || '', name: ex.name || 'Produto', price: num(ex.price), active: ex.active !== false, inCatalog: false, extraId: ex.id,
        stock: num(ex.stock), cost: num(ex.cost), minStock: num(ex.minStock), type: ex.type || 'simples',
        promoPrice: num(ex.promoPrice), wholesalePrice: num(ex.wholesalePrice), wholesaleMinQty: num(ex.wholesaleMinQty),
        groupId: ex.groupId || '', brandId: ex.brandId || '', unitId: ex.unitId || '', gradeId: ex.gradeId || '',
        image: String(ex.image || ''), productionStock: ex.productionStock === true,
        barcode: String(ex.barcode || ''), referencia: String(ex.referencia || '')
      });
    }
    return out;
  }
  function productOptions() {
    return mergedProducts().filter((p) => p.active !== false || true).map((p) => ({ value: productKey(p), label: `${p.code ? p.code + ' - ' : ''}${p.name}` }));
  }
  function findMergedProduct(value) {
    const v = norm(value);
    if (!v) return null;
    const list = mergedProducts();
    return list.find((p) => norm(p.code) === v) || list.find((p) => norm(p.name) === v) || null;
  }
  function erpProductFor(code, name) {
    const list = arr('products');
    let p = code ? list.find((x) => norm(x.code) === norm(code)) : null;
    if (!p && name) p = list.find((x) => norm(x.name) === norm(name));
    if (!p) {
      p = { id: uid('prd'), code: code || '', name: name || code || 'Produto', type: 'simples', brandId: '', groupId: '', unitId: '', gradeId: '', cost: 0, price: 0, promoPrice: 0, wholesalePrice: 0, wholesaleMinQty: 0, stock: 0, minStock: 0, active: true, productionStock: false };
      list.push(p);
    }
    return p;
  }
  function applyStockDelta(value, delta, fallbackName = '') {
    const merged = findMergedProduct(value);
    let p;
    if (merged) p = erpProductFor(merged.inCatalog ? merged.code : (merged.code || ''), merged.name);
    else {
      const v = norm(value);
      const ex = arr('products').find((x) => norm(x.code) === v || norm(x.name) === v);
      p = ex || erpProductFor('', fallbackName || String(value || '').trim() || 'Produto');
    }
    p.stock = round2(num(p.stock) + num(delta));
    return p;
  }
  function addStockMove(mv) {
    const m = { id: uid('mov'), date: todaySP(), type: 'entrada', productCode: '', productName: '', qty: 0, fromLocation: '', toLocation: '', note: '', user: ((erp().users[0]?.name || '') || ''), ...mv };
    arr('stockMoves').push(m);
    return m;
  }
  function invalidateAll() {
    state.erp = null;
    invalidateSales(); invalidateCustomers(); invalidateProducts();
    state.financeData = null; state.financeSummary = null;
  }
  const PRODUCT_TYPES = [{ value: 'simples', label: 'Simples' }, { value: 'grade', label: 'Grade' }, { value: 'kit', label: 'Kit' }];
  function genProductCode(list) {
    let max = 0;
    for (const p of list) { const m = /^DG-(\d+)$/i.exec(String(p.code || '')); if (m) max = Math.max(max, Number(m[1])); }
    return `DG-${String(max + 1).padStart(3, '0')}`;
  }

  // ---------- INÍCIO ----------
  async function renderInicio(ctx) {
    const [, sd, customers, products, dash] = await Promise.all([
      ensureErp().catch(() => ({})),
      getSales().catch(() => ({ vendas: [] })),
      getCustomers().catch(() => []),
      getProducts().catch(() => []),
      getDashboard().catch(() => ({ hoje: { total: 0, quantidade: 0 }, resumo: { total: 0, quantidade: 0, ticketMedio: 0 } }))
    ]);
    const vendas = sd.vendas || [];
    const hoje = dash.hoje || { total: 0, quantidade: 0 };
    const resumo = dash.resumo || { total: 0, quantidade: 0, ticketMedio: 0 };
    const recPend = arr('receivables').filter((r) => r.status !== 'pago' && r.status !== 'cancelado');
    const pagPend = arr('payables').filter((p) => p.status !== 'pago' && p.status !== 'cancelado');
    const merged = mergedProducts();
    const lowStock = merged.filter((p) => p.active !== false && (num(p.stock) <= 0 || (num(p.minStock) > 0 && num(p.stock) <= num(p.minStock))));
    const today = todaySP();
    const overdueRec = recPend.filter((r) => r.dueDate && r.dueDate < today);
    const boletosVenc = arr('boletos').filter((b) => b.status !== 'pago' && b.status !== 'cancelado' && b.dueDate && b.dueDate < today);
    const aReceber = sumBy(recPend, (r) => r.amount);
    const recClients = new Set(recPend.map((r) => norm(r.customer || '').trim()).filter(Boolean)).size;
    const aPagar = sumBy(pagPend, (p) => p.amount);
    const docs = arr('fiscalDocs');
    const osAbertas = arr('serviceOrders').filter((o) => !/(conclu|cancel)/.test(norm(o.status)));
    const novosClientes = customers.filter((c) => customerStatus(c) === 'Pendente');
    const clientesCreditoElegiveis = customers.filter((c) => customerStatus(c) !== 'Pendente' && c.creditoLiberacao?.elegivel === true);
    const jaLiberado = (c) => {
      const info = c.creditoLiberacao || {};
      return num(info.limiteLiberar || 0) > 0 && num(c.limiteCredito || 0) === num(info.limiteLiberar || 0) && !!c.creditoLiberadoEm;
    };
    const clientesCreditoDisponivel = clientesCreditoElegiveis.filter((c) => !jaLiberado(c));
    const clientesCreditoLiberado = clientesCreditoElegiveis.filter(jaLiberado);
    const vendasValidas = vendas.filter((s) => !/(cancelad|estornad)/.test(norm(s.status || '')));
    const produtosVendidos = new Set();
    let unidadesVendidas = 0;
    for (const s of vendasValidas) {
      for (const it of (s.itens || [])) {
        const qtd = num(it.qtd ?? it.quantidade ?? 1);
        if (qtd <= 0) continue;
        unidadesVendidas += qtd;
        const key = norm(it.code || it.nome || '');
        if (key) produtosVendidos.add(key);
      }
    }

    ctx.setActions(`<button class="btn ghost" type="button" data-refresh><span class="mi">refresh</span>Atualizar</button><a class="btn primary" href="pdv.html" target="_blank" rel="noopener"><span class="mi">point_of_sale</span>Abrir PDV</a>`);

    const alerts = [];
    lowStock.slice(0, 5).forEach((p) => alerts.push(`<div class="mini-item"><span class="mi">inventory_2</span><div><strong>${esc(p.name)}</strong><small>Estoque ${esc(fmtNum(p.stock))}${num(p.minStock) > 0 ? ` • mínimo ${esc(fmtNum(p.minStock))}` : ''} • ${esc(p.code || 'sem código')}</small></div><span class="spacer"></span><a class="btn sm ghost" href="#/estoque-producao" data-produce="${esc(productKey(p))}" title="Ir para Produção"><span class="mi">visibility</span>Visualizar</a></div>`));
    overdueRec.slice(0, 4).forEach((r) => alerts.push(`<div class="mini-item"><span class="mi">request_quote</span><div><strong>${esc(r.customer || 'Cliente')} — ${esc(money(r.amount))}</strong><small>Recebível vencido em ${esc(dateBR(r.dueDate))} • ${esc(r.description || 'sem descrição')}</small></div><span class="spacer"></span><a class="btn sm ghost" href="#/fin-receber">Abrir</a></div>`));
    boletosVenc.slice(0, 3).forEach((b) => alerts.push(`<div class="mini-item"><span class="mi">receipt</span><div><strong>Boleto vencido — ${esc(money(b.amount))}</strong><small>${esc(b.customer || 'Cliente')} • venceu em ${esc(dateBR(b.dueDate))}</small></div><span class="spacer"></span><a class="btn sm ghost" href="#/fin-boletos">Abrir</a></div>`));

    const pdvProducts = merged.filter((p) => p.active !== false).length;
    const tiles = [
      ['clientes', 'group', 'Clientes', `${customers.length} cadastro(s)`],
      ['produtos', 'inventory_2', 'Produtos', `${pdvProducts} no PDV`],
      ['vendas-relacao', 'point_of_sale', 'Vendas', `${vendas.length} registro(s)`],
      ['estoque-movimentacoes', 'warehouse', 'Estoque', `${lowStock.length} alerta(s)`],
      ['fin-receber', 'request_quote', 'Contas a receber', money(aReceber)],
      ['vendas-conferencia-caixa', 'calculate', 'Conferência de caixa', 'Fechar o dia'],
      ['relatorios', 'assessment', 'Relatórios', 'Exportar e imprimir'],
      ['config-gerais', 'settings', 'Configurações', 'Empresa e integrações']
    ];

    const vendasVisiveis = vendas.filter((s) => !(String(s.origem||'')==='pdv' && /aguardando|pre.?venda|aberta|aprovado/i.test(String(s.status||''))));
    const recent = vendasVisiveis.slice().sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || ''))).slice(0, 6);
    ctx.root.innerHTML = `${kpiGrid([
      { label: 'Vendas hoje', value: money(hoje.total), sub: `${hoje.quantidade} venda(s)`, icon: 'point_of_sale', tone: 'dark' },
      { label: 'Últimos 30 dias', value: money(resumo.total), sub: `Ticket médio ${money(resumo.ticketMedio)}`, icon: 'trending_up' },
      { label: 'A receber em aberto', value: money(aReceber), sub: `${recClients} cliente(s) para receber • ${overdueRec.length} vencido(s)`, icon: 'request_quote', tone: overdueRec.length ? 'amber' : 'green' },
      { label: 'A pagar em aberto', value: money(aPagar), sub: `${pagPend.length} conta(s) em aberto`, icon: 'payments', tone: 'red' },
      { label: 'Clientes', value: String(customers.length), sub: `${arr('customerClasses').length} classificação(ões)`, icon: 'group', tone: 'blue' },
      { label: 'Produtos ativos', value: String(products.filter((p) => p.active !== false).length), sub: `${lowStock.length} em alerta de estoque`, icon: 'inventory_2', tone: lowStock.length ? 'amber' : 'green' },
      { label: 'Documentos fiscais', value: String(docs.length), sub: 'registro local (sem transmissão)', icon: 'receipt_long' },
      { label: 'Ordens de serviço', value: String(osAbertas.length), sub: `${arr('serviceOrders').length} OS no total`, icon: 'build_circle', tone: 'blue' },
      { label: 'Novos clientes', value: String(novosClientes.length), sub: `${customers.length} cliente(s) no total`, icon: 'person_add', tone: novosClientes.length ? 'blue' : '' },
      { label: 'Clientes para liberar crédito', value: String(clientesCreditoDisponivel.length), sub: clientesCreditoLiberado.length ? `${clientesCreditoLiberado.length} já liberado(s)` : '3+ meses de compras sem atraso', icon: 'payments', tone: clientesCreditoDisponivel.length ? 'green' : '' },
      { label: 'Produtos já vendidos', value: fmtNum(round2(unidadesVendidas)), sub: `${produtosVendidos.size} produto(s) diferente(s)`, icon: 'shopping_bag', tone: unidadesVendidas > 0 ? 'green' : '' }
    ])}
    <div class="dash-grid">
      <div class="card"><div class="card-head"><h3><span class="mi">bolt</span>Acesso rápido</h3></div><div class="card-body"><div class="infobox">
        ${tiles.map(([id, icon, title, sub]) => `<a class="info-tile" href="#/${id}"><span class="mi">${icon}</span><strong>${esc(title)}</strong><small>${esc(sub)}</small></a>`).join('')}
      </div></div></div>
      <div class="card"><div class="card-head"><h3><span class="mi">warning</span>Alertas e pendências</h3><span class="toolbar-count">${alerts.length ? `${alerts.length} item(ns)` : 'tudo em ordem'}</span></div><div class="card-body">
        ${alerts.length ? `<div class="mini-list">${alerts.join('')}</div>` : hintHtml('check_circle', 'Nenhum alerta no momento: estoque, recebíveis e boletos estão em dia.', 'blue')}
      </div></div>
    </div>
    <div class="card" style="margin-top:14px"><div class="card-head"><h3><span class="mi">request_quote</span>Faturas a receber</h3><a class="btn sm ghost" href="#/fin-receber">Abrir contas a receber <span class="mi">arrow_forward</span></a></div><div class="card-body">
      <div class="kpi-grid" style="margin:0">
        <div class="kpi-card"><div class="kpi-label">Clientes para receber</div><div class="kpi-value">${recClients}</div><div class="kpi-sub">${recPend.length} fatura(s) em aberto</div></div>
        <div class="kpi-card"><div class="kpi-label">Total a receber</div><div class="kpi-value">${esc(money(aReceber))}</div><div class="kpi-sub">${overdueRec.length} vencida(s)</div></div>
      </div>
    </div></div>
    <div class="card"><div class="card-head"><h3><span class="mi">receipt_long</span>Últimas vendas</h3><a class="btn sm ghost" href="#/vendas-relacao">Ver todas <span class="mi">arrow_forward</span></a></div><div class="card-body">
      ${tableHtml([{ l: 'Data' }, { l: 'Venda' }, { l: 'Cliente' }, { l: 'Pagamento' }, { l: 'Total', cls: 'num' }], recent.map((s) => `<tr><td class="nowrap">${esc(dtBR(s.criadoEm))}</td><td class="nowrap"><strong>${esc(s.id)}</strong></td><td>${esc(s.cliente.nome || 'Consumidor final')}</td><td>${badge(s.pagamento)}</td><td class="num strong">${esc(money(s.total))}</td></tr>`).join(''), 'Nenhuma venda registrada ainda.', false)}
    </div></div>`;

    ctx.root.querySelector('[data-refresh]')?.addEventListener('click', async () => { invalidateAll(); await renderRoute(); toast('Dados atualizados.'); });
    ctx.root.querySelectorAll('[data-produce]').forEach((a) => a.addEventListener('click', () => { state.producaoPrefill = a.getAttribute('data-produce') || ''; }));
  }

  // ---------- GRÁFICOS ----------
  async function renderGraficos(ctx) {
    if (!isAdminUser()) { ctx.root.innerHTML = `<div class="card"><div class="card-body"><div class="empty"><span class="mi">lock</span><strong>Acesso restrito ao administrador.</strong><p>Esta tela é exclusiva para administradores.</p></div></div></div>`; return; }
    if (state._graficosTimer) { clearInterval(state._graficosTimer); state._graficosTimer = null; }
    if (state._graficosFocus) { window.removeEventListener('focus', state._graficosFocus); state._graficosFocus = null; }
    const [, sd, customers] = await Promise.all([ensureErp(), getSales(true), getCustomers(true).catch(() => state.customersData || [])]);
    let vendas = (sd.vendas || []).filter((s) => !/(cancelad|estornad)/.test(norm(s.status || '')));
    let custByPhone = new Map();
    let custByName = new Map();
    const rebuildCustomers = (list) => {
      custByPhone = new Map();
      custByName = new Map();
      for (const c of (list || [])) {
        const ph = digits(c.telefone || '');
        if (ph) custByPhone.set(ph, c);
        const nm = norm(c.nome || '').trim();
        if (nm) custByName.set(nm, c);
      }
    };
    rebuildCustomers(customers || []);
    const cityInfoOf = (c) => {
      if (!c) return { city: '', uf: '', source: '' };
      let city = String(c.cidade || '').trim();
      let uf = String(c.estado || '').trim().toUpperCase();
      let source = c;
      const m = city.match(/^(.*?)\s*-\s*([A-Za-z]{2})$/);
      if (m) { city = m[1].trim(); uf = uf || m[2].toUpperCase(); }
      if (!city || !uf) {
        const list = Array.isArray(c.enderecos) ? c.enderecos : [];
        const e = list.find((x) => x && (x.cidade || x.estado));
        if (e) {
          if (!city) { city = String(e.cidade || '').trim(); source = e; }
          if (!uf) uf = String(e.estado || '').trim().toUpperCase();
          const em = city.match(/^(.*?)\s*-\s*([A-Za-z]{2})$/);
          if (em) { city = em[1].trim(); uf = uf || em[2].toUpperCase(); }
        }
      }
      return { city, uf, source };
    };
    const findCityCoord = (city, uf) => {
      const M = window.DAGGO_BRASIL_MAPA;
      if (!M || !M.cities || !city) return null;
      const n = norm(city).replace(/[^a-z0-9]+/g, ' ').trim();
      if (!n) return null;
      const u = String(uf || '').toLowerCase();
      if (u && M.cities[`${n}|${u}`]) return { coord: M.cities[`${n}|${u}`], uf: u.toUpperCase() };
      const key = Object.keys(M.cities).find((k) => k.startsWith(`${n}|`));
      return key ? { coord: M.cities[key], uf: key.split('|')[1].toUpperCase() } : null;
    };
    const receivedOfSale = (s) => {
      if (/(cancelad|estornad)/.test(norm(s.status || ''))) return 0;
      const st = norm(s.status || '').trim();
      const paid = ['concluida', 'concluido', 'paga', 'pago', 'recebida', 'recebido', 'quitada', 'quitado'].includes(st)
        || !!s.paidAt || !!s.paymentConfirmedAt
        || (s.paymentConfirmedValue !== undefined && s.paymentConfirmedValue !== null && s.paymentConfirmedValue !== '');
      if (!paid) return 0;
      const v = s.paymentConfirmedValue !== undefined && s.paymentConfirmedValue !== null && s.paymentConfirmedValue !== '' ? s.paymentConfirmedValue : s.valorRecebido;
      const n = num(v);
      return round2(n > 0 ? n : num(s.total));
    };
    const ui = state.ui['graficos'] || (state.ui['graficos'] = { days: 30 });
    ui.days = Number(ui.days);
    if (![0, 7, 30, 365].includes(ui.days)) ui.days = 30;
    ctx.setActions(`<button class="btn ghost" type="button" data-refresh-graphs><span class="mi">refresh</span>Atualizar</button>`);
    ctx.root.innerHTML = `${hintHtml('bar_chart', 'Gráficos em 3D gerados a partir das vendas reais registradas no sistema. O mapa marca apenas as cidades com vendas e a fábrica, e se atualiza automaticamente. Toque nas bolinhas para ver a cidade e a quantidade de clientes.')}
      <div class="dash-filters">
        <div class="field"><label for="grDays">Período</label><select class="select" id="grDays"><option value="7"${ui.days === 7 ? ' selected' : ''}>Semana</option><option value="30"${ui.days === 30 ? ' selected' : ''}>Mês</option><option value="365"${ui.days === 365 ? ' selected' : ''}>Ano</option><option value="0"${ui.days === 0 ? ' selected' : ''}>Todo o histórico</option></select></div>
        <span class="toolbar-count" id="grPeriodLabel"></span>
      </div>
      <div id="grContent"></div>`;
    function paint() {
      const today = todaySP();
      let from = '';
      if (ui.days > 0) { const d = new Date(); d.setDate(d.getDate() - (ui.days - 1)); from = spDay(d.toISOString()); }
      const list = vendas.filter((s) => { const day = spDay(s.criadoEm); return (!from || day >= from) && day <= today; });
      const total = sumBy(list, (s) => s.total);
      const count = list.length;
      const byDay = new Map();
      const byMonth = new Map();
      const byPay = new Map();
      const byProd = new Map();
      const byCustomer = new Map();
      const bySeller = new Map();
      const byCity = new Map();
      const byProdMonth = new Map();
      const monthKey = today.slice(0, 7);
      let unidades = 0;
      let totalRecebido = 0;
      const cityStats = (saleList) => {
        const map = new Map();
        for (const s of saleList) {
          const phone = digits(s.cliente?.telefone || '');
          const cnameKey = norm(s.cliente?.nome || '').trim();
          const cust = (phone && custByPhone.get(phone)) || (cnameKey && custByName.get(cnameKey)) || null;
          const ci = cityInfoOf(cust);
          const ckey = ci.city ? `${norm(ci.city)}|${ci.uf}` : '__sem__';
          const cityPrev = map.get(ckey) || { label: ci.city ? `${ci.city}${ci.uf ? ' - ' + ci.uf : ''}` : 'Sem cidade informada', city: ci.city, uf: ci.uf, total: 0, qtd: 0, clients: new Set() };
          cityPrev.total = round2(cityPrev.total + num(s.total));
          cityPrev.qtd += 1;
          cityPrev.clients.add(phone || cnameKey || `anon:${s.id || cityPrev.qtd}`);
          map.set(ckey, cityPrev);
        }
        return map;
      };
      for (const s of list) {
        const day = spDay(s.criadoEm);
        byDay.set(day, round2((byDay.get(day) || 0) + num(s.total)));
        const month = String(day || '').slice(0, 7);
        if (month) byMonth.set(month, round2((byMonth.get(month) || 0) + num(s.total)));
        const pk = payLabelSale(s);
        byPay.set(pk, round2((byPay.get(pk) || 0) + num(s.total)));
        const cname = String(s.cliente?.nome || 'Consumidor final').trim() || 'Consumidor final';
        const cprev = byCustomer.get(cname) || { total: 0, qtd: 0 };
        byCustomer.set(cname, { total: round2(cprev.total + num(s.total)), qtd: cprev.qtd + 1 });
        const seller = String(s.vendedor || 'Sem vendedor').trim() || 'Sem vendedor';
        const sprev = bySeller.get(seller) || { total: 0, qtd: 0 };
        bySeller.set(seller, { total: round2(sprev.total + num(s.total)), qtd: sprev.qtd + 1 });
        for (const it of (s.itens || [])) {
          const qtd = num(it.qtd ?? it.quantidade ?? 0);
          unidades += Math.max(0, qtd);
          const key = it.code || it.nome || 'item';
          const p = byProd.get(key) || { name: it.nome || it.code || 'Item', code: it.code || '', qtd: 0, total: 0 };
          p.qtd = round2(p.qtd + qtd);
          p.total = round2(p.total + num(it.subtotal));
          byProd.set(key, p);
        }
        totalRecebido = round2(totalRecebido + receivedOfSale(s));
        if (month === monthKey) {
          for (const it of (s.itens || [])) {
            const qtd = Math.max(0, num(it.qtd ?? it.quantidade ?? 0));
            if (!qtd) continue;
            const key = it.code || it.nome || 'item';
            const p = byProdMonth.get(key) || { name: it.nome || it.code || 'Item', code: it.code || '', qtd: 0, total: 0 };
            p.qtd = round2(p.qtd + qtd);
            p.total = round2(p.total + num(it.subtotal));
            byProdMonth.set(key, p);
          }
        }
      }
      const monthTopList = Array.from(byProdMonth.values()).sort((a, b) => b.qtd - a.qtd || b.total - a.total || a.name.localeCompare(b.name));
      const monthTop = monthTopList[0] || null;
      const cityListAll = Array.from(cityStats(list).values()).sort((a, b) => b.total - a.total || b.qtd - a.qtd);
      const cityBars = cityListAll.slice(0, 10).map((c) => ({ label: c.label, value: c.total, valueText: money(c.total), subText: `${c.qtd} venda(s) · ${c.clients.size} cliente(s)` }));
      const cityListEver = Array.from(cityStats(vendas).values()).sort((a, b) => b.total - a.total || b.qtd - a.qtd);
      const mapPoints = cityListEver.filter((c) => c.city).map((c) => {
        const loc = findCityCoord(c.city, c.uf);
        return { label: c.label, uf: (loc && loc.uf) || c.uf, qtd: c.qtd, clients: c.clients.size, total: c.total, coord: loc ? loc.coord : null };
      });
      const buckets = [];
      const bucketMap = new Map();
      if (ui.days > 0 && ui.days <= 31) {
        const start = new Date(`${from || today}T12:00:00Z`);
        for (let i = 0; i < ui.days; i++) {
          const d = new Date(start.getTime() + i * 86400000);
          const key = d.toISOString().slice(0, 10);
          buckets.push({ key, label: key.slice(8, 10) + '/' + key.slice(5, 7) });
        }
      } else {
        const monthsInData = list.map((s) => String(spDay(s.criadoEm) || '').slice(0, 7)).filter(Boolean).sort();
        const startYm = monthsInData[0] || monthKey;
        const endYm = monthsInData[monthsInData.length - 1] || monthKey;
        const cursor = new Date(`${startYm}-01T12:00:00Z`);
        const endD = new Date(`${endYm}-01T12:00:00Z`);
        let guard = 0;
        while (cursor <= endD && guard < 60) {
          const key = cursor.toISOString().slice(0, 7);
          buckets.push({ key, label: key.slice(5, 7) + '/' + key.slice(2, 4) });
          cursor.setUTCMonth(cursor.getUTCMonth() + 1);
          guard += 1;
        }
      }
      for (const s of list) {
        const val = receivedOfSale(s);
        if (val <= 0) continue;
        const day = spDay(s.criadoEm);
        const key = (ui.days > 0 && ui.days <= 31) ? day : String(day || '').slice(0, 7);
        bucketMap.set(key, round2((bucketMap.get(key) || 0) + val));
      }
      let running = 0;
      const growthSeries = buckets.map((b) => {
        const value = round2(bucketMap.get(b.key) || 0);
        running = round2(running + value);
        return { label: b.label, value, cumulative: running };
      });
      const monthLabel = monthKey ? `${monthKey.slice(5, 7)}/${monthKey.slice(0, 4)}` : '';
      const daysList = Array.from(byDay.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([date, value]) => ({ label: date.slice(8, 10) + '/' + date.slice(5, 7), value }));
      const monthsList = Array.from(byMonth.entries()).sort((a, b) => a[0].localeCompare(b[0])).slice(-12).map(([ym, value]) => ({ label: ym.slice(5, 7) + '/' + ym.slice(2, 4), value }));
      const carts = Array.from(byPay.entries()).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
      const topProd = Array.from(byProd.values()).sort((a, b) => b.qtd - a.qtd || b.total - a.total).slice(0, 10);
      const prodBars = topProd.slice(0, 10).map((p) => ({ label: p.name, value: p.qtd, totalQty: p.qtd }));
      const topCli = Array.from(byCustomer.entries()).map(([label, v]) => ({ label, value: v.total, valueText: `${money(v.total)} · ${v.qtd}x` })).sort((a, b) => b.value - a.value).slice(0, 10);
      const topSel = Array.from(bySeller.entries()).map(([label, v]) => ({ label, value: v.total, valueText: `${money(v.total)} · ${v.qtd}x` })).sort((a, b) => b.value - a.value).slice(0, 10);
      const periodLabel = ui.days === 0 ? 'todo o histórico' : ui.days === 7 ? 'últimos 7 dias' : ui.days === 30 ? 'últimos 30 dias' : ui.days === 365 ? 'últimos 12 meses' : `últimos ${ui.days} dias`;
      const labelEl = ctx.root.querySelector('#grPeriodLabel');
      if (labelEl) labelEl.textContent = `${count} venda(s) • ${periodLabel}`;
      const monthQty = round2(monthTopList.reduce((a, p) => a + num(p.qtd), 0));
      const monthPlaces = monthTopList.slice(0, 3);
      const monthHtml = monthPlaces.length
        ? `${monthPlaces.map((p, idx) => {
            const isFirst = idx === 0;
            return `<div class="product-highlight${isFirst ? '' : ' ph-place'}">
              <div class="ph-badge"><span class="mi">${isFirst ? 'emoji_events' : 'military_tech'}</span>${isFirst ? 'Destaque do mês' : `${idx + 1}º lugar`}</div>
              <strong class="ph-name">${esc(p.name)}</strong>
              <div class="ph-metrics">
                <div><span>Quantidade vendida</span><strong>${esc(fmtNum(p.qtd))} un.</strong></div>
                <div><span>Valor vendido</span><strong>${esc(money(p.total))}</strong></div>
              </div>
            </div>`;
          }).join('')}
          <div class="qbars-foot ph-foot"><p class="qbars-desc">Resumo de ${esc(monthLabel || 'mês')}: ${monthTopList.length} produto(s) diferente(s) vendido(s) neste mês.</p><div class="qbars-total"><span class="mi">shopping_bag</span><span><strong>${esc(fmtNum(monthQty))}</strong> un. vendidas no mês</span></div></div>`
        : '<div class="chart-empty"><span class="mi">emoji_events</span>Nenhum produto vendido neste mês.</div>';
      const factoryPin = (() => {
        const addr = factoryAddress();
        if (!addr) return null;
        const fm = addr.match(/([A-Za-zÀ-ÿ'.\s]+?)\s*-\s*([A-Za-z]{2})\b/);
        let city = fm ? fm[1].trim() : '';
        let uf = fm ? fm[2].toUpperCase() : '';
        if (!city) {
          const cm = addr.match(/(?:^|,\s*)([^,]+?)\s*-\s*([A-Za-z]{2})\b/);
          if (cm) { city = cm[1].trim(); uf = cm[2].toUpperCase(); }
        }
        if (!city) return null;
        const loc = findCityCoord(city, uf);
        return { label: 'Fábrica Daggo', address: addr, coord: loc ? loc.coord : null };
      })();
      ctx.root.querySelector('#grContent').innerHTML = `${kpiGrid([
        { label: 'Total vendido', value: money(total), sub: periodLabel, icon: 'payments', tone: 'dark' },
        { label: 'Vendas realizadas', value: String(count), sub: 'vendas registradas no período', icon: 'point_of_sale', tone: 'blue' },
        { label: 'Ticket médio', value: money(count ? total / count : 0), sub: 'total ÷ vendas', icon: 'trending_up', tone: 'green' },
        { label: 'Produtos vendidos', value: fmtNum(round2(unidades)), sub: `${byProd.size} produto(s) diferente(s)`, icon: 'shopping_bag', tone: unidades > 0 ? 'amber' : '' }
      ])}
      <div class="dash-grid" style="grid-template-columns:1fr">
        <div class="card"><div class="card-head"><h3><span class="mi">show_chart</span>Valor já recebido — crescimento</h3><span class="toolbar-count">${esc(money(totalRecebido))} recebido • ${esc(periodLabel)}</span></div><div class="card-body">${growthProHtml(growthSeries)}</div></div>
      </div>
      <div class="dash-grid">
        <div class="card"><div class="card-head"><h3><span class="mi">emoji_events</span>Produto mais vendido no mês</h3><span class="toolbar-count">${esc(monthLabel)}</span></div><div class="card-body">${monthHtml}</div></div>
        <div class="card"><div class="card-head"><h3><span class="mi">inventory_2</span>Quantidade de produtos mais vendidos</h3><span class="toolbar-count">Top 10 • ${esc(periodLabel)}</span></div><div class="card-body">${qtyBarsProHtml(prodBars, { total: unidades, periodLabel })}</div></div>
      </div>
      <div class="dash-grid">
        <div class="card"><div class="card-head"><h3><span class="mi">location_on</span>Cidades que mais vendemos</h3><span class="toolbar-count">${cityListAll.length} cidade(s)</span></div><div class="card-body">${glowBarsProHtml(cityBars, { periodLabel })}</div></div>
        <div class="card"><div class="card-head"><h3><span class="mi">public</span>Mapa do Brasil — onde já vendemos</h3><span class="toolbar-count">${mapPoints.length} cidade(s) no mapa</span></div><div class="card-body">${brasilMapProHtml(mapPoints, { factory: factoryPin })}</div></div>
      </div>`;
      wireMapTips(ctx.root);
    }
    paint();
    ctx.root.querySelector('#grDays').addEventListener('change', (e) => { ui.days = Number(e.target.value) || 0; paint(); });
    ctx.root.querySelector('[data-refresh-graphs]')?.addEventListener('click', async () => { invalidateAll(); await renderRoute(); toast('Gráficos atualizados.'); });
    const reloadGraphData = async () => {
      if (state.route !== 'graficos' || !ctx.root.isConnected) { if (state._graficosTimer) { clearInterval(state._graficosTimer); state._graficosTimer = null; } return; }
      try {
        const [sdNow, custNow] = await Promise.all([getSales(true), getCustomers(true).catch(() => state.customersData || [])]);
        if (state.route !== 'graficos' || !ctx.root.isConnected) return;
        vendas = (sdNow.vendas || []).filter((s) => !/(cancelad|estornad)/.test(norm(s.status || '')));
        rebuildCustomers(custNow || []);
        paint();
      } catch { /* mantém os últimos dados exibidos */ }
    };
    if (state._graficosTimer) clearInterval(state._graficosTimer);
    state._graficosTimer = setInterval(reloadGraphData, 30000);
    const onFocusGraficos = () => { if (state.route === 'graficos' && document.visibilityState !== 'hidden') reloadGraphData(); };
    state._graficosFocus = onFocusGraficos;
    window.addEventListener('focus', onFocusGraficos);
  }

  // ---------- PRODUTOS ----------


  function productFormDefaults() {
    return {
      code: '', name: '', price: 0, promoPrice: 0, cost: 0, wholesalePrice: 0, wholesaleMinQty: 0, stock: 0, minStock: 0,
      type: 'simples', unitId: '', groupId: '', brandId: '', active: true,
      enviarCatalogo: true, preaoAberto: false, controlarEstoque: true,
      markup: 0, margem: 0, preaoMinimo: 0, markupMinimo: 0, margemMinima: 0,
      barcode: '', referencia: '', localizacao: '',
      promoAtiva: false, promoInicio: '', promoFim: '', promoDias: [],
      descriao: '', ncm: '', cest: '', origemTrib: '', grupoTributario: 'Padrão',
      sitPisCofins: '99 - Outras Operações', aliqPis: 0, aliqCofins: 0,
      sitIpi: '99 - Outras saídas', aliqIpi: 0, enquadramentoIpi: '999 - Tributação normal IPI; Outros;',
      unidadeTributavel: '', qtdTributavel: 0,
      _editing: false, _origCode: '', _inCatalog: false, _extraId: ''
    };
  }

  async function renderProdutoCadastro(ctx) {
    await ensureErp(); await getProducts();
    const p = state.productForm && typeof state.productForm === 'object' ? { ...productFormDefaults(), ...state.productForm } : productFormDefaults();
    const isNew = !p._editing;
    const actionsEl = ctx.setActions(`
      <button class="btn" type="button" id="prdBack"><span class="mi">arrow_back</span>Voltar</button>
      <button class="btn primary" type="button" id="prdSave"><span class="mi">save</span>Salvar produto</button>
    `);

    const groups = arr('groups').filter(g => g.active !== false);
    const brands = arr('brands').filter(b => b.active !== false);
    const units = arr('productUnits').filter(u => u.active !== false);
    const groupOpts = ['<option value="">Escolha um grupo (opcional)</option>'].concat(groups.map(g => `<option value="${esc(g.id)}"${g.id===p.groupId ? ' selected' : ''}>${esc(g.name)}</option>`)).join('');
    const brandOpts = ['<option value="">Escolha uma marca (opcional)</option>'].concat(brands.map(b => `<option value="${esc(b.id)}"${b.id===p.brandId ? ' selected' : ''}>${esc(b.name)}</option>`)).join('');
    const unitOpts = (units.length ? units : [{id:'un',name:'Unidade',abbr:'Un'}]).map(u => {
      const label = `${u.abbr || u.name || 'Un'} - ${u.name || 'Unidade'}`;
      const val = u.id || 'un';
      return `<option value="${esc(val)}"${val===(p.unitId||units[0]?.id||'un')?' selected':''}>${esc(label)}</option>`;
    }).join('');
    const promoDays = Array.isArray(p.promoDias) ? p.promoDias : [];
    const dayCbs = [['seg','Seg'],['ter','Ter'],['qua','Qua'],['qui','Qui'],['sex','Sex'],['sab','Sáb'],['dom','Dom']].map(([v,l]) => `<label class="check"><input type="checkbox" name="pPromoDay" value="${v}"${promoDays.includes(v)?' checked':''}><span>${l}</span></label>`).join('');

    ctx.root.innerHTML = `
      <div class="cad-page">
        <form id="prdForm" novalidate>
          <div class="card cad-card">
            <div class="cad-section-head" style="margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid #eef0f3;">
              <div>
                <h3 style="font-size:16px;color:#2f3a4a;"><span class="mi" style="font-size:18px;vertical-align:-3px;margin-right:6px;color:var(--orange);">inventory_2</span>${isNew ? 'Novo produto simples' : 'Editar produto'}</h3>
                <p class="muted">Cadastro de produto no padrão do Velo (produto simples).</p>
              </div>
            </div>

            <div class="cad-section-title">Informações gerais do produto</div>
            <div class="cad-grid">
              <div class="field cad-col-12" style="margin-bottom:4px;">
                <div style="display:flex;gap:16px;align-items:flex-start;padding:10px 0 4px;">
                  <div style="width:96px;height:96px;border:1px solid #e5e7eb;border-radius:8px;display:flex;align-items:center;justify-content:center;color:#9aa3b2;background:#fff;flex:0 0 auto;overflow:hidden;">${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name||'Produto')}" style="width:100%;height:100%;object-fit:contain;display:block;">` : `<span class="mi" style="font-size:42px;">image</span>`}</div>
                  <div class="muted" style="font-size:13px;line-height:1.5;padding-top:8px;">${p.image ? `<div style="margin-bottom:6px;color:#555;">Imagem do produto cadastrada.</div><div style="font-size:12px;word-break:break-all;">${esc(p.image)}</div>` : `Produto sem imagem cadastrada, <span style="color:var(--orange);cursor:pointer;">clique aqui</span> para cadastrar.`}</div>
                </div>
              </div>
              <label class="field cad-col-2"><span>Código</span><input class="input" id="pCode" value="${esc(p.code||'')}" placeholder="Automático" autocomplete="off"></label>
              <label class="field cad-col-6"><span>Produto <b class="req">*</b></span><input class="input" id="pName" value="${esc(p.name||'')}" placeholder="" autocomplete="off"></label>
              <div class="field cad-col-2"><span>Situação:</span>
                <label class="switch" style="margin-top:8px;"><input type="checkbox" id="pActive"${p.active!==false ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-label" id="pActiveLab">${p.active!==false ? 'Ativo' : 'Inativo'}</span></label>
              </div>
              <div class="field cad-col-2"><span>Enviar p/ catálogo:</span>
                <label class="switch" style="margin-top:8px;"><input type="checkbox" id="pCatalogo"${p.enviarCatalogo!==false ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-label" id="pCatalogoLab">${p.enviarCatalogo!==false ? 'Ativo' : 'Não'}</span></label>
              </div>

              <label class="field cad-col-3"><span>Grupo</span><select class="input" id="pGroup">${groupOpts}</select></label>
              <label class="field cad-col-3"><span>Marca</span><select class="input" id="pBrand">${brandOpts}</select></label>
              <div class="field cad-col-2"><span>Preço aberto:</span>
                <label class="switch" style="margin-top:8px;"><input type="checkbox" id="pPreaoAberto"${p.preaoAberto ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-label" id="pPreaoAbertoLab">${p.preaoAberto ? 'Sim' : 'Não'}</span></label>
              </div>
              <div class="field cad-col-4"></div>

              <label class="field cad-col-3"><span>Custo</span><input class="input" id="pCost" type="number" step="0.01" min="0" value="${esc(num(p.cost))}" placeholder="R$ 0,00"></label>
              <label class="field cad-col-3"><span>Venda</span><input class="input" id="pPrice" type="number" step="0.01" min="0" value="${esc(num(p.price))}" placeholder="R$ 0,00"></label>
              <label class="field cad-col-2"><span>Markup %</span><input class="input" id="pMarkup" type="number" step="0.01" min="0" value="${esc(num(p.markup))}" placeholder="0,00 %"></label>
              <label class="field cad-col-2"><span>Margem %</span><input class="input" id="pMargem" type="number" step="0.01" min="0" value="${esc(num(p.margem))}" placeholder="0,00 %"></label>
              <div class="field cad-col-2"></div>

              <label class="field cad-col-3"><span>Preço mínimo</span><input class="input" id="pPreaoMin" type="number" step="0.01" min="0" value="${esc(num(p.preaoMinimo))}" placeholder="R$ 0,00"></label>
              <label class="field cad-col-3"><span>Markup mínimo</span><input class="input" id="pMarkupMin" type="number" step="0.01" min="0" value="${esc(num(p.markupMinimo))}" placeholder="0,00 %"></label>
              <label class="field cad-col-3"><span>Margem mínimo</span><input class="input" id="pMargemMin" type="number" step="0.01" min="0" value="${esc(num(p.margemMinima))}" placeholder="0,00 %"></label>
              <div class="field cad-col-3"></div>

              <label class="field cad-col-3"><span>Unidade principal</span><select class="input" id="pUnit">${unitOpts}</select></label>
              <label class="field cad-col-5"><span>Código de barras</span><input class="input" id="pBarcode" value="${esc(p.barcode||'')}" placeholder="" autocomplete="off"><small class="muted" style="margin-top:4px;font-size:11px;">Gerar código de barras EAN 13.</small></label>
              <label class="field cad-col-4"><span>Referência</span><input class="input" id="pRef" value="${esc(p.referencia||'')}" placeholder="" autocomplete="off"></label>
            </div>
          </div>

          <div class="card cad-card">
            <div class="cad-section-title">Estoque</div>
            <div class="cad-grid">
              <div class="field cad-col-3"><span>Controlar estoque:</span>
                <label class="switch" style="margin-top:8px;"><input type="checkbox" id="pCtrlEst"${p.controlarEstoque!==false ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-label" id="pCtrlEstLab">${p.controlarEstoque!==false ? 'Sim' : 'Não'}</span></label>
              </div>
              <label class="field cad-col-3"><span>Estoque atual</span><input class="input" id="pStock" type="number" step="0.01" value="${esc(num(p.stock))}" placeholder="0 (Un)"></label>
              <label class="field cad-col-3"><span>Estoque mínimo</span><input class="input" id="pMinStock" type="number" step="0.01" min="0" value="${esc(num(p.minStock))}" placeholder="0 (Un)"></label>
              <label class="field cad-col-3"><span>Localização</span><input class="input" id="pLocal" value="${esc(p.localizacao||'')}" placeholder="" autocomplete="off"></label>
            </div>
          </div>

          <details class="card cad-card" style="padding:0;">
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;"><div><h3>Kit do produto <span class="muted" style="font-weight:500;">(opcional)</span></h3></div><span class="mi" style="color:#777;">expand_more</span></summary>
            <div style="padding:0 18px 18px;">
              <p class="muted" style="margin:0;">Configure os itens do kit quando este produto for do tipo kit.</p>
            </div>
          </details>

          <div class="card cad-card">
            <div class="cad-section-title">Preço de promoção</div>
            <p class="muted" style="margin:-6px 0 14px;">Você pode configurar de 3 maneiras o preço de promoção do produto.</p>
            <div class="cad-grid">
              <div class="field cad-col-3"><span>Ativar preço de promoção</span>
                <label class="switch" style="margin-top:8px;"><input type="checkbox" id="pPromoAtiva"${p.promoAtiva ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-label" id="pPromoAtivaLab">${p.promoAtiva ? 'Sim' : 'Não'}</span></label>
                <small class="muted" style="display:block;margin-top:6px;font-size:11px;">O preço de promoção ficará ativo até ser desativado de forma manual.</small>
              </div>
              <label class="field cad-col-3"><span>Incio</span><input class="input" id="pPromoIni" type="date" value="${esc(String(p.promoInicio||'').slice(0,10))}"></label>
              <label class="field cad-col-3"><span>Fim</span><input class="input" id="pPromoFim" type="date" value="${esc(String(p.promoFim||'').slice(0,10))}"></label>
              <div class="field cad-col-3"><small class="muted" style="display:block;margin-top:24px;font-size:11px;">O preço de promoção ficará ativo pelo período selecionado, voltando ao preço de venda tradicional de forma automática após a data final.</small></div>

              <div class="field cad-col-6"><span>Dias da promoção</span>
                <div class="cad-checks" style="gap:10px 18px;margin-top:6px;">${dayCbs}</div>
                <small class="muted" style="display:block;margin-top:6px;font-size:11px;">Marque os dias que o sistema deve assumir o preço de promoção como preço de venda. O sistema irá identificar de forma automática o dia da semana e assumir o preço de promoção.</small>
              </div>
              <div class="field cad-col-6"></div>

              <label class="field cad-col-3"><span>Preço promoção</span><input class="input" id="pPromoPrice" type="number" step="0.01" min="0" value="${esc(num(p.promoPrice))}" placeholder="R$ 0,00"></label>
              <label class="field cad-col-3"><span>Markup %</span><input class="input" id="pPromoMarkup" type="number" step="0.01" min="0" value="${esc(num(p.promoMarkup||0))}" placeholder="0,00 %"></label>
              <label class="field cad-col-3"><span>Margem %</span><input class="input" id="pPromoMargem" type="number" step="0.01" min="0" value="${esc(num(p.promoMargem||0))}" placeholder="0,00 %"></label>
            </div>
          </div>

          <details class="card cad-card" style="padding:0;">
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;"><div><h3>Loja Virtual <span class="muted" style="font-weight:500;">(opcional)</span></h3></div><span class="mi" style="color:#777;">expand_more</span></summary>
            <div style="padding:0 18px 18px;">
              <p class="muted" style="margin:0;">Configuracoes para loja virtual / catálogo online.</p>
            </div>
          </details>

          <div class="card cad-card">
            <div class="cad-section-title">E-Commerce</div>
            <div style="padding:8px 0 4px;">
              <div style="font-weight:700;color:#3f3430;margin-bottom:6px;">✦ Personalize o cadastro do produto</div>
              <p class="muted" style="margin:0 0 8px;">Ainda não há campos personalizados. Clique em “Ver sugestões” e escolha somente os que fizerem sentido para o seu negócio.</p>
              <div style="display:flex;gap:10px;align-items:center;"><a href="javascript:void(0)" class="muted" style="text-decoration:underline;">Não mostrar novamente</a><button type="button" class="btn" disabled style="opacity:.7;">Ver sugestões</button></div>
            </div>
          </div>

          <details class="card cad-card" style="padding:0;" open>
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;"><div><h3>Tributação <span class="muted" style="font-weight:500;">(opcional)</span></h3></div><span class="mi" style="color:#777;">expand_more</span></summary>
            <div style="padding:0 18px 18px;">
              <p class="muted" style="margin:0 0 14px;">Após informar o NCM o sistema irá buscar o CEST relacionado e também irá procurar se já existe algum produto cadastrado com o mesmo NCM e assumirá o mesmo grupo tributário.</p>
              <div class="cad-grid">
                <label class="field cad-col-4"><span>Grupo tributário</span><select class="input" id="pGrupoTrib"><option value="Padrão"${(p.grupoTributario||'Padrão')==='Padrão'?' selected':''}>Padrão</option></select></label>
                <label class="field cad-col-4"><span>NCM</span><input class="input" id="pNcm" value="${esc(p.ncm||'')}" placeholder="NCM" autocomplete="off"><small class="muted" style="margin-top:4px;font-size:11px;color:var(--orange);">Configurar NCM padrão</small></label>
                <label class="field cad-col-4"><span>CEST</span><input class="input" id="pCest" value="${esc(p.cest||'')}" placeholder="CEST" autocomplete="off"></label>

                <label class="field cad-col-4"><span>Situação tributária PIS/COFINS</span><select class="input" id="pSitPis"><option value="99 - Outras Operações"${(p.sitPisCofins||'')==='99 - Outras Operações'?' selected':''}>99 - Outras Operações</option><option value="01 - Operação Tributável"${p.sitPisCofins==='01 - Operação Tributável'?' selected':''}>01 - Operação Tributável</option><option value="49 - Outras Operações de Saída"${p.sitPisCofins==='49 - Outras Operações de Saída'?' selected':''}>49 - Outras Operações de Saída</option></select></label>
                <label class="field cad-col-4"><span>Alíquota PIS</span><input class="input" id="pAliqPis" type="number" step="0.0001" min="0" value="${esc(num(p.aliqPis))}" placeholder="0,00 %"></label>
                <label class="field cad-col-4"><span>Alíquota COFINS</span><input class="input" id="pAliqCofins" type="number" step="0.0001" min="0" value="${esc(num(p.aliqCofins))}" placeholder="0,00 %"></label>

                <label class="field cad-col-4"><span>Situação tributária IPI</span><select class="input" id="pSitIpi"><option value="99 - Outras saídas"${(p.sitIpi||'')==='99 - Outras saídas'?' selected':''}>99 - Outras saídas</option><option value="50 - Saída tributada"${p.sitIpi==='50 - Saída tributada'?' selected':''}>50 - Saída tributada</option><option value="53 - Saída não tributada"${p.sitIpi==='53 - Saída não tributada'?' selected':''}>53 - Saída não tributada</option></select></label>
                <label class="field cad-col-4"><span>Alíquota IPI</span><input class="input" id="pAliqIpi" type="number" step="0.0001" min="0" value="${esc(num(p.aliqIpi))}" placeholder="0,00 %"></label>
                <label class="field cad-col-4"><span>Enquadramento de IPI</span><select class="input" id="pEnqIpi"><option value="999 - Tributação normal IPI; Outros;"${(p.enquadramentoIpi||'').startsWith('999')?' selected':''}>999 - Tributação normal IPI; Outros;</option></select></label>

                <label class="field cad-col-4"><span>Unidade tributável</span><select class="input" id="pUnTrib"><option value="">Escolha uma opção</option></select></label>
                <label class="field cad-col-4"><span>Quantidade tributável</span><input class="input" id="pQtdTrib" type="number" step="0.01" min="0" value="${esc(num(p.qtdTributavel))}" placeholder="0,0"></label>
              </div>
            </div>
          </details>

          <details class="card cad-card" style="padding:0;">
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;"><div><h3>Número de série <span class="muted" style="font-weight:500;">(opcional)</span></h3></div><span class="mi" style="color:#777;">expand_more</span></summary>
            <div style="padding:0 18px 18px;"><p class="muted" style="margin:0;">Controle de números de série do produto.</p></div>
          </details>

          <details class="card cad-card" style="padding:0;">
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;"><div><h3>Complemento <span class="muted" style="font-weight:500;">(opcional)</span></h3></div><span class="mi" style="color:#777;">expand_more</span></summary>
            <div style="padding:0 18px 18px;"><p class="muted" style="margin:0;">Informações complementares do produto.</p></div>
          </details>

          <details class="card cad-card" style="padding:0;">
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;"><div><h3>Dimensões e peso <span class="muted" style="font-weight:500;">(opcional)</span></h3></div><span class="mi" style="color:#777;">expand_more</span></summary>
            <div style="padding:0 18px 18px;">
              <div class="cad-grid">
                <label class="field cad-col-3"><span>Peso líquido (kg)</span><input class="input" id="pPesoLiq" type="number" step="0.001" min="0" placeholder="0,000"></label>
                <label class="field cad-col-3"><span>Peso bruto (kg)</span><input class="input" id="pPesoBruto" type="number" step="0.001" min="0" placeholder="0,000"></label>
                <label class="field cad-col-2"><span>Altura (cm)</span><input class="input" id="pAltura" type="number" step="0.01" min="0" placeholder="0,00"></label>
                <label class="field cad-col-2"><span>Largura (cm)</span><input class="input" id="pLargura" type="number" step="0.01" min="0" placeholder="0,00"></label>
                <label class="field cad-col-2"><span>Comprimento (cm)</span><input class="input" id="pComprimento" type="number" step="0.01" min="0" placeholder="0,00"></label>
              </div>
            </div>
          </details>

          <details class="card cad-card" style="padding:0;">
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;"><div><h3>Imagens <span class="muted" style="font-weight:500;">(opcional)</span></h3></div><span class="mi" style="color:#777;">expand_more</span></summary>
            <div style="padding:0 18px 18px;">
              <p class="muted" style="margin:0 0 14px;">Adicione imagens do seu computador ou através de URL externas. Imagens adicionadas através de URL externas não terão os arquivos armazenados pelo Velo, somente o link.</p>
              <div class="cad-grid">
                <div class="field cad-col-6"><span>Enviar do computador</span><div style="border:1px dashed #d7dbe2;border-radius:8px;padding:18px;text-align:center;color:#7a7f87;background:#fafbfc;">Arraste imagens aqui ou clique para enviar<br><small>Até 1 MB por imagem</small></div></div>
                <div class="field cad-col-6"><span>Adicionar por URL externa</span>
                  <label class="field" style="margin-bottom:8px;"><span>URL externa</span><input class="input" id="pImgUrl" placeholder="" autocomplete="off"></label>
                  <label class="field" style="margin-bottom:8px;"><span>Nome</span><input class="input" id="pImgNome" placeholder="" autocomplete="off"></label>
                  <button type="button" class="btn" disabled style="opacity:.7;">Adicionar</button>
                </div>
                <div class="field cad-col-6"><span>Banco de imagens</span><div><a href="javascript:void(0)" style="color:var(--orange);text-decoration:underline;">Buscar imagens da galeria</a><div class="muted" style="margin-top:4px;font-size:12px;">Reaproveite imagens já cadastradas no sistema.</div></div></div>
                <div class="field cad-col-6"><span>Imagens associadas ao produto</span><div class="muted">Nenhuma imagem associada.</div></div>
              </div>
            </div>
          </details>

          <details class="card cad-card" style="padding:0;">
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;"><div><h3>Tabela de preços <span class="muted" style="font-weight:500;">(opcional)</span></h3></div><span class="mi" style="color:#777;">expand_more</span></summary>
            <div style="padding:0 18px 18px;"><p class="muted" style="margin:0;">Tabelas de preços vinculadas ao produto.</p></div>
          </details>

          <details class="card cad-card" style="padding:0;">
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;"><div><h3>Informações para balança <span class="muted" style="font-weight:500;">(opcional)</span></h3></div><span class="mi" style="color:#777;">expand_more</span></summary>
            <div style="padding:0 18px 18px;"><p class="muted" style="margin:0;">Configuracoes do produto para balança.</p></div>
          </details>

          <details class="card cad-card" style="padding:0;">
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;"><div><h3>Descrição do produto <span class="muted" style="font-weight:500;">(opcional)</span></h3></div><span class="mi" style="color:#777;">expand_more</span></summary>
            <div style="padding:0 18px 18px;">
              <div class="cad-grid">
                <label class="field cad-col-12"><span>Descrição</span><textarea class="input" id="pDesc" rows="4" placeholder="Descrição do produto">${esc(p.descriao||'')}</textarea></label>
              </div>
            </div>
          </details>

          <details class="card cad-card" style="padding:0;">
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;"><div><h3>Combustível <span class="muted" style="font-weight:500;">(opcional)</span></h3></div><span class="mi" style="color:#777;">expand_more</span></summary>
            <div style="padding:0 18px 18px;"><p class="muted" style="margin:0;">Informações específicas para produtos do tipo combustível.</p></div>
          </details>

          <div class="cad-footer">
            <button class="btn" type="button" id="prdCancel">Cancelar</button>
            <button class="btn primary" type="submit" id="prdSaveBottom"><span class="mi">save</span>Salvar produto</button>
          </div>
        </form>
      </div>`;

    const form = ctx.root.querySelector('#prdForm');
    const q = (id) => form.querySelector('#' + id);
    const bindSwitch = (id, labId, onText, offText) => {
      const el = q(id); const lab = q(labId);
      if (!el) return;
      el.addEventListener('change', () => { if (lab) lab.textContent = el.checked ? onText : offText; });
    };
    bindSwitch('pActive','pActiveLab','Ativo','Inativo');
    bindSwitch('pCatalogo','pCatalogoLab','Ativo','Não');
    bindSwitch('pPreaoAberto','pPreaoAbertoLab','Sim','Não');
    bindSwitch('pCtrlEst','pCtrlEstLab','Sim','Não');
    bindSwitch('pPromoAtiva','pPromoAtivaLab','Sim','Não');

    const goBack = () => { location.hash = '#/produtos'; };
    (actionsEl ? actionsEl.querySelector('#prdBack') : null)?.addEventListener('click', goBack);
    ctx.root.querySelector('#prdCancel')?.addEventListener('click', goBack);

    async function save(e) {
      if (e && e.preventDefault) e.preventDefault();
      const name = (q('pName').value || '').trim();
      if (!name) { toast('Informe o nome do produto.', 'error'); q('pName').focus(); return; }
      const price = num(q('pPrice').value);
      if (price < 0) { toast('O preço não pode ser negativo.', 'error'); q('pPrice').focus(); return; }
      const code = (q('pCode').value || '').trim() || (p._inCatalog ? p._origCode : '') || genProductCode((state.productsData || []).map(x=>({ ...x })));
      const list = (state.productsData || []).map(x => ({ ...x }));
      const origIdx = p._inCatalog ? list.findIndex(x => norm(x.code) === norm(p._origCode || p.code)) : -1;
      if (list.some((x, i) => i !== origIdx && norm(x.code) === norm(code))) { toast(`Já existe um produto com o código ${code}.`, 'error'); return; }
      const catRec = { code, name, price: round2(price), active: !!q('pActive').checked };
      if (origIdx >= 0) list[origIdx] = catRec; else list.push(catRec);
      try {
        await api('/api/products', { method: 'POST', body: JSON.stringify({ produtos: list }) });
        state.productsData = list;
        const extras = arr('products');
        let ex = p._extraId ? extras.find(x => x.id === p._extraId) : null;
        if (!ex) ex = extras.find(x => norm(x.code) === norm(code));
        if (!ex) { ex = { id: uid('prd') }; extras.push(ex); }
        const promoDias = Array.from(form.querySelectorAll('input[name="pPromoDay"]:checked')).map(x=>x.value);
        Object.assign(ex, {
          code, name, price: catRec.price, active: catRec.active,
          cost: round2(q('pCost').value), promoPrice: round2(q('pPromoPrice').value),
          stock: round2(q('pStock').value), minStock: round2(q('pMinStock').value),
          groupId: q('pGroup').value || '', brandId: q('pBrand').value || '', unitId: q('pUnit').value || '',
          type: 'simples',
          enviarCatalogo: !!q('pCatalogo').checked,
          preaoAberto: !!q('pPreaoAberto').checked,
          controlarEstoque: !!q('pCtrlEst').checked,
          markup: num(q('pMarkup').value), margem: num(q('pMargem').value),
          preaoMinimo: round2(q('pPreaoMin').value), markupMinimo: num(q('pMarkupMin').value), margemMinima: num(q('pMargemMin').value),
          barcode: (q('pBarcode').value||'').trim(), referencia: (q('pRef').value||'').trim(), localizacao: (q('pLocal').value||'').trim(),
          promoAtiva: !!q('pPromoAtiva').checked, promoInicio: q('pPromoIni').value||'', promoFim: q('pPromoFim').value||'', promoDias,
          promoMarkup: num(q('pPromoMarkup')?.value), promoMargem: num(q('pPromoMargem')?.value),
          descriao: (q('pDesc').value||'').trim(), ncm: (q('pNcm').value||'').trim(), cest: (q('pCest').value||'').trim(),
          grupoTributario: (q('pGrupoTrib')?q('pGrupoTrib').value:'Padrão'), sitPisCofins: (q('pSitPis')?q('pSitPis').value:''), aliqPis: num(q('pAliqPis')?.value), aliqCofins: num(q('pAliqCofins')?.value),
          sitIpi: (q('pSitIpi')?q('pSitIpi').value:''), aliqIpi: num(q('pAliqIpi')?.value), enquadramentoIpi: (q('pEnqIpi')?q('pEnqIpi').value:''),
          unidadeTributavel: (q('pUnTrib')?q('pUnTrib').value:''), qtdTributavel: num(q('pQtdTrib')?.value)
        });
        await saveErp();
        toast(isNew ? 'Produto cadastrado.' : 'Produto atualizado.');
        location.hash = '#/produtos';
      } catch (err) {
        toast(err.message || 'Erro ao salvar produto.', 'error');
      }
    }

    form.addEventListener('submit', save);
    (actionsEl ? actionsEl.querySelector('#prdSave') : null)?.addEventListener('click', save);
  }
  async function openNewProductionProduct() {
    await ensureErp(true);
    await getProducts(true);
    const products = mergedProducts()
      .slice()
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
    const items = [];
    let selectedProduct = null;

    const modalHtml = `
      <div class="pp-breadcrumb">Controle de Produção <span class="pp-sep">›</span> <strong>Nova produção</strong></div>
      <div class="card cad-card pp-card">
        <div class="card-body">
          <div class="pp-panel-head">
            <div class="cad-section-title" style="margin:0;">Produtos</div>
            <button class="pp-link-btn" type="button" id="ppImportPreSale">Importar Pré-venda</button>
          </div>
          <div class="cad-grid pp-form-row">
            <label class="field cad-col-7 pp-field-product">
              <span>Produto</span>
              <div class="input-search" style="max-width:none;width:100%;">
                <span class="mi">search</span>
                <input class="input" id="ppProdSearch" style="padding-left:34px;" placeholder="Pesquise por código, cód. barras, produto ou referência" autocomplete="off">
              </div>
              <div class="pp-suggest" id="ppProdSuggest" hidden></div>
            </label>
            <label class="field cad-col-4">
              <span>Quantidade de receitas</span>
              <div class="pp-input-suffix">
                <input class="input" id="ppQty" type="number" min="0.01" step="0.01" value="1" autocomplete="off">
                <span>receita(s)</span>
              </div>
            </label>
            <div class="field cad-col-1 pp-add-field">
              <button class="btn primary pp-add-btn" type="button" id="ppAddItem" title="Adicionar" aria-label="Adicionar"><span class="mi">add_circle_outline</span></button>
            </div>
          </div>
          <small class="pp-scan-hint">Passe o leitor de código de barras aqui para adicionar o produto automaticamente.</small>
          <div class="table-wrap pp-table-wrap">
            <table class="table pp-table">
              <thead><tr>
                <th style="width:90px;">Código</th>
                <th>Produto</th>
                <th class="num" style="width:110px;">Qtd. receitas</th>
                <th class="num" style="width:120px;">Qtd. rendimento</th>
                <th class="num" style="width:100px;">Custo un.</th>
                <th class="num" style="width:110px;">Custo total</th>
                <th class="num pp-actions-col" style="width:70px;">Ações</th>
              </tr></thead>
              <tbody id="ppRecipeBody"></tbody>
            </table>
          </div>
        </div>
      </div>
      <div class="cad-footer" style="margin-top:16px;display:flex;justify-content:flex-end;gap:10px;">
        <button class="btn ghost" type="button" id="ppCancel">Voltar para relação</button>
        <button class="btn primary" type="button" id="ppSaveProd">Salvar produção</button>
      </div>
    `;

    openModal({
      title: 'Produção',
      subtitle: 'Cadastre uma nova produção e adicione os produtos que serão fabricados.',
      body: modalHtml,
      size: 'xl',
      onMount(m) {
        const nameEl = m.querySelector('#ppName');
        const searchEl = m.querySelector('#ppProdSearch');
        const suggestEl = m.querySelector('#ppProdSuggest');
        const qtyEl = m.querySelector('#ppQty');
        const addBtn = m.querySelector('#ppAddItem');
        const bodyEl = m.querySelector('#ppRecipeBody');
        const searchField = searchEl.closest('.field');

        const findFormula = (prod) => {
          const key = productKey(prod);
          const formulas = arr('productionFormulas');
          return formulas.find((f) => f.productKey && f.productKey === key)
            || formulas.find((f) => f.productCode && prod.code && norm(f.productCode) === norm(prod.code))
            || formulas.find((f) => prod.name && norm(f.productName) === norm(prod.name))
            || null;
        };

        const lookupProduct = (raw) => {
          const code = String(raw || '').trim();
          const key = norm(code);
          if (!key) return null;
          const exact = products.find((p) => String(p.barcode || '').trim() === code)
            || products.find((p) => norm(p.code || '') === key)
            || products.find((p) => norm(p.referencia || '') === key)
            || products.find((p) => norm(p.name || '') === key);
          if (exact) return exact;
          return products.find((p) => norm(p.name || '').includes(key) || norm(p.code || '').includes(key) || norm(p.barcode || '').includes(key)) || null;
        };

        const closeSuggest = () => { suggestEl.hidden = true; suggestEl.innerHTML = ''; };

        const paintSuggest = (query = '') => {
          const q = norm(query);
          const filtered = products
            .filter((p) => !q || norm(p.name || '').includes(q) || norm(p.code || '').includes(q) || norm(p.barcode || '').includes(q) || norm(p.referencia || '').includes(q))
            .slice(0, 80);
          if (!filtered.length) {
            suggestEl.innerHTML = `<div class="pp-suggest-empty">Nenhum produto encontrado.</div>`;
            suggestEl.hidden = false;
            return;
          }
          suggestEl.innerHTML = filtered.map((p, idx) => `<button type="button" class="pp-suggest-item" data-pp-pick="${idx}"><strong>${esc(p.code || '-')}</strong><span>${esc(p.name || '')}</span></button>`).join('');
          suggestEl.hidden = false;
          suggestEl.querySelectorAll('[data-pp-pick]').forEach((btn) => {
            btn.addEventListener('mousedown', (e) => {
              e.preventDefault();
              const p = filtered[Number(btn.getAttribute('data-pp-pick'))];
              if (!p) return;
              selectedProduct = p;
              searchEl.value = `${p.code ? p.code + ' - ' : ''}${p.name || ''}`;
              closeSuggest();
              qtyEl.focus();
            });
          });
        };

        const paintItems = () => {
          if (!items.length) {
            bodyEl.innerHTML = `<tr><td colspan="7" class="pp-empty">Os produtos adicionados para produção serão mostrados aqui.</td></tr>`;
            return;
          }
          bodyEl.innerHTML = items.map((it, idx) => `<tr>
            <td>${esc(it.code || '-')}</td>
            <td><strong>${esc(it.name || '')}</strong></td>
            <td class="num">${esc(fmtNum(it.recipes))}</td>
            <td class="num">${esc(fmtNum(it.yieldTotal))}</td>
            <td class="num">${esc(money(it.costUnit))}</td>
            <td class="num">${esc(money(it.costTotal))}</td>
            <td class="pp-actions"><button class="icon-btn pp-del-btn" type="button" data-pp-del="${idx}" title="Excluir" aria-label="Excluir"><span class="mi">delete</span></button></td>
          </tr>`).join('');
          bodyEl.querySelectorAll('[data-pp-del]').forEach((btn) => {
            btn.addEventListener('click', () => {
              items.splice(Number(btn.getAttribute('data-pp-del')), 1);
              paintItems();
            });
          });
        };

        const addItem = () => {
          if (!selectedProduct) {
            const typed = String(searchEl.value || '').trim();
            const exact = typed ? findMergedProduct(typed) : null;
            if (!exact) { toast('Selecione um produto na lista.', 'warn'); searchEl.focus(); return; }
            selectedProduct = exact;
          }
          const recipes = round2(num(qtyEl.value));
          if (!(recipes > 0)) { toast('Informe a quantidade de receitas.', 'warn'); qtyEl.focus(); return; }
          if (items.some((it) => norm(it.key) === norm(productKey(selectedProduct)))) {
            toast('Este produto já foi adicionado à produção.', 'warn');
            return;
          }
          const formula = findFormula(selectedProduct);
          const yieldPerRecipe = formula ? (num(formula.yieldQty) || 1) : 1;
          const batchCost = formula ? formulaCost(formula) : num(selectedProduct.cost);
          const costUnit = yieldPerRecipe > 0 ? batchCost / yieldPerRecipe : 0;
          items.push({
            key: productKey(selectedProduct),
            code: selectedProduct.code || '',
            name: selectedProduct.name || '',
            recipes,
            yieldTotal: round2(yieldPerRecipe * recipes),
            costUnit: round2(costUnit),
            costTotal: round2(batchCost * recipes),
            formulaId: formula ? formula.id : ''
          });
          selectedProduct = null;
          searchEl.value = '';
          qtyEl.value = '1';
          closeSuggest();
          paintItems();
          searchEl.focus();
        };

        const processScan = (raw) => {
          const scanned = String(raw || '').trim();
          if (!scanned) return;
          const p = lookupProduct(scanned);
          if (!p) {
            toast(`Produto não encontrado para o código "${scanned}".`, 'error');
            searchEl.value = '';
            selectedProduct = null;
            closeSuggest();
            searchEl.focus();
            return;
          }
          selectedProduct = p;
          searchEl.value = `${p.code ? p.code + ' - ' : ''}${p.name || ''}`;
          closeSuggest();
          if (!(num(qtyEl.value) > 0)) qtyEl.value = '1';
          addItem();
        };

        searchEl.addEventListener('click', () => paintSuggest(searchEl.value));
        searchEl.addEventListener('input', () => { selectedProduct = null; paintSuggest(searchEl.value); });
        searchEl.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') { closeSuggest(); return; }
          if (e.key === 'Enter') {
            e.preventDefault();
            const code = String(searchEl.value || '').trim();
            if (code) processScan(code);
          }
        });
        m.addEventListener('mousedown', (e) => { if (searchField && !searchField.contains(e.target)) closeSuggest(); });
        qtyEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } });

        // Leitor de código de barras (teclado + Enter) quando o foco não está em um campo
        let scanBuf = '';
        let scanTimer = null;
        m.addEventListener('keydown', (e) => {
          if (e.ctrlKey || e.altKey || e.metaKey) return;
          if (e.target === searchEl) return;
          const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
          if (tag === 'input' || tag === 'textarea' || tag === 'select') { scanBuf = ''; return; }
          if (e.key === 'Enter') {
            if (scanBuf.length >= 3) {
              e.preventDefault();
              const code = scanBuf;
              scanBuf = '';
              clearTimeout(scanTimer);
              searchEl.focus();
              processScan(code);
            }
            return;
          }
          if (e.key.length === 1) {
            scanBuf += e.key;
            clearTimeout(scanTimer);
            scanTimer = setTimeout(() => { scanBuf = ''; }, 500);
          }
        });

        addBtn.addEventListener('click', addItem);
        m.querySelector('#ppImportPreSale').addEventListener('click', () => toast('Nenhuma pré-venda disponível para importar.', 'warn'));
        m.querySelector('#ppCancel').addEventListener('click', closeModal);

        paintItems();
        searchEl.focus();

        m.querySelector('#ppSaveProd').addEventListener('click', async () => {
          if (!items.length) { toast('Adicione pelo menos um produto para produção.', 'warn'); return; }
          const code = (typeof codeEl !== 'undefined' && codeEl) ? String(codeEl.value || '').trim() : '';
          const name = (nameEl && String(nameEl.value || '').trim()) || ('Produção ' + todaySP());

          const inputList = arr('productionInputs');
          const planned = items.map((it) => {
            const prod = findMergedProduct(it.code || it.name) || { code: it.code || '', name: it.name || '' };
            const formula = (it.formulaId ? arr('productionFormulas').find((f) => f.id === it.formulaId) : null) || findFormula(prod);
            const batches = num(it.recipes) || 1;
            const used = [];
            for (const ins of (Array.isArray(formula?.insumos) ? formula.insumos : [])) {
              const rec = inputList.find((x) => x.id === ins.id) || inputList.find((x) => norm(x.name) === norm(ins.name));
              if (!rec) continue;
              const want = round2(num(ins.qty) * batches);
              if (want > 0) used.push({ rec, want });
            }
            return { it, prod, used };
          });

          const totals = new Map();
          for (const plan of planned) {
            for (const { rec, want } of plan.used) {
              totals.set(rec.id, round2((totals.get(rec.id) || 0) + want));
            }
          }
          for (const [recId, want] of totals.entries()) {
            const rec = inputList.find((x) => x.id === recId);
            if (!rec) continue;
            if (num(rec.stock) + 1e-9 < want) {
              toast(`Estoque insuficiente de "${rec.name}" (disponível ${fmtNum(rec.stock)} ${rec.unit || 'Un'}).`, 'error');
              return;
            }
          }

          const productions = arr('productions');
          const stockSummary = [];
          const usedSummary = [];
          for (const { it, prod, used } of planned) {
            const key = productKey(prod);
            applyStockDelta(key, it.yieldTotal);
            for (const { rec, want } of used) {
              rec.stock = round2(num(rec.stock) - want);
              usedSummary.push(`${rec.name} ${fmtNum(want)}${rec.unit || 'Un'}`);
            }
            const updated = findMergedProduct(key);
            const newStock = updated ? updated.stock : round2(num(prod.stock) + it.yieldTotal);
            stockSummary.push(`${prod.name}: ${fmtNum(newStock)}`);
            addStockMove({
              date: todaySP(), type: 'producao', productCode: prod.code || '', productName: prod.name || '',
              qty: it.yieldTotal, fromLocation: 'Produção', note: `${code ? 'Produção ' + code + ' - ' : ''}${name}`,
              user: (arr('users')[0]?.name || '')
            });
            productions.push({
              id: uid('prod'),
              date: todaySP(),
              productCode: prod.code || '',
              productName: prod.name || '',
              qty: it.yieldTotal,
              cost: it.costUnit,
              note: `${code ? 'Produção ' + code + ' - ' : ''}${name}`,
              inputs: used.map(({ rec, want }) => ({ id: rec.id, code: rec.code || '', name: rec.name, unit: rec.unit || 'Un', qty: want, cost: num(rec.cost) }))
            });
          }
          await saveErp();
          const extra = usedSummary.length ? ` Insumos baixados: ${usedSummary.join(', ')}.` : '';
          toast(`Produção registrada. Estoque: ${stockSummary.join(', ')}.${extra}`);
          closeModal();
          await renderRoute();
        });
      }
    });
  }

  function openProductForm(prod) {
    const isNew = !prod;
    const values = isNew ? { code: '', name: '', price: '', promoPrice: 0, cost: 0, wholesalePrice: 0, wholesaleMinQty: 0, stock: 0, minStock: 0, type: 'simples', unitId: '', groupId: '', brandId: '', active: true }
      : { code: prod.code || '', name: prod.name, price: prod.price, promoPrice: prod.promoPrice || 0, cost: prod.cost || 0, wholesalePrice: prod.wholesalePrice || 0, wholesaleMinQty: prod.wholesaleMinQty || 0, stock: prod.stock || 0, minStock: prod.minStock || 0, type: prod.type || 'simples', unitId: prod.unitId || '', groupId: prod.groupId || '', brandId: prod.brandId || '', active: prod.active !== false };
    const fields = [
      { k: 'code', l: 'Código', ph: 'Ex.: DG-001 (vazio = gerar)' },
      { k: 'name', l: 'Nome do produto', req: true },
      { k: 'price', l: 'Preço de venda (PDV)', t: 'money', req: true },
      { k: 'promoPrice', l: 'Preço promocional', t: 'money' },
      { k: 'cost', l: 'Custo', t: 'money' },
      { k: 'wholesalePrice', l: 'Preço atacado', t: 'money' },
      { k: 'wholesaleMinQty', l: 'Qtd. mínima atacado', t: 'number' },
      { k: 'stock', l: 'Estoque atual', t: 'number' },
      { k: 'minStock', l: 'Estoque mínimo', t: 'number' },
      { k: 'type', l: 'Tipo do produto', t: 'select', opts: PRODUCT_TYPES },
      { k: 'unitId', l: 'Unidade', t: 'select', opts: () => arr('productUnits').filter((u) => u.active !== false).map((u) => ({ value: u.id, label: `${u.name}${u.abbr ? ` (${u.abbr})` : ''}` })) },
      { k: 'groupId', l: 'Grupo', t: 'select', opts: () => arr('groups').filter((g) => g.active !== false).map((g) => ({ value: g.id, label: g.name })) },
      { k: 'brandId', l: 'Marca', t: 'select', opts: () => arr('brands').filter((b) => b.active !== false).map((b) => ({ value: b.id, label: b.name })) },
      { k: 'active', l: 'Ativo no PDV', t: 'check', def: true }
    ];
    openForm({
      title: isNew ? 'Novo produto' : 'Editar produto', subtitle: 'Nome e preço valem para o PDV; os demais campos ficam no cadastro do ERP.',
      fields, values, submitLabel: isNew ? 'Cadastrar produto' : 'Salvar alterações',
      onSubmit: async (out) => {
        const name = String(out.name || '').trim();
        if (!name) throw new Error('Informe o nome do produto.');
        if (num(out.price) < 0) throw new Error('O preço não pode ser negativo.');
        const list = (state.productsData || []).map((p) => ({ ...p }));
        const origIdx = prod && prod.inCatalog ? list.findIndex((p) => norm(p.code) === norm(prod.code)) : -1;
        const code = String(out.code || '').trim() || (prod && prod.inCatalog ? prod.code : genProductCode(list));
        if (list.some((p, i) => i !== origIdx && norm(p.code) === norm(code))) throw new Error(`Já existe um produto com o código ${code}.`);
        const catRec = { code, name, price: round2(out.price), active: out.active !== false };
        if (origIdx >= 0) list[origIdx] = catRec; else list.push(catRec);
        await api('/api/products', { method: 'POST', body: JSON.stringify({ produtos: list }) });
        state.productsData = list;
        const extras = arr('products');
        let ex = prod && prod.extraId ? extras.find((x) => x.id === prod.extraId) : null;
        if (!ex && prod) ex = extras.find((x) => norm(x.code) === norm(prod.code));
        if (!ex) { ex = { id: uid('prd') }; extras.push(ex); }
        Object.assign(ex, {
          code, name, price: catRec.price, cost: round2(out.cost), promoPrice: round2(out.promoPrice), wholesalePrice: round2(out.wholesalePrice),
          wholesaleMinQty: round2(out.wholesaleMinQty), stock: round2(out.stock), minStock: round2(out.minStock), type: out.type || 'simples',
          unitId: out.unitId || '', groupId: out.groupId || '', brandId: out.brandId || '', active: catRec.active
        });
        await saveErp();
        toast(isNew ? 'Produto cadastrado.' : 'Produto atualizado.');
        await renderRoute();
      }
    });
  }
  async function renderProdutos(ctx) {
    await ensureErp(); await getProducts();
    const uiKey = 'produtosScreen';
    const ui = state.ui[uiKey] || (state.ui[uiKey] = { q: '' });
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-new><span class="mi">add</span>Novo produto</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Vitrine do PDV e cadastro do ERP juntos: <strong>nome e preço</strong> valem no PDV; custo, estoque, marca, grupo, tipo e preço atacado ficam no cadastro do ERP. Todos os produtos ativos aparecem no PDV; apenas os insumos do estoque de produção ficam fora dele.')}
      <div id="prodSummary"></div>
      <div class="card"><div class="card-body">
        <div class="toolbar"><div class="input-search"><span class="mi">search</span><input class="input" id="prodSearch" placeholder="Buscar por código ou nome..." value="${esc(ui.q)}" autocomplete="off"></div><span class="toolbar-count" id="prodCount"></span></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Código</th><th>Produto</th><th class="num">Preço</th><th class="num">Promoção</th><th class="num">Custo</th><th class="num">Estoque</th><th class="num">Atacado</th><th>Status</th><th></th></tr></thead><tbody id="prodBody"></tbody></table></div>
      </div></div>`;
    function paint() {
      const list = mergedProducts();
      const q = norm(ui.q || '').trim();
      const filtered = !q ? list : list.filter((p) => norm(`${p.code} ${p.name}`).includes(q));
      const body = ctx.root.querySelector('#prodBody');
      body.innerHTML = filtered.map((p) => {
        const low = p.active !== false && (num(p.stock) <= 0 || (num(p.minStock) > 0 && num(p.stock) <= num(p.minStock)));
        const status = p.active !== false ? '<span class="badge green">Ativo</span>' : '<span class="badge">Inativo</span>';
        const key = productKey(p);
        return `<tr>
          <td class="nowrap"><strong>${esc(p.code || '—')}</strong>${p.inCatalog ? '' : '<span class="sub">sem cadastro no PDV</span>'}</td>
          <td><div style="display:flex;align-items:center;gap:10px;"><div style="width:42px;height:42px;border-radius:10px;background:#fff;border:1px solid #eee;display:flex;align-items:center;justify-content:center;overflow:hidden;flex:0 0 42px;">${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" style="width:100%;height:100%;object-fit:contain;display:block;">` : `<span class="mi" style="font-size:20px;color:#bbb;">inventory_2</span>`}</div><div>${esc(p.name)}${p.type && p.type !== 'simples' ? ` <span class="badge blue">${esc(p.type)}</span>` : ''}</div></div></td>
          <td class="num strong">${esc(money(p.price))}</td>
          <td class="num">${num(p.promoPrice) > 0 ? esc(money(p.promoPrice)) : '—'}</td>
          <td class="num">${num(p.cost) > 0 ? esc(money(p.cost)) : '—'}</td>
          <td class="num">${esc(fmtNum(p.stock))}${low ? ' <span class="badge red">baixo</span>' : ''}</td>
          <td class="num">${num(p.wholesalePrice) > 0 ? `${esc(money(p.wholesalePrice))}<span class="sub">a partir de ${esc(fmtNum(p.wholesaleMinQty || 1))} un.</span>` : '—'}</td>
          <td>${status}</td>
          <td class="actions"><button class="icon-btn" type="button" data-edit data-key="${esc(key)}" title="Editar"><span class="mi">edit</span></button><button class="icon-btn danger" type="button" data-del data-key="${esc(key)}" title="Excluir"><span class="mi">delete</span></button></td>
        </tr>`;
      }).join('');
      if (!filtered.length) body.innerHTML = `<tr><td colspan="9"><div class="empty"><span class="mi">inventory_2</span><strong>Nenhum produto encontrado.</strong><p>${list.length ? 'Tente outro termo de busca.' : 'Cadastre o primeiro produto no botão acima.'}</p></div></td></tr>`;
      ctx.root.querySelector('#prodCount').textContent = `${filtered.length} de ${list.length} produto(s)`;
      const active = list.filter((p) => p.active !== false);
      const inPdv = active.length;
      const lowCount = active.filter((p) => num(p.stock) <= 0 || (num(p.minStock) > 0 && num(p.stock) <= num(p.minStock))).length;
      const stockValue = sumBy(list, (p) => num(p.stock) * (num(p.cost) || num(p.price)));
      ctx.root.querySelector('#prodSummary').innerHTML = kpiGrid([
        { label: 'Produtos', value: String(list.length), sub: `${inPdv} ativo(s) no PDV`, icon: 'inventory_2' },
        { label: 'Valor em estoque', value: money(stockValue), sub: 'estoque × custo (ou preço)', icon: 'savings', tone: 'green' },
        { label: 'Alertas de estoque', value: String(lowCount), sub: 'zerados ou abaixo do mínimo', icon: 'warning', tone: lowCount ? 'red' : '' },
        { label: 'Preço médio', value: money(active.length ? sumBy(active, (p) => p.price) / active.length : 0), sub: 'dos produtos ativos', icon: 'sell', tone: 'blue' }
      ]);
    }
    paint();
    ctx.root.querySelector('#prodSearch').addEventListener('input', (e) => { ui.q = e.target.value; paint(); });
    actionsEl.querySelector('[data-new]').addEventListener('click', () => { state.productForm = { ...productFormDefaults(), _editing: false }; location.hash = '#/produto-cadastro'; });
    ctx.root.querySelector('#prodBody').addEventListener('click', async (e) => {
      const eb = e.target.closest('[data-edit]');
      const db = e.target.closest('[data-del]');
      const key = (eb || db)?.getAttribute('data-key');
      if (!key) return;
      const prod = mergedProducts().find((p) => productKey(p) === key);
      if (!prod) return;
      if (eb) { state.productForm = { ...productFormDefaults(), ...prod, _editing: true, _origCode: prod.code || '', _inCatalog: !!prod.inCatalog, _extraId: prod.extraId || '' }; location.hash = '#/produto-cadastro'; return; }
      if (db) {
        const ok = await confirmDialog('Excluir produto', `Excluir "${prod.name}"?${prod.inCatalog ? ' Ele deixará de aparecer no PDV.' : ''}`, 'Excluir');
        if (!ok) return;
        try {
          if (prod.inCatalog) {
            const list = (state.productsData || []).filter((p) => norm(p.code) !== norm(prod.code));
            await api('/api/products', { method: 'POST', body: JSON.stringify({ produtos: list }) });
            state.productsData = list;
          }
          if (prod.extraId) { const extras = arr('products'); const i = extras.findIndex((x) => x.id === prod.extraId); if (i >= 0) extras.splice(i, 1); }
          await saveErp();
          toast('Produto excluído.');
          await renderRoute();
        } catch (err) { toast(err.message || 'Erro ao excluir.', 'error'); }
      }
    });
  }

  // ---------- Alteração rápida de preços ----------
  async function renderQuickEdit(ctx) {
    await ensureErp(); await getProducts();
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-save-prices><span class="mi">save</span>Salvar preços alterados</button>`);
    const list = state.productsData || [];
    ctx.root.innerHTML = `${hintHtml('bolt', 'Altere o preço de venda direto na tabela e clique em <strong>Salvar preços alterados</strong>. A variação em relação ao preço atual é calculada na hora.')}
      <div class="card"><div class="card-body">
        <div class="toolbar"><div class="input-search"><span class="mi">search</span><input class="input" id="quickSearch" placeholder="Filtrar por código ou nome..." autocomplete="off"></div><span class="toolbar-count" id="quickCount"></span></div>
        <div class="table-wrap"><table class="table quick-table"><thead><tr><th>Código</th><th>Produto</th><th class="num">Preço atual</th><th class="num">Novo preço (R$)</th><th class="num">Variação</th></tr></thead><tbody id="quickBody">
          ${list.map((p) => `<tr data-search="${esc(norm(`${p.code} ${p.name}`))}" data-old="${num(p.price)}" data-code="${esc(p.code)}"><td class="nowrap"><strong>${esc(p.code)}</strong></td><td>${esc(p.name)}${p.active === false ? ' <span class="badge">inativo</span>' : ''}</td><td class="num" data-current>${esc(money(p.price))}</td><td class="num"><input type="number" step="0.01" min="0" data-price value="${num(p.price)}" aria-label="Novo preço de ${esc(p.name)}"></td><td class="num calc" data-diff>—</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty"><span class="mi">inventory_2</span><strong>Nenhum produto no catálogo do PDV.</strong></div></td></tr>'}
        </tbody></table></div>
      </div></div>`;
    const rows = Array.from(ctx.root.querySelectorAll('tr[data-code]'));
    function refreshRow(row) {
      const input = row.querySelector('[data-price]');
      const old = num(row.dataset.old);
      const nv = toNumber(input.value);
      const diff = round2(nv - old);
      const el = row.querySelector('[data-diff]');
      if (input.value === '' || Math.abs(diff) < 0.005) { el.textContent = '—'; el.style.color = ''; row.classList.remove('changed'); }
      else {
        const pct = old > 0 ? (diff / old) * 100 : 0;
        el.textContent = `${diff > 0 ? '+' : ''}${money(diff)} (${pct > 0 ? '+' : ''}${pct.toFixed(1)}%)`;
        el.style.color = diff > 0 ? 'var(--green)' : 'var(--red)';
        row.classList.add('changed');
      }
    }
    function updateCount() {
      const changed = rows.filter((r) => r.classList.contains('changed')).length;
      const visible = rows.filter((r) => !r.hidden).length;
      ctx.root.querySelector('#quickCount').textContent = `${visible} produto(s) exibido(s) • ${changed} com alteração pendente`;
    }
    ctx.root.querySelectorAll('[data-price]').forEach((inp) => inp.addEventListener('input', () => { refreshRow(inp.closest('tr')); updateCount(); }));
    ctx.root.querySelector('#quickSearch').addEventListener('input', (e) => { const q = norm(e.target.value).trim(); rows.forEach((r) => { r.hidden = Boolean(q) && !r.dataset.search.includes(q); }); updateCount(); });
    updateCount();
    actionsEl.querySelector('[data-save-prices]').addEventListener('click', async () => {
      const changed = rows.filter((r) => r.classList.contains('changed'));
      if (!changed.length) { toast('Nenhum preço alterado.', 'info'); return; }
      const prices = new Map();
      for (const r of changed) {
        const nv = round2(toNumber(r.querySelector('[data-price]').value));
        if (nv < 0 || nv > 999999) { toast(`Preço inválido para o produto ${r.dataset.code}.`, 'error'); return; }
        prices.set(r.dataset.code, nv);
      }
      const next = (state.productsData || []).map((p) => prices.has(p.code) ? { ...p, price: prices.get(p.code) } : { ...p });
      try {
        await api('/api/products', { method: 'POST', body: JSON.stringify({ produtos: next }) });
        state.productsData = next;
        toast(`${prices.size} preço(s) atualizado(s) no PDV.`);
        await renderRoute();
      } catch (err) { toast(err.message || 'Erro ao salvar preços.', 'error'); }
    });
  }

  // ---------- ESTOQUE: entrada de notas (XML / manual) ----------
  function parseNFeXml(text) {
    const doc = new DOMParser().parseFromString(String(text || ''), 'application/xml');
    const all = () => Array.from(doc.getElementsByTagName('*'));
    if (!text || !String(text).trim() || all().some((el) => (el.localName || el.nodeName || '').toLowerCase() === 'parsererror')) throw new Error('XML inválido ou corrompido.');
    const tags = (name) => all().filter((el) => (el.localName || el.nodeName || '').toLowerCase() === name.toLowerCase());
    const childOf = (parent, name) => { if (!parent) return ''; const el = Array.from(parent.children || []).find((c) => (c.localName || c.nodeName || '').toLowerCase() === name.toLowerCase()); return el ? String(el.textContent || '').trim() : ''; };
    const emit = tags('emit')[0];
    const ide = tags('ide')[0];
    const tot = tags('total')[0];
    const supplier = childOf(emit, 'xNome') || childOf(emit, 'xFant');
    const supplierDoc = childOf(emit, 'CNPJ') || childOf(emit, 'CPF');
    const docNumber = childOf(ide, 'nNF');
    const series = childOf(ide, 'serie');
    const dh = childOf(ide, 'dhEmi') || childOf(ide, 'dEmi');
    const date = /^\d{4}-\d{2}-\d{2}/.test(dh) ? dh.slice(0, 10) : todaySP();
    const items = tags('det').map((det) => {
      const prod = Array.from(det.children || []).find((c) => (c.localName || '').toLowerCase() === 'prod') || det;
      return { code: childOf(prod, 'cProd'), name: childOf(prod, 'xProd'), qty: toNumber(childOf(prod, 'qCom')), unitPrice: toNumber(childOf(prod, 'vUnCom')) };
    }).filter((x) => x.name || x.code);
    const vNF = toNumber(childOf(tot, 'vNF') || tags('vNF')[0]?.textContent || 0);
    if (!emit && !items.length) throw new Error('Não foi possível reconhecer uma NF-e no XML. Verifique se é o XML autorizado da nota.');
    return { supplier: supplier || 'Fornecedor (XML)', supplierDoc, docNumber, series, date, total: vNF || sumBy(items, (x) => x.qty * x.unitPrice), items };
  }
  async function renderEntradaNotas(ctx) {
    await ensureErp(); await getProducts();
    const ui = state.ui['entradaNotas'] || (state.ui['entradaNotas'] = { q: '' });
    const entries = () => arr('stockEntries');
    const actionsEl = ctx.setActions(`<button class="btn" type="button" data-import-xml><span class="mi">upload_file</span>Importar XML</button><button class="btn primary" type="button" data-new-entry><span class="mi">add</span>Entrada manual</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Importe o XML da NF-e para dar entrada no estoque (fornecedor, valor e itens) ou lance uma entrada manual. A importação é local: o XML não é transmitido à SEFAZ.')}
      <div id="entSummary"></div>
      <div class="card"><div class="card-body">
        <div class="toolbar"><div class="input-search"><span class="mi">search</span><input class="input" id="entSearch" placeholder="Buscar por fornecedor, documento ou observação..." value="${esc(ui.q)}" autocomplete="off"></div><span class="toolbar-count" id="entCount"></span></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Data</th><th>Fornecedor</th><th>Documento</th><th class="num">Valor</th><th class="num">Itens</th><th>Origem</th><th>Observação</th><th></th></tr></thead><tbody id="entBody"></tbody></table></div>
      </div></div>`;
    function paint() {
      const list = entries().slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      const q = norm(ui.q || '').trim();
      const filtered = !q ? list : list.filter((x) => norm(`${x.supplier} ${x.doc} ${x.note} ${x.date}`).includes(q));
      ctx.root.querySelector('#entBody').innerHTML = filtered.map((x) => `<tr><td class="nowrap">${esc(dateBR(x.date))}</td><td><strong>${esc(x.supplier || '—')}</strong>${x.supplierDoc ? `<span class="sub">${esc(x.supplierDoc)}</span>` : ''}</td><td>${esc(x.doc || '—')}</td><td class="num strong">${esc(money(x.total))}</td><td class="num">${esc(fmtNum(Array.isArray(x.itens) ? x.itens.length : (x.itemsCount || 0)))}</td><td>${x.source === 'xml' ? '<span class="badge blue">XML</span>' : '<span class="badge">Manual</span>'}</td><td>${esc(x.note || '—')}</td><td class="actions"><button class="icon-btn danger" type="button" data-del="${esc(x.id)}" title="Excluir registro"><span class="mi">delete</span></button></td></tr>`).join('') || `<tr><td colspan="8"><div class="empty"><span class="mi">upload_file</span><strong>Nenhuma entrada registrada.</strong><p>Importe um XML de NF-e ou lance uma entrada manual.</p></div></td></tr>`;
      ctx.root.querySelector('#entCount').textContent = `${filtered.length} de ${list.length} entrada(s)`;
      ctx.root.querySelector('#entSummary').innerHTML = kpiGrid([
        { label: 'Entradas registradas', value: String(list.length), sub: `${list.filter((x) => x.source === 'xml').length} via XML`, icon: 'upload_file' },
        { label: 'Valor total de entradas', value: money(sumBy(list, (x) => x.total)), sub: 'soma dos documentos', icon: 'payments', tone: 'green' },
        { label: 'Itens movimentados', value: String(list.reduce((a, x) => a + (Array.isArray(x.itens) ? x.itens.length : (x.itemsCount || 0)), 0)), sub: 'movimentações de estoque geradas', icon: 'inventory_2', tone: 'blue' }
      ]);
    }
    paint();
    ctx.root.querySelector('#entSearch').addEventListener('input', (e) => { ui.q = e.target.value; paint(); });
    ctx.root.querySelector('#entBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-del]');
      if (!btn) return;
      const id = btn.getAttribute('data-del');
      const ok = await confirmDialog('Excluir entrada', 'Excluir o registro da entrada As movimentações de estoque já geradas não são estornadas automaticamente.', 'Excluir');
      if (!ok) return;
      const list = arr('stockEntries'); const i = list.findIndex((x) => x.id === id);
      if (i >= 0) list.splice(i, 1);
      try { await saveErp(); toast('Entrada excluída.'); paint(); } catch (err) { toast(err.message || 'Erro ao excluir.', 'error'); }
    });
    actionsEl.querySelector('[data-new-entry]').addEventListener('click', () => {
      openForm({
        title: 'Entrada manual de nota', subtitle: 'Registro da nota de compra. Para movimentar o estoque item a item, use as Movimentaes de estoque.',
        fields: [
          { k: 'date', l: 'Data de entrada', t: 'date', req: true },
          { k: 'supplier', l: 'Fornecedor', t: 'select', opts: () => arr('suppliers').map((s) => s.name), req: true },
          { k: 'doc', l: 'Documento (NF-e, chave ou referência)', ph: 'Ex.: NF-e 12345' },
          { k: 'total', l: 'Valor total', t: 'money', req: true },
        { k: 'method', l: 'Forma de pagamento', t: 'select', opts: ['Pix', 'Boleto', 'A prazo (boleto)', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito', 'Transferência', 'Outro'] },
          { k: 'note', l: 'Observação', t: 'textarea', full: true }
        ],
        values: { date: todaySP(), supplier: '', doc: '', total: 0, note: '' },
        submitLabel: 'Registrar entrada',
        onSubmit: async (out) => {
          arr('stockEntries').push({ id: uid('ent'), ...out, source: 'manual', itemsCount: 0, createdAt: new Date().toISOString() });
          await saveErp();
          toast('Entrada registrada.');
          await renderRoute();
        }
      });
    });
    actionsEl.querySelector('[data-import-xml]').addEventListener('click', () => {
      openModal({
        title: 'Importar XML da NF-e', subtitle: 'Selecione o arquivo XML ou cole o conteúdo. Itens reconhecidos dão entrada no estoque.',
        body: `${hintHtml('info', 'São lidos fornecedor (emit), número/série (ide), valor total (vNF) e os itens (det/prod).')}
          <div class="field"><label for="xmlFile">Arquivo XML</label><input class="input" type="file" id="xmlFile" accept=".xml,text/xml,application/xml"></div>
          <div class="field" style="margin-top:10px"><label for="xmlText">Ou cole o XML aqui</label><textarea class="input" id="xmlText" rows="8" placeholder="&lt;nfeProc&gt;...&lt;/nfeProc&gt;"></textarea></div>
          <div id="xmlError" style="display:none;margin-top:10px"></div>`,
        foot: `<button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="button" data-import><span class="mi">upload_file</span>Importar XML</button>`,
        onMount(m) {
          const ta = m.querySelector('#xmlText');
          const file = m.querySelector('#xmlFile');
          const errBox = m.querySelector('#xmlError');
          file.addEventListener('change', async () => {
            const f = file.files && file.files[0];
            if (!f) return;
            try { ta.value = await f.text(); } catch { errBox.style.display = ''; errBox.innerHTML = hintHtml('error', 'Não foi possível ler o arquivo.'); }
          });
          m.querySelector('[data-cancel]').addEventListener('click', closeModal);
          m.querySelector('[data-import]').addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            const text = ta.value.trim();
            errBox.style.display = 'none';
            if (!text) { errBox.style.display = ''; errBox.innerHTML = hintHtml('error', 'Selecione um arquivo XML ou cole o conteúdo.'); return; }
            btn.disabled = true; btn.innerHTML = '<span class="mi spin">sync</span>Importacao...';
            try {
              const info = parseNFeXml(text);
              const date = info.date || todaySP();
              const supplier = info.supplier || 'Fornecedor (XML)';
              const sups = arr('suppliers');
              if (!sups.some((s) => norm(s.name) === norm(supplier))) sups.push({ id: uid('sup'), name: supplier, doc: info.supplierDoc || '', phone: '', email: '', city: '', obs: 'Criado pela importação de XML', active: true });
              const docLabel = info.docNumber ? `NF-e ${info.docNumber}${info.series ? '/' + info.series : ''}` : 'XML';
              const entryId = uid('ent');
              const itens = info.items.map((it) => ({ code: it.code, name: it.name, qty: it.qty, unitPrice: it.unitPrice }));
              for (const it of itens) {
                const p = applyStockDelta(it.code || it.name, it.qty, it.name);
                it.name = p.name || it.name;
                addStockMove({ date, type: 'entrada', productCode: it.code || p.code || '', productName: p.name || it.name, qty: it.qty, note: `Entrada por XML — ${docLabel}`, user: 'Importacao XML' });
              }
              arr('stockEntries').push({ id: entryId, date, supplier, supplierDoc: info.supplierDoc || '', doc: docLabel, total: round2(info.total), source: 'xml', itens, itemsCount: itens.length, note: `Importado de XML (${itens.length} item(ns))`, createdAt: new Date().toISOString() });
              await saveErp();
              closeModal();
              toast(`XML importado: ${itens.length} item(ns) com entrada no estoque.`);
              await renderRoute();
            } catch (err) {
              errBox.style.display = ''; errBox.innerHTML = hintHtml('error', esc(err.message || 'Erro ao importar XML.'));
              btn.disabled = false; btn.innerHTML = '<span class="mi">upload_file</span>Importar XML';
            }
          });
        }
      });
    });
  }

  // ---------- ESTOQUE: balanço de produtos ----------
  async function renderBalanco(ctx) {
    await ensureErp(); await getProducts();
    const list = mergedProducts();
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-apply-balance><span class="mi">fact_check</span>Aplicar balanço</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Informe a quantidade contada fisicamente para os produtos conferidos. Ao aplicar, as diferenças geram ajustes de estoque e movimentações do tipo <strong>ajuste</strong>.')}
      <div class="card"><div class="card-head"><h3><span class="mi">fact_check</span>Contagem de estoque</h3><span class="toolbar-count" id="balCount"></span></div><div class="card-body">
        <div class="toolbar"><div class="input-search"><span class="mi">search</span><input class="input" id="balSearch" placeholder="Filtrar produtos..." autocomplete="off"></div><button class="btn sm ghost" type="button" data-fill-system>Preencher com o estoque do sistema</button></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Código</th><th>Produto</th><th class="num">Estoque do sistema</th><th class="num">Estoque contado</th><th class="num">Diferença</th></tr></thead><tbody id="balBody">
          ${list.map((p) => `<tr data-search="${esc(norm(`${p.code} ${p.name}`))}" data-key="${esc(productKey(p))}" data-system="${num(p.stock)}"><td class="nowrap"><strong>${esc(p.code || '—')}</strong></td><td>${esc(p.name)}</td><td class="num">${esc(fmtNum(p.stock))}</td><td class="num"><input type="number" step="0.01" data-counted aria-label="Contado de ${esc(p.name)}" style="width:96px;min-height:30px;padding:4px 6px;text-align:right;border:1px solid #dfd2cb;border-radius:7px"></td><td class="num calc" data-diff>—</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty"><span class="mi">inventory_2</span><strong>Nenhum produto cadastrado.</strong></div></td></tr>'}
        </tbody></table></div>
      </div></div>
      <div class="card"><div class="card-head"><h3><span class="mi">history</span>Historico de balanços</h3></div><div class="card-body">
        ${tableHtml([{ l: 'Data' }, { l: 'Itens conferidos', cls: 'num' }, { l: 'Itens ajustados', cls: 'num' }, { l: 'Observação' }], arr('stockBalances').slice().reverse().map((b) => `<tr><td class="nowrap">${esc(dateBR(b.date))}</td><td class="num">${esc(fmtNum(b.counted))}</td><td class="num">${esc(fmtNum(b.adjusted))}</td><td>${esc(b.note || '—')}</td></tr>`).join(''), 'Nenhum balanço registrado ainda.', false)}
      </div></div>`;
    const rows = Array.from(ctx.root.querySelectorAll('#balBody tr[data-key]'));
    function updateRow(row) {
      const input = row.querySelector('[data-counted]');
      const el = row.querySelector('[data-diff]');
      if (input.value === '') { el.textContent = '—'; el.style.color = ''; row.classList.remove('changed'); }
      else { const diff = round2(toNumber(input.value) - num(row.dataset.system)); el.textContent = `${diff > 0 ? '+' : ''}${fmtNum(diff)}`; el.style.color = diff === 0 ? '' : diff > 0 ? 'var(--green)' : 'var(--red)'; row.classList.toggle('changed', diff !== 0); }
      updateCount();
    }
    function updateCount() {
      const counted = rows.filter((r) => r.querySelector('[data-counted]').value !== '').length;
      const changed = rows.filter((r) => r.classList.contains('changed')).length;
      ctx.root.querySelector('#balCount').textContent = `${counted} produto(s) conferido(s) • ${changed} com divergência`;
    }
    rows.forEach((r) => r.querySelector('[data-counted]').addEventListener('input', () => updateRow(r)));
    ctx.root.querySelector('#balSearch').addEventListener('input', (e) => { const q = norm(e.target.value).trim(); rows.forEach((r) => { r.hidden = Boolean(q) && !r.dataset.search.includes(q); }); });
    ctx.root.querySelector('[data-fill-system]').addEventListener('click', () => { rows.forEach((r) => { if (!r.hidden) { const inp = r.querySelector('[data-counted]'); inp.value = r.dataset.system; updateRow(r); } }); });
    actionsEl.querySelector('[data-apply-balance]').addEventListener('click', async () => {
      const counted = rows.filter((r) => r.querySelector('[data-counted]').value !== '');
      if (!counted.length) { toast('Informe a contagem de pelo menos um produto.', 'info'); return; }
      for (const r of counted) { const v = toNumber(r.querySelector('[data-counted]').value); if (v < 0) { toast('A contagem não pode ser negativa.', 'error'); return; } }
      const ok = await confirmDialog('Aplicar balanço', `Serão ajustados ${counted.filter((r) => r.classList.contains('changed')).length} produto(s) com divergência. As diferenças geram movimentações de ajuste. Continuar`, 'Aplicar balanço', false);
      if (!ok) return;
      try {
        let adjusted = 0;
        const date = todaySP();
        for (const r of counted) {
          const sys = num(r.dataset.system); const cnt = round2(toNumber(r.querySelector('[data-counted]').value));
          const diff = round2(cnt - sys);
          if (Math.abs(diff) < 0.005) continue;
          const key = r.dataset.key;
          const p = applyStockDelta(key, diff);
          addStockMove({ date, type: 'ajuste', productCode: p.code || '', productName: p.name, qty: diff, note: `Balanço de estoque (sistema ${fmtNum(sys)} → contado ${fmtNum(cnt)})` });
          adjusted++;
        }
        arr('stockBalances').push({ id: uid('bal'), date, counted: counted.length, adjusted, note: adjusted ? `${adjusted} ajuste(s) de estoque gerado(s)` : 'Sem divergências' });
        await saveErp();
        toast(`Balanço aplicado: ${counted.length} conferido(s), ${adjusted} ajuste(s).`);
        await renderRoute();
      } catch (err) { toast(err.message || 'Erro ao aplicar balanço.', 'error'); }
    });
  }

  // ---------- ESTOQUE: exportação (balança / busca de preço) ----------
  async function renderExportacao(ctx) {
    await ensureErp(); await getProducts();
    const sc = erp().scaleConfig || (erp().scaleConfig = { model: 'Filizola', separator: ';', note: '' });
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-save-scale><span class="mi">save</span>Salvar configuração</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Gere arquivos locais para importar no sistema da balança ou no recurso de consulta de preços. Nada é enviado automaticamente ao equipamento.')}
      <div class="card"><div class="card-head"><h3><span class="mi">tune</span>Formato dos arquivos</h3></div><div class="card-body"><div class="form-grid">
        <div class="field"><label for="scModel">Modelo / equipamento</label><select class="select" id="scModel">${['Filizola', 'Toledo', 'Urano', 'Ramuza', 'Outro'].map((m) => `<option${sc.model === m ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
        <div class="field"><label for="scSep">Separador de colunas</label><select class="select" id="scSep">${[[';', 'Ponto e vírgula (;)'], [',', 'Vírgula (,)'], ['|', 'Barra vertical (|)'], ['\t', 'Tabulação']].map(([v, l]) => `<option value="${v === '\t' ? 'tab' : v}"${(String(sc.separator || ';') === v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
        <div class="field full"><label for="scNote">Observação</label><input class="input" id="scNote" value="${esc(sc.note || '')}" placeholder="Ex.: layout combinado com o técnico da balança"></div>
      </div></div></div>
      <div class="dash-grid">
        <div class="card"><div class="card-head"><h3><span class="mi">price_change</span>Busca de preços (CSV)</h3></div><div class="card-body"><p class="muted" style="margin-top:0">Exportacaodos os produtos ativos do PDV com <strong>código, nome e preço</strong>. Útil para consulta de preços e catálogos.</p><button class="btn ghost" type="button" data-dl-price><span class="mi">download</span>Baixar busca-precos.csv</button></div></div>
        <div class="card"><div class="card-head"><h3><span class="mi">scale</span>Arquivo de balança (TXT)</h3></div><div class="card-body"><p class="muted" style="margin-top:0">Exporta <strong>código e preço</strong> de cada produto ativo, no separador escolhido, para importar no software da balança.</p><button class="btn ghost" type="button" data-dl-scale><span class="mi">download</span>Baixar balanca.txt</button></div></div>
      </div>`;
    function currentConfig() {
      const raw = ctx.root.querySelector('#scSep').value;
      return { model: ctx.root.querySelector('#scModel').value, separator: raw === 'tab' ? '\t' : raw, note: ctx.root.querySelector('#scNote').value.trim() };
    }
    async function persistConfig() {
      erp().scaleConfig = { ...sc, ...currentConfig() };
      await saveErp();
    }
    actionsEl.querySelector('[data-save-scale]').addEventListener('click', async () => {
      try { await persistConfig(); toast('Configuração de exportação salva.'); } catch (err) { toast(err.message || 'Erro ao salvar.', 'error'); }
    });
    function exportRows() { return (state.productsData || []).filter((p) => p.active !== false).map((p) => ({ code: p.code, name: p.name, price: num(p.price) })); }
    ctx.root.querySelector('[data-dl-price]').addEventListener('click', async () => {
      try { await persistConfig(); } catch (err) { toast(err.message || 'Erro ao salvar configuração.', 'error'); return; }
      const sep = currentConfig().separator;
      const rows = exportRows();
      const text = '\uFEFF' + ['cdigo', 'descriao', 'preao'].join(sep) + '\r\n' + rows.map((r) => [r.code, String(r.name).replace(/[;\t|,]/g, ' '), r.price.toFixed(2).replace('.', ',')].join(sep)).join('\r\n');
      downloadFile('busca-precos.csv', text, 'text/csv;charset=utf-8');
      toast(`${rows.length} produto(s) exportado(s) para busca de preços.`);
    });
    ctx.root.querySelector('[data-dl-scale]').addEventListener('click', async () => {
      try { await persistConfig(); } catch (err) { toast(err.message || 'Erro ao salvar configuração.', 'error'); return; }
      const sep = currentConfig().separator;
      const rows = exportRows();
      const text = rows.map((r) => [r.code || '0', r.price.toFixed(2).replace('.', ',')].join(sep)).join('\r\n') + '\r\n';
      downloadFile('balanca.txt', text, 'text/plain;charset=utf-8');
      toast(`${rows.length} produto(s) exportado(s) para a balança.`);
    });
  }

  // ---------- ESTOQUE: emissão de etiquetas ----------
  async function renderEtiquetas(ctx) {
    await ensureErp(); await getProducts();
    const lc = erp().labelConfig || (erp().labelConfig = {});
    const ui = state.ui['etiquetas'] || (state.ui['etiquetas'] = { selected: null, temp: null });
    const products = mergedProducts().filter((p) => p.active !== false);
    const validKeys = new Set(products.map((p) => productKey(p)));
    if (!ui.selected) ui.selected = new Set(products.slice(0, 4).map((p) => productKey(p)));
    if (!ui.temp) ui.temp = { template: lc.template || '32x22', showPrice: lc.showPrice !== false, showCode: lc.showCode !== false, copies: Math.max(1, Math.round(num(lc.copies) || 1)) };
    ui.selected.forEach((k) => { if (!validKeys.has(k)) ui.selected.delete(k); });
    const temp = ui.temp;
    const actionsEl = ctx.setActions(`<button class="btn" type="button" data-save-label><span class="mi">save</span>Salvar configurações</button><button class="btn primary" type="button" data-print><span class="mi">print</span>Imprimir etiquetas</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Configure o modelo, selecione os produtos e imprima pelo diálogo do navegador (escolha a impressora de etiquetas). Código de barras é apenas ilustrativo; o código do produto é impresso em texto.')}
      <div class="card no-print"><div class="card-head"><h3><span class="mi">style</span>Configuracoes da etiqueta</h3></div><div class="card-body"><div class="form-grid cols-3">
        <div class="field"><label for="lbTemplate">Modelo</label><select class="select" id="lbTemplate">${['32x22', '40x25', '60x40', '100x50'].map((t) => `<option value="${t}"${temp.template === t ? ' selected' : ''}>${t} mm</option>`).join('')}</select></div>
        <div class="field"><label for="lbCopies">Cópias por produto</label><input class="input" id="lbCopies" type="number" min="1" max="500" value="${temp.copies}"></div>
        <div class="field"><label>Conteúdo</label><div style="display:flex;gap:14px;padding-top:6px;flex-wrap:wrap"><label class="switch"><input type="checkbox" id="lbPrice"${temp.showPrice ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-desc">Preço</span></label><label class="switch"><input type="checkbox" id="lbCode"${temp.showCode ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-desc">Código</span></label></div></div>
      </div></div></div>
      <div class="two-col">
        <div class="card no-print"><div class="card-head"><h3><span class="mi">inventory_2</span>Produtos</h3><span class="toolbar-count" id="lbSelCount"></span></div><div class="card-body">
          <div class="toolbar"><div class="input-search"><span class="mi">search</span><input class="input" id="lbSearch" placeholder="Buscar produto..." autocomplete="off"></div><button class="btn sm ghost" type="button" data-sel-all>Selecionar todos</button><button class="btn sm ghost" type="button" data-sel-none>Limpar</button></div>
          <div class="pick-list" id="lbList" style="max-height:430px;overflow:auto">${products.map((p) => `<label class="pick-item" data-search="${esc(norm(`${p.code} ${p.name}`))}"><input type="checkbox" data-pick="${esc(productKey(p))}"${ui.selected.has(productKey(p)) ? ' checked' : ''}><span><strong>${esc(p.name)}</strong><br><small>${esc(p.code || 'sem código')} • ${esc(money(p.price))}</small></span></label>`).join('') || '<div class="empty">Nenhum produto ativo no catálogo.</div>'}</div>
        </div></div>
        <div class="card"><div class="card-head"><h3><span class="mi">label</span>Pré-visualização</h3><span class="toolbar-count" id="lbCount"></span></div><div class="card-body"><div class="label-preview" id="lbPreview"></div></div></div>
      </div>`;
    function labelCard(p) {
      const height = temp.template.startsWith('32') ? 86 : temp.template.startsWith('40') ? 96 : temp.template.startsWith('60') ? 120 : 136;
      return `<div class="etq" style="min-height:${height}px"><div><div class="etq-name">${esc(p.name)}</div>${temp.showCode && p.code ? `<div class="etq-code">${esc(p.code)}</div>` : ''}</div>${temp.showPrice ? `<div class="etq-price">${esc(money(p.price))}</div>` : ''}<div class="barcode" aria-hidden="true"></div></div>`;
    }
    function paintPreview() {
      const cards = [];
      const copies = Math.min(500, Math.max(1, Math.round(num(temp.copies) || 1)));
      for (const p of products) { if (!ui.selected.has(productKey(p))) continue; for (let i = 0; i < copies; i++) cards.push(labelCard(p)); }
      const preview = ctx.root.querySelector('#lbPreview');
      preview.innerHTML = cards.join('') || '<div class="chart-empty"><span class="mi">label</span>Selecione ao menos um produto para pré-visualizar as etiquetas.</div>';
      ctx.root.querySelector('#lbCount').textContent = `${cards.length} etiqueta(s)`;
      ctx.root.querySelector('#lbSelCount').textContent = `${ui.selected.size} selecionado(s)`;
    }
    paintPreview();
    const syncTemp = () => {
      temp.template = ctx.root.querySelector('#lbTemplate').value;
      temp.showPrice = ctx.root.querySelector('#lbPrice').checked;
      temp.showCode = ctx.root.querySelector('#lbCode').checked;
      temp.copies = Math.min(500, Math.max(1, Math.round(toNumber(ctx.root.querySelector('#lbCopies').value) || 1)));
      paintPreview();
    };
    ['#lbTemplate', '#lbPrice', '#lbCode', '#lbCopies'].forEach((sel) => ctx.root.querySelector(sel).addEventListener('change', syncTemp));
    ctx.root.querySelector('#lbList').addEventListener('change', (e) => {
      const cb = e.target.closest('[data-pick]'); if (!cb) return;
      const key = cb.getAttribute('data-pick');
      if (cb.checked) ui.selected.add(key); else ui.selected.delete(key);
      paintPreview();
    });
    ctx.root.querySelector('#lbSearch').addEventListener('input', (e) => { const q = norm(e.target.value).trim(); ctx.root.querySelectorAll('#lbList .pick-item').forEach((el) => { el.style.display = !q || el.dataset.search.includes(q) ? '' : 'none'; }); });
    ctx.root.querySelector('[data-sel-all]').addEventListener('click', () => { products.forEach((p) => ui.selected.add(productKey(p))); ctx.root.querySelectorAll('[data-pick]').forEach((cb) => { cb.checked = true; }); paintPreview(); });
    ctx.root.querySelector('[data-sel-none]').addEventListener('click', () => { ui.selected.clear(); ctx.root.querySelectorAll('[data-pick]').forEach((cb) => { cb.checked = false; }); paintPreview(); });
    actionsEl.querySelector('[data-save-label]').addEventListener('click', async () => {
      try { erp().labelConfig = { ...lc, template: temp.template, showPrice: temp.showPrice, showCode: temp.showCode, copies: temp.copies }; await saveErp(); toast('Configuracoes de etiqueta salvas.'); } catch (err) { toast(err.message || 'Erro ao salvar.', 'error'); }
    });
    actionsEl.querySelector('[data-print]').addEventListener('click', () => {
      if (!ui.selected.size) { toast('Selecione ao menos um produto para imprimir.', 'info'); return; }
      window.print();
    });
  }

  // ============================================================
  // Vendas — telas compartilhadas
  // ============================================================
  const PAY_LABELS = {
    dinheiro: 'Dinheiro', pix: 'Pix', pix_m: 'PIX (M)', pix_pos: 'PIX (POS)',
    cartao_credito: 'Cartão crédito', cartao_debito: 'Cartão débito',
    cheque: 'Cheque', boleto: 'Boleto bancário', credito_loja: 'Crédito/Devolução',
    transferencia: 'Transferência', vale: 'Vale-presente', crediario: 'Crediário', outro: 'Outro'
  };
  const payLabelSale = (s) => {
    const list = Array.isArray(s.pagamentos) && s.pagamentos.length ? s.pagamentos : [{ metodo: s.pagamento }];
    const seen = [];
    for (const p of list) { const k = p.metodo || 'outro'; if (!seen.includes(k)) seen.push(k); }
    return seen.map(payLabel).join(' + ');
  };
  const payLabel = (p) => PAY_LABELS[p] || p || '—';
  function printDocument(title, innerHtml) {
    const w = window.open('', '_blank', 'width=420,height=720');
    if (!w) { toast('Permita pop-ups para imprimir.', 'error'); return; }
    const style = 'body{font-family:"Segoe UI",Arial,sans-serif;font-size:13px;color:#222;margin:16px}h1{font-size:18px;margin:0 0 4px}h2{font-size:14px;margin:16px 0 6px}.muted{color:#666;font-size:11px}table{width:100%;border-collapse:collapse;margin:8px 0}th,td{padding:5px 6px;border-bottom:1px solid #ddd;text-align:left;font-size:12px}th{background:#f5f5f5}.num{text-align:right;white-space:nowrap}.tot{display:flex;justify-content:space-between;padding:3px 0}.tot.big{font-weight:700;font-size:15px;border-top:1px solid #333;margin-top:6px;padding-top:6px}.center{text-align:center}.badge{border:1px solid #999;border-radius:8px;padding:1px 6px;font-size:11px}.row{display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px dashed #ddd}@media print{@page{margin:8mm}}';
    w.document.open();
    w.document.write('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>' + style + '</style></head><body>' + innerHtml + '<scr' + 'ipt>window.onload=function(){setTimeout(function(){window.print();},200);};</scr' + 'ipt></body></html>');
    w.document.close();
  }
  function saleReceiptHtml(sale) {
    const itens = sale.itens || [];
    const subtotal = sale.subtotal !== undefined ? num(sale.subtotal) : round2(num(sale.total) + num(sale.desconto));
    return `<div class="center"><h1>${esc(erp().generalConfig.companyName || 'Daggo Química')}</h1><div class="muted">Comprovante de venda</div><div class="muted">${esc(dtBR(sale.criadoEm))}</div></div>
      <h2>Venda ${esc(sale.id)}</h2>
      <div>Cliente: ${esc(sale.cliente.nome || 'Consumidor final')}</div>
      ${sale.cliente.telefone ? `<div>Telefone: ${esc(sale.cliente.telefone)}</div>` : ''}
      ${sale.vendedor ? `<div>Vendedor: ${esc(sale.vendedor)}</div>` : ''}
      <table><thead><tr><th>Item</th><th class="num">Qtd</th><th class="num">Unit.</th><th class="num">Total</th></tr></thead><tbody>
        ${itens.map((it) => `<tr><td>${esc(it.nome || it.name || '')}<br><span class="muted">${esc(it.code || '')}</span></td><td class="num">${esc(fmtNum(it.qtd))}</td><td class="num">${esc(money(it.preaoUnit))}</td><td class="num">${esc(money(it.subtotal))}</td></tr>`).join('')}
      </tbody></table>
      <div class="tot"><span>Subtotal</span><span>${esc(money(subtotal))}</span></div>
      <div class="tot"><span>Desconto</span><span>- ${esc(money(sale.desconto || 0))}</span></div>
      <div class="tot big"><span>Total</span><span>${esc(money(sale.total))}</span></div>
      <div class="tot"><span>Pagamento</span><span>${esc(payLabelSale(sale))}</span></div>
      ${num(sale.valorRecebido) ? `<div class="tot"><span>Recebido</span><span>${esc(money(sale.valorRecebido))}</span></div>` : ''}
      ${num(sale.troco) ? `<div class="tot"><span>Troco</span><span>${esc(money(sale.troco))}</span></div>` : ''}
      ${sale.observação ? `<p><strong>Observação:</strong> ${esc(sale.observação)}</p>` : ''}
      <p class="center muted">Documento sem valor fiscal · Daggo Sistema</p>`;
  }
  async function issueFiscalDoc(kind, sale) {
    const docs = arr('fiscalDocs');
    const existing = docs.find((d) => d.saleId === sale.id && d.kind === kind && d.status !== 'cancelada');
    if (existing) { toast(`${kind} já registrada para esta venda (nº ${existing.number || '—'}).`, 'info'); return; }
    const sameKind = docs.filter((d) => d.kind === kind);
    const nextNumber = sameKind.length ? Math.max(...sameKind.map((d) => parseInt(String(d.number || '0'), 10) || 0)) + 1 : 1;
    const seriesCfg = arr('invoiceSeries').find((x) => norm(x.kind) === norm(kind) && x.active !== false);
    const series = seriesCfg.series || '1';
    docs.push({ id: uid('doc'), kind, number: String(nextNumber), series: String(series), date: todaySP(), saleId: sale.id, customer: sale.cliente.nome || 'Consumidor final', total: round2(sale.total), status: 'pendente', note: 'Registro local. A transmissão à SEFAZ depende de certificado digital e integração fiscal habilitada.' });
    await saveErp();
    toast(`${kind} nº ${nextNumber} registrada localmente (status pendente).`);
  }
  function barsChartHtml(data) {
    const list = (data || []).filter((d) => d && d.label !== undefined);
    if (!list.length) return '<div class="chart-empty"><span class="mi">bar_chart</span>Sem vendas no período.</div>';
    const max = Math.max(...list.map((d) => num(d.value)), 1);
    return `<div class="chart-bars">${list.map((d) => { const h = Math.max(3, Math.round((num(d.value) / max) * 140)); return `<div class="bar-col" title="${esc(d.label)}: ${esc(money(d.value))}"><div class="bar-value">${esc(money(d.value).replace('R$', '').trim())}</div><div class="bar-track"><div class="bar-fill" style="height:${h}px"></div></div><div class="bar-label">${esc(d.label)}</div></div>`; }).join('')}</div>`;
  }
  function hbarsHtml(data) {
    const list = (data || []).filter((d) => num(d.value) > 0);
    if (!list.length) return '<div class="chart-empty"><span class="mi">bar_chart</span>Sem dados no período.</div>';
    const max = Math.max(...list.map((d) => num(d.value)), 1);
    return `<div class="h-bars">${list.map((d) => `<div class="h-row"><span class="h-name" title="${esc(d.label)}">${esc(d.label)}</span><div class="h-track"><div class="h-fill" style="width:${Math.max(2, Math.round((num(d.value) / max) * 100))}%"></div></div><span class="h-val">${esc(d.valueText ?? money(d.value))}</span></div>`).join('')}</div>`;
  }
  let chart3dSeq = 0;
  function shortMoney(v) {
    const n = num(v);
    if (n >= 1000000) return `R$ ${(n / 1000000).toFixed(1).replace('.', ',')} mi`;
    if (n >= 1000) return `R$ ${(n / 1000).toFixed(1).replace('.', ',')} mil`;
    return `R$ ${Math.round(n)}`;
  }
  function bars3dHtml(data, opts = {}) {
    const list = (data || []).filter((d) => d && d.label !== undefined);
    if (!list.length) return '<div class="chart-empty"><span class="mi">bar_chart</span>Sem dados no período.</div>';
    const W = 720, H = opts.height || 210, L = 34, R = 18, T = 34, B = opts.bottom || 50;
    const innerW = W - L - R, innerH = H - T - B, baseline = T + innerH;
    const max = Math.max(...list.map((d) => num(d.value)), 1);
    const slot = innerW / Math.max(list.length, 1);
    const barW = Math.min(opts.maxBarWidth || 62, slot * 0.5);
    const dx = list.length > 6 ? 3.5 : 6, dy = -Math.max(2.5, dx * 0.8);
    const gid = `b3d-${++chart3dSeq}`;
    const grid = [0, 0.5, 1].map((f) => {
      const gy = baseline - f * innerH;
      return `<line x1="${L}" y1="${gy.toFixed(1)}" x2="${W - R}" y2="${gy.toFixed(1)}" class="gc-grid"/>`;
    }).join('');
    const bars = list.map((d, i) => {
      const val = Math.max(0, num(d.value));
      const cx = L + slot * (i + 0.5);
      const bh = val > 0 ? Math.max(5, (val / max) * innerH) : 0;
      const x = cx - barW / 2, y = baseline - bh;
      const label = d.shortLabel ?? d.label;
      const full = d.fullLabel || d.label;
      const valText = d.valueText ?? fmtNum(val);
      const bar = val > 0 ? `
        <ellipse cx="${(cx + dx / 2).toFixed(1)}" cy="${(baseline + 3).toFixed(1)}" rx="${(barW * 0.58).toFixed(1)}" ry="4.5" class="b3d-shadow"/>
        <polygon points="${x.toFixed(1)},${y.toFixed(1)} ${(x + dx).toFixed(1)},${(y + dy).toFixed(1)} ${(x + barW + dx).toFixed(1)},${(y + dy).toFixed(1)} ${(x + barW).toFixed(1)},${y.toFixed(1)}" class="b3d-top"/>
        <polygon points="${(x + barW).toFixed(1)},${y.toFixed(1)} ${(x + barW + dx).toFixed(1)},${(y + dy).toFixed(1)} ${(x + barW + dx).toFixed(1)},${(baseline + dy).toFixed(1)} ${(x + barW).toFixed(1)},${baseline.toFixed(1)}" class="b3d-side"/>
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="url(#${gid})" class="b3d-front"><title>${esc(full)}: ${esc(valText)}</title></rect>
        <text x="${cx.toFixed(1)}" y="${(y + dy - 8).toFixed(1)}" text-anchor="middle" class="b3d-value">${esc(valText)}</text>` : '';
      return `<g class="b3d-group">${bar}<text x="${cx.toFixed(1)}" y="${(baseline + 20).toFixed(1)}" text-anchor="middle" class="b3d-label"><title>${esc(full)}</title>${esc(label)}</text></g>`;
    }).join('');
    return `<svg class="bars3d" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.ariaLabel || 'Gráfico de colunas 3D')}"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff9a5c"/><stop offset="0.5" stop-color="#f05400"/><stop offset="1" stop-color="#c43a06"/></linearGradient></defs>${grid}${bars}</svg>`;
  }
  function hbars3dHtml(data) {
    const list = (data || []).filter((d) => d && num(d.value) > 0);
    if (!list.length) return '<div class="chart-empty"><span class="mi">bar_chart</span>Sem dados no período.</div>';
    const W = 720, labelW = 152, valW = 154, rowH = 42, top = 12;
    const plotX = labelW + 4;
    const dx = 7, dy = -5;
    const plotW = W - plotX - valW - dx - 14;
    const H = top + list.length * rowH + 12;
    const max = Math.max(...list.map((d) => num(d.value)), 1);
    const gid = `hb3d-${++chart3dSeq}`;
    const rows = list.map((d, i) => {
      const y = top + i * rowH + 14;
      const w = Math.max(8, (num(d.value) / max) * plotW);
      const valText = d.valueText ?? money(d.value);
      const label = d.shortLabel ?? shortText(d.label, 21);
      return `<g class="hb3d-item">
        <title>${esc(d.label)}: ${esc(valText)}</title>
        <text x="0" y="${(y + 11).toFixed(1)}" class="hb3d-name">${esc(label)}</text>
        <rect x="${plotX}" y="${y}" width="${(plotW + dx).toFixed(1)}" height="14" rx="4" class="hb3d-track"/>
        <polygon points="${plotX},${y} ${plotX + dx},${y + dy} ${(plotX + w + dx).toFixed(1)},${y + dy} ${(plotX + w).toFixed(1)},${y}" class="hb3d-top"/>
        <polygon points="${(plotX + w).toFixed(1)},${y} ${(plotX + w + dx).toFixed(1)},${y + dy} ${(plotX + w + dx).toFixed(1)},${y + 14 + dy} ${(plotX + w).toFixed(1)},${y + 14}" class="hb3d-side"/>
        <rect x="${plotX}" y="${y}" width="${w.toFixed(1)}" height="14" rx="2.5" fill="url(#${gid})" class="hb3d-front"/>
        <text x="${W - 2}" y="${(y + 11).toFixed(1)}" text-anchor="end" class="hb3d-val">${esc(valText)}</text>
      </g>`;
    }).join('');
    return `<svg class="hbars3d" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de barras 3D"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff9a5c"/><stop offset="0.5" stop-color="#f05400"/><stop offset="1" stop-color="#c43a06"/></linearGradient></defs>${rows}</svg>`;
  }
  function growthChartHtml(series) {
    const list = (series || []).filter(Boolean);
    if (!list.length || !list.some((d) => num(d.cumulative) > 0)) return '<div class="chart-empty"><span class="mi">show_chart</span>Sem valores recebidos no período.</div>';
    const W = 720, H = 250, L = 56, R = 18, T = 28, B = 36;
    const innerW = W - L - R, innerH = H - T - B, baseline = T + innerH;
    const max = Math.max(...list.map((d) => Math.max(num(d.value), num(d.cumulative))), 1);
    const x = (i) => (list.length === 1 ? L + innerW / 2 : L + (i / (list.length - 1)) * innerW);
    const y = (v) => T + innerH - (num(v) / max) * innerH;
    const slot = innerW / Math.max(list.length, 1);
    const barW = Math.min(24, Math.max(5, slot * 0.55));
    const dx = list.length > 16 ? 2.4 : 4.5, dy = -Math.max(1.8, dx * 0.8);
    const gid = `g3d-${++chart3dSeq}`;
    const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const gy = baseline - f * innerH;
      return `<line x1="${L}" y1="${gy.toFixed(1)}" x2="${W - R}" y2="${gy.toFixed(1)}" class="gc-grid"/><text x="${L - 8}" y="${(gy + 3).toFixed(1)}" class="gc-axis" text-anchor="end">${esc(shortMoney(max * f))}</text>`;
    }).join('');
    const bars = list.map((d, i) => {
      const val = Math.max(0, num(d.value));
      if (val <= 0) return '';
      const cx = x(i), bh = Math.max(4, (val / max) * innerH);
      const bx = cx - barW / 2, by = baseline - bh;
      return `<g class="gc-bar3d"><polygon points="${bx.toFixed(1)},${by.toFixed(1)} ${(bx + dx).toFixed(1)},${(by + dy).toFixed(1)} ${(bx + barW + dx).toFixed(1)},${(by + dy).toFixed(1)} ${(bx + barW).toFixed(1)},${by.toFixed(1)}" class="b3d-top"/><polygon points="${(bx + barW).toFixed(1)},${by.toFixed(1)} ${(bx + barW + dx).toFixed(1)},${(by + dy).toFixed(1)} ${(bx + barW + dx).toFixed(1)},${(baseline + dy).toFixed(1)} ${(bx + barW).toFixed(1)},${baseline.toFixed(1)}" class="b3d-side"/><rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="url(#${gid})" class="b3d-front"><title>${esc(d.label)}: recebido ${esc(money(d.value))}</title></rect></g>`;
    }).join('');
    const pts = list.map((d, i) => `${x(i).toFixed(1)},${y(d.cumulative).toFixed(1)}`).join(' ');
    const dots = list.map((d, i) => {
      const cx = x(i), cy = y(d.cumulative);
      return `<g class="gc-dot3d"><circle cx="${(cx + 1.4).toFixed(1)}" cy="${(cy + 2.2).toFixed(1)}" r="4.6" class="gc-dot-shadow"/><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.2" class="gc-dot"/><circle cx="${(cx - 1.3).toFixed(1)}" cy="${(cy - 1.4).toFixed(1)}" r="1.4" class="gc-dot-shine"/><title>${esc(d.label)}: acumulado ${esc(money(d.cumulative))}</title></g>`;
    }).join('');
    const step = Math.max(1, Math.ceil(list.length / 12));
    const labels = list.map((d, i) => (i % step === 0 || i === list.length - 1) ? `<text x="${x(i).toFixed(1)}" y="${H - 10}" class="gc-axis" text-anchor="middle">${esc(d.label)}</text>` : '').join('');
    return `<div class="growth-wrap"><svg class="growth-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Crescimento do valor recebido em 3D"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff9a5c"/><stop offset="0.5" stop-color="#f05400"/><stop offset="1" stop-color="#c43a06"/></linearGradient></defs>${grid}${bars}<polyline points="${pts}" class="gc-line-shadow" transform="translate(2,3)"/><polyline points="${pts}" class="gc-line"/>${dots}${labels}</svg><div class="growth-legend"><span><i class="lg-bar"></i>Recebido no período (3D)</span><span><i class="lg-line"></i>Acumulado (crescimento)</span></div></div>`;
  }
  function brasilMapHtml(points) {
    const M = window.DAGGO_BRASIL_MAPA;
    if (!M || !M.states) return '<div class="chart-empty"><span class="mi">public</span>Mapa do Brasil indisponível no momento.</div>';
    const list = Array.isArray(points) ? points : [];
    const ufs = new Set(list.map((p) => String(p.uf || '').toUpperCase()).filter(Boolean));
    const entries = Object.entries(M.states);
    const extrude = entries.map(([uf, d]) => `<path d="${d}" class="br-state${ufs.has(String(uf).toUpperCase()) ? ' has-sales' : ''}"/>`).join('');
    const paths = entries.map(([uf, d]) => { const has = ufs.has(String(uf).toUpperCase()); return `<path d="${d}" class="br-state${has ? ' has-sales' : ''}" data-uf="${esc(uf)}"><title>${esc(uf)}${has ? ' — vendas registradas' : ''}</title></path>`; }).join('');
    const b = M.bounds || { lonMin: -74, lonMax: -34, latMin: -34, latMax: 6 };
    const sx = 580 / Math.max(1, num(b.lonMax) - num(b.lonMin));
    const sy = 580 / Math.max(1, num(b.latMax) - num(b.latMin));
    const markers = list.map((p) => {
      if (!Array.isArray(p.coord) || !p.coord.length) return '';
      const lat = num(p.coord[0]), lon = num(p.coord[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '';
      const mx = 10 + (lon - num(b.lonMin)) * sx;
      const my = 10 + (num(b.latMax) - lat) * sy;
      const r = 4.5 + Math.min(7, Math.sqrt(Math.max(1, num(p.qtd))) * 2.2);
      return `<g class="br-marker"><ellipse cx="${(mx + 2.5).toFixed(1)}" cy="${(my + r * 0.8).toFixed(1)}" rx="${(r * 0.8).toFixed(1)}" ry="${(r * 0.32).toFixed(1)}" class="br-pin-shadow"/><circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="${(r + 2).toFixed(1)}" class="br-pulse"/><circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="${Math.max(3.2, r - 1.5).toFixed(1)}" fill="url(#brPinGrad)" class="br-dot"><title>${esc(p.label)}: ${esc(p.qtdText || `${p.qtd} venda(s)`)} · ${esc(money(p.total))}</title></circle><circle cx="${(mx - r * 0.26).toFixed(1)}" cy="${(my - r * 0.3).toFixed(1)}" r="${Math.max(1, r * 0.22).toFixed(1)}" class="br-pin-shine"/></g>`;
    }).join('');
    const noCoord = list.filter((p) => !Array.isArray(p.coord) || !p.coord.length).length;
    return `<div class="brasil-map-wrap"><svg class="brasil-map" viewBox="${esc(M.viewBox || '0 0 600 600')}" role="img" aria-label="Mapa do Brasil em 3D com as cidades onde já vendemos"><defs><linearGradient id="brStateBase" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf3ee"/><stop offset="1" stop-color="#d9c0b1"/></linearGradient><linearGradient id="brStateSales" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb37d"/><stop offset="0.55" stop-color="#f05400"/><stop offset="1" stop-color="#9c2908"/></linearGradient><radialGradient id="brPinGrad" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#ffd1ae"/><stop offset="0.45" stop-color="#f05400"/><stop offset="1" stop-color="#8e2206"/></radialGradient></defs><g class="br-extrude" transform="translate(5,6)">${extrude}</g><g class="br-body">${paths}</g>${markers}</svg></div>${noCoord ? `<div class="ph-note" style="text-align:center">${noCoord} cidade(s) sem localização no mapa.</div>` : ''}`;
  }

  function podium3dHtml(items) {
    const list = (items || []).filter((it) => it && num(it.value) > 0).slice(0, 4);
    if (!list.length) return '';
    const max = Math.max(...list.map((it) => num(it.value)), 1);
    return `<div class="podium3d">${list.map((it, idx) => {
      const h = 42 + Math.round((num(it.value) / max) * 90);
      return `<div class="pd-col${idx === 0 ? ' pd-first' : ''}">
        <span class="pd-value">${esc(it.valueText ?? fmtNum(it.value))}</span>
        <div class="pd-bar" style="height:${h}px"><span class="pd-shine"></span></div>
        <div class="pd-name" title="${esc(it.fullLabel || it.label)}">${esc(it.label)}</div>
      </div>`;
    }).join('')}</div>`;
  }
  function hbarsProHtml(data) {
    const list = (data || []).filter((d) => d && num(d.value) > 0);
    if (!list.length) return '<div class="chart-empty"><span class="mi">bar_chart</span>Sem dados no período.</div>';
    const max = Math.max(...list.map((d) => num(d.value)), 1);
    return `<div class="hbars3d">${list.map((d, i) => {
      const pct = Math.max(6, Math.round((num(d.value) / max) * 94));
      const sub = d.subText ? `<small>${esc(d.subText)}</small>` : '';
      return `<div class="hb3d-row">
        <div class="hb3d-head">
          <span class="hb3d-name" title="${esc(d.label)}"><i class="hb3d-rank">${i + 1}</i>${esc(d.label)}</span>
          <span class="hb3d-val">${esc(d.valueText ?? money(d.value))}${sub}</span>
        </div>
        <div class="hb3d-track"><div class="hb3d-bar" style="width:${pct}%"><span class="hb3d-gloss"></span></div></div>
      </div>`;
    }).join('')}</div>`;
  }
  function glowBarsProHtml(data, opts = {}) {
    const all = (data || []).filter((d) => d && num(d.value) > 0);
    if (!all.length) return '<div class="chart-empty"><span class="mi">location_on</span>Sem cidades com vendas no período.</div>';
    const list = all.slice(0, 10);
    const max = Math.max(...list.map((d) => num(d.value)), 1);
    const total = all.reduce((a, d) => a + num(d.value), 0) || 1;
    const periodTxt = opts.periodLabel ? (opts.periodLabel === 'todo o histórico' ? 'em todo o histórico' : `nos ${opts.periodLabel}`) : 'no período';
    return `<div class="gbars">${list.map((d, i) => {
      const val = num(d.value);
      const pct = Math.max(8, Math.min(88, Math.round((val / max) * 88)));
      const share = Math.max(1, Math.round((val / total) * 100));
      const sub = d.subText ? `<small>${esc(d.subText)}</small>` : '';
      return `<div class="gb-row">
        <div class="gb-head">
          <span class="gb-name"><i class="gb-rank">${i + 1}</i>${esc(d.label)}</span>
          <span class="gb-val">${esc(d.valueText ?? money(val))}${sub}</span>
        </div>
        <div class="gb-track"><div class="gb-rail">
          <div class="gb-fill" style="width:${pct}%"><span class="gb-gloss"></span></div>
          <span class="gb-badge" style="left:${pct}%" title="${share}% do total do período">${share}%</span>
        </div></div>
      </div>`;
    }).join('')}</div>
    <div class="qbars-foot"><p class="qbars-desc">Participação de cada cidade no total vendido ${esc(periodTxt)}, ordenadas pelo valor.</p><div class="qbars-total"><span class="mi">payments</span><span><strong>${esc(money(total))}</strong> em ${all.length} cidade(s)</span></div></div>`;
  }
  function qtyBarsProHtml(data, opts = {}) {
    const list = (data || []).filter((d) => d && num(d.value) > 0).slice(0, 10);
    if (!list.length) return '<div class="chart-empty"><span class="mi">inventory_2</span>Sem dados no período.</div>';
    const W = 680, H = 382, L = 48, R = 18, T = 46, B = 120;
    const innerW = W - L - R, innerH = H - T - B, baseline = T + innerH;
    const maxVal = Math.max(...list.map((d) => num(d.value)), 1);
    const target = maxVal / 4;
    const pow = Math.pow(10, Math.floor(Math.log10(Math.max(target, 1e-9))));
    const rawStep = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= target) || target;
    const tickStep = Math.max(1, Number.isInteger(rawStep) ? rawStep : Math.ceil(rawStep));
    const axisMax = Math.max(tickStep, Math.ceil(maxVal / tickStep) * tickStep);
    const ticks = [];
    for (let v = 0; v <= axisMax + 1e-9; v += tickStep) ticks.push(v);
    const y = (v) => baseline - (num(v) / axisMax) * innerH;
    const n = list.length;
    const slot = innerW / n;
    const compact = slot < 100;
    const bw = Math.min(58, Math.max(14, slot * (n > 5 ? 0.56 : 0.58)));
    const seq = ++chart3dSeq;
    const p = `qb${seq}`;
    const c = { base: '#f05400', light: '#ffb37d', dark: '#7a1f03', cap: '#ffc08e' };
    const defs = list.map((d, i) => {
      return `<linearGradient id="${p}-b${i}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c.dark}"/><stop offset="0.2" stop-color="${c.light}"/><stop offset="0.48" stop-color="${c.base}"/><stop offset="0.82" stop-color="${c.dark}"/><stop offset="1" stop-color="${c.dark}"/></linearGradient>
        <linearGradient id="${p}-r${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.light}" stop-opacity="0.42"/><stop offset="1" stop-color="${c.base}" stop-opacity="0"/></linearGradient>`;
    }).join('');
    const grid = ticks.map((t) => {
      const gy = y(t);
      return `<line x1="${L}" y1="${gy.toFixed(1)}" x2="${W - R}" y2="${gy.toFixed(1)}" class="q3d-grid"/><text x="${L - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" class="q3d-axis">${esc(fmtNum(t))}</text>`;
    }).join('');
    const maxChars = compact ? 10 : 16;
    const bars = list.map((d, i) => {
      const cx = L + slot * (i + 0.5);
      const val = num(d.value);
      const bh = Math.max(6, (val / axisMax) * innerH);
      const topY = baseline - bh;
      const x0 = cx - bw / 2;
      const ry = Math.min(6, bw * 0.18);
      const reflH = Math.min(bh * 0.55, 40);
      const name = String(d.label || '');
      const words = name.split(/\s+/);
      const lines = [];
      let cur = '';
      for (const w of words) {
        if (lines.length >= 3) break;
        const word = w.length > maxChars ? w.slice(0, maxChars - 1) + '…' : w;
        const cand = cur ? `${cur} ${word}` : word;
        if (cand.length > maxChars && cur) { lines.push(cur); cur = word; } else cur = cand;
      }
      if (cur && lines.length < 3) lines.push(cur);
      if (!lines.length) lines.push('/');
      if (lines.length === 1 && name.length > maxChars) lines[0] = lines[0].slice(0, maxChars - 1) + '…';
      const nameSvg = lines.map((ln, li) => `<text x="${cx.toFixed(1)}" y="${(baseline + 60 + li * 13).toFixed(1)}" text-anchor="middle" class="q3d-name${compact ? ' q3d-name-sm' : ''}">${esc(ln)}</text>`).join('');
      return `<g class="q3d-bar">
        <title>${esc(name)}: ${esc(fmtNum(val))} un.</title>
        <rect x="${x0.toFixed(1)}" y="${(baseline + 5).toFixed(1)}" width="${bw.toFixed(1)}" height="${reflH.toFixed(1)}" rx="${(bw * 0.18).toFixed(1)}" fill="url(#${p}-r${i})" class="q3d-refl"/>
        <ellipse cx="${cx.toFixed(1)}" cy="${baseline.toFixed(1)}" rx="${(bw / 2).toFixed(1)}" ry="${ry.toFixed(1)}" fill="${c.dark}"/>
        <rect x="${x0.toFixed(1)}" y="${topY.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="url(#${p}-b${i})"/>
        <ellipse cx="${cx.toFixed(1)}" cy="${topY.toFixed(1)}" rx="${(bw / 2).toFixed(1)}" ry="${ry.toFixed(1)}" fill="${c.cap}"/>
        <ellipse cx="${(cx - bw * 0.16).toFixed(1)}" cy="${(topY - ry * 0.18).toFixed(1)}" rx="${(bw * 0.18).toFixed(1)}" ry="${(ry * 0.3).toFixed(1)}" fill="rgba(255,255,255,.38)"/>
        <text x="${cx.toFixed(1)}" y="${(topY - ry - 9).toFixed(1)}" text-anchor="middle" class="q3d-val${compact ? ' q3d-val-sm' : ''}" fill="#ffb37d">${esc(fmtNum(val))} un.</text>
        ${nameSvg}
      </g>`;
    }).join('');
    const totalTxt = opts.total === undefined ? '' : `<div class="qbars-total"><span class="mi">shopping_bag</span><span><strong>${esc(fmtNum(opts.total))}</strong> produtos vendidos no período</span></div>`;
    const descTxt = opts.periodLabel ? `Ranking dos ${n} produtos mais vendidos ${opts.periodLabel === 'todo o histórico' ? 'de todo o histórico' : `nos ${opts.periodLabel}`}, ordenados pela quantidade de unidades vendidas.` : `Ranking dos ${n} produtos mais vendidos no período, ordenados pela quantidade de unidades vendidas.`;
    return `<div class="qbars-wrap"><svg class="qbars3d" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Top ${n} produtos mais vendidos por quantidade">
      <defs>${defs}</defs>
      ${grid}
      ${bars}
    </svg>
    <div class="qbars-foot"><p class="qbars-desc">${esc(descTxt)}</p>${totalTxt}</div></div>`;
  }
  function growthProHtml(series) {
    const list = (series || []).filter(Boolean);
    if (!list.length || !list.some((d) => num(d.cumulative) > 0)) return '<div class="chart-empty"><span class="mi">show_chart</span>Sem valores recebidos no período.</div>';
    const W = 900, H = 380, L = 66, R = 48, T = 42, B = 50;
    const innerW = W - L - R, innerH = H - T - B, baseline = T + innerH;
    const max = Math.max(...list.map((d) => Math.max(num(d.value), num(d.cumulative))), 1);
    const x = (i) => (list.length === 1 ? L + innerW / 2 : L + (i / (list.length - 1)) * innerW);
    const y = (v) => T + innerH - (num(v) / max) * innerH;
    const slot = innerW / Math.max(list.length, 1);
    const barW = Math.min(20, Math.max(5, slot * 0.36));
    const dx = Math.min(4.5, Math.max(1.6, slot * 0.12)), dy = -Math.max(1.4, dx * 0.72);
    const seq = ++chart3dSeq;
    const p = `gp${seq}`;
    const gid = `${p}-bar`, areaId = `${p}-area`, lineId = `${p}-line`, bgId = `${p}-bg`, glowId = `${p}-glow`, haloId = `${p}-halo`, blurId = `${p}-blur`;
    const allPts = list.map((d, i) => ({ x: x(i), y: y(d.cumulative), d }));
    const firstActive = Math.max(0, allPts.findIndex((pt) => num(pt.d.cumulative) > 0));
    const pts = allPts.slice(firstActive > 0 ? firstActive - 1 : 0);
    const end = pts[pts.length - 1];
    const prev = pts.length > 1 ? pts[pts.length - 2] : { x: end.x - 1, y: end.y + 1 };
    let ang = Math.atan2(end.y - prev.y, end.x - prev.x);
    if (!Number.isFinite(ang) || Math.hypot(end.x - prev.x, end.y - prev.y) < 2) ang = -Math.PI / 4;
    const dirX = Math.cos(ang), dirY = Math.sin(ang);
    const perpX = -dirY, perpY = dirX;
    const tipLen = 16, tipW = 7;
    const tipX = Math.min(W - 18, Math.max(L + 12, end.x + dirX * tipLen));
    const tipY = Math.max(16, end.y + dirY * tipLen);
    const baseX = tipX - dirX * (tipLen + 2), baseY = tipY - dirY * (tipLen + 2);
    const arrowPts = `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(baseX + perpX * tipW).toFixed(1)},${(baseY + perpY * tipW).toFixed(1)} ${(baseX - perpX * tipW).toFixed(1)},${(baseY - perpY * tipW).toFixed(1)}`;

    // fundo escuro com brilho quente (mesma atmosfera da imagem de referência)
    const streaks = Array.from({ length: 18 }, (_, i) => {
      const sx = 14 + ((i * 71) % (W - 34));
      const sw = i % 5 === 0 ? 5 : 2;
      const op = 0.035 + ((i * 11) % 7) * 0.015;
      return `<rect x="${sx}" y="0" width="${sw}" height="${H}" fill="url(#${p}-streak)" opacity="${op.toFixed(3)}"/>`;
    }).join('');
    const beams = [0.24, 0.52, 0.76, 0.9].map((f, i) =>
      `<rect x="${(W * f).toFixed(1)}" y="0" width="${9 + (i % 2) * 6}" height="${H}" fill="url(#${p}-streak)" opacity="${(0.08 + i * 0.025).toFixed(3)}" filter="url(#${blurId})"/>`
    ).join('');
    // barras de volume discretas na base
    const hedge = Array.from({ length: 64 }, (_, i) => {
      const hx = L - 22 + (i / 63) * (innerW + 44);
      const wave = 0.2 + 0.34 * Math.abs(Math.sin(i * 1.37)) + 0.46 * Math.abs(Math.sin(i * 0.41 + 0.8));
      const hh = 8 + wave * 58;
      const op = 0.05 + 0.24 * Math.abs(Math.sin(i * 0.9 + 0.3)) * (0.3 + 0.7 * (i / 63));
      return `<rect x="${hx.toFixed(1)}" y="${(baseline - hh).toFixed(1)}" width="${i % 6 === 0 ? 4 : (i % 4 === 0 ? 3 : 2)}" height="${hh.toFixed(1)}" rx="1.2" fill="url(#${p}-vol)" opacity="${op.toFixed(3)}"/>`;
    }).join('');
    const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const gy = baseline - f * innerH;
      return `<line x1="${L}" y1="${gy.toFixed(1)}" x2="${W - R}" y2="${gy.toFixed(1)}" class="g3d-grid-line${f === 0 ? ' g3d-base' : ''}"/><text x="${L - 12}" y="${(gy + 3.5).toFixed(1)}" class="g3d-axis" text-anchor="end">${esc(shortMoney(max * f))}</text>`;
    }).join('');
    const vgrid = Array.from({ length: 9 }, (_, i) => {
      const gx = L + (innerW / 8) * i;
      return `<line x1="${gx.toFixed(1)}" y1="${T}" x2="${gx.toFixed(1)}" y2="${baseline}" class="g3d-grid-line g3d-vline"/>`;
    }).join('');
    const linePts = pts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
    const areaPath = pts.length > 1
      ? `<path d="M${pts[0].x.toFixed(1)},${baseline.toFixed(1)} L${pts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' L')} L${pts[pts.length - 1].x.toFixed(1)},${baseline.toFixed(1)} Z" fill="url(#${areaId})" class="g3d-area"/>`
      : '';
    let trend = '';
    if (list.length > 2) {
      const n = list.length;
      const sumX = (n * (n - 1)) / 2;
      const sumY = list.reduce((a, d) => a + num(d.cumulative), 0);
      const sumXY = list.reduce((a, d, i) => a + i * num(d.cumulative), 0);
      const sumXX = list.reduce((a, _d, i) => a + i * i, 0);
      const den = n * sumXX - sumX * sumX;
      if (den) {
        const m = (n * sumXY - sumX * sumY) / den;
        const b = (sumY - m * sumX) / n;
        const ty1 = y(Math.max(0, b));
        const ty2 = y(Math.max(0, m * (n - 1) + b));
        trend = `<line x1="${x(0).toFixed(1)}" y1="${ty1.toFixed(1)}" x2="${x(n - 1).toFixed(1)}" y2="${ty2.toFixed(1)}" class="g3d-trend"/>`;
      }
    }
    // selos com seta ↗ e etiquetas de valor ao longo da linha (como na referência)
    const marked = pts.map((pt, i) => ({ pt, i })).filter((o) => num(o.pt.d.value) > 0).slice(-3);
    const badges = marked.map(({ pt }) => {
      const bx = Math.max(L + 18, Math.min(W - R - 18, pt.x + 16));
      const by = Math.max(T + 20, Math.min(baseline - 14, pt.y + 30));
      const chipLabel = money(pt.d.cumulative);
      const cw = Math.max(64, chipLabel.length * 6.2 + 18);
      let cx = bx + 18;
      if (cx + cw > W - 18) cx = bx - cw - 18;
      if (cx < 12) cx = 12;
      const cy = Math.max(8, Math.min(H - 32, by - 10.5));
      return `<g class="g3d-chip-wrap"><title>${esc(pt.d.label)}: recebido ${esc(money(pt.d.value))} • acumulado ${esc(chipLabel)}</title><rect x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" width="${cw.toFixed(1)}" height="21" rx="6" class="g3d-chip"/><text x="${(cx + cw / 2).toFixed(1)}" y="${(cy + 14.2).toFixed(1)}" text-anchor="middle" class="g3d-chip-text">${esc(chipLabel)}</text></g>`;
    }).join('');
    const endPoint = `<g class="g3d-end-point" transform="translate(${end.x.toFixed(1)},${end.y.toFixed(1)})">
      <circle r="26" fill="url(#${haloId})" class="g3d-end-halo"/>
      <circle r="7" class="g3d-point-glow"/>
      <circle r="3.2" class="g3d-point-core"/>
      <circle cx="-1" cy="-1" r="1.05" class="g3d-point-shine"/>
    </g>`;
    const step = Math.max(1, Math.ceil(list.length / 8));
    const labels = list.map((d, i) => {
      const isLast = i === list.length - 1;
      if (i % step !== 0 && !isLast) return '';
      if (!isLast && (list.length - 1 - i) < step && i % step === 0 && i !== 0) return '';
      return `<text x="${x(i).toFixed(1)}" y="${H - 14}" class="g3d-axis" text-anchor="middle">${esc(d.label)}</text>`;
    }).join('');
    return `<div class="growth-wrap">
      <svg class="growth-chart growth-futuristic" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Gráfico futurista do valor recebido com seta de crescimento">
        <defs>
          <linearGradient id="${bgId}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#060505"/><stop offset="0.42" stop-color="#0f0b09"/><stop offset="1" stop-color="#20130b"/></linearGradient>
          <radialGradient id="${p}-glowbg" cx="76%" cy="54%" r="70%"><stop offset="0" stop-color="#f97316" stop-opacity="0.34"/><stop offset="0.42" stop-color="#e64a0f" stop-opacity="0.14"/><stop offset="1" stop-color="#f05400" stop-opacity="0"/></radialGradient>
          <radialGradient id="${p}-glowbg2" cx="10%" cy="90%" r="62%"><stop offset="0" stop-color="#b3260a" stop-opacity="0.22"/><stop offset="1" stop-color="#b3260a" stop-opacity="0"/></radialGradient>
          <linearGradient id="${p}-streak" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb37d" stop-opacity="0"/><stop offset="0.34" stop-color="#ff8a2a" stop-opacity="0.8"/><stop offset="0.72" stop-color="#f05400" stop-opacity="0.45"/><stop offset="1" stop-color="#f05400" stop-opacity="0"/></linearGradient>
          <linearGradient id="${p}-vol" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd0a8" stop-opacity="0"/><stop offset="0.3" stop-color="#ff9a4d" stop-opacity="0.95"/><stop offset="0.75" stop-color="#f05400" stop-opacity="0.8"/><stop offset="1" stop-color="#b3260a" stop-opacity="0.15"/></linearGradient>
          <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd0a8"/><stop offset="0.35" stop-color="#ff8a3d"/><stop offset="0.72" stop-color="#f05400"/><stop offset="1" stop-color="#b3260a"/></linearGradient>
          <linearGradient id="${areaId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff8a2a" stop-opacity="0.32"/><stop offset="0.55" stop-color="#f05400" stop-opacity="0.10"/><stop offset="1" stop-color="#f05400" stop-opacity="0"/></linearGradient>
          <linearGradient id="${lineId}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffb37d"/><stop offset="0.45" stop-color="#ff8a2a"/><stop offset="0.8" stop-color="#f97316"/><stop offset="1" stop-color="#ffe1c7"/></linearGradient>
          <radialGradient id="${haloId}" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff3e6" stop-opacity="0.9"/><stop offset="0.25" stop-color="#ffb37d" stop-opacity="0.6"/><stop offset="0.55" stop-color="#f97316" stop-opacity="0.24"/><stop offset="1" stop-color="#f97316" stop-opacity="0"/></radialGradient>
          <filter id="${glowId}" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="4.5" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
          <filter id="${blurId}" x="-30%" y="-10%" width="160%" height="120%"><feGaussianBlur stdDeviation="7"/></filter>
        </defs>
        <rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="url(#${bgId})"/>
        <rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="url(#${p}-glowbg)"/>
        <rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="url(#${p}-glowbg2)"/>
        ${streaks}${beams}
        ${vgrid}${grid}
        ${hedge}
        ${areaPath}
        ${trend}
        <polyline points="${linePts}" class="g3d-line-halo" filter="url(#${glowId})"/>
        <polyline points="${linePts}" class="g3d-line-glow" filter="url(#${glowId})"/>
        <polyline points="${linePts}" class="g3d-line" stroke="url(#${lineId})"/>
        <polyline points="${linePts}" class="g3d-line-core"/>
        ${endPoint}
        ${badges}
        ${labels}
      </svg>
      <div class="growth-legend"><span><i class="lg-line"></i>Acumulado (crescimento)</span><span><i class="lg-trend"></i>Tendência</span></div>
    </div>`;
  }
  function brasilMapProHtml(points, opts = {}) {
    const M = window.DAGGO_BRASIL_MAPA;
    if (!M || !M.states) return '<div class="chart-empty"><span class="mi">public</span>Mapa do Brasil indisponível no momento.</div>';
    const allPoints = Array.isArray(points) ? points : [];
    const list = allPoints.filter((p) => Array.isArray(p.coord) && p.coord.length);
    const entries = Object.entries(M.states);
    const extrude = entries.map(([, d]) => `<path d="${d}" class="br-state"/>`).join('');
    const paths = entries.map(([uf, d]) => `<path d="${d}" class="br-state" data-uf="${esc(uf)}"/>`).join('');
    const b = M.bounds || { lonMin: -74, lonMax: -34, latMin: -34, latMax: 6 };
    const sx = 580 / Math.max(1, num(b.lonMax) - num(b.lonMin));
    const sy = 580 / Math.max(1, num(b.latMax) - num(b.latMin));
    const project = (coord) => ({ x: 10 + (num(coord[1]) - num(b.lonMin)) * sx, y: 10 + (num(b.latMax) - num(coord[0])) * sy });
    const ordered = list.slice().sort((a, c) => num(a.clients ?? a.qtd ?? 1) - num(c.clients ?? c.qtd ?? 1));
    const markers = ordered.map((p) => {
      const lat = num(p.coord[0]), lon = num(p.coord[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '';
      const pos = project(p.coord);
      const clients = Math.max(1, num(p.clients ?? p.qtd ?? 1));
      const r = 7 + Math.min(10, Math.sqrt(clients) * 3);
      const aria = `${p.label}: ${clients} cliente(s) • ${num(p.qtd || 0)} venda(s) • ${money(p.total || 0)}`;
      return `<g class="br-marker br-city-marker" data-map-city="1" data-kind="city" data-label="${esc(p.label)}" data-clients="${clients}" data-sales="${num(p.qtd || 0)}" data-total="${esc(money(p.total || 0))}" tabindex="0" role="button" aria-label="${esc(aria)}">
        <circle cx="${pos.x.toFixed(1)}" cy="${pos.y.toFixed(1)}" r="${(r + 6).toFixed(1)}" class="br-halo"/>
        <ellipse cx="${(pos.x + 1.5).toFixed(1)}" cy="${(pos.y + r * 0.82).toFixed(1)}" rx="${(r * 0.72).toFixed(1)}" ry="${(r * 0.28).toFixed(1)}" class="br-pin-shadow"/>
        <circle cx="${pos.x.toFixed(1)}" cy="${pos.y.toFixed(1)}" r="${r.toFixed(1)}" fill="url(#brCityGrad)" class="br-dot"/>
        <circle cx="${(pos.x - r * 0.3).toFixed(1)}" cy="${(pos.y - r * 0.32).toFixed(1)}" r="${Math.max(1.2, r * 0.26).toFixed(1)}" class="br-dot-shine"/>
      </g>`;
    }).join('');
    let factoryMarker = '';
    const f = opts.factory;
    if (f && Array.isArray(f.coord) && f.coord.length) {
      const fp = project(f.coord);
      let fx = fp.x, fy = fp.y - 8;
      const near = list.some((p) => { const q = project(p.coord); return Math.hypot(q.x - fx, q.y - fy) < 17; });
      if (near) { fx += 16; fy -= 6; }
      factoryMarker = `<g class="br-marker br-factory-marker" data-map-city="1" data-kind="factory" data-label="${esc(f.label || 'Fábrica Daggo')}" data-address="${esc(f.address || '')}" tabindex="0" role="button" aria-label="${esc((f.label || 'Fábrica Daggo') + ': ' + (f.address || ''))}">
        <ellipse cx="${(fx + 2).toFixed(1)}" cy="${(fy + 13).toFixed(1)}" rx="9" ry="3.5" class="br-pin-shadow"/>
        <circle cx="${(fx + 1.5).toFixed(1)}" cy="${(fy + 2.5).toFixed(1)}" r="15" class="br-factory-shadow"/>
        <circle cx="${fx.toFixed(1)}" cy="${fy.toFixed(1)}" r="14.5" fill="url(#brFactoryGrad)" class="br-factory-dot"/>
        <path d="M${(fx - 6.5).toFixed(1)},${(fy + 5).toFixed(1)} L${(fx - 6.5).toFixed(1)},${(fy - 1).toFixed(1)} L${(fx - 2).toFixed(1)},${(fy + 1).toFixed(1)} L${(fx - 2).toFixed(1)},${(fy - 3).toFixed(1)} L${(fx + 2).toFixed(1)},${(fy).toFixed(1)} L${(fx + 2).toFixed(1)},${(fy - 4.5).toFixed(1)} L${(fx + 6).toFixed(1)},${(fy - 4.5).toFixed(1)} L${(fx + 6).toFixed(1)},${(fy + 5).toFixed(1)} Z" class="br-factory-icon"/>
        <text x="${fx.toFixed(1)}" y="${(fy + 26).toFixed(1)}" text-anchor="middle" class="br-factory-label">Fábrica</text>
      </g>`;
    }
    const noCoord = allPoints.filter((p) => !Array.isArray(p.coord) || !p.coord.length).length;
    return `<div class="brasil-map-wrap">
      <div class="brasil-map-stage" id="brasilMapStage">
        <svg class="brasil-map" viewBox="${esc(M.viewBox || '0 0 600 600')}" role="img" aria-label="Mapa do Brasil com as cidades onde já vendemos e a fábrica">
          <defs>
            <linearGradient id="brStateBase" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf5f0"/><stop offset="1" stop-color="#e6d4c8"/></linearGradient>
            <radialGradient id="brCityGrad" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#ffd8b8"/><stop offset="0.48" stop-color="#f05400"/><stop offset="1" stop-color="#9c2908"/></radialGradient>
            <radialGradient id="brFactoryGrad" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#5f6f7a"/><stop offset="0.5" stop-color="#2f3b45"/><stop offset="1" stop-color="#111820"/></radialGradient>
          </defs>
          <g class="br-extrude" transform="translate(4,5)" aria-hidden="true">${extrude}</g>
          <g class="br-body">${paths}</g>
          ${markers}
          ${factoryMarker}
        </svg>
        <div class="map-tip" aria-hidden="true"></div>
      </div>
      <div class="map-legend"><span><i class="lg-city"></i>Cidades com vendas</span><span><i class="lg-factory"></i>Fábrica Daggo</span></div>
      <div class="map-hint">Toque ou passe o mouse nas bolinhas para ver a cidade e quantos clientes ela tem.</div>
    </div>${noCoord ? `<div class="ph-note" style="text-align:center">${noCoord} cidade(s) sem localização no mapa.</div>` : ''}`;
  }
  function wireMapTips(root) {
    const stage = root.querySelector('.brasil-map-stage');
    if (!stage) return;
    const tip = stage.querySelector('.map-tip');
    if (!tip) return;
    let pinned = null;
    const showTip = (el) => {
      const kind = el.getAttribute('data-kind');
      if (kind === 'factory') {
        tip.innerHTML = `<strong>${esc(el.getAttribute('data-label') || 'Fábrica Daggo')}</strong><span>${esc(el.getAttribute('data-address') || '')}</span>`;
      } else {
        const clients = Number(el.getAttribute('data-clients') || 0);
        const sales = Number(el.getAttribute('data-sales') || 0);
        const total = el.getAttribute('data-total') || '';
        tip.innerHTML = `<strong>${esc(el.getAttribute('data-label') || '')}</strong><span>${clients} cliente${clients === 1 ? '' : 's'} • ${sales} venda${sales === 1 ? '' : 's'}</span><span>${esc(total)}</span>`;
      }
      stage.appendChild(tip);
      tip.classList.add('show');
      const sr = stage.getBoundingClientRect();
      const mr = el.getBoundingClientRect();
      const cx = mr.left + mr.width / 2 - sr.left;
      const cy = mr.top - sr.top;
      const half = Math.min(120, (tip.offsetWidth || 180) / 2);
      const left = Math.max(half + 4, Math.min(sr.width - half - 4, cx));
      tip.style.left = `${left.toFixed(1)}px`;
      tip.style.top = `${Math.max(8, cy).toFixed(1)}px`;
    };
    const hideTip = () => { tip.classList.remove('show'); };
    stage.querySelectorAll('.br-city-marker, .br-factory-marker').forEach((el) => {
      el.addEventListener('pointerenter', () => showTip(el));
      el.addEventListener('pointermove', () => showTip(el));
      el.addEventListener('pointerleave', () => { if (pinned !== el) hideTip(); });
      el.addEventListener('focus', () => showTip(el));
      el.addEventListener('blur', () => { if (pinned !== el) hideTip(); });
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (pinned === el) { pinned = null; hideTip(); }
        else { pinned = el; showTip(el); }
      });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.dispatchEvent(new MouseEvent('click', { bubbles: true })); } });
    });
    stage.addEventListener('click', (e) => {
      if (!e.target.closest('.br-city-marker, .br-factory-marker')) { pinned = null; hideTip(); }
    });
  }

  function openSaleModal(sale) {
    const itens = sale.itens || [];
    const subtotal = sale.subtotal !== undefined ? num(sale.subtotal) : round2(num(sale.total) + num(sale.desconto));
    const docs = arr('fiscalDocs').filter((d) => d.saleId === sale.id);
    const body = `<div class="kv" style="margin-bottom:12px">
        <dt>Cliente</dt><dd>${esc(sale.cliente.nome || 'Consumidor final')}${sale.cliente.telefone ? ` • ${esc(sale.cliente.telefone)}` : ''}</dd>
        <dt>Data e hora</dt><dd>${esc(dtBR(sale.criadoEm))}</dd>
        <dt>Vendedor</dt><dd>${esc(sale.vendedor || '—')}</dd>
        <dt>Pagamento</dt><dd>${badge(payLabelSale(sale))}</dd>
        ${sale.observação ? `<dt>Observação</dt><dd>${esc(sale.observação)}</dd>` : ''}
      </div>
      <div class="table-wrap"><table class="table table-mini" style="min-width:0"><thead><tr><th>Item</th><th class="num">Qtd</th><th class="num">Unit.</th><th class="num">Subtotal</th></tr></thead><tbody>
        ${itens.map((it) => `<tr><td>${esc(it.nome || it.name || '')}<span class="sub">${esc(it.code || '')}</span></td><td class="num">${esc(fmtNum(it.qtd))}</td><td class="num">${esc(money(it.preaoUnit))}</td><td class="num">${esc(money(it.subtotal))}</td></tr>`).join('') || '<tr><td colspan="4">Sem itens registrados.</td></tr>'}
      </tbody></table></div>
      <div style="max-width:300px;margin-left:auto;margin-top:10px;font-size:13px">
        <div class="qr-line"><span>Subtotal</span><strong style="margin-left:auto">${esc(money(subtotal))}</strong></div>
        <div class="qr-line"><span>Desconto</span><strong style="margin-left:auto">- ${esc(money(sale.desconto || 0))}</strong></div>
        <div class="qr-line" style="font-size:16px;color:var(--ink);margin-top:4px"><span>Total</span><strong style="margin-left:auto">${esc(money(sale.total))}</strong></div>
        ${num(sale.valorRecebido) ? `<div class="qr-line"><span>Valor recebido</span><span style="margin-left:auto">${esc(money(sale.valorRecebido))}</span></div>` : ''}
        ${num(sale.troco) ? `<div class="qr-line"><span>Troco</span><span style="margin-left:auto">${esc(money(sale.troco))}</span></div>` : ''}
      </div>
      ${docs.length ? `<div class="section-label"><span class="mi">receipt_long</span>Documentos fiscais desta venda</div><div class="mini-list">${docs.map((d) => `<div class="mini-item"><span class="mi">description</span><div><strong>${esc(d.kind)} nº ${esc(d.number || '—')} / série ${esc(d.series || '—')}</strong><small>${esc(dateBR(d.date))} • ${esc(d.note || '')}</small></div><span class="spacer"></span>${badge(d.status)}</div>`).join('')}</div>` : ''}`;
    openModal({
      title: `Venda ${sale.id}`, subtitle: dtBR(sale.criadoEm), body, size: 'lg',
      foot: `<button class="btn" type="button" data-close>Fechar</button><button class="btn primary" type="button" data-print-sale><span class="mi">print</span>Imprimir comprovante</button>`,
      onMount(m) {
        m.querySelector('[data-close]').addEventListener('click', closeModal);
        m.querySelector('[data-print-sale]').addEventListener('click', () => printDocument(`Comprovante ${sale.id}`, saleReceiptHtml(sale)));
      }
    });
  }

  function preSaleWhen(v) {
    if (!v) return '—';
    const s = String(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return dateBR(s);
    return dtBR(s);
  }

  async function openPreSaleDetail(preSale) {
    if (!preSale) return;
    let venda = null;
    let customers = [];
    const jobs = [];
    if (preSale.saleId) {
      jobs.push(api(`/api/sales/${encodeURIComponent(preSale.saleId)}`)
        .then((res) => { venda = res?.venda || null; })
        .catch(() => {}));
    }
    jobs.push(getCustomers(true)
      .then((list) => { customers = Array.isArray(list) ? list : []; })
      .catch(() => { customers = Array.isArray(state.customersData) ? state.customersData : []; }));
    await Promise.all(jobs);
    if (!venda && preSale.saleId) {
      try {
        const sd = await getSales(true);
        const list = Array.isArray(sd?.vendas) ? sd.vendas : (Array.isArray(sd) ? sd : []);
        venda = list.find((s) => String(s.id) === String(preSale.saleId)) || null;
      } catch { /* ignore */ }
    }

    const normKey = (v) => String(v || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
    const phoneDigits = (v) => String(v || '').replace(/\D/g, '');
    const custName = String(venda?.cliente?.nome || preSale.customer || '').trim();
    const custPhone = String(venda?.cliente?.telefone || preSale.phone || '').trim();
    const custPhoneDigits = phoneDigits(custPhone);
    const custNameKey = normKey(custName);
    const custList = Array.isArray(customers) ? customers : [];
    const cust = (custPhoneDigits && custList.find((c) => phoneDigits(c?.telefone) === custPhoneDigits))
      || (custNameKey && custList.find((c) => normKey(c?.nome) === custNameKey))
      || null;

    const rawPays = Array.isArray(venda?.pagamentos) && venda.pagamentos.length
      ? venda.pagamentos
      : (Array.isArray(preSale.payment) ? preSale.payment
        : (preSale.payment && typeof preSale.payment === 'object' ? [preSale.payment]
          : ((preSale.payment || preSale.method) ? [{ metodo: preSale.payment || preSale.method, valor: preSale.total, parcelas: 1 }] : [])));
    const methodKey = (v) => {
      const raw = normKey(v);
      if (!raw) return '';
      if (raw === 'pix' || raw.startsWith('pix')) return 'pix';
      if (raw === 'boleto' || raw.startsWith('boleto')) return 'boleto';
      if (raw === 'a prazo') return 'a_prazo';
      if (raw === 'crediario') return 'crediario';
      return raw.replace(/\s+/g, '_');
    };
    const pays = rawPays.map((raw) => {
      const src = typeof raw === 'string' ? { metodo: raw } : (raw || {});
      const metodoRaw = String(src.metodo || src.forma || src.method || src.tipo || '').trim();
      const key = methodKey(metodoRaw);
      const valor = round2(num(src.valor ?? src.value ?? preSale.total ?? 0));
      return {
        key,
        label: PAY_LABELS[key] || (key === 'a_prazo' ? 'A prazo' : '') || preSale.method || metodoRaw || '—',
        valor,
        parcelas: Math.max(1, Math.round(num(src.parcelas || 1))),
        prazoDias: Math.max(0, Math.round(num(src.prazoDias || 0))),
        bandeira: String(src.bandeira || '').trim(),
        autorizacao: String(src.autorizacao || '').trim(),
        valorRecebido: src.valorRecebido != null ? round2(num(src.valorRecebido)) : valor,
        troco: round2(num(src.troco || 0))
      };
    });

    const charge = venda?.charge || preSale.charge || null;
    const chargeItems = Array.isArray(charge?.charges) && charge.charges.length ? charge.charges : (charge ? [charge] : []);
    const chargeReason = String(charge?.reason || venda?.chargeError || preSale.charge?.reason || '').trim();
    const chargeGenerated = chargeItems.some((c) => c && (c.paymentId || c.invoiceUrl || c.bankSlipUrl || c.pix?.payload || c.boleto?.linha || c.boleto?.digits));

    const saleStatus = String(venda?.status || '').trim();
    const preStatus = String(preSale.status || '').trim();
    const statusLabel = saleStatus || preStatus || '—';
    const statusKey = normKey(statusLabel).replace(/_/g, ' ');
    const isCanceled = /(cancel|rejeit|estorn)/.test(statusKey);
    const paidAt = venda?.paidAt || venda?.paymentConfirmedAt || preSale?.paidAt || preSale?.paymentConfirmedAt || '';
    const paymentConfirmed = !isCanceled && (
      /^(concluida|concluido|pago|paga|aprovado|aprovada)$/.test(statusKey)
      || !!venda?.paidAt || !!venda?.paymentConfirmedAt || !!venda?.paymentConfirmedValue
      || (!venda && /(faturad|conclu|pago)/.test(normKey(preStatus)))
    );

    const limit = cust ? round2(num(cust.limiteCredito)) : 0;
    const crediarioPays = pays.filter((p) => p.key === 'crediario');
    const hasCrediario = crediarioPays.length > 0 || /credi/.test(normKey(`${preSale.payment || ''} ${preSale.method || ''}`));
    const crediarioTotal = round2((crediarioPays.length ? crediarioPays : (hasCrediario ? [{ valor: num(preSale.total) }] : []))
      .reduce((a, p) => a + num(p.valor), 0));
    const pixPays = pays.filter((p) => p.key === 'pix');
    const boletoPays = pays.filter((p) => p.key === 'boleto');
    const prazoPays = pays.filter((p) => p.key === 'a_prazo');
    const otherPays = pays.filter((p) => !['pix', 'boleto', 'crediario', 'a_prazo'].includes(p.key));
    const hasPix = pixPays.length > 0;
    const hasBoleto = boletoPays.length > 0;
    const hasPrazo = prazoPays.length > 0;
    const hasOther = otherPays.length > 0;

    const dueDates = [...new Set(chargeItems.map((c) => c?.dueDate || '').filter(Boolean))].map(dateBR);
    const dueText = dueDates.length ? ` Vencimento: ${dueDates.join(', ')}.` : '';
    const checks = [];
    let creditAlert = null;
    const paidNote = paidAt ? ` em ${dtBR(paidAt)}` : '';

    if (hasPix) {
      const totalPix = round2(pixPays.reduce((a, p) => a + p.valor, 0));
      const paid = paymentConfirmed && !isCanceled;
      let detail;
      if (isCanceled) detail = 'Venda cancelada.';
      else if (paid) detail = `PIX pago e confirmado${paidNote}.`;
      else if (chargeReason && !chargeGenerated) detail = `PIX não foi pago. A cobrança PIX não foi gerada: ${chargeReason}`;
      else if (chargeGenerated) detail = 'PIX ainda não foi pago. A cobrança foi gerada e está aguardando a confirmação do pagamento.';
      else detail = 'PIX ainda não foi pago. Venda aguardando confirmação do pagamento.';
      checks.push({
        ok: paid, tone: paid ? 'ok' : ((chargeReason && !chargeGenerated) || isCanceled ? 'fail' : 'warn'),
        icon: paid ? 'check_circle' : ((chargeReason && !chargeGenerated) || isCanceled ? 'error' : 'schedule'),
        title: paid ? 'PIX pago' : 'PIX não confirmado', detail, valorText: money(totalPix)
      });
    }
    if (hasBoleto) {
      const totalBoleto = round2(boletoPays.reduce((a, p) => a + p.valor, 0));
      const paid = paymentConfirmed && !isCanceled;
      let detail;
      if (isCanceled) detail = 'Venda cancelada.';
      else if (paid) detail = `Boleto pago e confirmado${paidNote}.`;
      else if (chargeReason && !chargeGenerated) detail = `Boleto não foi pago. A cobrança não foi gerada: ${chargeReason}`;
      else if (chargeGenerated) detail = `Boleto ainda não foi pago.${dueText} Aguardando confirmação do pagamento.`;
      else detail = 'Boleto ainda não foi pago. Venda aguardando confirmação do pagamento.';
      checks.push({
        ok: paid, tone: paid ? 'ok' : ((chargeReason && !chargeGenerated) || isCanceled ? 'fail' : 'warn'),
        icon: paid ? 'check_circle' : ((chargeReason && !chargeGenerated) || isCanceled ? 'error' : 'schedule'),
        title: paid ? 'Boleto pago' : 'Boleto não confirmado', detail, valorText: money(totalBoleto)
      });
    }
    if (hasPrazo) {
      const totalPrazo = round2(prazoPays.reduce((a, p) => a + p.valor, 0));
      const paid = paymentConfirmed && !isCanceled;
      let detail;
      if (isCanceled) detail = 'Venda cancelada.';
      else if (paid) detail = `Boleto a prazo pago e confirmado${paidNote}.`;
      else if (chargeReason && !chargeGenerated) detail = `Boleto a prazo não foi pago. A cobrança não foi gerada: ${chargeReason}`;
      else if (chargeGenerated) detail = `Boleto a prazo ainda não foi pago.${dueText} Aguardando confirmação do pagamento.`;
      else detail = 'Boleto a prazo ainda não foi pago. Venda aguardando confirmação do pagamento.';
      checks.push({
        ok: paid, tone: paid ? 'ok' : ((chargeReason && !chargeGenerated) || isCanceled ? 'fail' : 'warn'),
        icon: paid ? 'check_circle' : ((chargeReason && !chargeGenerated) || isCanceled ? 'error' : 'schedule'),
        title: paid ? 'Boleto a prazo pago' : 'Boleto a prazo não confirmado', detail, valorText: money(totalPrazo)
      });
    }
    if (hasCrediario) {
      const parcelas = crediarioPays[0]?.parcelas || 1;
      const parcText = parcelas > 1 ? ` em ${parcelas}x de ${money(crediarioTotal / parcelas)}` : '';
      const paid = paymentConfirmed && !isCanceled;
      let detail;
      if (isCanceled) detail = 'Venda cancelada.';
      else if (paid) detail = `Crediário pago e confirmado${paidNote} (${money(crediarioTotal)}${parcText}).`;
      else if (chargeReason && !chargeGenerated) detail = `Crediário não foi pago. A cobrança não foi gerada: ${chargeReason}`;
      else if (chargeGenerated) detail = `Crediário aguardando confirmação do pagamento (${money(crediarioTotal)}${parcText}).`;
      else detail = `Crediário aguardando pagamento (${money(crediarioTotal)}${parcText}).`;
      checks.push({
        ok: paid, tone: paid ? 'ok' : ((chargeReason && !chargeGenerated) || isCanceled ? 'fail' : 'warn'),
        icon: paid ? 'check_circle' : ((chargeReason && !chargeGenerated) || isCanceled ? 'error' : 'schedule'),
        title: paid ? 'Crediário pago' : 'Crediário não confirmado', detail, valorText: money(crediarioTotal)
      });
      let creditOk = false;
      let creditTitle = 'Cliente sem limite de crédito';
      let creditDetail = '';
      if (!cust) {
        creditDetail = 'Cliente não encontrado no cadastro do ERP. Sem limite de crédito: não pode ser vendido no crediário para este cliente.';
      } else if (cust.bloqueado) {
        creditTitle = 'Cliente bloqueado';
        creditDetail = 'Cliente está bloqueado no cadastro. Não pode ser vendido no crediário para este cliente.';
      } else if (limit <= 0) {
        creditDetail = `Limite de crédito atual: ${money(limit)}. Não pode ser vendido no crediário para este cliente enquanto não houver limite liberado.`;
      } else if (crediarioTotal > limit + 0.005) {
        creditTitle = 'Limite de crédito insuficiente';
        creditDetail = `Limite disponível: ${money(limit)}. Valor no crediário: ${money(crediarioTotal)}. Não pode ser vendido no crediário para este cliente.`;
      } else {
        creditOk = true;
        creditTitle = 'Limite de crédito aprovado';
        creditDetail = `Limite de crédito disponível: ${money(limit)}. Suficiente para o crediário de ${money(crediarioTotal)}.`;
      }
      checks.push({
        ok: creditOk, tone: creditOk ? 'ok' : 'fail', icon: creditOk ? 'verified_user' : 'gpp_bad',
        title: creditTitle, detail: creditDetail, valorText: cust ? `Limite ${money(limit)}` : '', isCredit: true
      });
      if (!creditOk) creditAlert = { title: creditTitle, detail: creditDetail };
    }
    if (hasOther) {
      const labels = [...new Set(otherPays.map((p) => p.label))].join(', ');
      const totalOutros = round2(otherPays.reduce((a, p) => a + p.valor, 0));
      checks.push({
        ok: !isCanceled, tone: isCanceled ? 'fail' : 'ok', icon: isCanceled ? 'cancel' : 'check_circle',
        title: isCanceled ? 'Venda cancelada' : 'Pagamento recebido no PDV',
        detail: isCanceled ? 'Venda cancelada.' : `${labels}: ${money(totalOutros)} recebido no ato da venda.`,
        valorText: money(totalOutros)
      });
    }
    if (!hasPix && !hasBoleto && !hasPrazo && !hasCrediario && !hasOther && !isCanceled) {
      checks.push({
        ok: false, tone: 'warn', icon: 'help_circle', title: 'Sem forma de pagamento registrada',
        detail: 'Pré-venda/orçamento sem venda vinculada no PDV ou sem pagamento registrado para conferir.', valorText: ''
      });
    }

    const pendingChecks = checks.filter((c) => !c.ok && !c.isCredit);
    let overallHtml = '';
    if (isCanceled) {
      overallHtml = `<div class="presale-alert"><span class="mi">cancel</span><div><strong>Pré-venda cancelada</strong><p>Esta pré-venda foi cancelada e não deve ser faturada ou cobrada.</p></div></div>`;
    } else if (creditAlert) {
      overallHtml = `<div class="presale-alert"><span class="mi">gpp_bad</span><div><strong>${esc(creditAlert.title)} — não pode ser vendido no crediário para este cliente</strong><p>${esc(creditAlert.detail)}</p></div></div>`;
    } else if (pendingChecks.length) {
      overallHtml = `<div class="presale-alert warn"><span class="mi">schedule</span><div><strong>Pagamento ainda não confirmado nas condições do PDV</strong><p>${esc(pendingChecks.map((c) => c.title).join(' • '))}${chargeReason && !chargeGenerated ? ` — ${esc(chargeReason)}` : ''}</p></div></div>`;
    } else if (checks.length) {
      const methodText = [...new Set(pays.map((p) => p.label))].join(' + ') || preSale.method || 'Pagamento';
      overallHtml = `<div class="presale-alert ok"><span class="mi">task_alt</span><div><strong>Pagamento confirmado nas condições feitas no PDV</strong><p>${esc(methodText)}${paidAt ? ` • confirmado em ${esc(dtBR(paidAt))}` : ''}</p></div></div>`;
    } else {
      overallHtml = `<div class="presale-alert warn"><span class="mi">info</span><div><strong>Sem informações de pagamento</strong><p>Não há dados suficientes para conferir o pagamento desta pré-venda.</p></div></div>`;
    }

    const rawItems = (Array.isArray(venda?.itens) && venda.itens.length) ? venda.itens : (Array.isArray(preSale.items) ? preSale.items : []);
    const items = rawItems.map((it) => {
      const qtd = num(it?.qtd ?? it?.qty ?? 0);
      const unit = num(it?.precoUnit ?? it?.price ?? it?.valorUnit ?? 0);
      return {
        code: String(it?.code || '').trim(),
        name: String(it?.nome || it?.name || 'Item').trim(),
        qtd, unit,
        subtotal: round2(it?.subtotal != null ? num(it.subtotal) : qtd * unit)
      };
    });
    const subtotalRaw = venda?.subtotal != null ? round2(num(venda.subtotal)) : round2(items.reduce((a, it) => a + it.subtotal, 0));
    const subtotal = subtotalRaw || round2(num(preSale.total));
    const desconto = round2(num(venda?.desconto ?? 0));
    const frete = round2(num(venda?.frete ?? 0));
    const total = venda?.total != null ? round2(num(venda.total)) : round2(num(preSale.total));
    const valorRecebido = venda?.valorRecebido != null ? round2(num(venda.valorRecebido)) : null;
    const troco = round2(num(venda?.troco || 0));

    const chargeCards = [];
    if (charge && chargeReason && !chargeGenerated && !paymentConfirmed) {
      chargeCards.push(`<div class="presale-charge"><strong><span class="mi" style="font-size:16px;vertical-align:-3px;color:#d97706">warning</span> Cobrança não gerada</strong><div class="presale-charge-meta"><span>${esc(chargeReason)}</span></div></div>`);
    }
    chargeItems.forEach((c, idx) => {
      if (!c) return;
      const hasData = c.paymentId || c.invoiceUrl || c.bankSlipUrl || c.pix?.payload || c.boleto?.linha || c.boleto?.digits || c.dueDate;
      if (!hasData) return;
      const label = c.billingType === 'PIX' ? 'Cobrança PIX' : c.billingType === 'BOLETO' ? 'Cobrança boleto' : 'Cobrança';
      const meta = [];
      if (c.value != null || c.valor != null) meta.push(`Valor: ${money(c.value ?? c.valor)}`);
      if (c.dueDate) meta.push(`Vencimento: ${dateBR(c.dueDate)}`);
      if (Number(c.installments) > 1) meta.push(`Parcela ${c.installment || idx + 1}/${c.installments}`);
      if (c.paymentId) meta.push(`ID: ${c.paymentId}`);
      if (c.pix?.expirationDate) meta.push(`Expira: ${preSaleWhen(c.pix.expirationDate)}`);
      const links = [c.bankSlipUrl, c.invoiceUrl].filter(Boolean);
      let inner = `<strong>${esc(label)}</strong><div class="presale-charge-meta">${meta.map((m) => `<span>${esc(m)}</span>`).join('')}</div>`;
      if (links.length) {
        inner += `<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">${links.map((url) => `<a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener"><span class="mi">open_in_new</span>Abrir link</a>`).join('')}</div>`;
      }
      const pixPayload = c.pix?.payload || '';
      if (pixPayload) {
        inner += `<textarea class="input" readonly rows="2" style="margin-top:8px;font-size:11px;font-family:monospace">${esc(pixPayload)}</textarea><button class="btn sm" type="button" data-copy-presale="${esc(pixPayload)}"><span class="mi">content_copy</span>Copiar PIX</button>`;
      }
      const boletoLine = c.boleto?.linha || c.boleto?.digits || '';
      if (boletoLine) {
        inner += `<textarea class="input" readonly rows="2" style="margin-top:8px;font-size:11px;font-family:monospace">${esc(boletoLine)}</textarea><button class="btn sm" type="button" data-copy-presale="${esc(boletoLine)}"><span class="mi">content_copy</span>Copiar linha digitável</button>`;
      }
      chargeCards.push(`<div class="presale-charge">${inner}</div>`);
    });

    const paysHtml = pays.length ? `<div class="presale-box">${pays.map((p) => {
      const det = [];
      if (p.parcelas > 1) det.push(`${p.parcelas}x de ${money(p.valor / p.parcelas)}`);
      if (p.prazoDias) det.push(`Prazo: ${p.prazoDias} dia(s)`);
      if (p.bandeira) det.push(`Bandeira: ${p.bandeira}`);
      if (p.autorizacao) det.push(`Autorização: ${p.autorizacao}`);
      return `<div class="qr-line" style="justify-content:space-between;padding:3px 0"><span><strong>${esc(p.label)}</strong>${det.length ? ` <span class="muted" style="font-size:11px">(${esc(det.join(' • '))})</span>` : ''}</span><strong>${esc(money(p.valor))}</strong></div>`;
    }).join('')}</div>` : '';

    const itemsTable = `<div class="table-wrap"><table class="table table-mini" style="min-width:0"><thead><tr><th>Item</th><th class="num">Qtd</th><th class="num">Unit.</th><th class="num">Subtotal</th></tr></thead><tbody>
      ${items.map((it) => `<tr><td>${esc(it.name)}${it.code ? `<span class="sub">${esc(it.code)}</span>` : ''}</td><td class="num">${esc(fmtNum(it.qtd))}</td><td class="num">${esc(money(it.unit))}</td><td class="num">${esc(money(it.subtotal))}</td></tr>`).join('') || '<tr><td colspan="4">Sem itens registrados.</td></tr>'}
    </tbody></table></div>`;

    const totalsHtml = `<div class="presale-totals">
      <div class="qr-line"><span>Subtotal</span><strong>${esc(money(subtotal))}</strong></div>
      ${desconto ? `<div class="qr-line"><span>Desconto</span><strong>- ${esc(money(desconto))}</strong></div>` : ''}
      ${frete ? `<div class="qr-line"><span>Frete</span><strong>${esc(money(frete))}</strong></div>` : ''}
      <div class="qr-line" style="font-size:15px;padding-top:4px;border-top:1px solid #eee"><strong style="color:#1f1b19">Total</strong><strong>${esc(money(total))}</strong></div>
      ${valorRecebido != null ? `<div class="qr-line"><span>Valor recebido</span><strong>${esc(money(valorRecebido))}</strong></div>` : ''}
      ${troco ? `<div class="qr-line"><span>Troco</span><strong>${esc(money(troco))}</strong></div>` : ''}
    </div>`;

    const custLimitText = cust ? (limit > 0 ? money(limit) : 'Sem limite de crédito') : 'Cliente não cadastrado';
    const clientDoc = cust?.cpfCnpj ? formatCustomerDocument(cust.cpfCnpj) : '';
    const obs = String(venda?.observacao || venda?.observação || preSale.note || '').trim();
    const infoRows = [
      ['Cliente', esc(custName || 'Consumidor final')],
      custPhone ? ['Telefone', esc(custPhone)] : null,
      clientDoc ? ['CPF/CNPJ', esc(clientDoc)] : null,
      ['Limite de crédito', esc(custLimitText)],
      ['Pré-venda', esc(preSale.id || '—')],
      ['Venda vinculada', esc(preSale.saleId || 'Sem venda vinculada')],
      ['Data / hora', esc(preSaleWhen(venda?.criadoEm || preSale.createdAt || preSale.date))],
      ['Vendedor', esc(venda?.vendedor || preSale.seller || '—')],
      ['Origem', esc(venda?.origem || preSale.origin || 'erp')],
      ['Situação', badge(statusLabel)]
    ].filter(Boolean).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('');

    const checksHtml = checks.map((c) => `<div class="presale-check ${c.tone}">
      <span class="mi">${esc(c.icon)}</span>
      <div style="flex:1"><strong>${esc(c.title)}</strong><small>${esc(c.detail)}</small></div>
      ${c.valorText ? `<span class="presale-check-val">${esc(c.valorText)}</span>` : ''}
    </div>`).join('');

    const body = `<div class="presale-modal">
      ${overallHtml}
      <div class="kv" style="margin-bottom:4px">${infoRows}</div>
      <div class="section-label"><span class="mi">fact_check</span>Conferência do pagamento</div>
      <div class="presale-checks">${checksHtml}</div>
      ${chargeCards.length ? `<div class="section-label"><span class="mi">receipt_long</span>Cobrança / link de pagamento</div>${chargeCards.join('')}` : ''}
      ${paysHtml ? `<div class="section-label"><span class="mi">payments</span>Formas de pagamento informadas no PDV</div>${paysHtml}` : ''}
      <div class="section-label"><span class="mi">shopping_bag</span>Itens da compra completa</div>
      ${itemsTable}
      ${totalsHtml}
      ${obs ? `<div class="section-label"><span class="mi">notes</span>Observação</div><div class="presale-box">${esc(obs)}</div>` : ''}
    </div>`;

    openModal({
      title: 'Compra completa — Pré-venda',
      subtitle: `${custName || 'Consumidor final'} • ${preSaleWhen(venda?.criadoEm || preSale.createdAt || preSale.date)}${preSale.saleId ? ` • Venda ${preSale.saleId}` : ''}`,
      size: 'lg',
      body,
      foot: `<button class="btn" type="button" data-presale-close>Fechar</button>`,
      onMount(m) {
        m.querySelector('[data-presale-close]')?.addEventListener('click', closeModal);
        m.querySelectorAll('[data-copy-presale]').forEach((btn) => btn.addEventListener('click', async () => {
          const text = btn.getAttribute('data-copy-presale') || '';
          if (!text) return;
          if (await copyTextSafe(text)) toast('Código copiado.');
          else toast('Não foi possível copiar o código.', 'error');
        }));
      }
    });
  }

  // opts: { emit: 'NFC-e' | 'NF-e' | null, note: html }
  async function renderSalesList(ctx, opts = {}) {
    const [sd] = await Promise.all([getSales(), ensureErp()]);
    const vendas = (sd.vendas || []).filter((s) => !(String(s.origem||'')==='pdv' && /aguardando|pre.?venda|aberta|aprovado/i.test(String(s.status||''))));
    const ui = state.ui[ctx.route] || (state.ui[ctx.route] = { q: '', from: '', to: '', pay: '' });

    function deliveryStatusForSale(sale) {
      const sid = String(sale.id || '');
      const d = (arr('deliveries') || []).find(x => String(x.saleId||'') === sid);
      if (!d) return { label: 'Sem entrega', tone: 'neutral' };
      const st = String(d.status || '').toLowerCase();
      if (st.includes('final') || st.includes('entregue') || st.includes('conclu')) return { label: 'Entregue', tone: 'ok' };
      if (st.includes('rota') || st.includes('caminho') || st.includes('saiu')) return { label: 'A caminho', tone: 'warn' };
      if (st.includes('prepar')) return { label: 'Preparando', tone: 'info' };
      return { label: d.status || 'Pendente', tone: 'neutral' };
    }
    const actionsEl = ctx.setActions(`<button class="btn ghost" type="button" data-export><span class="mi">download</span>Exportar CSV</button>${opts.emit ? `<a class="btn primary" href="pdv.html" target="_blank" rel="noopener"><span class="mi">point_of_sale</span>Abrir PDV</a>` : ''}`);
    ctx.root.innerHTML = `${opts.note ? hintHtml('info', opts.note) : ''}
      <div id="salesKpis"></div>
      <div class="card"><div class="card-body">
        <div class="toolbar">
          <div class="input-search"><span class="mi">search</span><input class="input" id="salesSearch" placeholder="Buscar por cliente, venda ou vendedor..." value="${esc(ui.q)}" autocomplete="off"></div>
          <input class="input input-sm" style="width:140px" type="date" id="salesFrom" value="${esc(ui.from)}" title="Data inicial">
          <input class="input input-sm" style="width:140px" type="date" id="salesTo" value="${esc(ui.to)}" title="Data final">
          <select class="select input-sm" style="width:auto" id="salesPay"><option value="">Todos os pagamentos</option>${Object.keys(PAY_LABELS).map((k) => `<option value="${k}"${ui.pay === k ? ' selected' : ''}>${PAY_LABELS[k]}</option>`).join('')}</select>
          <span class="toolbar-count" id="salesCount"></span>
        </div>
        <div id="salesTable"></div>
      </div></div>`;
    function filtered() {
      const q = norm(ui.q || '').trim();
      return vendas.filter((s) => {
        const day = spDay(s.criadoEm);
        if (ui.from && day < ui.from) return false;
        if (ui.to && day > ui.to) return false;
        if (ui.pay && s.pagamento !== ui.pay) return false;
        if (!q) return true;
        return norm(`${s.id} ${s.cliente.nome || ''} ${s.vendedor || ''} ${payLabelSale(s)} ${(s.itens || []).map((i) => i.nome || '').join(' ')}`).includes(q);
      }).sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
    }
    function docFor(sale) {
      if (!opts.emit) return null;
      return arr('fiscalDocs').find((d) => d.saleId === sale.id && d.kind === opts.emit && d.status !== 'cancelada') || null;
    }
    function paint() {
      const list = filtered();
      const total = sumBy(list, (s) => s.total);
      const desc = sumBy(list, (s) => s.desconto);
      ctx.root.querySelector('#salesKpis').innerHTML = kpiGrid([
        { label: 'Vendas no filtro', value: String(list.length), sub: `${vendas.length} venda(s) no total`, icon: 'point_of_sale' },
        { label: 'Total vendido', value: money(total), sub: 'soma dos valores finais', icon: 'payments', tone: 'green' },
        { label: 'Ticket médio', value: money(list.length ? total / list.length : 0), sub: 'total ÷ quantidade', icon: 'trending_up', tone: 'blue' },
        { label: 'Descontos concedidos', value: money(desc), sub: 'no período filtrado', icon: 'sell', tone: 'amber' }
      ]);
      ctx.root.querySelector('#salesCount').textContent = `${list.length} de ${vendas.length} venda(s)`;
      const rows = list.map((s) => {
        const doc = docFor(s);
        return `<tr>
          <td class="nowrap">${esc(dtBR(s.criadoEm))}</td>
          <td class="nowrap"><strong>${esc(s.id)}</strong></td>
          <td>${esc(s.cliente.nome || 'Consumidor final')}${s.vendedor ? `<span class="sub">Vendedor: ${esc(s.vendedor)}</span>` : ''}</td>
          <td class="num">${esc(fmtNum((s.itens || []).reduce((a, i) => a + num(i.qtd), 0)))} un.<span class="sub">${(s.itens || []).length} item(ns)</span></td>
          <td>${badge(payLabelSale(s))}</td>
          <td class="num strong">${esc(money(s.total))}</td>
          <td>${badge(deliveryStatusForSale(s).label)}</td>
          <td class="actions">
            <button class="icon-btn" type="button" data-view="${esc(s.id)}" title="Ver detalhes e imprimir"><span class="mi">receipt_long</span></button>
            ${opts.emit && !doc ? `<button class="icon-btn" type="button" data-emit="${esc(s.id)}" title="Emitir ${esc(opts.emit)} (registro local)"><span class="mi">note_add</span></button>` : ''}
          </td>
        </tr>`;
      }).join('');
      ctx.root.querySelector('#salesTable').innerHTML = tableHtml(
        [{ l: 'Data/hora' }, { l: 'Venda' }, { l: 'Cliente' }, { l: 'Itens', cls: 'num' }, { l: 'Pagamento' }, { l: 'Total', cls: 'num' }, { l: 'Status entrega' }],
        rows || `<tr><td colspan="8"><div class="empty"><span class="mi">point_of_sale</span><strong>${vendas.length ? 'Nenhuma venda para o filtro.' : 'Nenhuma venda registrada ainda.'}</strong><p>${vendas.length ? 'Ajuste o período ou a busca.' : 'As vendas feitas no PDV aparecem aqui automaticamente.'}</p></div></td></tr>`, 'Nenhuma venda registrada.', true
      );
      if (opts.emit) ctx.root.querySelectorAll('[data-emit]').forEach((btn) => { /* delegação abaixo */ });
    }
    paint();
    ctx.root.querySelector('#salesSearch').addEventListener('input', (e) => { ui.q = e.target.value; paint(); });
    ctx.root.querySelector('#salesFrom').addEventListener('change', (e) => { ui.from = e.target.value; paint(); });
    ctx.root.querySelector('#salesTo').addEventListener('change', (e) => { ui.to = e.target.value; paint(); });
    ctx.root.querySelector('#salesPay').addEventListener('change', (e) => { ui.pay = e.target.value; paint(); });
    ctx.root.querySelector('#salesTable').addEventListener('click', async (e) => {
      const view = e.target.closest('[data-view]');
      const emit = e.target.closest('[data-emit]');
      try {
        if (view) { const s = vendas.find((x) => x.id === view.getAttribute('data-view')); if (s) openSaleModal(s); return; }
        if (emit) {
          const s = vendas.find((x) => x.id === emit.getAttribute('data-emit'));
          if (s) { await issueFiscalDoc(opts.emit, s); await renderRoute(); }
        }
      } catch (err) { toast(err.message || 'Erro na operação.', 'error'); }
    });
    actionsEl.querySelector('[data-export]')?.addEventListener('click', () => {
      const list = filtered();
      const rows = list.map((s) => [dtBR(s.criadoEm), s.id, s.cliente.nome || 'Consumidor final', (s.itens || []).length, payLabelSale(s), num(s.desconto).toFixed(2).replace('.', ','), num(s.total).toFixed(2).replace('.', ','), s.vendedor || '']);
      downloadFile('vendas-daggo.csv', toCSV(['Data/hora', 'Venda', 'Cliente', 'Itens', 'Pagamento', 'Desconto', 'Total', 'Vendedor'], rows), 'text/csv;charset=utf-8');
      toast(`${rows.length} venda(s) exportada(s).`);
    });
  }
  async function renderNfce(ctx) { return renderSalesList(ctx, { emit: 'NFC-e', note: 'Cada venda concluída pelo PDV aparece aqui. Use o botão de documento para registrar a <strong>NFC-e</strong> localmente (numeração, série e status). A transmissão real à SEFAZ depende de certificado digital e integração fiscal.' }); }
  async function renderNfe(ctx) { return renderSalesList(ctx, { emit: 'NF-e', note: 'Vendas concluídas disponíveis para registro local de <strong>NF-e</strong>. O documento é gravado no controle local com status pendente; emissão oficial exige certificado digital e integração com a SEFAZ.' }); }
  async function renderPedidos(ctx) { return renderSalesList(ctx, { emit: null, note: 'Pedidos e vendas concluídas no PDV, com filtro por período, cliente, vendedor ou forma de pagamento.' }); }
  async function renderRelacaoVendas(ctx) { return renderSalesList(ctx, { emit: null, note: 'Relação completa de vendas para consulta, exportação em CSV e impressão do comprovante de cada venda.' }); }

  // ---------- Resumo de vendas ----------
  async function renderResumoVendas(ctx) {
    const sd = await getSales(); await ensureErp();
    const vendas = sd.vendas || [];
    const ui = state.ui['resumoVendas'] || (state.ui['resumoVendas'] = { days: 30 });
    ctx.root.innerHTML = `${hintHtml('info', 'Indicadores calculados a partir das vendas reais registradas pelo PDV.')}
      <div class="dash-filters">
        <div class="field"><label for="rvDays">Período</label><select class="select" id="rvDays"><option value="7"${ui.days === 7 ? ' selected' : ''}>Últimos 7 dias</option><option value="30"${ui.days === 30 ? ' selected' : ''}>Últimos 30 dias</option><option value="90"${ui.days === 90 ? ' selected' : ''}>Últimos 90 dias</option><option value="0"${ui.days === 0 ? ' selected' : ''}>Todo o histórico</option></select></div>
      </div>
      <div id="rvContent"></div>`;
    function paint() {
      const today = todaySP();
      let from = '';
      if (ui.days > 0) { const d = new Date(); d.setDate(d.getDate() - (ui.days - 1)); from = spDay(d.toISOString()); }
      const list = vendas.filter((s) => { const day = spDay(s.criadoEm); return (!from || day >= from) && day <= today; });
      const total = sumBy(list, (s) => s.total);
      const count = list.length;
      const byDay = new Map();
      const byPay = new Map();
      const byProd = new Map();
      const byCustomer = new Map();
      const bySeller = new Map();
      for (const s of list) {
        const day = spDay(s.criadoEm);
        byDay.set(day, round2((byDay.get(day) || 0) + num(s.total)));
        const pk = payLabelSale(s);
        byPay.set(pk, round2((byPay.get(pk) || 0) + num(s.total)));
        const cname = String(s.cliente.nome || 'Consumidor final').trim();
        byCustomer.set(cname, { total: round2((byCustomer.get(cname)?.total || 0) + num(s.total)), qtd: (byCustomer.get(cname)?.qtd || 0) + 1 });
        const seller = String(s.vendedor || 'Sem vendedor').trim() || 'Sem vendedor';
        bySeller.set(seller, { total: round2((bySeller.get(seller)?.total || 0) + num(s.total)), qtd: (bySeller.get(seller)?.qtd || 0) + 1 });
        for (const it of (s.itens || [])) {
          const key = it.code || it.nome || 'item';
          const prev = byProd.get(key) || { name: it.nome || it.code || 'Item', code: it.code || '', qtd: 0, total: 0 };
          prev.qtd = round2(prev.qtd + num(it.qtd));
          prev.total = round2(prev.total + num(it.subtotal));
          byProd.set(key, prev);
        }
      }
      const daysList = Array.from(byDay.entries()).sort((a, b) => a[0].localeCompare(b[0])).slice(-14).map(([date, value]) => ({ label: date.slice(8, 10) + '/' + date.slice(5, 7), value }));
      const carts = Array.from(byPay.entries()).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
      const topProd = Array.from(byProd.values()).sort((a, b) => b.total - a.total).slice(0, 10);
      const topCli = Array.from(byCustomer.entries()).map(([label, v]) => ({ label, value: v.total, valueText: `${money(v.total)} · ${v.qtd}x` })).sort((a, b) => b.value - a.value).slice(0, 10);
      const topSel = Array.from(bySeller.entries()).map(([label, v]) => ({ label, value: v.total, valueText: `${money(v.total)} · ${v.qtd}x` })).sort((a, b) => b.value - a.value).slice(0, 10);
      ctx.root.querySelector('#rvContent').innerHTML = `${kpiGrid([
        { label: 'Total vendido', value: money(total), sub: ui.days === 0 ? 'todo o histórico' : `últimos ${ui.days} dias`, icon: 'payments', tone: 'dark' },
        { label: 'Quantidade de vendas', value: String(count), sub: 'vendas concluídas', icon: 'point_of_sale' },
        { label: 'Ticket médio', value: money(count ? total / count : 0), sub: 'total ÷ vendas', icon: 'trending_up', tone: 'blue' },
        { label: 'Descontos', value: money(sumBy(list, (s) => s.desconto)), sub: 'concedidos no período', icon: 'sell', tone: 'amber' }
      ])}
      <div class="dash-grid">
        <div class="card"><div class="card-head"><h3><span class="mi">bar_chart</span>Vendas por dia</h3><span class="toolbar-count">${from ? `desde ${dateBR(from)}` : 'todo o histórico'}</span></div><div class="card-body">${barsChartHtml(daysList)}</div></div>
        <div class="card"><div class="card-head"><h3><span class="mi">donut_small</span>Formas de pagamento</h3></div><div class="card-body">${hbarsHtml(carts)}</div></div>
      </div>
      <div class="dash-grid">
        <div class="card"><div class="card-head"><h3><span class="mi">inventory_2</span>Produtos mais vendidos</h3></div><div class="card-body">
          ${tableHtml([{ l: 'Produto' }, { l: 'Qtd', cls: 'num' }, { l: 'Total', cls: 'num' }], topProd.map((p) => `<tr><td><strong>${esc(p.name)}</strong>${p.code ? `<span class="sub">${esc(p.code)}</span>` : ''}</td><td class="num">${esc(fmtNum(p.qtd))}</td><td class="num strong">${esc(money(p.total))}</td></tr>`).join(''), 'Sem produtos vendidos no período.', false)}
        </div></div>
        <div class="card"><div class="card-head"><h3><span class="mi">group</span>Melhores clientes</h3></div><div class="card-body">${hbarsHtml(topCli)}</div></div>
      </div>
      <div class="card"><div class="card-head"><h3><span class="mi">badge</span>Desempenho por vendedor</h3></div><div class="card-body">${hbarsHtml(topSel)}</div></div>`;
    }
    paint();
    ctx.root.querySelector('#rvDays').addEventListener('change', (e) => { ui.days = Number(e.target.value) || 0; paint(); });
  }

  // ---------- Conferência de caixa ----------
  async function renderCashClosing(ctx) {
    const sd = await getSales(); await ensureErp();
    const vendas = sd.vendas || [];
    const ui = state.ui['cashClosing'] || (state.ui['cashClosing'] = { date: todaySP() });
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-new-closing><span class="mi">add</span>Novo fechamento</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Confira as vendas do dia por forma de pagamento e registre o fechamento de caixa. O status fica <strong>conferido</strong> quando o valor informado de fechamento bate com abertura + vendas + entradas − saídas.')}
      <div class="dash-filters"><div class="field"><label for="ccDate">Data da conferência</label><input class="input" type="date" id="ccDate" value="${esc(ui.date)}"></div><div class="field" style="display:flex;align-items:flex-end"><button class="btn ghost" type="button" data-today>Usar hoje</button></div></div>
      <div id="ccContent"></div>`;
    function daySales() { return vendas.filter((s) => spDay(s.criadoEm) === ui.date); }
    function paint() {
      const list = daySales();
      const total = sumBy(list, (s) => s.total);
      const payTotals = {};
      for (const s of list) {
        const pays = Array.isArray(s.pagamentos) && s.pagamentos.length ? s.pagamentos : [{ metodo: s.pagamento || 'outro', valor: num(s.total) }];
        for (const p of pays) { const k = p.metodo || 'outro'; payTotals[k] = round2((payTotals[k] || 0) + num(p.valor)); }
      }
      const dinheiro = num(payTotals.dinheiro), credito = num(payTotals.cartao_credito), debito = num(payTotals.cartao_debito);
      const pix = round2(num(payTotals.pix) + num(payTotals.pix_m) + num(payTotals.pix_pos));
      const outro = round2(total - dinheiro - pix - credito - debito);
      const closings = arr('cashClosings').filter((c) => c.date === ui.date).sort((a, b) => String(b.id).localeCompare(String(a.id)));
      ctx.root.querySelector('#ccContent').innerHTML = `${kpiGrid([
        { label: `Vendas de ${dateBR(ui.date)}`, value: money(total), sub: `${list.length} venda(s)`, icon: 'point_of_sale', tone: 'dark' },
        { label: 'Dinheiro', value: money(dinheiro), sub: 'espécie recebida', icon: 'payments', tone: 'green' },
        { label: 'Pix', value: money(pix), sub: 'recebimentos instantâneos', icon: 'qr_code_2', tone: 'blue' },
        { label: 'Cartões', value: money(credito + debito), sub: `crédito ${money(credito)} • débito ${money(debito)}`, icon: 'credit_card', tone: 'amber' },
        { label: 'Outros / troco', value: money(outro), sub: 'outras formas', icon: 'more_horiz' },
        { label: 'Fechamentos no dia', value: String(closings.length), sub: closings.length ? `último: ${money(closings[0].closing)}` : 'nenhum registrado', icon: 'calculate' }
      ])}
      <div class="card"><div class="card-head"><h3><span class="mi">calculate</span>Fechamentos de ${esc(dateBR(ui.date))}</h3></div><div class="card-body">
        ${tableHtml([{ l: 'Usuário' }, { l: 'Abertura', cls: 'num' }, { l: 'Vendas', cls: 'num' }, { l: 'Entradas', cls: 'num' }, { l: 'Saídas', cls: 'num' }, { l: 'Fechamento', cls: 'num' }, { l: 'Esperado', cls: 'num' }, { l: 'Status' }, { l: 'Obs.' }], closings.map((c) => {
          const expected = round2(num(c.opening) + num(c.sales) + num(c.cashIn) - num(c.cashOut));
          return `<tr><td><strong>${esc(c.user || '—')}</strong></td><td class="num">${esc(money(c.opening))}</td><td class="num">${esc(money(c.sales))}</td><td class="num">${esc(money(c.cashIn))}</td><td class="num">${esc(money(c.cashOut))}</td><td class="num strong">${esc(money(c.closing))}</td><td class="num">${esc(money(expected))}</td><td>${badge(c.status || (Math.abs(num(c.closing) - expected) < 0.005 ? 'conferido' : 'divergente'))}</td><td>${esc(c.note || '—')}</td><td class="actions"><button class="icon-btn" type="button" data-edit="${esc(c.id)}" title="Editar"><span class="mi">edit</span></button><button class="icon-btn danger" type="button" data-del="${esc(c.id)}" title="Excluir"><span class="mi">delete</span></button></td></tr>`;
        }).join(''), 'Nenhum fechamento registrado nesta data.', true)}
      </div></div>`;
    }
    function openClosingForm(item) {
      const isNew = !item;
      const list = daySales(); const total = sumBy(list, (s) => s.total);
      const users = arr('users').map((u) => u.name);
      const values = isNew ? { date: ui.date, user: users[0] || '', opening: 0, sales: total, cashIn: 0, cashOut: 0, closing: total, note: '' } : { ...item };
      const fields = [
        { k: 'date', l: 'Data', t: 'date', req: true },
        { k: 'user', l: 'Usuário / operador', t: 'select', opts: users, req: true },
        { k: 'opening', l: 'Valor de abertura', t: 'money' },
        { k: 'sales', l: 'Vendas em dinheiro/registradas', t: 'money' },
        { k: 'cashIn', l: 'Entradas (suprimentos)', t: 'money' },
        { k: 'cashOut', l: 'Saídas (sangrias/despesas)', t: 'money' },
        { k: 'closing', l: 'Valor de fechamento informado', t: 'money', req: true },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ];
      openForm({
        title: isNew ? 'Novo fechamento de caixa' : 'Editar fechamento', subtitle: `Vendas registradas em ${dateBR(ui.date)}: ${money(total)} (${list.length} venda(s))`,
        fields, values, submitLabel: isNew ? 'Registrar fechamento' : 'Salvar alterações',
        onSubmit: async (out) => {
          const expected = round2(num(out.opening) + num(out.sales) + num(out.cashIn) - num(out.cashOut));
          const status = Math.abs(num(out.closing) - expected) < 0.005 ? 'conferido' : 'divergente';
          const rec = isNew ? { id: uid('cx'), ...out, status } : { ...item, ...out, status };
          const list2 = arr('cashClosings');
          if (isNew) list2.push(rec); else { const i = list2.findIndex((x) => x.id === item.id); if (i >= 0) list2[i] = rec; }
          await saveErp();
          toast(status === 'conferido' ? 'Fechamento registrado e conferido.' : 'Fechamento registrado com divergência.');
          await renderRoute();
        }
      });
    }
    paint();
    ctx.root.querySelector('#ccDate').addEventListener('change', (e) => { ui.date = e.target.value || todaySP(); paint(); });
    ctx.root.querySelector('[data-today]').addEventListener('click', () => { ui.date = todaySP(); ctx.root.querySelector('#ccDate').value = ui.date; paint(); });
    actionsEl.querySelector('[data-new-closing]').addEventListener('click', () => openClosingForm(null));
    ctx.root.querySelector('#ccContent').addEventListener('click', async (e) => {
      const eb = e.target.closest('[data-edit]'); const db = e.target.closest('[data-del]');
      if (eb) { const c = arr('cashClosings').find((x) => x.id === eb.getAttribute('data-edit')); if (c) openClosingForm(c); }
      if (db) {
        const c = arr('cashClosings').find((x) => x.id === db.getAttribute('data-del')); if (!c) return;
        const ok = await confirmDialog('Excluir fechamento', `Excluir o fechamento de ${dateBR(c.date)} de ${c.user || 'operador'}?`, 'Excluir');
        if (!ok) return;
        const list2 = arr('cashClosings'); const i = list2.findIndex((x) => x.id === c.id); if (i >= 0) list2.splice(i, 1);
        try { await saveErp(); toast('Fechamento excluído.'); paint(); } catch (err) { toast(err.message || 'Erro ao excluir.', 'error'); }
      }
    });
  }

  // ---------- Relatorio de comissão ----------
  async function renderCommission(ctx) {
    const [sd] = await Promise.all([getSales(), ensureErp()]);
    const vendas = (sd.vendas || []).filter((s) => !(String(s.origem||'')==='pdv' && /aguardando|pre.?venda|aberta|aprovado/i.test(String(s.status||''))));
    const ui = state.ui['commission'] || (state.ui['commission'] = { from: monthStart(), to: todaySP() });
    const actionsEl = ctx.setActions(`<button class="btn" type="button" data-export><span class="mi">download</span>Exportar CSV</button><button class="btn ghost" type="button" data-print><span class="mi">print</span>Imprimir</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Comissao calculada sobre as vendas concluídas no período, usando o percentual do cadastro de <strong>vendedores</strong> (ou do grupo de comissão com o mesmo nome do vendedor). Vendas sem vendedor não geram comissão.')}
      <div class="dash-filters"><div class="field"><label for="cmFrom">De</label><input class="input" type="date" id="cmFrom" value="${esc(ui.from)}"></div><div class="field"><label for="cmTo">Até</label><input class="input" type="date" id="cmTo" value="${esc(ui.to)}"></div></div>
      <div id="cmContent"></div>`;
    function commissionPct(name) {
      const s = arr('sellers').find((x) => norm(x.name) === norm(name));
      if (s) return num(s.commissionPct);
      const g = arr('commissionGroups').find((x) => norm(x.seller || x.name) === norm(name));
      return g ? num(g.pct) : 0;
    }
    function compute() {
      const map = new Map();
      for (const s of vendas) {
        const day = spDay(s.criadoEm);
        if (ui.from && day < ui.from) continue;
        if (ui.to && day > ui.to) continue;
        const name = String(s.vendedor || '').trim() || 'Sem vendedor';
        const prev = map.get(name) || { name, qtd: 0, total: 0 };
        prev.qtd += 1; prev.total = round2(prev.total + num(s.total));
        map.set(name, prev);
      }
      const rows = Array.from(map.values()).map((r) => ({ ...r, pct: r.name === 'Sem vendedor' ? 0 : commissionPct(r.name), commission: round2(r.total * (r.name === 'Sem vendedor' ? 0 : commissionPct(r.name)) / 100) })).sort((a, b) => b.total - a.total);
      return rows;
    }
    function paint() {
      const rows = compute();
      const totalVendido = sumBy(rows, (r) => r.total);
      const totalCom = sumBy(rows, (r) => r.commission);
      ctx.root.querySelector('#cmContent').innerHTML = `${kpiGrid([
        { label: 'Total vendido no período', value: money(totalVendido), sub: `${rows.reduce((a, r) => a + r.qtd, 0)} venda(s)`, icon: 'payments', tone: 'dark' },
        { label: 'Comissões a pagar', value: money(totalCom), sub: 'conforme percentuais cadastrados', icon: 'workspace_premium', tone: 'green' },
        { label: 'Vendedores com vendas', value: String(rows.filter((r) => r.name !== 'Sem vendedor').length), sub: `${rows.length} linha(s) no relatório`, icon: 'badge', tone: 'blue' }
      ])}
      <div class="card"><div class="card-head"><h3><span class="mi">workspace_premium</span>Comissao por vendedor</h3><span class="toolbar-count">${esc(dateBR(ui.from))} a ${esc(dateBR(ui.to))}</span></div><div class="card-body">
        ${tableHtml([{ l: 'Vendedor' }, { l: 'Vendas', cls: 'num' }, { l: 'Total vendido', cls: 'num' }, { l: 'Comissao %', cls: 'num' }, { l: 'Comissao (R$)', cls: 'num' }], rows.map((r) => `<tr><td><strong>${esc(r.name)}</strong></td><td class="num">${r.qtd}</td><td class="num">${esc(money(r.total))}</td><td class="num">${esc(fmtPct(r.pct))}</td><td class="num strong">${esc(money(r.commission))}</td></tr>`).join('') + (rows.length ? `<tr><td><strong>Total</strong></td><td class="num strong">${rows.reduce((a, r) => a + r.qtd, 0)}</td><td class="num strong">${esc(money(totalVendido))}</td><td class="num">—</td><td class="num strong">${esc(money(totalCom))}</td></tr>` : ''), 'Nenhuma venda no período.', false)}
      </div></div>`;
    }
    paint();
    ctx.root.querySelector('#cmFrom').addEventListener('change', (e) => { ui.from = e.target.value; paint(); });
    ctx.root.querySelector('#cmTo').addEventListener('change', (e) => { ui.to = e.target.value; paint(); });
    actionsEl.querySelector('[data-export]').addEventListener('click', () => {
      const rows = compute();
      downloadFile('comissoes-daggo.csv', toCSV(['Vendedor', 'Vendas', 'Total vendido', 'Comissao %', 'Comissao'], rows.map((r) => [r.name, r.qtd, r.total.toFixed(2).replace('.', ','), String(r.pct).replace('.', ','), r.commission.toFixed(2).replace('.', ',')])), 'text/csv;charset=utf-8');
      toast('Relatorio de comissão exportado.');
    });
    actionsEl.querySelector('[data-print]').addEventListener('click', () => {
      const rows = compute();
      printDocument('Relatorio de comissão', `<h1>Relatorio de comissão</h1><div class="muted">Período: ${esc(dateBR(ui.from))} a ${esc(dateBR(ui.to))}</div><table><thead><tr><th>Vendedor</th><th class="num">Vendas</th><th class="num">Total vendido</th><th class="num">Comissao %</th><th class="num">Comissao</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.name)}</td><td class="num">${r.qtd}</td><td class="num">${esc(money(r.total))}</td><td class="num">${esc(fmtPct(r.pct))}</td><td class="num">${esc(money(r.commission))}</td></tr>`).join('')}</tbody></table><div class="tot big"><span>Total de comissões</span><span>${esc(money(sumBy(rows, (r) => r.commission)))}</span></div>`);
    });
  }

  // ---------- Entregas (Vendas) ----------
  const SITE_ROUTE_COLOR = '#9a3412'; // laranja escuro para a rota
  const DELIVERY_STATUS = [
    { value: 'preparando', label: 'Preparando', icon: 'inventory_2', tone: 'amber' },
    { value: 'em_rota', label: 'Em rota', icon: 'local_shipping', tone: 'blue' },
    { value: 'finalizada', label: 'Entrega finalizada', icon: 'check_circle', tone: 'green' }
  ];
  function normalizeDeliveryStatus(v) {
    const t = norm(v).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (/(finaliz|entregue|conclu)/.test(t)) return 'finalizada';
    if (/(rota|saiu|transito)/.test(t)) return 'em_rota';
    return 'preparando';
  }
  function deliveryStatusInfo(v) {
    const status = normalizeDeliveryStatus(v);
    return DELIVERY_STATUS.find((s) => s.value === status) || DELIVERY_STATUS[0];
  }
  function deliveryBadge(v) {
    const info = deliveryStatusInfo(v);
    return `<span class="badge ${info.tone}"><span class="mi">${esc(info.icon)}</span>${esc(info.label)}</span>`;
  }
  function factoryAddress() {
    return String(erp().generalConfig.factoryAddress || '').trim();
  }
  function deliveryCustomerRecord(d) {
    const customers = Array.isArray(state.customersData) ? state.customersData : [];
    const phone = String(d?.phone || '').replace(/\D/g, '');
    const name = norm(d?.customer || d?.customerName || '');
    if (phone) {
      const byPhone = customers.find((c) => String(c?.telefone || c?.phone || '').replace(/\D/g, '') === phone);
      if (byPhone) return byPhone;
    }
    if (name) {
      const byName = customers.find((c) => norm(c?.nome || c?.name || '') === name);
      if (byName) return byName;
    }
    return null;
  }
  function deliveryCustomerName(d) {
    const direct = String((d && (d.customer || d.customerName)) || '').trim();
    if (direct) return direct;
    const c = deliveryCustomerRecord(d);
    return String((c && (c.nome || c.name)) || '').trim() || 'Cliente';
  }
  function customerAddressParts(c) {
    const list = Array.isArray(c?.enderecos) ? c.enderecos : [];
    const nested = list.find((e) => e && (e.endereco || e.logradouro || e.cep || e.numero || e.bairro || e.cidade)) || list[0] || {};
    const pick = (...vals) => {
      for (const v of vals) { const s = String(v ?? '').trim(); if (s) return s; }
      return '';
    };
    const cepRaw = pick(c?.cep, nested.cep);
    const digits = cepRaw.replace(/\D/g, '');
    return {
      street: pick(c?.endereco, c?.logradouro, nested.endereco, nested.logradouro, c?.address),
      number: pick(c?.numero, c?.nmero, nested.numero, nested.nmero),
      complement: pick(c?.complemento, nested.complemento),
      neighborhood: pick(c?.bairro, nested.bairro),
      city: pick(c?.cidade, c?.city, nested.cidade, nested.city),
      state: pick(c?.estado, c?.uf, nested.estado, nested.uf),
      cep: digits.length === 8 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : cepRaw
    };
  }
  function customerStreetText(p) {
    const line = [p.street, p.number].map((x) => String(x || '').trim()).filter(Boolean).join(', ');
    return [line, p.complement, p.neighborhood].map((x) => String(x || '').trim()).filter(Boolean).join(', ');
  }
  function customerDeliveryAddressLine(c) {
    const p = customerAddressParts(c);
    const street = customerStreetText(p);
    const parts = [street].filter(Boolean);
    const digits = String(p.cep || '').replace(/\D/g, '');
    if (p.cep && digits.length === 8 && !street.replace(/\D/g, '').includes(digits)) parts.push(`CEP ${p.cep}`);
    return parts.join(', ');
  }
  function deliveryAddressInfo(d) {
    const own = String(d?.address || '').trim();
    const c = deliveryCustomerRecord(d);
    const p = customerAddressParts(c);
    const custStreet = customerStreetText(p);
    let address = own;
    let useCustomer = false;
    if (custStreet) {
      const ownKey = norm(own).replace(/[^a-z0-9]+/g, ' ').trim();
      const custKey = norm(custStreet).replace(/[^a-z0-9]+/g, ' ').trim();
      if (!ownKey || !custKey || ownKey === custKey || custKey.includes(ownKey) || (p.number && ownKey.includes(custKey))) {
        address = custStreet;
        useCustomer = true;
      }
    }
    if (!address && custStreet) address = custStreet;
    const baseCity = String(d?.city || '').trim() || String(p.city || '').trim();
    const uf = String(p.state || '').trim().toUpperCase();
    let city = baseCity;
    if (city && uf) {
      const tail = city.split(/[\s,\-/]+/).filter(Boolean).pop() || '';
      if (tail.toUpperCase() !== uf) city = `${city} - ${uf}`;
    } else if (!city && uf) {
      city = uf;
    }
    let cepRaw = useCustomer ? p.cep : String(d?.cep || '').trim();
    if (!cepRaw) {
      const match = `${own} ${d?.city || ''}`.match(/\b\d{5}-?\d{3}\b/);
      if (match) cepRaw = match[0];
    }
    const digits = String(cepRaw || '').replace(/\D/g, '');
    const cep = digits.length === 8 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : String(cepRaw || '').trim();
    const ownStreet = own ? (own.split(',')[0].trim() || own) : '';
    const street = useCustomer ? (p.street || ownStreet) : ownStreet;
    return { address, city, cep, street };
  }
  // Endereço enxuto para o link do Google Maps (logradouro + cidade/UF + CEP).
  function googleDeliveryDestination(d) {
    const info = deliveryAddressInfo(d);
    if (!info.street) return deliveryDestination(d);
    const parts = [info.street, info.city].filter(Boolean);
    const digits = String(info.cep || '').replace(/\D/g, '');
    if (digits.length === 8) parts.push(`${digits.slice(0, 5)}-${digits.slice(5)}`);
    return parts.join(', ');
  }
  function deliveryAddressLine(d) {
    const info = deliveryAddressInfo(d);
    const parts = [info.address].filter(Boolean);
    const digits = String(info.cep || '').replace(/\D/g, '');
    if (info.cep && digits.length === 8 && !parts.some((x) => String(x).replace(/\D/g, '').includes(digits))) {
      parts.push(`CEP ${info.cep}`);
    }
    return parts.join(', ');
  }
  function deliveryDestination(d) {
    const info = deliveryAddressInfo(d);
    const parts = [info.address, info.city].filter(Boolean);
    const digits = String(info.cep || '').replace(/\D/g, '');
    if (info.cep && digits.length === 8 && !parts.some((x) => String(x).replace(/\D/g, '').includes(digits))) {
      parts.push(`CEP ${info.cep}`);
    }
    return parts.join(', ');
  }
  function deliverySalesList() {
    const sd = state.salesData;
    if (Array.isArray(sd)) return sd;
    return Array.isArray(sd.vendas) ? sd.vendas : [];
  }
  function mapPlace(text) {
    const s = String(text || '').trim();
    if (!s) return '';
    return /brasil/i.test(s) ? s : `${s}, Brasil`;
  }
  function googlePoint(value, fallbackText = '') {
    if (value && typeof value === 'object') {
      const lat = Number(value.lat);
      const lon = Number(value.lon ?? value.lng);
      if (Number.isFinite(lat) && Number.isFinite(lon)) return `${lat.toFixed(7)},${lon.toFixed(7)}`;
      return mapPlace(value.query || value.label || value.address || fallbackText || '');
    }
    return mapPlace(value || fallbackText || '');
  }
  function googleRouteExternalUrl(origin, destination) {
    const o = googlePoint(origin);
    const dest = googlePoint(destination);
    if (!o || !dest) return '';
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(o)}&destination=${encodeURIComponent(dest)}&travelmode=driving`;
  }
  function deliveryRouteUrls(d) {
    const origin = factoryAddress();
    const destination = deliveryDestination(d);
    if (!origin || !destination) return null;
    return {
      origin,
      destination,
      external: googleRouteExternalUrl(origin, googleDeliveryDestination(d))
    };
  }
  function deliveryRouteDistance(meters) {
    const m = num(meters);
    return m >= 1000 ? `${fmtNum(m / 1000)} km` : `${Math.round(m)} m`;
  }
  function deliveryRouteDuration(seconds) {
    const mins = Math.max(1, Math.round(num(seconds) / 60));
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60);
    const r = mins % 60;
    return r ? `${h} h ${r} min` : `${h} h`;
  }
  function buildDeliveryRecord(prev, out) {
    const base = prev || {};
    const now = new Date().toISOString();
    const rec = {
      ...base,
      id: base.id || uid('ent'),
      saleId: String(out.saleId ?? base.saleId ?? '').trim(),
      customer: String(out.customer ?? base.customer ?? '').trim(),
      customerName: String(out.customerName ?? out.customer ?? base.customerName ?? base.customer ?? '').trim(),
      phone: String(out.phone ?? base.phone ?? '').trim(),
      address: String(out.address ?? base.address ?? '').trim(),
      city: String(out.city ?? base.city ?? '').trim(),
      note: String(out.note ?? base.note ?? '').trim(),
      status: normalizeDeliveryStatus(out.status ?? base.status),
      createdAt: base.createdAt || now,
      startedAt: base.startedAt || '',
      deliveredAt: base.deliveredAt || ''
    };
    if (rec.status === 'preparando') { rec.startedAt = ''; rec.deliveredAt = ''; }
    else if (rec.status === 'em_rota') { rec.startedAt = rec.startedAt || now; rec.deliveredAt = ''; }
    else { rec.startedAt = rec.startedAt || now; rec.deliveredAt = rec.deliveredAt || now; }
    return rec;
  }
  async function setDeliveryStatus(id, status) {
    const list = arr('deliveries');
    const i = list.findIndex((x) => x.id === id);
    if (i < 0) return null;
    list[i] = buildDeliveryRecord(list[i], { ...list[i], status });
    await saveErp();
    return arr('deliveries').find((x) => x.id === id) || null;
  }
  async function deleteDelivery(d) {
    const ok = await confirmDialog('Excluir entrega', `Excluir a entrega de "${deliveryCustomerName(d)}"? Esta ação não pode ser desfeita.`, 'Excluir');
    if (!ok) return;
    const list = arr('deliveries');
    const i = list.findIndex((x) => x.id === d.id);
    if (i >= 0) list.splice(i, 1);
    await saveErp();
    toast('Entrega excluída.');
    await renderRoute();
  }
  function openDeliveryRoute(d) {
    const urls = deliveryRouteUrls(d);
    const info = deliveryStatusInfo(d.status);
    const idx = DELIVERY_STATUS.findIndex((s) => s.value === info.value);
    const sale = deliverySalesList().find((s) => s.id === d.saleId);
    const steps = DELIVERY_STATUS.map((s, i) => `<div class="delivery-step${s.value === info.value ? ' active' : (i < idx ? ' done' : '')}"><span class="mi">${esc(s.icon)}</span><div><strong>${esc(s.label)}</strong><small>${s.value === 'preparando' ? 'Pedido em separação' : s.value === 'em_rota' ? 'Saiu da fábrica' : 'Recebido pelo cliente'}</small></div></div>`).join('');
    const meta = [
      { l: 'Cliente', v: deliveryCustomerName(d) || '—' },
      { l: 'Telefone', v: d.phone || '—' },
      { l: 'Endereço', v: deliveryDestination(d) || '—' },
      { l: 'Venda vinculada', v: d.saleId ? `${d.saleId}${sale ? ` · ${money(sale.total)}` : ''}` : '—' },
      { l: 'Criada em', v: dtBR(d.createdAt) },
      { l: 'Início da rota', v: d.startedAt ? dtBR(d.startedAt) : '—' },
      { l: 'Entrega finalizada em', v: d.deliveredAt ? dtBR(d.deliveredAt) : '—' }
    ];
    const routeHtml = urls
      ? `<div class="delivery-route-head">
           <div><span class="mi">warehouse</span><div><small>Fábrica (origem)</small><strong>${esc(urls.origin)}</strong></div></div>
           <span class="mi delivery-route-arrow">arrow_forward</span>
           <div><span class="mi">location_on</span><div><small>Cliente (destino)</small><strong>${esc(urls.destination)}</strong></div></div>
         </div>
         <div class="delivery-map-box">
           <div class="delivery-map-frame" id="deliveryMap" role="region" aria-label="Mapa da rota da fábrica até ${esc(deliveryCustomerName(d))}"></div>
           <div class="delivery-map-status" id="deliveryMapStatus" role="status"><span class="mi spin">sync</span><span>Calculando rota da fábrica até o cliente...</span></div>
         </div>
         <div class="delivery-route-info" id="deliveryRouteInfo" hidden></div>
         <p class="delivery-map-note"><span class="mi">info</span><span>Rota calculada via OpenStreetMap/OSRM a partir dos endereços informados; o mapa precisa de internet para carregar. Para navegação detalhada, use <strong>Abrir no Google Maps</strong>.</span></p>`
      : hintHtml('warning', 'Não foi possível montar a rota: informe o <strong>endereço de entrega</strong> e o <strong>endereço da fábrica</strong> em <a href="#/config-gerais"><strong>Configuracoes → Configurações gerais</strong></a>.');
    const next = info.value === 'preparando' ? { status: 'em_rota', label: 'Iniciar rota', icon: 'local_shipping' }
      : info.value === 'em_rota' ? { status: 'finalizada', label: 'Finalizar entrega', icon: 'check_circle' }
      : { status: 'preparando', label: 'Reabrir entrega', icon: 'refresh' };
    const foot = `${urls ? `<a class="btn ghost" href="${esc(urls.external)}" target="_blank" rel="noopener" data-delivery-open-maps><span class="mi">map</span>Abrir no Google Maps</a>` : ''}
      <button class="btn" type="button" data-delivery-edit><span class="mi">edit</span>Editar</button>
      <button class="btn" type="button" data-delivery-close>Fechar</button>
      <button class="btn ${info.value === 'finalizada' ? '' : 'primary'}" type="button" data-delivery-advance="${next.status}"><span class="mi">${esc(next.icon)}</span>${esc(next.label)}</button>`;
    let cleanupMap = null;
    openModal({
      title: `Entrega — ${deliveryCustomerName(d)}`,
      subtitle: d.saleId ? `Venda ${d.saleId} · ${info.label}` : info.label,
      size: 'lg',
      body: `<div class="delivery-steps">${steps}</div>
        <div class="delivery-meta">${meta.map((m) => `<div><small>${esc(m.l)}</small><strong>${esc(m.v)}</strong></div>`).join('')}</div>
        ${d.note ? `<div class="delivery-note"><span class="mi">notes</span><div><small>Observação</small><strong>${esc(d.note)}</strong></div></div>` : ''}
        <div class="section-label"><span class="mi">map</span>Rota da fábrica até o cliente</div>
        ${routeHtml}`,
      foot,
      onClose: () => { if (typeof cleanupMap === 'function') cleanupMap(); },
      onMount(m) {
        let map = null;
        let routeLayer = null;
        let disposed = false;
        const statusEl = m.querySelector('#deliveryMapStatus');
        const mapEl = m.querySelector('#deliveryMap');
        const infoEl = m.querySelector('#deliveryRouteInfo');
        cleanupMap = () => {
          disposed = true;
          if (map) { try { map.remove(); } catch { /* ignore */ } map = null; }
          routeLayer = null;
        };
        const showRouteError = (message) => {
          if (disposed || !statusEl || !mapEl) return;
          mapEl.style.visibility = 'hidden';
          if (infoEl) { infoEl.hidden = true; infoEl.innerHTML = ''; }
          statusEl.hidden = false;
          statusEl.className = 'delivery-map-status error';
          statusEl.innerHTML = `<span class="mi">error</span><div><strong>Não foi possível mostrar a rota no mapa</strong><p>${esc(message)}</p><button class="btn" type="button" data-delivery-route-retry><span class="mi">refresh</span>Tentar novamente</button></div>`;
        };
        const loadRoute = async () => {
          if (!urls || !mapEl || !statusEl || disposed) return;
          const LF = window.L;
          if (!LF) { showRouteError('O componente do mapa não foi carregado. Recarregue a página (Ctrl+F5) e tente novamente.'); return; }
          mapEl.style.visibility = 'hidden';
          if (infoEl) { infoEl.hidden = true; infoEl.innerHTML = ''; }
          statusEl.hidden = false;
          statusEl.className = 'delivery-map-status';
          statusEl.innerHTML = '<span class="mi spin">sync</span><span>Calculando rota da fábrica até o cliente...</span>';
          try {
            const data = await api(`/api/erp/route?origin=${encodeURIComponent(urls.origin)}&destination=${encodeURIComponent(urls.destination)}&city=${encodeURIComponent(d.city || '')}`);
            if (disposed || !mapEl.isConnected) return;
            if (!map) {
              map = LF.map(mapEl, { scrollWheelZoom: false, zoomControl: true, attributionControl: true });
              LF.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
                maxZoom: 19,
                attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
              }).addTo(map);
            }
            if (routeLayer) { map.removeLayer(routeLayer); routeLayer = null; }
            const line = LF.geoJSON(data.geometry, { style: { color: SITE_ROUTE_COLOR, weight: 6, opacity: 1, lineJoin: 'round', lineCap: 'round' } });
            const originIcon = LF.divIcon({ className: 'delivery-pin', html: '<span class="delivery-pin-badge origin"><span class="mi">warehouse</span></span>', iconSize: [34, 34], iconAnchor: [17, 17], popupAnchor: [0, -16] });
            const destIcon = LF.divIcon({ className: 'delivery-pin', html: '<span class="delivery-pin-badge dest"><span class="mi">location_on</span></span>', iconSize: [34, 34], iconAnchor: [17, 17], popupAnchor: [0, -16] });
            const originMarker = LF.marker([data.origin.lat, data.origin.lon], { icon: originIcon, title: 'Fábrica (origem)' })
              .bindPopup(`<strong>Fábrica (origem)</strong><br>${esc(data.origin.label || urls.origin)}`);
            const destLabel = data.destination.approximate ? 'Cliente (destino aproximado)' : 'Cliente (destino)';
            const destMarker = LF.marker([data.destination.lat, data.destination.lon], { icon: destIcon, title: destLabel })
              .bindPopup(`<strong>${destLabel}</strong><br>${esc(data.destination.label || urls.destination)}`);
            routeLayer = LF.layerGroup([line, originMarker, destMarker]).addTo(map);
            const bounds = line.getBounds();
            mapEl.style.visibility = 'visible';
            map.invalidateSize();
            if (bounds.isValid()) map.fitBounds(bounds, { padding: [28, 28], maxZoom: 17 });
            statusEl.hidden = true;
            statusEl.innerHTML = '';
            if (infoEl) {
              infoEl.hidden = false;
              infoEl.innerHTML = `<div class="delivery-route-stats">
                  <span class="delivery-route-chip"><span class="mi">route</span><strong>${esc(deliveryRouteDistance(data.distance))}</strong> de distância</span>
                  <span class="delivery-route-chip"><span class="mi">schedule</span><strong>${esc(deliveryRouteDuration(data.duration))}</strong> de viagem (carro)</span>
                </div>
                ${data.destination.approximate ? `<p class="delivery-route-warn"><span class="mi">warning</span><span>O endereço exato não foi localizado; a rota foi calculada até o centro de <strong>${esc(d.city || urls.destination)}</strong>. Confira o endereço no cadastro da entrega.</span></p>` : ''}`;
            }
          } catch (err) {
            if (err && (err.status === 401 || err.status === 403)) { closeModal(); openTokenModal(); return; }
            showRouteError(err.message || 'Não foi possível calcular a rota agora.');
          }
        };
        statusEl.addEventListener('click', (e) => {
          if (e.target.closest('[data-delivery-route-retry]')) loadRoute();
        });
        loadRoute();
        m.querySelector('[data-delivery-close]')?.addEventListener('click', closeModal);
        m.querySelector('[data-delivery-edit]')?.addEventListener('click', () => { closeModal(); openDeliveryForm(d); });
        m.querySelector('[data-delivery-advance]')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const target = btn.getAttribute('data-delivery-advance');
          btn.disabled = true;
          btn.innerHTML = '<span class="mi spin">sync</span>Salvando...';
          try {
            const updated = await setDeliveryStatus(d.id, target);
            toast(`Entrega atualizada: ${deliveryStatusInfo(target).label}.`);
            await renderRoute();
            if (updated) openDeliveryRoute(updated);
          } catch (err) {
            if (err && (err.status === 401 || err.status === 403)) { closeModal(); openTokenModal(); return; }
            toast(err.message || 'Erro ao atualizar a entrega.', 'error');
            btn.disabled = false;
            btn.innerHTML = `<span class="mi">${esc(next.icon)}</span>${esc(next.label)}`;
          }
        });
      }
    });
  }
  async function openDeliveryForm(item) {
    try { await Promise.all([ensureErp(), getSales(), getCustomers()]); } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) { openTokenModal(); return; }
      toast(err.message || 'Não foi possível carregar vendas e clientes.', 'error');
      return;
    }
    const isNew = !item;
    const sales = deliverySalesList().slice().reverse().slice(0, 40);
    const saleOpts = sales.map((s) => {
      const cli = typeof s.cliente === 'string' ? { nome: s.cliente } : (s.cliente || {});
      return { value: s.id, label: `${s.id} — ${cli.nome || 'Consumidor final'} — ${money(s.total)} (${dateBR(String(s.criadoEm || '').slice(0, 10))})` };
    });
    const editInfo = isNew ? null : deliveryAddressInfo(item);
    const values = isNew ? { saleId: '', customer: '', phone: '', address: '', city: '', status: 'preparando', note: '' } : { ...item, customer: deliveryCustomerName(item), address: deliveryAddressLine(item), city: editInfo.city || item.city || '', status: normalizeDeliveryStatus(item.status) };
    const fields = [
      { k: 'saleId', l: 'Venda vinculada (opcional)', t: 'select', opts: saleOpts, full: true, help: 'Ao escolher uma venda, o cliente e o endereço cadastrado são preenchidos automaticamente.' },
      { k: 'customer', l: 'Cliente', req: true, ph: 'Nome do cliente' },
      { k: 'phone', l: 'Telefone', ph: 'Ex.: 35999990000' },
      { k: 'address', l: 'Endereço de entrega', req: true, full: true, ph: 'Rua, número, bairro' },
      { k: 'city', l: 'Cidade / UF', ph: 'Ex.: Pouso Alegre - MG' },
      { k: 'status', l: 'Status', t: 'select', req: true, opts: DELIVERY_STATUS.map((s) => ({ value: s.value, label: s.label })) },
      { k: 'note', l: 'Observação', t: 'textarea', full: true, ph: 'Ponto de referência, horário combinado etc.' }
    ];
    openForm({
      title: isNew ? 'Nova entrega' : 'Editar entrega',
      subtitle: isNew ? 'Cadastre uma entrega para acompanhar o status e ver a rota no mapa.' : `Atualize os dados da entrega de ${deliveryCustomerName(item)}.`,
      fields, values, submitLabel: isNew ? 'Adicionar entrega' : 'Salvar alterações',
      onMount(m) {
        const saleSel = m.querySelector('#f_saleId');
        const custInput = m.querySelector('#f_customer');
        const setVal = (k, v) => { const el = m.querySelector('#f_' + k); if (el) el.value = v || ''; };
        saleSel.addEventListener('change', () => {
          const sale = deliverySalesList().find((s) => s.id === saleSel.value);
          if (!sale) return;
          const cli = typeof sale.cliente === 'string' ? { nome: sale.cliente } : (sale.cliente || {});
          const cust = (state.customersData || []).find((c) => norm(c.nome) === norm(cli.nome || ''));
          setVal('customer', cli.nome || cust?.nome || cli.nome || '');
          setVal('phone', cli.telefone || cust?.telefone || '');
          if (cust) {
            setVal('address', customerDeliveryAddressLine(cust));
            setVal('city', customerCityLabel(cust));
          } else {
            setVal('address', cli.endereco || '');
            setVal('city', cli.cidade || '');
          }
        });
        custInput.addEventListener('blur', () => {
          const name = norm(custInput.value);
          if (!name) return;
          const cust = (state.customersData || []).find((c) => norm(c.nome) === name);
          if (!cust) return;
          setVal('phone', cust.telefone || '');
          setVal('address', customerDeliveryAddressLine(cust));
          setVal('city', customerCityLabel(cust));
        });
      },
      onSubmit: async (out) => {
        const list = arr('deliveries');
        const idx = item ? list.findIndex((x) => x.id === item.id) : -1;
        const rec = buildDeliveryRecord(item || null, out);
        if (idx >= 0) list[idx] = rec; else list.push(rec);
        await saveErp();
        toast(isNew ? 'Entrega cadastrada.' : 'Entrega atualizada.');
        await renderRoute();
      }
    });
  }
  async function renderEntregas(ctx) {
    const [sd] = await Promise.all([getSales(), getCustomers(), ensureErp()]);
    const vendas = Array.isArray(sd) ? sd : (Array.isArray(sd.vendas) ? sd.vendas : []);
    const ui = state.ui[ctx.route] || (state.ui[ctx.route] = { q: '', status: '' });
    const actionsEl = ctx.setActions(`<a class="btn ghost" href="entregador.html" target="_blank" rel="noopener"><span class="mi">delivery_dining</span>App do entregador</a><button class="btn primary" type="button" data-new-delivery><span class="mi">add</span>Nova entrega</button>`);
    const factory = factoryAddress();
    ctx.root.innerHTML = `${hintHtml('local_shipping', `Acompanhe as entregas por status: <strong>Preparando</strong>, <strong>Em rota</strong> e <strong>Entrega finalizada</strong>. Clique em uma entrega para ver a <strong>rota da fábrica até o cliente desenhada no mapa</strong> e avançar o status.${factory ? ` Origem atual: <strong>${esc(factory)}</strong> · <a href="#/config-gerais">alterar endereço</a>` : ' <strong>Configure o endereço da fábrica</strong> em <a href="#/config-gerais">Configurações gerais</a> para montar as rotas.'} Os entregadores usam o <a href="entregador.html" target="_blank" rel="noopener"><strong>app Daggo Entregas</strong></a> com o código individual cadastrado em <a href="#/entregadores"><strong>Pessoas → Equipe → Entregador</strong></a> (ou o código geral de Configurações gerais).`, 'blue')}
      <div id="deliverySummary"></div>
      <div class="card"><div class="card-body">
        <div class="toolbar">
          <div class="input-search"><span class="mi">search</span><input class="input" id="deliverySearch" placeholder="Buscar por cliente, endereço, telefone ou venda..." value="${esc(ui.q || '')}" autocomplete="off"></div>
          <select class="select" id="deliveryStatusFilter" style="max-width:210px" aria-label="Filtrar por status">
            <option value="">Status: todos</option>
            ${DELIVERY_STATUS.map((s) => `<option value="${s.value}"${ui.status === s.value ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}
          </select>
          <span class="toolbar-count" id="deliveryCount"></span>
        </div>
        <div class="table-wrap"><table class="table delivery-table">
          <thead><tr><th>Cliente</th><th>Endereço</th><th>Venda</th><th>Status</th><th>Atualizada em</th><th></th></tr></thead>
          <tbody id="deliveryBody"></tbody>
        </table></div>
      </div></div>`;

    const summaryEl = ctx.root.querySelector('#deliverySummary');
    const body = ctx.root.querySelector('#deliveryBody');
    const countEl = ctx.root.querySelector('#deliveryCount');
    const searchEl = ctx.root.querySelector('#deliverySearch');
    const filterEl = ctx.root.querySelector('#deliveryStatusFilter');
    const salesById = new Map(vendas.map((s) => [s.id, s]));

    function paintSummary() {
      const list = arr('deliveries');
      const count = (st) => list.filter((d) => normalizeDeliveryStatus(d.status) === st).length;
      summaryEl.innerHTML = kpiGrid([
        { label: 'Preparando', value: String(count('preparando')), sub: 'aguardando saída da fábrica', icon: 'inventory_2', tone: 'amber' },
        { label: 'Em rota', value: String(count('em_rota')), sub: 'a caminho do cliente', icon: 'local_shipping', tone: 'blue' },
        { label: 'Entregas finalizadas', value: String(count('finalizada')), sub: 'recebidas pelo cliente', icon: 'check_circle', tone: 'green' },
        { label: 'Total de entregas', value: String(list.length), sub: 'registros no sistema', icon: 'delivery_dining', tone: 'dark' }
      ]);
    }
    function filtered() {
      const q = norm(ui.q || '').trim();
      return arr('deliveries').filter((d) => {
        const st = normalizeDeliveryStatus(d.status);
        // Entregas finalizadas saem da lista e ficam apenas no Hist?rico de entregas
        if (st === 'finalizada') return false;
        if (ui.status && st !== ui.status) return false;
        if (!q) return true;
        return norm([d.customer, d.customerName, d.address, d.city, d.phone, d.saleId, d.note].join(' ')).includes(q);
      }).sort((a, b) => {
        const order = { preparando: 0, em_rota: 1, finalizada: 2 };
        const diff = (order[normalizeDeliveryStatus(a.status)] ?? 9) - (order[normalizeDeliveryStatus(b.status)] ?? 9);
        if (diff) return diff;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });
    }
    function paint() {
      paintSummary();
      const list = filtered();
      const total = arr('deliveries').length;
      countEl.textContent = `${list.length} de ${total} entrega${total === 1 ? '' : 's'}`;
      if (!list.length) {
        body.innerHTML = `<tr><td colspan="6"><div class="empty"><span class="mi">local_shipping</span><strong>${total ? 'Nenhuma entrega para o filtro.' : 'Nenhuma entrega cadastrada ainda.'}</strong><p>${total ? 'Tente outro termo de busca ou status.' : 'Clique em "Nova entrega" para cadastrar e acompanhar a rota até o cliente.'}</p></div></td></tr>`;
        return;
      }
      body.innerHTML = list.map((d) => {
        const sale = salesById.get(d.saleId);
        const destination = deliveryDestination(d);
        const updated = d.deliveredAt || d.startedAt || d.createdAt;
        return `<tr class="delivery-row" data-delivery-open="${esc(d.id)}" tabindex="0" title="Abrir rota da entrega">
          <td><strong>${esc(deliveryCustomerName(d))}</strong><span class="sub">${esc(d.phone || 'Sem telefone')}</span></td>
          <td>${esc(destination || '—')}<span class="sub">${esc(deliveryAddressInfo(d).city || '—')}</span></td>
          <td>${d.saleId ? `<strong>${esc(d.saleId)}</strong>${sale ? `<span class="sub">${esc(money(sale.total))}</span>` : ''}` : '—'}</td>
          <td>${deliveryBadge(d.status)}</td>
          <td class="nowrap">${esc(dtBR(updated))}</td>
          <td class="actions">
            <button class="icon-btn" type="button" data-delivery-act="route" data-id="${esc(d.id)}" title="Ver rota no mapa"><span class="mi">map</span></button>
            <button class="icon-btn" type="button" data-delivery-act="edit" data-id="${esc(d.id)}" title="Editar entrega"><span class="mi">edit</span></button>
            <button class="icon-btn danger" type="button" data-delivery-act="del" data-id="${esc(d.id)}" title="Excluir entrega"><span class="mi">delete</span></button>
          </td>
        </tr>`;
      }).join('');
    }
    searchEl.addEventListener('input', () => { ui.q = searchEl.value; paint(); });
    filterEl.addEventListener('change', () => { ui.status = filterEl.value; paint(); });
    function openById(id) { const d = arr('deliveries').find((x) => x.id === id); if (d) openDeliveryRoute(d); }
    body.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-delivery-act]');
      try {
        if (act) {
          e.stopPropagation();
          const d = arr('deliveries').find((x) => x.id === act.getAttribute('data-id'));
          if (!d) return;
          const action = act.getAttribute('data-delivery-act');
          if (action === 'route') openDeliveryRoute(d);
          else if (action === 'edit') await openDeliveryForm(d);
          else if (action === 'del') await deleteDelivery(d);
          return;
        }
        const row = e.target.closest('[data-delivery-open]');
        if (row) openById(row.getAttribute('data-delivery-open'));
      } catch (err) {
        if (err && (err.status === 401 || err.status === 403)) openTokenModal();
        else toast(err.message || 'Erro na operação.', 'error');
      }
    });
    body.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest('[data-delivery-act]')) return;
      const row = e.target.closest('[data-delivery-open]');
      if (row) { e.preventDefault(); openById(row.getAttribute('data-delivery-open')); }
    });
    actionsEl.querySelector('[data-new-delivery]').addEventListener('click', () => openDeliveryForm(null));
    paint();
  }

  // ============================================================
  // Financeiro / configurações — helpers e telas
  // ============================================================
  function readFieldValue(el, t) {
    if (t === 'check') return !!el.checked;
    if (t === 'number' || t === 'money') return el.value === '' ? 0 : Number(el.value);
    if (t === 'csv') return el.value.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    return el.value.trim();
  }
  function configFieldsHtml(prefix, fields, values) {
    return fields.map((f) => `<div class="field${f.full ? ' full' : ''}">${(f.t || 'text') === 'check' ? '' : `<label for="f_${esc(prefix + f.k)}">${esc(f.l)}${f.req ? ' <span class="req">*</span>' : ''}</label>`}${fieldControl({ ...f, k: prefix + f.k }, values[f.k])}${f.help ? `<span class="help">${esc(f.help)}</span>` : ''}</div>`).join('');
  }
  function readConfigFields(container, prefix, fields) {
    const out = {}; let missing = null; let invalid = null;
    for (const f of fields) {
      const el = container.querySelector(`[name="${prefix}${f.k}"]`);
      if (!el) continue;
      const t = f.t || 'text';
      const v = readFieldValue(el, t);
      if (f.req && (v === '' || v === null || (Array.isArray(v) && !v.length))) { missing = f; break; }
      if ((t === 'number' || t === 'money') && !Number.isFinite(v)) { invalid = f; break; }
      out[f.k] = v;
    }
    return { out, missing, invalid };
  }
  async function renderConfigForm(ctx, cfg) {
    await ensureErp();
    const obj = erp()[cfg.key] || (erp()[cfg.key] = {});
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-save-config><span class="mi">save</span>Salvar configurações</button>`);

    const sections = Array.isArray(cfg.sections) && cfg.sections.length
      ? cfg.sections
      : [{ title: cfg.cardTitle || ctx.screen.title || 'Configurações', icon: cfg.cardIcon || 'settings', fields: cfg.fields || [] }];

    const renderSectionFields = (fields) => {
      return `<div class="cad-grid">${(fields || []).map((f) => {
        const val = obj[f.k];
        const id = 'cfg_' + f.k;
        const t = f.t || 'text';
        const req = f.req ? ' <b class="req">*</b>' : '';
        const help = f.help ? `<small class="muted" style="margin-top:4px;font-size:11px;">${esc(f.help)}</small>` : '';
        const span = f.full ? 'cad-col-12' : (f.col || 'cad-col-3');
        if (t === 'check') {
          const checked = val === undefined ? Boolean(f.def) : (val === true || val === 'true' || val === 1);
          return `<div class="field ${span}"><span>${esc(f.l)}</span>
            <label class="switch" style="margin-top:8px;"><input type="checkbox" id="${esc(id)}" name="${esc(f.k)}"${checked ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-label" id="${esc(id)}_lab">${checked ? 'Sim' : 'Não'}</span></label>
            ${help}
          </div>`;
        }
        if (t === 'textarea') {
          return `<label class="field ${span}"><span>${esc(f.l)}${req}</span><textarea class="input" id="${esc(id)}" name="${esc(f.k)}" rows="${f.rows || 4}" placeholder="${esc(f.ph || '')}">${esc(val ?? '')}</textarea>${help}</label>`;
        }
        if (t === 'select') {
          const opts = optionList(f.opts);
          const cur = val == null ? '' : String(val);
          let list = opts.slice();
          if (cur && !list.some((o) => o.value === cur)) list.unshift({ value: cur, label: cur });
          const blank = f.req ? '' : `<option value="">- Selecione -</option>`;
          return `<label class="field ${span}"><span>${esc(f.l)}${req}</span><select class="input" id="${esc(id)}" name="${esc(f.k)}">${blank}${list.map((o) => `<option value="${esc(o.value)}"${o.value===cur ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>${help}</label>`;
        }
        let type = 'text';
        if (t === 'number' || t === 'money') type = 'number';
        if (t === 'date') type = 'date';
        if (t === 'email') type = 'email';
        if (t === 'password') type = 'password';
        const step = t === 'money' ? ' step="0.01"' : t === 'number' ? ` step="${f.step || 'any'}"` : '';
        let v = val; if (v === undefined || v === null) v = f.def !== undefined ? f.def : '';
        return `<label class="field ${span}"><span>${esc(f.l)}${req}</span><input class="input" id="${esc(id)}" name="${esc(f.k)}" type="${type}"${step} value="${esc(v)}" placeholder="${esc(f.ph || '')}" autocomplete="off">${help}</label>`;
      }).join('')}</div>`;
    };

    const sectionsHtml = sections.map((sec, idx) => `
      <div class="card cad-card">
        <div class="cad-section-head" style="margin-bottom:16px;${idx===0?'padding-bottom:14px;border-bottom:1px solid #eef0f3;':''}">
          <div>
            <h3 style="font-size:16px;color:#2f3a4a;">${sec.icon ? `<span class="mi" style="font-size:18px;vertical-align:-3px;margin-right:6px;color:var(--orange);">${esc(sec.icon)}</span>` : ''}${esc(sec.title || '')}</h3>
            ${sec.desc ? `<p class="muted">${sec.desc}</p>` : (idx===0 && cfg.intro ? `<p class="muted">${cfg.intro}</p>` : '')}
          </div>
        </div>
        ${renderSectionFields(sec.fields)}
      </div>`).join('');

    ctx.root.innerHTML = `
      <div class="cad-page">
        ${cfg.topHtml || ''}
        <form id="cfgForm" novalidate>
          ${sectionsHtml}
          ${typeof cfg.bottomHtml === 'function' ? cfg.bottomHtml() : (cfg.bottomHtml || '')}
          <div class="cad-footer">
            <button class="btn primary" type="submit" id="cfgSaveBottom"><span class="mi">save</span>Salvar configurações</button>
          </div>
        </form>
      </div>`;

    ctx.root.querySelectorAll('.switch input[type="checkbox"]').forEach((inp) => {
      const lab = ctx.root.querySelector('#' + CSS.escape(inp.id + '_lab'));
      const sync = () => { if (lab) lab.textContent = inp.checked ? 'Sim' : 'Não'; };
      inp.addEventListener('change', sync);
    });

    async function applyFields({ quiet = false } = {}) {
      const { out, missing, invalid } = readConfigFields(ctx.root.querySelector('#cfgForm'), 'cfg_', cfg.fields);
      if (missing || invalid) {
        if (!quiet) toast(missing ? `Preencha o campo "${missing.l}".` : `Valor inválido em "${invalid.l}".`, 'error');
        return false;
      }
      let next = { ...obj, ...out };
      if (typeof cfg.beforeSave === 'function') { const res = await cfg.beforeSave(next); if (res) next = res; }
      erp()[cfg.key] = next;
      return true;
    }
    async function save(e) {
      if (e && e.preventDefault) e.preventDefault();
      if (!(await applyFields())) return;
      try { await flushAutoSave(); toast(cfg.savedMsg || 'Configuracoes salvas.'); await renderRoute(); } catch (err) { toast(err.message || 'Erro ao salvar.', 'error'); }
    }
    const form = ctx.root.querySelector('#cfgForm');
    if (form) {
      const autoApply = () => { applyFields({ quiet: true }).then((ok) => { if (ok) scheduleAutoSave(); }).catch(() => {}); };
      form.addEventListener('input', autoApply);
      form.addEventListener('change', autoApply);
      form.addEventListener('submit', save);
    }
    actionsEl.querySelector('[data-save-config]').addEventListener('click', save);
  }

  // ---------- Extrato de categorias ----------
  async function renderExtratoCategorias(ctx) {
    await ensureErp();
    let fin = null, fsum = null, finError = '';
    try { fin = await getFinance(); fsum = await getFinanceSummary(); } catch (err) { if (err.status === 401 || err.status === 403) throw err; finError = err.message || 'Não foi possível carregar o financeiro.'; }
    const finCats = fin.categories || [];
    const catName = (id) => finCats.find((c) => c.id === id)?.name || id;
    const finRows = (fsum.byCategory || []).map((b) => ({ name: b.categoryId === 'sem-categoria' ? 'Sem categoria' : catName(b.categoryId), receita: num(b.receita), despesa: num(b.despesa), saldo: round2(num(b.receita) - num(b.despesa)), origem: 'Financeiro' })).sort((a, b) => (b.receita + b.despesa) - (a.receita + a.despesa));
    const movs = arr('cashMovements');
    const erpMap = new Map();
    for (const m of movs) {
      const cname = m.category || 'Sem categoria';
      const prev = erpMap.get(cname) || { name: cname, receita: 0, despesa: 0 };
      if (m.type === 'entrada') prev.receita = round2(prev.receita + num(m.amount)); else prev.despesa = round2(prev.despesa + num(m.amount));
      erpMap.set(cname, prev);
    }
    const erpRows = Array.from(erpMap.values()).map((r) => ({ ...r, saldo: round2(r.receita - r.despesa), origem: 'Caixa ERP' })).sort((a, b) => (b.receita + b.despesa) - (a.receita + a.despesa));
    const totals = fsum.totals || { receitas: 0, despesas: 0, saldo: 0 };
    const erpIn = sumBy(movs.filter((m) => m.type === 'entrada'), (m) => m.amount);
    const erpOut = sumBy(movs.filter((m) => m.type === 'sada'), (m) => m.amount);
    const table = (rows) => tableHtml([{ l: 'Categoria' }, { l: 'Receitas', cls: 'num' }, { l: 'Despesas', cls: 'num' }, { l: 'Saldo', cls: 'num' }], rows.map((r) => `<tr><td><strong>${esc(r.name)}</strong></td><td class="num" style="color:var(--green)">${esc(money(r.receita))}</td><td class="num" style="color:var(--red)">${esc(money(r.despesa))}</td><td class="num strong" style="color:${r.saldo < 0 ? 'var(--red)' : 'var(--ink)'}">${esc(money(r.saldo))}</td></tr>`).join('') + (rows.length ? `<tr><td><strong>Total</strong></td><td class="num strong">${esc(money(sumBy(rows, (r) => r.receita)))}</td><td class="num strong">${esc(money(sumBy(rows, (r) => r.despesa)))}</td><td class="num strong">${esc(money(sumBy(rows, (r) => r.saldo)))}</td></tr>` : ''), 'Nenhum lançamento encontrado.', false);
    ctx.root.innerHTML = `${hintHtml('info', 'Visão por categoria: lançamentos do módulo <strong>Financeiro</strong> (receitas e despesas) e movimentações de caixa do ERP agrupadas por categoria.')}
      <div class="dash-grid">
        <div class="card"><div class="card-head"><h3><span class="mi">account_balance</span>Financeiro (lançamentos)</h3></div><div class="card-body">
          ${finError ? hintHtml('warning', `Não foi possível carregar o Financeiro: ${esc(finError)}`) : `${kpiGrid([{ label: 'Receitas', value: money(totals.receitas), icon: 'south_west', tone: 'green' }, { label: 'Despesas', value: money(totals.despesas), icon: 'north_east', tone: 'red' }, { label: 'Saldo', value: money(totals.saldo), icon: 'account_balance_wallet', tone: totals.saldo < 0 ? 'red' : 'blue' }])}${table(finRows)}`}
        </div></div>
        <div class="card"><div class="card-head"><h3><span class="mi">payments</span>Caixa do ERP (por categoria)</h3></div><div class="card-body">
          ${kpiGrid([{ label: 'Entradas', value: money(erpIn), icon: 'south_west', tone: 'green' }, { label: 'Saídas', value: money(erpOut), icon: 'north_east', tone: 'red' }, { label: 'Saldo', value: money(erpIn - erpOut), icon: 'savings', tone: erpIn - erpOut < 0 ? 'red' : 'blue' }])}${table(erpRows)}
        </div></div>
      </div>
      <div class="card"><div class="card-head"><h3><span class="mi">account_balance_wallet</span>Contas e saldos do Financeiro</h3></div><div class="card-body">
        ${tableHtml([{ l: 'Conta' }, { l: 'Tipo' }, { l: 'Saldo atual', cls: 'num' }], (fsum.accounts || []).map((a) => `<tr><td><strong>${esc(a.name)}</strong></td><td>${esc(a.type || '—')}</td><td class="num strong">${esc(money(a.balance))}</td></tr>`).join(''), 'Nenhuma conta cadastrada no Financeiro.', false)}
      </div></div>`;
  }

  // ---------- Importacao de contas (CSV) ----------
  async function renderImportacaoContas(ctx) {
    await ensureErp();
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-import><span class="mi">upload</span>Importar lançamentos</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Importe lançamentos colando linhas ou selecionando um arquivo CSV/TXT. Formato por linha: <strong>data;tipo;descrição;valor;categoria</strong>. Tipo: <code>entrada</code> ou <code>sada</code> (caixa) · <code>receber</code> ou <code>pagar</code> (contas). Datas em dd/mm/aaaa ou aaaa-mm-dd; valores com vírgula ou ponto.')}
      <div class="card"><div class="card-head"><h3><span class="mi">upload_file</span>Lançamentos para importar</h3></div><div class="card-body">
        <div class="toolbar"><input class="input" type="file" id="impFile" accept=".csv,.txt,text/csv,text/plain" style="max-width:320px"><button class="btn sm ghost" type="button" data-example>Preencher exemplo</button></div>
        <textarea class="input" id="impText" rows="10" placeholder="15/01/2026;entrada;Venda balcão;250,00;Receitas de Vendas&#10;16/01/2026;pagar;Fornecedor XYZ;480,50;Fornecedores"></textarea>
        <div id="impResult" style="margin-top:12px"></div>
      </div></div>`;
    function parseDateBR(s) {
      const v = String(s || '').trim();
      let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); if (m) return v;
      m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v); if (m) return `${m[3]}-${pad2(m[2])}-${pad2(m[1])}`;
      return '';
    }
    ctx.root.querySelector('#impFile').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      try { ctx.root.querySelector('#impText').value = await f.text(); } catch { toast('Não foi possível ler o arquivo.', 'error'); }
    });
    ctx.root.querySelector('[data-example]').addEventListener('click', () => {
      ctx.root.querySelector('#impText').value = `${dateBR(todaySP())};entrada;Venda recebida no balcão;250,00;Receitas de Vendas\n${dateBR(todaySP())};sada;Compra de embalagens;89,90;Fornecedores\n${dateBR(todaySP())};receber;Cliente Mercado Central - pedido 102;320,00;Receitas de Vendas\n${dateBR(todaySP())};pagar;Fornecedor de matéria-prima;1250,00;Fornecedores`;
    });
    actionsEl.querySelector('[data-import]').addEventListener('click', async () => {
      const raw = ctx.root.querySelector('#impText').value;
      const lines = raw.split(/\r\n/).map((l) => l.trim()).filter(Boolean);
      const result = ctx.root.querySelector('#impResult');
      if (!lines.length) { toast('Cole ou selecione as linhas para importar.', 'info'); return; }
      const errors = []; let ok = 0;
      const movs = arr('cashMovements'); const recs = arr('receivables'); const pays = arr('payables');
      const added = [];
      lines.forEach((line, idx) => {
        if (idx === 0 && /data;|data,|data\t/i.test(line)) return;
        const parts = line.split(/[;\t]|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((p) => p.replace(/^"|"$/g, '').trim());
        if (parts.length < 4) { errors.push(`Linha ${idx + 1}: informe ao menos data;tipo;descrição;valor.`); return; }
        const [dRaw, tipoRaw, desc, valRaw, catRaw] = parts;
        const date = parseDateBR(dRaw);
        const tipo = norm(tipoRaw);
        const amount = round2(toNumber(valRaw));
        if (!date) { errors.push(`Linha ${idx + 1}: data inválida "${dRaw}".`); return; }
        if (!amount || amount <= 0) { errors.push(`Linha ${idx + 1}: valor inválido "${valRaw}".`); return; }
        if (!desc) { errors.push(`Linha ${idx + 1}: descrição vazia.`); return; }
        const cat = catRaw || 'Importado';
        if (tipo === 'entrada' || tipo === 'sada' || tipo === 'entrada/sada') {
          const rec = { id: uid('cxa'), date, type: tipo.startsWith('entrada') ? 'entrada' : 'saída', description: desc, amount, account: 'Caixa', category: cat, note: 'Importado de arquivo/CSV' };
          movs.push(rec); added.push(rec); ok++;
        } else if (tipo === 'receber' || tipo === 'pagar') {
          const rec = { id: uid(tipo === 'receber' ? 'rec' : 'pay'), dueDate: date, [tipo === 'receber' ? 'customer' : 'supplier']: desc, description: `${cat} (importado)`, amount, status: 'pendente', paidAt: '' };
          if (tipo === 'receber') recs.push(rec); else pays.push(rec);
          added.push(rec); ok++;
        } else { errors.push(`Linha ${idx + 1}: tipo inválido "${tipoRaw}" (use entrada, sada, receber ou pagar).`); }
      });
      if (!ok) { result.innerHTML = hintHtml('error', `Nenhum lançamento importado. ${esc(errors.slice(0, 6).join(' '))}`); return; }
      arr('importLogs').push({ id: uid('imp'), date: todaySP(), type: 'contas', count: ok, errors: errors.length, note: `Importacao de contas: ${ok} lançamento(s), ${errors.length} erro(s)` });
      try {
        await saveErp();
        result.innerHTML = hintHtml('check_circle', `<strong>${ok} lançamento(s) importado(s).</strong> ${errors.length ? `${errors.length} linha(s) com erro: ${esc(errors.slice(0, 5).join(' '))}` : 'Nenhum erro encontrado.'}`, 'blue');
        ctx.root.querySelector('#impText').value = '';
        toast(`${ok} lançamento(s) importado(s).`);
      } catch (err) { result.innerHTML = hintHtml('error', esc(err.message || 'Erro ao salvar importação.')); }
    });
  }

  // ---------- Boletos ----------
  async function renderBoletos(ctx, opts = {}) {
    await ensureErp();
    const ui = state.ui[ctx.route] || (state.ui[ctx.route] = { q: '' });
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-new><span class="mi">add</span>Novo boleto</button>`);
    ctx.root.innerHTML = `${hintHtml('info', opts.note || 'Controle local de boletos: cadastre, acompanhe o vencimento, imprima os dados e marque como pago. A emissão bancária registrada depende de integração habilitada (Asaas/EFI).')}
      <div id="bolKpis"></div>
      <div class="card"><div class="card-body">
        <div class="toolbar"><div class="input-search"><span class="mi">search</span><input class="input" id="bolSearch" placeholder="Buscar por cliente, descrição, linha digitável..." value="${esc(ui.q)}" autocomplete="off"></div><span class="toolbar-count" id="bolCount"></span></div>
        <div id="bolTable"></div>
      </div></div>`;
    const isOverdue = (b) => b.status !== 'pago' && b.status !== 'cancelado' && b.dueDate && b.dueDate < todaySP();
    function paint() {
      const list = arr('boletos').slice().sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
      const q = norm(ui.q || '').trim();
      const filtered = !q ? list : list.filter((b) => norm(`${b.customer} ${b.description} ${b.linha || ''} ${b.status}`).includes(q));
      const pend = list.filter((b) => b.status !== 'pago' && b.status !== 'cancelado');
      const paid = list.filter((b) => b.status === 'pago');
      const overdue = list.filter(isOverdue);
      ctx.root.querySelector('#bolKpis').innerHTML = kpiGrid([
        { label: 'Em aberto', value: money(sumBy(pend, (b) => b.amount)), sub: `${pend.length} boleto(s)`, icon: 'receipt', tone: 'amber' },
        { label: 'Vencidos', value: money(sumBy(overdue, (b) => b.amount)), sub: `${overdue.length} vencido(s)`, icon: 'event_busy', tone: 'red' },
        { label: 'Pagos', value: money(sumBy(paid, (b) => b.amount)), sub: `${paid.length} pago(s)`, icon: 'task_alt', tone: 'green' },
        { label: 'Total cadastrado', value: String(list.length), sub: 'controle local', icon: 'receipt_long', tone: 'blue' }
      ]);
      ctx.root.querySelector('#bolCount').textContent = `${filtered.length} de ${list.length} boleto(s)`;
      ctx.root.querySelector('#bolTable').innerHTML = tableHtml([{ l: 'Cliente' }, { l: 'Descrição' }, { l: 'Valor', cls: 'num' }, { l: 'Vencimento' }, { l: 'Status' }, { l: 'Pago em' }], filtered.map((b) => `<tr>
        <td><strong>${esc(b.customer || '—')}</strong>${b.linha ? `<span class="sub">Linha: ${esc(String(b.linha).slice(0, 26))}${String(b.linha).length > 26 ? '…' : ''}</span>` : ''}</td>
        <td>${esc(b.description || '—')}</td><td class="num strong">${esc(money(b.amount))}</td>
        <td class="nowrap">${esc(dateBR(b.dueDate))}${isOverdue(b) ? '<span class="sub" style="color:var(--red)">vencido</span>' : ''}</td>
        <td>${badge(b.status || 'pendente')}</td><td class="nowrap">${b.paidAt ? esc(dateBR(b.paidAt)) : '—'}</td>
        <td class="actions"><button class="icon-btn" type="button" data-act="print" data-id="${esc(b.id)}" title="Imprimir dados do boleto"><span class="mi">print</span></button>${b.status !== 'pago' ? `<button class="icon-btn" type="button" data-act="paid" data-id="${esc(b.id)}" title="Marcar como pago"><span class="mi">task_alt</span></button>` : ''}<button class="icon-btn" type="button" data-act="edit" data-id="${esc(b.id)}" title="Editar"><span class="mi">edit</span></button><button class="icon-btn danger" type="button" data-act="del" data-id="${esc(b.id)}" title="Excluir"><span class="mi">delete</span></button></td>
      </tr>`).join('') || `<tr><td colspan="7"><div class="empty"><span class="mi">receipt</span><strong>Nenhum boleto cadastrado.</strong><p>Cadastre um boleto para acompanhar vencimentos e pagamentos.</p></div></td></tr>`, 'Nenhum boleto cadastrado.');
    }
    const BOL_FIELDS = [
      { k: 'customer', l: 'Cliente / sacado', req: true },
      { k: 'description', l: 'Descrição', ph: 'Ex.: Pedido 1023 - cotações' },
      { k: 'amount', l: 'Valor', t: 'money', req: true },
      { k: 'dueDate', l: 'Vencimento', t: 'date', req: true },
      { k: 'status', l: 'Status', t: 'select', opts: ['pendente', 'pago', 'vencido', 'cancelado'] },
      { k: 'paidAt', l: 'Data do pagamento', t: 'date' },
      { k: 'linha', l: 'Linha digitável / código de barras', full: true, ph: 'Opcional — copie do boleto emitido pelo banco' },
      { k: 'note', l: 'Observação', t: 'textarea', full: true }
    ];
    function openFormBoleto(b) {
      const isNew = !b;
      const values = isNew ? { customer: '', description: '', amount: 0, dueDate: todaySP(), status: 'pendente', paidAt: '', linha: '', note: '' } : { status: 'pendente', ...b };
      openForm({
        title: isNew ? 'Novo boleto' : 'Editar boleto', fields: BOL_FIELDS, values, submitLabel: isNew ? 'Cadastrar boleto' : 'Salvar alterações',
        onSubmit: async (out) => {
          if (out.status === 'pago' && !out.paidAt) out.paidAt = todaySP();
          if (out.status !== 'pago') out.paidAt = '';
          const rec = isNew ? { id: uid('bol'), ...out } : { ...b, ...out };
          const list = arr('boletos');
          if (isNew) list.push(rec); else { const i = list.findIndex((x) => x.id === b.id); if (i >= 0) list[i] = rec; }
          await saveErp();
          toast(isNew ? 'Boleto cadastrado.' : 'Boleto atualizado.');
          await renderRoute();
        }
      });
    }
    function printBoleto(b) {
      printDocument(`Boleto ${b.id}`, `<h1>${esc(erp().generalConfig.companyName || 'Daggo Química')}</h1><div class="muted">Boleto de controle local — documento sem valor bancário</div>
        <h2>Dados do boleto</h2>
        <div class="row"><span>Sacado</span><strong>${esc(b.customer || '—')}</strong></div>
        <div class="row"><span>Descrição</span><strong>${esc(b.description || '—')}</strong></div>
        <div class="row"><span>Valor</span><strong>${esc(money(b.amount))}</strong></div>
        <div class="row"><span>Vencimento</span><strong>${esc(dateBR(b.dueDate))}</strong></div>
        <div class="row"><span>Status</span><strong>${esc(b.status || 'pendente')}${b.paidAt ? ` em ${esc(dateBR(b.paidAt))}` : ''}</strong></div>
        <div class="row"><span>Linha digitável</span><strong>${esc(b.linha || 'não informada')}</strong></div>
        ${b.note ? `<p><strong>Observação:</strong> ${esc(b.note)}</p>` : ''}
        <p class="muted">Este é um registro de controle. Para emissão e registro bancário, configure a integração (Asaas/EFI) e use o boleto gerado pelo banco.</p>`);
    }
    paint();
    ctx.root.querySelector('#bolSearch').addEventListener('input', (e) => { ui.q = e.target.value; paint(); });
    actionsEl.querySelector('[data-new]').addEventListener('click', () => openFormBoleto(null));
    ctx.root.querySelector('#bolTable').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-act]'); if (!btn) return;
      const b = arr('boletos').find((x) => x.id === btn.getAttribute('data-id')); if (!b) return;
      const act = btn.getAttribute('data-act');
      if (act === 'edit') { openFormBoleto(b); return; }
      if (act === 'print') { printBoleto(b); return; }
      if (act === 'paid') { b.status = 'pago'; b.paidAt = todaySP(); try { await saveErp(); toast('Boleto marcado como pago.'); paint(); } catch (err) { toast(err.message || 'Erro ao salvar.', 'error'); } return; }
      if (act === 'del') {
        const ok = await confirmDialog('Excluir boleto', `Excluir o boleto de ${b.customer || 'cliente'} no valor de ${money(b.amount)}?`, 'Excluir'); if (!ok) return;
        const list = arr('boletos'); const i = list.findIndex((x) => x.id === b.id); if (i >= 0) list.splice(i, 1);
        try { await saveErp(); toast('Boleto excluído.'); paint(); } catch (err) { toast(err.message || 'Erro ao excluir.', 'error'); }
      }
    });
  }
  async function renderBoletosAsaas(ctx) {
    const cfg = erp().asaasConfig || {};
    return renderBoletos(ctx, { note: `Controle de boletos com foco em integração <strong>Asaas</strong>. Situacao da integração: ${cfg.enabled && cfg.apiKey ? '<span class="badge green">configurada localmente</span>' : '<span class="badge amber">não configurada</span>'} — ajuste em ASAAS → Vincular conta.` });
  }

  // ---------- ASAAS: vincular conta / criar conta ----------
  const ASAAS_CONFIG_FIELDS = [
    { k: 'enabled', l: 'Integração habilitada (controle local)', t: 'check' },
    { k: 'sandbox', l: 'Usar ambiente sandbox', t: 'check' },
    { k: 'apiKey', l: 'API Key', ph: 'Informe a chave do Asaas', help: 'Fica salva apenas no servidor local do ERP.' },
    { k: 'walletId', l: 'Wallet ID (carteira)', ph: 'Opcional' }
  ];
  const ASAAS_ACCOUNT_FIELDS = [
    { k: 'name', l: 'Nome / razão social', req: true },
    { k: 'email', l: 'E-mail' },
    { k: 'cpfCnpj', l: 'CPF/CNPJ' },
    { k: 'walletId', l: 'Wallet ID' },
    { k: 'status', l: 'Situação', t: 'select', opts: ['pendente', 'vinculada', 'erro'] }
  ];
  async function renderAsaasContas(ctx, opts = {}) {
    await ensureErp();
    const cfg = erp().asaasConfig || (erp().asaasConfig = { enabled: false, apiKey: '', walletId: '', sandbox: true });
    const uiKey = ctx.route + ':acc';
    const ui = state.ui[uiKey] || (state.ui[uiKey] = { q: '', editingId: '' });
    const list = () => arr('asaasAccounts');
    const editing = ui.editingId ? list().find((x) => x.id === ui.editingId) : null;
    const f = editing ? { ...editing } : { name: '', email: '', cpfCnpj: '', walletId: '', status: 'pendente', tipoCliente: 'Pessoa jurídica', ambiente: 'Produção', emailLogin: '', cpf: '', cnpj: '', birthDate: '', fundDate: '', companyType: '', phoneFixo: '', celular: '', website: '', faturamento: '', cep: '', logradouro: '', nmero: '', complemento: '', bairro: '' };
    f.tipoCliente = f.tipoCliente || (f.cpf ? 'Pessoa física' : 'Pessoa jurídica');
    f.ambiente = f.ambiente || 'Produção';
    f.emailLogin = f.emailLogin || '';
    f.cpf = f.cpf || '';
    f.cnpj = f.cnpj || '';
    f.birthDate = f.birthDate || '';
    f.fundDate = f.fundDate || '';
    f.companyType = f.companyType || '';
    f.phoneFixo = f.phoneFixo || '';
    f.celular = f.celular || '';
    f.website = f.website || '';
    f.faturamento = f.faturamento || f.faturamentoMensal || '';
    f.cep = f.cep || '';
    f.logradouro = f.logradouro || '';
    f.nmero = f.nmero || '';
    f.complemento = f.complemento || '';
    f.bairro = f.bairro || '';

    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" id="asNewBtn"><span class="mi">person_add</span>${opts.create ? 'Nova conta' : 'Adicionar conta'}</button>`);

    const statusOpts = ['pendente', 'vinculada', 'erro'].map((v) => `<option value="${esc(v)}"${v === (f.status || 'pendente') ? ' selected' : ''}>${esc(v.charAt(0).toUpperCase() + v.slice(1))}</option>`).join('');
    const ambienteOpts = ['Homologação', 'Produção'].map((v) => `<option value="${esc(v)}"${v === (f.ambiente || '') ? ' selected' : ''}>${esc(v)}</option>`).join('');
    const tipoClienteOpts = ['Pessoa física', 'Pessoa jurídica', 'Estrangeiro'].map((v) => `<option value="${esc(v)}"${v === (f.tipoCliente || '') ? ' selected' : ''}>${esc(v)}</option>`).join('');
    const empresaOpts = ['MEI - Microempreendedor Individual', 'LTDA - Sociedade Limitada', 'Empresário Individual', 'Associação'].map((v) => `<option value="${esc(v)}"${v === (f.companyType || '') ? ' selected' : ''}>${esc(v)}</option>`).join('');

    ctx.root.innerHTML = `
      <div class="cad-page">
        ${hintHtml('info', opts.note || (opts.create ? 'Cadastre uma subconta/credenciamento para cobranças. O cadastro fica registrado no ERP local.' : 'Vincule os dados da conta Asaas usada para cobranças. A configuração é salva localmente.'))}

        <div class="card cad-card">
          <div class="cad-section-head" style="margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid #eef0f3;">
            <div>
              <h3 style="font-size:16px;color:#2f3a4a;"><span class="mi" style="font-size:18px;vertical-align:-3px;margin-right:6px;color:var(--orange);">link</span>Configuração da integração Asaas</h3>
              <p class="muted">${cfg.enabled && cfg.apiKey ? 'Integração habilitada localmente.' : 'Integração não configurada. Preencha a API Key para habilitar.'}</p>
            </div>
            <span class="badge ${cfg.enabled && cfg.apiKey ? 'green' : 'amber'}">${cfg.enabled && cfg.apiKey ? 'Configurada' : 'Não configurada'}</span>
          </div>
          <div class="cad-grid" id="asaasCfg">
            <div class="field cad-col-3"><span>Integração habilitada</span>
              <label class="switch" style="margin-top:8px;"><input type="checkbox" id="as_enabled" name="enabled"${cfg.enabled ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-label" id="as_enabled_lab">${cfg.enabled ? 'Sim' : 'Não'}</span></label>
            </div>
            <div class="field cad-col-3"><span>Ambiente</span>
              <label class="switch" style="margin-top:8px;"><input type="checkbox" id="as_sandbox" name="sandbox"${cfg.sandbox !== false ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-label" id="as_sandbox_lab">${cfg.sandbox !== false ? 'Sandbox (teste)' : 'Produção'}</span></label>
            </div>
            <label class="field cad-col-4"><span>API Key</span><input class="input" id="as_apiKey" name="apiKey" type="password" value="${esc(cfg.apiKey || '')}" placeholder="Informe a chave do Asaas" autocomplete="off"><small class="muted" style="margin-top:4px;font-size:11px;">Fica salva apenas no servidor local do ERP.</small></label>
            <label class="field cad-col-2"><span>Wallet ID (carteira)</span><input class="input" id="as_walletId" name="walletId" type="text" value="${esc(cfg.walletId || '')}" placeholder="Opcional" autocomplete="off"></label>
          </div>
          <div class="cad-footer" style="padding-top:8px;">
            <button class="btn primary" type="button" id="asSaveCfg"><span class="mi">save</span>Salvar configuração</button>
          </div>
        </div>

        <div class="card cad-card">
          <div class="cad-section-head" style="margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid #eef0f3;">
            <div>
              <h3 style="font-size:16px;color:#2f3a4a;"><span class="mi" style="font-size:18px;vertical-align:-3px;margin-right:6px;color:var(--orange);">${opts.create ? 'person_add' : 'group'}</span>${editing ? 'Editar conta' : (opts.create ? 'Criar conta Asaas' : 'Dados da conta')}</h3>
              <p class="muted">${opts.create ? 'Preencha os dados da subconta/credenciamento. O cadastro fica registrado localmente com situação pendente.' : 'Cadastre ou vincule uma conta para cobranças.'}</p>
            </div>
            ${editing ? '<span class="badge amber">Editando</span>' : ''}
          </div>
          <form id="asForm" novalidate>
            <div class="cad-section-title">Informações Básicas</div>
            <div class="cad-grid">
              <label class="field cad-col-6"><span>Razão Social <b class="req">*</b></span><input class="input" id="as_name" value="${esc(f.name || '')}" placeholder="Digite o nome" autocomplete="off"></label>
              <label class="field cad-col-3"><span>Ambiente <b class="req">*</b></span><select class="input" id="as_ambiente">${ambienteOpts}</select></label>
              <label class="field cad-col-6"><span>Email de Contato <b class="req">*</b></span><input class="input" id="as_email" type="email" value="${esc(f.email || '')}" placeholder="contato@exemplo.com" autocomplete="off"></label>
              <label class="field cad-col-6"><span>Email de Login</span><input class="input" id="as_emailLogin" type="email" value="${esc(f.emailLogin || '')}" placeholder="login@exemplo.com" autocomplete="off"></label>
              <label class="field cad-col-4"><span>Wallet ID (opcional)</span><input class="input" id="as_walletIdAcc" value="${esc(f.walletId || '')}" placeholder="Identificador da carteira" autocomplete="off"></label>
              <label class="field cad-col-4"><span>Situação</span><select class="input" id="as_status">${statusOpts}</select></label>
            </div>

            <div class="cad-section-title">Documentos</div>
            <div class="cad-grid">
              <label class="field cad-col-3"><span>Tipo de cliente</span><select class="input" id="as_tipoCliente">${tipoClienteOpts}</select></label>
            </div>
            <div id="asDocCpf" style="display:none;">
              <div class="cad-grid">
                <label class="field cad-col-6"><span>CPF</span><input class="input" id="as_cpf" value="${esc(f.cpf || '')}" placeholder="000.000.000-00" autocomplete="off"></label>
                <label class="field cad-col-6"><span>Data de nascimento <b class="req">*</b></span><input class="input" id="as_birth" type="date" value="${esc(String(f.birthDate || '').slice(0,10))}"></label>
              </div>
            </div>
            <div id="asDocCnpj" style="display:none;">
              <div class="cad-grid">
                <label class="field cad-col-6"><span>CNPJ</span><input class="input" id="as_cnpj" value="${esc(f.cnpj || '')}" placeholder="00.000.000/0000-00" autocomplete="off"></label>
                <label class="field cad-col-6"><span>Data de fundação</span><input class="input" id="as_fund" type="date" value="${esc(String(f.fundDate || '').slice(0,10))}"></label>
                <label class="field cad-col-3"><span>Tipo de Empresa <b class="req">*</b></span><select class="input" id="as_empresa">${empresaOpts}</select></label>
              </div>
            </div>

            <div class="cad-section-title">Contato</div>
            <div class="cad-grid">
              <label class="field cad-col-6"><span>Telefone Fixo</span><input class="input" id="as_phoneFixo" type="tel" value="${esc(f.phoneFixo || '')}" placeholder="(00) 00000-0000" autocomplete="off"></label>
              <label class="field cad-col-6"><span>Celular <b class="req">*</b></span><input class="input" id="as_celular" type="tel" value="${esc(f.celular || '')}" placeholder="(00) 00000-0000" autocomplete="off"></label>
              <label class="field cad-col-6"><span>Website</span><input class="input" id="as_website" type="url" value="${esc(f.website || '')}" placeholder="https://www.exemplo.com" autocomplete="off"></label>
            </div>

            <div class="cad-section-title">Informações Financeiras</div>
            <div class="cad-grid">
              <label class="field cad-col-6"><span>Faturamento Mensal (R$) <b class="req">*</b></span><input class="input" id="as_faturamento" type="number" step="0.01" min="0" value="${esc(f.faturamento || '')}" placeholder="0,00"></label>
            </div>

            <div class="cad-section-title">Endereço</div>
            <div class="cad-grid">
              <label class="field cad-col-4"><span>CEP <b class="req">*</b></span><input class="input" id="as_cep" value="${esc(f.cep || '')}" placeholder="00000-000" autocomplete="off"></label>
              <label class="field cad-col-4"><span>Logradouro <b class="req">*</b></span><input class="input" id="as_logradouro" value="${esc(f.logradouro || '')}" placeholder="Rua, Avenida, etc." autocomplete="off"></label>
              <label class="field cad-col-2"><span>Número <b class="req">*</b></span><input class="input" id="as_nmero" value="${esc(f.nmero || '')}" placeholder="123" autocomplete="off"></label>
              <label class="field cad-col-4"><span>Complemento</span><input class="input" id="as_complemento" value="${esc(f.complemento || '')}" placeholder="Apto, Sala, etc." autocomplete="off"></label>
              <label class="field cad-col-4"><span>Bairro <b class="req">*</b></span><input class="input" id="as_bairro" value="${esc(f.bairro || '')}" placeholder="Nome do bairro" autocomplete="off"></label>
            </div>

            <div class="cad-footer">
              ${editing ? '<button class="btn" type="button" id="asCancelEdit">Cancelar edição</button>' : ''}
              <button class="btn primary" type="submit" id="asSaveAcc"><span class="mi">save</span>${editing ? 'Salvar alterações' : 'Cadastrar conta'}</button>
            </div>
          </form>
          <div class="cad-section-title">Instruções</div>
          <ul class="muted" style="margin:0 0 12px; padding-left:18px;">
            <li>Preencha os dados da subconta que será criada no Asaas.</li>
            <li>Para CPF, a data de nascimento é obrigatória. Para CNPJ, o tipo de empresa é obrigatório.</li>
            <li>Após a criação, a API Key será gerada automaticamente e poderá ser visualizada nesta tela.</li>
            <li>A subconta criada poderá ser utilizada para processar pagamentos de forma independente.</li>
          </ul>
        </div>

        <div class="card cad-card">
          <div class="cad-section-head"><div><h3>Contas cadastradas</h3><p class="muted">Contas Asaas registradas localmente.</p></div></div>
          <div class="toolbar" style="margin-bottom:10px;">
            <div class="input-search"><span class="mi">search</span><input class="input" id="asSearch" placeholder="Buscar conta..." value="${esc(ui.q || '')}" autocomplete="off"></div>
            <span class="toolbar-count" id="asCount"></span>
          </div>
          <div id="asTable"></div>
        </div>
      </div>`;

    // toggle CPF/CNPJ fields by tipo de cliente
    const tipoSel = ctx.root.querySelector('#as_tipoCliente');
    const cpfWrap = ctx.root.querySelector('#asDocCpf');
    const cnpjWrap = ctx.root.querySelector('#asDocCnpj');
    const syncDocType = () => {
      if (!tipoSel || !cpfWrap || !cnpjWrap) return;
      const v = tipoSel ? tipoSel.value : '';
      cpfWrap.style.display = v === 'Pessoa física' ? '' : 'none';
      cnpjWrap.style.display = v === 'Pessoa jurídica' ? '' : 'none';
    };
    if (tipoSel) tipoSel.addEventListener('change', syncDocType);
    syncDocType();

    // config switches
    const en = ctx.root.querySelector('#as_enabled');
    const sb = ctx.root.querySelector('#as_sandbox');
    if (en) en.addEventListener('change', () => { const lab = ctx.root.querySelector('#as_enabled_lab'); if (lab) lab.textContent = en.checked ? 'Sim' : 'Não'; });
    if (sb) sb.addEventListener('change', () => { const lab = ctx.root.querySelector('#as_sandbox_lab'); if (lab) lab.textContent = sb.checked ? 'Sandbox (teste)' : 'Produção'; });

    function paint() {
      const items = list();
      const q = norm(ui.q || '').trim();
      const filtered = !q ? items : items.filter((a) => norm(`${a.name} ${a.email} ${a.cpfCnpj} ${a.walletId}`).includes(q));
      const count = ctx.root.querySelector('#asCount');
      if (count) count.textContent = `${filtered.length} de ${items.length} conta(s)`;
      const table = ctx.root.querySelector('#asTable');
      if (table) table.innerHTML = tableHtml([{ l: 'Conta' }, { l: 'E-mail' }, { l: 'CPF/CNPJ' }, { l: 'Wallet ID' }, { l: 'Situação' }], filtered.map((a) => `<tr><td><strong>${esc(a.name || '?')}</strong></td><td>${esc(a.email || '?')}</td><td class="nowrap">${esc(a.cpfCnpj || '?')}</td><td>${esc(a.walletId || '?')}</td><td>${badge(a.status || 'pendente')}</td><td class="actions"><button class="icon-btn" type="button" data-edit="${esc(a.id)}" title="Editar"><span class="mi">edit</span></button><button class="icon-btn danger" type="button" data-del="${esc(a.id)}" title="Excluir"><span class="mi">delete</span></button></td></tr>`).join(''), 'Nenhuma conta cadastrada.');
    }

    paint();
    ctx.root.querySelector('#asSearch')?.addEventListener('input', (e) => { ui.q = e.target.value; paint(); });
    (actionsEl ? actionsEl.querySelector('#asNewBtn') : null)?.addEventListener('click', () => { ui.editingId = ''; renderRoute(); });
    ctx.root.querySelector('#asCancelEdit')?.addEventListener('click', () => { ui.editingId = ''; renderRoute(); });

    // CEP -> auto-preenche endere?o (Asaas)
    bindCepLookup(ctx.root.querySelector('#as_cep'), (data) => {
      const set = (id, val) => { const el = ctx.root.querySelector('#' + id); if (el && val) el.value = val; };
      set('as_cep', data.cep);
      set('as_logradouro', data.address);
      set('as_bairro', data.neighborhood);
      set('as_complemento', (!ctx.root.querySelector('#as_complemento')?.value ? data.complement : ''));
    });

    ctx.root.querySelector('#asSaveCfg')?.addEventListener('click', async () => {
      const out = {
        enabled: !!ctx.root.querySelector('#as_enabled')?.checked,
        sandbox: !!ctx.root.querySelector('#as_sandbox')?.checked,
        apiKey: String(ctx.root.querySelector('#as_apiKey')?.value || '').trim(),
        walletId: String(ctx.root.querySelector('#as_walletId')?.value || '').trim()
      };
      erp().asaasConfig = { ...cfg, ...out };
      try { await saveErp(); toast('Configuração do Asaas salva.'); await renderRoute(); } catch (err) { toast(err.message || 'Erro ao salvar.', 'error'); }
    });

    ctx.root.querySelector('#asForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = (id) => String(ctx.root.querySelector('#' + id)?.value || '').trim();
      const name = val('as_name');
      const email = val('as_email');
      const emailLogin = val('as_emailLogin');
      const walletId = val('as_walletIdAcc');
      const status = val('as_status') || 'pendente';
      const ambiente = val('as_ambiente') || 'Produção';
      const tipoCliente = val('as_tipoCliente') || 'Pessoa jurídica';
      const cpf = val('as_cpf');
      const cnpj = val('as_cnpj');
      const birthDate = val('as_birth');
      const fundDate = val('as_fund');
      const companyType = val('as_empresa');
      const phoneFixo = val('as_phoneFixo');
      const celular = val('as_celular');
      const website = val('as_website');
      const faturamento = val('as_faturamento');
      const cep = val('as_cep');
      const logradouro = val('as_logradouro');
      const nmero = val('as_nmero');
      const complemento = val('as_complemento');
      const bairro = val('as_bairro');
      if (!name) { toast('Informe a razão social.', 'error'); ctx.root.querySelector('#as_name')?.focus(); return; }
      if (!email) { toast('Informe o e-mail de contato.', 'error'); ctx.root.querySelector('#as_email')?.focus(); return; }
      if (tipoCliente === 'Pessoa física') {
        if (!cpf) { toast('Informe o CPF.', 'error'); ctx.root.querySelector('#as_cpf')?.focus(); return; }
        if (!birthDate) { toast('Informe a data de nascimento.', 'error'); ctx.root.querySelector('#as_birth')?.focus(); return; }
      }
      if (tipoCliente === 'Pessoa jurídica') {
        if (!cnpj) { toast('Informe o CNPJ.', 'error'); ctx.root.querySelector('#as_cnpj')?.focus(); return; }
        if (!companyType) { toast('Informe o tipo de empresa.', 'error'); ctx.root.querySelector('#as_empresa')?.focus(); return; }
      }
      if (!celular) { toast('Informe o celular.', 'error'); ctx.root.querySelector('#as_celular')?.focus(); return; }
      if (!cep || !logradouro || !nmero || !bairro) {
        toast('Preencha CEP, logradouro, número e bairro.', 'error');
        const miss = !cep ? '#as_cep' : (!logradouro ? '#as_logradouro' : (!nmero ? '#as_nmero' : '#as_bairro'));
        ctx.root.querySelector(miss)?.focus();
        return;
      }
      const cpfCnpj = tipoCliente === 'Pessoa física' ? cpf : (cnpj || '');
      const rec = editing ? { ...editing, name, email, emailLogin, cpfCnpj, walletId, status, ambiente, tipoCliente, cpf, cnpj, birthDate, fundDate, companyType, phoneFixo, celular, website, faturamento, cep, logradouro, nmero, complemento, bairro } : { id: uid('asaas'), name, email, emailLogin, cpfCnpj, walletId, status, ambiente, tipoCliente, cpf, cnpj, birthDate, fundDate, companyType, phoneFixo, celular, website, faturamento, cep, logradouro, nmero, complemento, bairro };
      const items = list();
      if (editing) { const i = items.findIndex((x) => x.id === editing.id); if (i >= 0) items[i] = rec; else items.push(rec); }
      else items.push(rec);
      try {
        await saveErp();
        ui.editingId = '';
        toast(editing ? 'Conta atualizada.' : 'Conta cadastrada.');
        await renderRoute();
      } catch (err) { toast(err.message || 'Erro ao salvar conta.', 'error'); }
    });

    ctx.root.querySelector('#asTable').addEventListener('click', async (e) => {
      const eb = e.target.closest('[data-edit]');
      const db = e.target.closest('[data-del]');
      if (eb) { ui.editingId = eb.getAttribute('data-edit') || ''; await renderRoute(); return; }
      if (db) {
        const acc = list().find((x) => x.id === db.getAttribute('data-del')); if (!acc) return;
        const ok = await confirmDialog('Excluir conta', `Excluir a conta "${acc.name}"?`, 'Excluir'); if (!ok) return;
        const items = list(); const i = items.findIndex((x) => x.id === acc.id); if (i >= 0) items.splice(i, 1);
        try { await saveErp(); if (ui.editingId === acc.id) ui.editingId = ''; toast('Conta excluída.'); await renderRoute(); } catch (err) { toast(err.message || 'Erro ao excluir.', 'error'); }
      }
    });
  }
  async function renderAsaasVincular(ctx) {
    return renderAsaasContas(ctx, { create: false, note: 'Vincule os dados da conta Asaas usada para cobranças (API Key e Wallet ID). A configuração é salva localmente; chamadas reais à API do Asaas somente ocorrem com integração habilitada no servidor.' });
  }
  async function renderAsaasCriarConta(ctx) {
    return renderAsaasContas(ctx, { create: true, note: 'Cadastre uma subconta/credenciamento para cobranças. O cadastro fica registrado localmente com situação <strong>pendente</strong> até a integração com o Asaas ser habilitada.' });
  }

  // ---------- Fidelidade: resgatar prêmios / cashback ----------
  async function renderFidelidadeResgates(ctx) {
    await ensureErp(); await getCustomers();
    const lc = erp().loyaltyConfig || {};
    const perReal = num(lc.pointsPerReal);
    const cashbackPct = num(lc.cashbackPct);
    const customers = state.customersData || [];
    const rewards = arr('rewards');
    const redemptions = arr('redemptions');
    const customerRows = customers.map((c) => {
      const total = num((c.historicoCompras || c.histricoCompras || {}).total);
      const earned = Math.floor(total * perReal);
      const my = redemptions.filter((r) => norm(r.customer) === norm(c.nome));
      const used = my.reduce((a, r) => a + num(r.points), 0);
      return { name: c.nome, total, earned, used, balance: earned - used };
    }).sort((a, b) => b.balance - a.balance);
    const totalPoints = customerRows.reduce((a, r) => a + Math.max(0, r.balance), 0);
    ctx.setActions(`<button class="btn ghost" type="button" data-refresh><span class="mi">refresh</span>Atualizar</button>`);
    ctx.root.innerHTML = `${hintHtml('info', perReal > 0 ? `Cada R$ 1,00 em compras gera <strong>${esc(fmtNum(perReal))} ponto(s)</strong>. O saldo de cada cliente ? calculado pelas compras registradas no PDV menos os resgates abaixo.` : 'O programa de pontos está sem regra de acúmulo configurada (pontos por real = 0). Ajuste em <a href="#/fidelidade-config"><strong>Configurações de fidelidade</strong></a> para os clientes passarem a acumular pontos.')}
      ${!lc.enabled ? hintHtml('warning', 'O programa de fidelidade está <strong>desativado</strong> nas configurações; os saldos abaixo são apenas uma simulação até você ativar.') : ''}
      ${kpiGrid([
        { label: 'Pontos em circulação', value: fmtNum(totalPoints), sub: 'saldo somado dos clientes', icon: 'stars', tone: 'dark' },
        { label: 'Clientes no programa', value: String(customerRows.filter((r) => r.balance > 0).length), sub: `${customers.length} cliente(s) cadastrado(s)`, icon: 'group', tone: 'blue' },
        { label: 'Prêmios ativos', value: String(rewards.filter((r) => r.active !== false).length), sub: `${rewards.length} prêmio(s) cadastrado(s)`, icon: 'redeem', tone: 'green' },
        { label: 'Resgates realizados', value: String(redemptions.length), sub: `${fmtNum(redemptions.reduce((a, r) => a + num(r.points), 0))} ponto(s) utilizados`, icon: 'history' }
      ])}
      <div class="card"><div class="card-head"><h3><span class="mi">redeem</span>Clientes e saldo de pontos</h3><span class="toolbar-count">${esc(fmtNum(perReal))} ponto(s) por R$ 1,00${cashbackPct > 0 ? ` • cashback ${esc(fmtPct(cashbackPct))}` : ''}</span></div><div class="card-body">
        ${tableHtml([{ l: 'Cliente' }, { l: 'Total comprado', cls: 'num' }, { l: 'Pontos acumulados', cls: 'num' }, { l: 'Resgatados', cls: 'num' }, { l: 'Saldo', cls: 'num' }], customerRows.map((r) => `<tr><td><strong>${esc(r.name)}</strong></td><td class="num">${esc(money(r.total))}</td><td class="num">${esc(fmtNum(r.earned))}</td><td class="num">${esc(fmtNum(r.used))}</td><td class="num strong">${esc(fmtNum(r.balance))}</td><td class="actions"><button class="icon-btn" type="button" data-redeem="${esc(r.name)}" title="Resgatar prêmio/cashback"${r.balance <= 0 ? ' disabled' : ''}><span class="mi">card_giftcard</span></button></td></tr>`).join(''), 'Nenhum cliente cadastrado.', true)}
        ${!rewards.some((r) => r.active !== false) ? hintHtml('info', 'Cadastre prêmios em <a href="#/fidelidade-premios"><strong>Cadastrar prêmios</strong></a> para habilitar o resgate.') : ''}
      </div></div>
      <div class="card"><div class="card-head"><h3><span class="mi">history</span>Resgates recentes</h3></div><div class="card-body">
        ${tableHtml([{ l: 'Data' }, { l: 'Cliente' }, { l: 'Prêmio / cashback' }, { l: 'Qtd', cls: 'num' }, { l: 'Pontos usados', cls: 'num' }, { l: 'Observação' }], redemptions.slice().reverse().map((r) => `<tr><td class="nowrap">${esc(dateBR(r.date))}</td><td>${esc(r.customer || '—')}</td><td><strong>${esc(r.reward || '—')}</strong></td><td class="num">${esc(fmtNum(r.qty || 1))}</td><td class="num">${esc(fmtNum(r.points))}</td><td>${esc(r.note || '—')}</td><td class="actions"><button class="icon-btn danger" type="button" data-del="${esc(r.id)}" title="Estornar resgate"><span class="mi">delete</span></button></td></tr>`).join(''), 'Nenhum resgate realizado ainda.', true)}
      </div></div>`;
    ctx.root.querySelector('[data-refresh]')?.addEventListener('click', async () => { state.customersData = null; await renderRoute(); });
    ctx.root.addEventListener('click', async (e) => {
      const rbtn = e.target.closest('[data-redeem]');
      if (rbtn) {
        const name = rbtn.getAttribute('data-redeem');
        const row = customerRows.find((r) => r.name === name); if (!row) return;
        const activeRewards = rewards.filter((r) => r.active !== false);
        if (!activeRewards.length) { toast('Cadastre um prêmio ativo antes de resgatar.', 'info'); return; }
        openForm({
          title: 'Resgatar prêmio / cashback', subtitle: `Cliente: ${name} — saldo de ${fmtNum(row.balance)} ponto(s)`,
          fields: [
            { k: 'rewardId', l: 'Prêmio', t: 'select', req: true, opts: activeRewards.map((r) => ({ value: r.id, label: `${r.name} — ${fmtNum(r.points)} pts${r.stock !== undefined && r.stock !== '' ? ` (estoque ${fmtNum(r.stock)})` : ''}` })) },
            { k: 'qty', l: 'Quantidade', t: 'number', def: 1, req: true },
            { k: 'note', l: 'Observação', t: 'textarea', full: true }
          ],
          values: { rewardId: activeRewards[0].id, qty: 1, note: '' }, submitLabel: 'Confirmar resgate',
          onSubmit: async (out) => {
            const rw = activeRewards.find((r) => r.id === out.rewardId);
            if (!rw) throw new Error('Selecione um prêmio válido.');
            const qty = Math.floor(num(out.qty));
            if (qty < 1) throw new Error('Informe uma quantidade válida.');
            const pts = round2(num(rw.points) * qty);
            if (pts > row.balance) throw new Error(`Saldo insuficiente: o cliente tem ${fmtNum(row.balance)} ponto(s) e o resgate precisa de ${fmtNum(pts)}.`);
            if (rw.stock !== undefined && rw.stock !== '' && num(rw.stock) < qty) throw new Error(`Estoque insuficiente do prêmio "${rw.name}" (disponível: ${fmtNum(rw.stock)}).`);
            if (rw.stock !== undefined && rw.stock !== '') rw.stock = round2(num(rw.stock) - qty);
            arr('redemptions').push({ id: uid('resg'), date: todaySP(), customer: name, reward: rw.name, rewardId: rw.id, qty, points: pts, note: out.note || '' });
            await saveErp();
            toast(`Resgate registrado: ${rw.name} (${fmtNum(pts)} pontos).`);
            await renderRoute();
          }
        });
        return;
      }
      const dbtn = e.target.closest('[data-del]');
      if (dbtn) {
        const r = arr('redemptions').find((x) => x.id === dbtn.getAttribute('data-del')); if (!r) return;
        const ok = await confirmDialog('Estornar resgate', `Estornar o resgate de "${r.reward}" por ${r.customer}? Os pontos voltam a ficar disponíveis para o cliente.`, 'Estornar');
        if (!ok) return;
        const list = arr('redemptions'); const i = list.findIndex((x) => x.id === r.id); if (i >= 0) list.splice(i, 1);
        const rw = arr('rewards').find((x) => x.id === r.rewardId) || arr('rewards').find((x) => norm(x.name) === norm(r.reward));
        if (rw && rw.stock !== undefined && rw.stock !== '') rw.stock = round2(num(rw.stock) + num(r.qty || 1));
        try { await saveErp(); toast('Resgate estornado.'); await renderRoute(); } catch (err) { toast(err.message || 'Erro ao estornar.', 'error'); }
      }
    });
  }

  // ---------- Configurações gerais: importação de dados ----------
  async function renderImportacaoDados(ctx) {
    await ensureErp();
    ctx.root.innerHTML = `${hintHtml('info', 'Importe clientes e produtos em massa a partir de linhas CSV/TXT. Cada linha é validada e gravada pelo mesmo cadastro usado pelo sistema. Registre o resultado no histórico de importações.')}
      <div class="dash-grid">
        <div class="card"><div class="card-head"><h3><span class="mi">group</span>Importar clientes (pessoas)</h3></div><div class="card-body">
          <p class="muted" style="margin-top:0;font-size:12.5px">Formato: <code>nome;email;telefone;cpfCnpj;cidade</code> (e-mail, telefone, documento e cidade são opcionais).</p>
          <input class="input" type="file" id="impCliFile" accept=".csv,.txt,text/csv,text/plain" style="margin-bottom:8px">
          <textarea class="input" id="impCliText" rows="7" placeholder="Maria Souza;maria@email.com;35999990000;12345678901;Pouso Alegre"></textarea>
          <div class="form-actions"><button class="btn primary" type="button" data-import-cli><span class="mi">upload</span>Importar clientes</button></div>
          <div id="impCliResult"></div>
        </div></div>
        <div class="card"><div class="card-head"><h3><span class="mi">inventory_2</span>Importar produtos</h3></div><div class="card-body">
          <p class="muted" style="margin-top:0;font-size:12.5px">Formato: <code>cdigo;nome;preao</code> (se o código já existir, o produto é atualizado; vírgula decimal é aceita).</p>
          <input class="input" type="file" id="impProFile" accept=".csv,.txt,text/csv,text/plain" style="margin-bottom:8px">
          <textarea class="input" id="impProText" rows="7" placeholder="DG-900;Daggo Novo Produto;79,90"></textarea>
          <div class="form-actions"><button class="btn primary" type="button" data-import-pro><span class="mi">upload</span>Importar produtos</button></div>
          <div id="impProResult"></div>
        </div></div>
      </div>
      <div class="card"><div class="card-head"><h3><span class="mi">history</span>Historico de importações</h3></div><div class="card-body">
        ${tableHtml([{ l: 'Data' }, { l: 'Tipo' }, { l: 'Registros' }, { l: 'Erros', cls: 'num' }, { l: 'Observação' }], arr('importLogs').slice().reverse().map((l) => `<tr><td class="nowrap">${esc(dateBR(l.date))}</td><td>${esc(l.type || '—')}</td><td class="num">${esc(fmtNum(l.count || 0))}</td><td class="num">${esc(fmtNum(l.errors || 0))}</td><td>${esc(l.note || '—')}</td></tr>`).join(''), 'Nenhuma importação registrada.', false)}
      </div></div>`;
    function bindFile(inputId, textId) {
      ctx.root.querySelector(inputId).addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0]; if (!f) return;
        try { ctx.root.querySelector(textId).value = await f.text(); } catch { toast('Não foi possível ler o arquivo.', 'error'); }
      });
    }
    function linesOf(text) { return String(text || '').split(/\r\n/).map((l) => l.trim()).filter(Boolean); }
    bindFile('#impCliFile', '#impCliText'); bindFile('#impProFile', '#impProText');
    ctx.root.querySelector('[data-import-cli]').addEventListener('click', async (e) => {
      const btn = e.currentTarget; const result = ctx.root.querySelector('#impCliResult');
      const lines = linesOf(ctx.root.querySelector('#impCliText').value);
      if (!lines.length) { toast('Informe ao menos uma linha de cliente.', 'info'); return; }
      btn.disabled = true; btn.innerHTML = '<span class="mi spin">sync</span>Importacao...';
      let ok = 0; const errors = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (i === 0 && /^nome\s*[;,]/i.test(line)) continue;
        const p = line.split(/[;\t]/).map((x) => x.trim());
        const nome = p[0] || '';
        const email = (p[1] || '').toLowerCase();
        const telefone = (p[2] || '').replace(/\D/g, '');
        const cpfCnpj = (p[3] || '').replace(/\D/g, '');
        const cidade = p[4] || '';
        if (nome.length < 2) { errors.push(`Linha ${i + 1}: nome inválido.`); continue; }
        try {
          const body = { cliente: { nome, email, telefone, cpfCnpj, cidade, origem: 'importacao' } };
          await api('/api/customers/upsert', { method: 'POST', body: JSON.stringify(body) });
          ok++;
        } catch (err) { errors.push(`Linha ${i + 1}: ${err.message || 'erro'}`); }
      }
      invalidateCustomers();
      try {
        if (ok > 0 || errors.length) arr('importLogs').push({ id: uid('imp'), date: todaySP(), type: 'clientes', count: ok, errors: errors.length, note: `Importacao de clientes: ${ok} registro(s), ${errors.length} erro(s)` });
        await saveErp();
      } catch (err) { errors.push(`Ao salvar histórico: ${err.message}`); }
      result.innerHTML = hintHtml(errors.length ? 'warning' : 'check_circle', `<strong>${ok} cliente(s) importado(s).</strong> ${errors.length ? `${errors.length} erro(s): ${esc(errors.slice(0, 5).join(' | '))}` : 'Todas as linhas foram processadas.'}`, errors.length ? '' : 'blue');
      btn.disabled = false; btn.innerHTML = '<span class="mi">upload</span>Importar clientes';
      if (ok) { ctx.root.querySelector('#impCliText').value = ''; toast(`${ok} cliente(s) importado(s).`); }
    });
    ctx.root.querySelector('[data-import-pro]').addEventListener('click', async (e) => {
      const btn = e.currentTarget; const result = ctx.root.querySelector('#impProResult');
      const lines = linesOf(ctx.root.querySelector('#impProText').value);
      if (!lines.length) { toast('Informe ao menos uma linha de produto.', 'info'); return; }
      btn.disabled = true; btn.innerHTML = '<span class="mi spin">sync</span>Importacao...';
      let ok = 0; const errors = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (i === 0 && /^(cdigo|código|code)\s*[;,]/i.test(line)) continue;
        const p = line.split(/[;\t]/).map((x) => x.trim());
        const code = p[0] || ''; const name = p[1] || ''; const price = round2(toNumber(p[2] || 0));
        if (!name) { errors.push(`Linha ${i + 1}: nome do produto vazio.`); continue; }
        if (!(price >= 0) || price > 999999) { errors.push(`Linha ${i + 1}: preço inválido.`); continue; }
        try {
          await api('/api/products/upsert', { method: 'POST', body: JSON.stringify({ code, name, price, active: true }) });
          ok++;
        } catch (err) { errors.push(`Linha ${i + 1}: ${err.message || 'erro'}`); }
      }
      invalidateProducts();
      try {
        if (ok > 0 || errors.length) arr('importLogs').push({ id: uid('imp'), date: todaySP(), type: 'produtos', count: ok, errors: errors.length, note: `Importacao de produtos: ${ok} registro(s), ${errors.length} erro(s)` });
        await saveErp();
      } catch (err) { errors.push(`Ao salvar histórico: ${err.message}`); }
      result.innerHTML = hintHtml(errors.length ? 'warning' : 'check_circle', `<strong>${ok} produto(s) importado(s).</strong> ${errors.length ? `${errors.length} erro(s): ${esc(errors.slice(0, 5).join(' | '))}` : 'Todas as linhas foram processadas.'}`, errors.length ? '' : 'blue');
      btn.disabled = false; btn.innerHTML = '<span class="mi">upload</span>Importar produtos';
      if (ok) { ctx.root.querySelector('#impProText').value = ''; toast(`${ok} produto(s) importado(s).`); }
    });
  }

  // ---------- Configuracoes: download de XML ----------
  async function renderXmlDownload(ctx) {
    await ensureErp();
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-new-xml><span class="mi">upload_file</span>Adicionar XML</button>`);
    const files = () => arr('fiscalFiles');
    ctx.root.innerHTML = `${hintHtml('info', 'Armazene e baixe os XMLs de documentos fiscais (NF-e, NFC-e, NFS-e) direto do servidor local. O conteúdo fica salvo no cadastro do ERP; use o botão Adicionar XML para enviar o arquivo autorizado.')}
      <div id="xmlKpis"></div>
      <div class="card"><div class="card-body"><div id="xmlTable"></div></div></div>`;
    function paint() {
      const list = files();
      const totalSize = list.reduce((a, f) => a + String(f.content || '').length, 0);
      ctx.root.querySelector('#xmlKpis').innerHTML = kpiGrid([
        { label: 'XMLs armazenados', value: String(list.length), sub: 'arquivos disponíveis para download', icon: 'folder_zip', tone: 'blue' },
        { label: 'Espaço utilizado', value: `${fmtNum(totalSize / 1024)} KB`, sub: 'conteúdo dos XMLs', icon: 'sd_storage' },
        { label: 'Último XML', value: list.length ? dateBR(list[list.length - 1].date) : '—', sub: list.length ? (list[list.length - 1].name || 'arquivo') : 'nenhum arquivo', icon: 'description', tone: 'green' }
      ]);
      ctx.root.querySelector('#xmlTable').innerHTML = tableHtml([{ l: 'Arquivo' }, { l: 'Tipo' }, { l: 'Data' }, { l: 'Tamanho', cls: 'num' }, { l: 'Observação' }], list.slice().reverse().map((f) => `<tr><td><strong>${esc(f.name || 'documento.xml')}</strong></td><td>${badge(f.kind || 'XML')}</td><td class="nowrap">${esc(dateBR(f.date))}</td><td class="num">${esc(fmtNum(String(f.content || '').length / 1024))} KB</td><td>${esc(f.note || '—')}</td><td class="actions"><button class="icon-btn" type="button" data-download="${esc(f.id)}" title="Baixar XML"><span class="mi">download</span></button><button class="icon-btn danger" type="button" data-del="${esc(f.id)}" title="Excluir"><span class="mi">delete</span></button></td></tr>`).join(''), 'Nenhum XML armazenado.');
    }
    paint();
    actionsEl.querySelector('[data-new-xml]').addEventListener('click', () => {
      openModal({
        title: 'Adicionar XML fiscal', subtitle: 'Envie o arquivo .xml autorizado ou cole o conteúdo. Limite de 400 KB por arquivo.',
        body: `<div class="form-grid">
            <div class="field"><label for="xmlKind">Tipo de documento</label><select class="select" id="xmlKind"><option>NF-e</option><option>NFC-e</option><option>NFS-e</option><option>CT-e</option><option>Outro</option></select></div>
            <div class="field"><label for="xmlDate">Data do documento</label><input class="input" type="date" id="xmlDate" value="${todaySP()}"></div>
            <div class="field full"><label for="xmlUpload">Arquivo XML</label><input class="input" type="file" id="xmlUpload" accept=".xml,text/xml,application/xml"></div>
            <div class="field full"><label for="xmlContentText">Ou cole o conteúdo</label><textarea class="input" id="xmlContentText" rows="7" placeholder="&lt;nfeProc&gt;...&lt;/nfeProc&gt;"></textarea></div>
            <div class="field full"><label for="xmlObs">Observação</label><input class="input" id="xmlObs" placeholder="Ex.: NF-e 1234 fornecedor XYZ"></div>
            <div class="field full" id="xmlUpError" style="display:none"></div>
          </div>`,
        foot: `<button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="button" data-save-xml><span class="mi">save</span>Armazenar XML</button>`,
        onMount(m) {
          const content = m.querySelector('#xmlContentText');
          let fileName = '';
          m.querySelector('#xmlUpload').addEventListener('change', async (e) => {
            const f = e.target.files && e.target.files[0]; if (!f) return;
            fileName = f.name;
            try { content.value = await f.text(); } catch { toast('Não foi possível ler o arquivo.', 'error'); }
          });
          m.querySelector('[data-cancel]').addEventListener('click', closeModal);
          m.querySelector('[data-save-xml]').addEventListener('click', async () => {
            const errBox = m.querySelector('#xmlUpError');
            const text = content.value.trim();
            const kind = m.querySelector('#xmlKind').value;
            const date = m.querySelector('#xmlDate').value || todaySP();
            const note = m.querySelector('#xmlObs').value.trim();
            errBox.style.display = 'none';
            if (!text) { errBox.style.display = ''; errBox.innerHTML = hintHtml('error', 'Selecione um arquivo ou cole o conteúdo do XML.'); return; }
            if (!/^</.test(text)) { errBox.style.display = ''; errBox.innerHTML = hintHtml('error', 'O conteúdo não parece ser um XML válido.'); return; }
            if (text.length > 400000) { errBox.style.display = ''; errBox.innerHTML = hintHtml('error', 'XML muito grande para o armazenamento local (máximo 400 KB).'); return; }
            const name = fileName || `${kind.replace(/\s+/g, '-').toLowerCase()}-${date}-${files().length + 1}.xml`;
            files().push({ id: uid('xml'), name, kind, date, size: text.length, content: text, note });
            try { await saveErp(); closeModal(); toast('XML armazenado.'); await renderRoute(); } catch (err) { errBox.style.display = ''; errBox.innerHTML = hintHtml('error', esc(err.message || 'Erro ao salvar XML.')); }
          });
        }
      });
    });
    ctx.root.querySelector('#xmlTable').addEventListener('click', async (e) => {
      const d = e.target.closest('[data-download]'); const del = e.target.closest('[data-del]');
      if (d) {
        const f = files().find((x) => x.id === d.getAttribute('data-download')); if (!f) return;
        downloadFile(f.name || 'documento.xml', f.content || '', 'application/xml;charset=utf-8'); toast('Download iniciado.');
      }
      if (del) {
        const f = files().find((x) => x.id === del.getAttribute('data-del')); if (!f) return;
        const ok = await confirmDialog('Excluir XML', `Excluir o arquivo "${f.name}"?`, 'Excluir'); if (!ok) return;
        const list = files(); const i = list.findIndex((x) => x.id === f.id); if (i >= 0) list.splice(i, 1);
        try { await saveErp(); toast('XML excluído.'); paint(); } catch (err) { toast(err.message || 'Erro ao excluir.', 'error'); }
      }
    });
  }

  // ---------- Relatorios ----------
  const REPORT_DATASETS = [
    {
      id: 'vendas', label: 'Vendas', load: () => getSales(), hasDate: true,
      items: () => state.salesData.vendas || [], dateOf: (s) => spDay(s.criadoEm),
      columns: [{ l: 'Data/hora' }, { l: 'Venda' }, { l: 'Cliente' }, { l: 'Vendedor' }, { l: 'Pagamento' }, { l: 'Itens', cls: 'num' }, { l: 'Desconto', cls: 'num' }, { l: 'Total', cls: 'num' }],
      rowOf: (s) => [dtBR(s.criadoEm), s.id, s.cliente.nome || 'Consumidor final', s.vendedor || '—', payLabelSale(s), String((s.itens || []).length), money(s.desconto), money(s.total)],
      summary: (list) => { const total = sumBy(list, (s) => s.total); return [{ label: 'Total vendido', value: money(total), icon: 'payments', tone: 'dark' }, { label: 'Vendas', value: String(list.length), icon: 'point_of_sale' }, { label: 'Ticket médio', value: money(list.length ? total / list.length : 0), icon: 'trending_up', tone: 'blue' }, { label: 'Descontos', value: money(sumBy(list, (s) => s.desconto)), icon: 'sell', tone: 'amber' }]; }
    },
    {
      id: 'clientes', label: 'Clientes', load: () => getCustomers(), hasDate: false,
      items: () => state.customersData || [], dateOf: () => '',
      columns: [{ l: 'Nome' }, { l: 'Telefone' }, { l: 'E-mail' }, { l: 'CPF/CNPJ' }, { l: 'Cidade' }, { l: 'Classificação' }, { l: 'Compras', cls: 'num' }, { l: 'Total comprado', cls: 'num' }],
      rowOf: (c) => [c.nome, c.telefone || '—', c.email || '—', c.cpfCnpj || '—', c.cidade || '—', c.classificacao || '—', String((c.historicoCompras?.quantidade || c.histricoCompras?.quantidade || 0)), money((c.historicoCompras?.total || c.histricoCompras?.total || 0))],
      summary: (list) => [{ label: 'Clientes', value: String(list.length), icon: 'group' }, { label: 'Total comprado', value: money(sumBy(list, (c) => (c.historicoCompras?.total || c.histricoCompras?.total || 0))), icon: 'payments', tone: 'green' }, { label: 'Com compras', value: String(list.filter((c) => ((c.historicoCompras?.quantidade || c.histricoCompras?.quantidade || 0)) > 0).length), icon: 'shopping_bag', tone: 'blue' }]
    },
    {
      id: 'produtos', label: 'Produtos do catálogo (PDV)', load: () => getProducts(), hasDate: false,
      items: () => mergedProducts(), dateOf: () => '',
      columns: [{ l: 'Código' }, { l: 'Produto' }, { l: 'Preço', cls: 'num' }, { l: 'Custo', cls: 'num' }, { l: 'Estoque', cls: 'num' }, { l: 'Ativo' }],
      rowOf: (p) => [p.code || '—', p.name, money(p.price), money(p.cost), fmtNum(p.stock), p.active !== false ? 'Sim' : 'Não'],
      summary: (list) => [{ label: 'Produtos', value: String(list.length), icon: 'inventory_2' }, { label: 'Ativos', value: String(list.filter((p) => p.active !== false).length), icon: 'task_alt', tone: 'green' }, { label: 'Valor em estoque', value: money(sumBy(list, (p) => num(p.stock) * (num(p.cost) || num(p.price)))), icon: 'savings', tone: 'blue' }]
    },
    {
      id: 'estoque', label: 'Posição de estoque', load: () => getProducts(), hasDate: false,
      items: () => mergedProducts(), dateOf: () => '',
      columns: [{ l: 'Código' }, { l: 'Produto' }, { l: 'Estoque', cls: 'num' }, { l: 'Mínimo', cls: 'num' }, { l: 'Custo unit.', cls: 'num' }, { l: 'Valor', cls: 'num' }, { l: 'Situação' }],
      rowOf: (p) => { const low = num(p.stock) <= 0 || (num(p.minStock) > 0 && num(p.stock) <= num(p.minStock)); return [p.code || '—', p.name, fmtNum(p.stock), fmtNum(p.minStock), money(p.cost), money(num(p.stock) * (num(p.cost) || num(p.price))), num(p.stock) <= 0 ? 'Zerado' : low ? 'Abaixo do mínimo' : 'OK']; },
      summary: (list) => { const low = list.filter((p) => num(p.stock) <= 0 || (num(p.minStock) > 0 && num(p.stock) <= num(p.minStock))).length; return [{ label: 'Itens', value: String(list.length), icon: 'inventory_2' }, { label: 'Alertas', value: String(low), icon: 'warning', tone: low ? 'red' : 'green' }, { label: 'Valor em estoque', value: money(sumBy(list, (p) => num(p.stock) * (num(p.cost) || num(p.price)))), icon: 'savings', tone: 'blue' }]; }
    },
    {
      id: 'producao', label: 'Produção (produtos fabricados)', items: () => arr('productions'), hasDate: true, dateOf: (p) => p.date || '',
      columns: [{ l: 'Data' }, { l: 'Código' }, { l: 'Produto' }, { l: 'Quantidade', cls: 'num' }, { l: 'Custo unit.', cls: 'num' }, { l: 'Custo total', cls: 'num' }, { l: 'Insumos usados' }, { l: 'Observação' }],
      rowOf: (p) => {
        const inputs = Array.isArray(p.inputs) ? p.inputs.map((i) => `${i.name || ''}${num(i.qty) ? ' ' + fmtNum(i.qty) + (i.unit ? ' ' + i.unit : '') : ''}`.trim()).filter(Boolean).join(', ') : '';
        return [dateBR(p.date), p.productCode || '—', p.productName || '—', fmtNum(p.qty) + (p.unit ? ' ' + p.unit : ''), money(p.cost), money(num(p.qty) * num(p.cost)), inputs || '—', p.note || '—'];
      },
      summary: (list) => { const qty = sumBy(list, (p) => num(p.qty)); const cost = sumBy(list, (p) => num(p.qty) * num(p.cost)); return [{ label: 'Ordens de produção', value: String(list.length), icon: 'science' }, { label: 'Total produzido', value: fmtNum(qty), icon: 'inventory', tone: 'green' }, { label: 'Custo total', value: money(cost), icon: 'payments', tone: 'blue' }, { label: 'Custo médio', value: money(qty ? cost / qty : 0), icon: 'trending_up', tone: 'amber' }]; }
    },
    {
      id: 'insumos', label: 'Estoque de insumos (produção)', items: () => arr('productionInputs'), hasDate: false,
      columns: [{ l: 'Código' }, { l: 'Insumo' }, { l: 'Unidade' }, { l: 'Estoque', cls: 'num' }, { l: 'Mínimo', cls: 'num' }, { l: 'Custo unit.', cls: 'num' }, { l: 'Valor em estoque', cls: 'num' }, { l: 'Situação' }],
      rowOf: (i) => { const stock = num(i.stock); const min = num(i.minStock); return [i.code || '—', i.name || '—', i.unit || '—', fmtNum(stock), fmtNum(min), money(i.cost), money(stock * num(i.cost)), stock <= 0 ? 'Zerado' : (min > 0 && stock <= min ? 'Abaixo do mínimo' : 'OK')]; },
      summary: (list) => { const low = list.filter((i) => num(i.stock) <= 0 || (num(i.minStock) > 0 && num(i.stock) <= num(i.minStock))).length; return [{ label: 'Insumos', value: String(list.length), icon: 'inventory_2' }, { label: 'Alertas', value: String(low), icon: 'warning', tone: low ? 'red' : 'green' }, { label: 'Valor em estoque', value: money(sumBy(list, (i) => num(i.stock) * num(i.cost))), icon: 'savings', tone: 'blue' }]; }
    },
    {
      id: 'receber', label: 'Contas a receber', items: () => arr('receivables'), hasDate: true, dateOf: (r) => r.dueDate || '',
      columns: [{ l: 'Vencimento' }, { l: 'Cliente' }, { l: 'Descrição' }, { l: 'Valor', cls: 'num' }, { l: 'Status' }, { l: 'Pago em' }],
      rowOf: (r) => [dateBR(r.dueDate), r.customer || '—', r.description || '—', money(r.amount), r.status || 'pendente', r.paidAt ? dateBR(r.paidAt) : '—'],
      summary: (list) => { const open = list.filter((r) => r.status !== 'pago' && r.status !== 'cancelado'); const today = todaySP(); const late = open.filter((r) => r.dueDate && r.dueDate < today); return [{ label: 'Em aberto', value: money(sumBy(open, (r) => r.amount)), icon: 'request_quote', tone: 'amber' }, { label: 'Vencidos', value: money(sumBy(late, (r) => r.amount)), icon: 'event_busy', tone: 'red' }, { label: 'Pagos', value: money(sumBy(list.filter((r) => r.status === 'pago'), (r) => r.amount)), icon: 'task_alt', tone: 'green' }]; }
    },
    {
      id: 'pagar', label: 'Contas a pagar', items: () => arr('payables'), hasDate: true, dateOf: (p) => p.dueDate || '',
      columns: [{ l: 'Vencimento' }, { l: 'Fornecedor' }, { l: 'Descrição' }, { l: 'Valor', cls: 'num' }, { l: 'Status' }, { l: 'Pago em' }],
      rowOf: (p) => [dateBR(p.dueDate), p.supplier || '—', p.description || '—', money(p.amount), p.status || 'pendente', p.paidAt ? dateBR(p.paidAt) : '—'],
      summary: (list) => { const open = list.filter((p) => p.status !== 'pago' && p.status !== 'cancelado'); const today = todaySP(); const late = open.filter((p) => p.dueDate && p.dueDate < today); return [{ label: 'Em aberto', value: money(sumBy(open, (p) => p.amount)), icon: 'request_quote', tone: 'amber' }, { label: 'Vencidos', value: money(sumBy(late, (p) => p.amount)), icon: 'event_busy', tone: 'red' }, { label: 'Pagos', value: money(sumBy(list.filter((p) => p.status === 'pago'), (p) => p.amount)), icon: 'task_alt', tone: 'green' }]; }
    },
    {
      id: 'movimentos', label: 'Movimentaes de estoque', items: () => arr('stockMoves'), hasDate: true, dateOf: (m) => m.date || '',
      columns: [{ l: 'Data' }, { l: 'Tipo' }, { l: 'Produto' }, { l: 'Qtd', cls: 'num' }, { l: 'Origem' }, { l: 'Destino' }, { l: 'Observação' }],
      rowOf: (m) => [dateBR(m.date), m.type || '—', (m.productCode ? m.productCode + ' - ' : '') + (m.productName || '—'), fmtNum(m.qty), m.fromLocation || '—', m.toLocation || '—', m.note || '—'],
      summary: (list) => [{ label: 'Movimentaes', value: String(list.length), icon: 'swap_vert' }, { label: 'Entradas', value: fmtNum(list.filter((m) => m.type === 'entrada').reduce((a, m) => a + num(m.qty), 0)), icon: 'south_west', tone: 'green' }, { label: 'Saídas', value: fmtNum(list.filter((m) => m.type === 'sada').reduce((a, m) => a + num(m.qty), 0)), icon: 'north_east', tone: 'red' }, { label: 'Ajustes', value: fmtNum(list.filter((m) => m.type === 'ajuste').reduce((a, m) => a + Math.abs(num(m.qty)), 0)), icon: 'tune', tone: 'amber' }]
    },
    {
      id: 'prevendas', label: 'Pré-vendas e orçamentos', items: () => arr('preSales'), hasDate: true, dateOf: (p) => p.date || '',
      columns: [{ l: 'Data' }, { l: 'Cliente' }, { l: 'Vendedor' }, { l: 'Status' }, { l: 'Total', cls: 'num' }, { l: 'Observação' }],
      rowOf: (p) => [dateBR(p.date), p.customer || '—', p.seller || '—', p.status || '—', money(p.total), p.note || '—'],
      summary: (list) => [{ label: 'Registros', value: String(list.length), icon: 'request_quote' }, { label: 'Valor total', value: money(sumBy(list, (p) => p.total)), icon: 'payments', tone: 'green' }, { label: 'Convertidas', value: String(list.filter((p) => /faturad|conclu/i.test(p.status || '')).length), icon: 'task_alt', tone: 'blue' }]
    },
    {
      id: 'os', label: 'Ordens de serviço', items: () => arr('serviceOrders'), hasDate: true, dateOf: (o) => o.date || '',
      columns: [{ l: 'Data' }, { l: 'Cliente' }, { l: 'Descrição' }, { l: 'Técnico' }, { l: 'Status' }, { l: 'Total', cls: 'num' }],
      rowOf: (o) => [dateBR(o.date), o.customer || '—', o.description || '—', o.technician || '—', o.status || '—', money(o.total)],
      summary: (list) => [{ label: 'Ordens', value: String(list.length), icon: 'build_circle' }, { label: 'Em aberto', value: String(list.filter((o) => !/(conclu|cancel)/i.test(o.status || '')).length), icon: 'pending_actions', tone: 'amber' }, { label: 'Total', value: money(sumBy(list, (o) => o.total)), icon: 'payments', tone: 'green' }]
    },
    {
      id: 'boletos', label: 'Boletos', items: () => arr('boletos'), hasDate: true, dateOf: (b) => b.dueDate || '',
      columns: [{ l: 'Cliente' }, { l: 'Descrição' }, { l: 'Valor', cls: 'num' }, { l: 'Vencimento' }, { l: 'Status' }, { l: 'Pago em' }],
      rowOf: (b) => [b.customer || '—', b.description || '—', money(b.amount), dateBR(b.dueDate), b.status || 'pendente', b.paidAt ? dateBR(b.paidAt) : '—'],
      summary: (list) => { const open = list.filter((b) => b.status !== 'pago' && b.status !== 'cancelado'); return [{ label: 'Em aberto', value: money(sumBy(open, (b) => b.amount)), icon: 'receipt', tone: 'amber' }, { label: 'Pagos', value: money(sumBy(list.filter((b) => b.status === 'pago'), (b) => b.amount)), icon: 'task_alt', tone: 'green' }, { label: 'Total', value: String(list.length), icon: 'receipt_long', tone: 'blue' }]; }
    },
    {
      id: 'caixa', label: 'Lançamentos de caixa (ERP)', items: () => arr('cashMovements'), hasDate: true, dateOf: (m) => m.date || '',
      columns: [{ l: 'Data' }, { l: 'Tipo' }, { l: 'Descrição' }, { l: 'Valor', cls: 'num' }, { l: 'Conta' }, { l: 'Categoria' }],
      rowOf: (m) => [dateBR(m.date), m.type || '—', m.description || '—', money(m.amount), m.account || '—', m.category || '—'],
      summary: (list) => { const ent = sumBy(list.filter((m) => m.type === 'entrada'), (m) => m.amount); const sai = sumBy(list.filter((m) => m.type === 'sada'), (m) => m.amount); return [{ label: 'Entradas', value: money(ent), icon: 'south_west', tone: 'green' }, { label: 'Saídas', value: money(sai), icon: 'north_east', tone: 'red' }, { label: 'Saldo', value: money(ent - sai), icon: 'savings', tone: ent - sai < 0 ? 'red' : 'blue' }]; }
    },
    {
      id: 'fiscal', label: 'Documentos fiscais (registro local)', items: () => arr('fiscalDocs'), hasDate: true, dateOf: (d) => d.date || '',
      columns: [{ l: 'Tipo' }, { l: 'Número' }, { l: 'Série' }, { l: 'Data' }, { l: 'Cliente' }, { l: 'Venda' }, { l: 'Valor', cls: 'num' }, { l: 'Status' }],
      rowOf: (d) => [d.kind || '—', d.number || '—', d.series || '—', dateBR(d.date), d.customer || '—', d.saleId || '—', money(d.total), d.status || '—'],
      summary: (list) => [{ label: 'Documentos', value: String(list.length), icon: 'receipt_long' }, { label: 'Autorizados', value: String(list.filter((d) => /autoriz/i.test(d.status || '')).length), icon: 'verified', tone: 'green' }, { label: 'Pendentes', value: String(list.filter((d) => /pendente/i.test(d.status || '')).length), icon: 'hourglass_top', tone: 'amber' }]
    }
  ];

  async function runReport(datasetId, params = {}) {
    const ds = REPORT_DATASETS.find((d) => d.id === datasetId) || REPORT_DATASETS[0];
    await ensureErp();
    if (ds.load) await ds.load();
    const items = ds.items() || [];
    const dateOf = ds.dateOf || (() => '');
    const from = params.from || '', to = params.to || '', q = norm(params.q || '').trim();
    const filtered = items.filter((item) => {
      const day = ds.hasDate === false ? '' : String(dateOf(item) || '');
      if (ds.hasDate !== false) { if (from && (!day || day < from)) return false; if (to && (!day || day > to)) return false; }
      if (!q) return true;
      return norm(ds.rowOf(item).join(' ')).includes(q);
    });
    const columns = ds.columns.map((c) => (typeof c === 'string' ? { l: c } : c));
    const rows = filtered.map((item) => ds.rowOf(item).map((v) => String(v ?? '')));
    const summary = ds.summary ? ds.summary(filtered) : [];
    return { dataset: ds.id, label: ds.label, columns, rows, summary, params: { from, to, q: params.q || '' }, generatedAt: new Date().toISOString(), hasDate: ds.hasDate !== false };
  }
  function reportTableHtml(result) {
    const cols = result.columns || [];
    const rows = result.rows || [];
    return tableHtml(cols, rows.map((r) => `<tr>${r.map((c, i) => `<td${cols[i]?.cls ? ` class="${cols[i].cls}"` : ''}>${esc(c)}</td>`).join('')}</tr>`).join(''), 'Nenhum registro encontrado para os filtros.', false);
  }
  function reportPrintHtml(result) {
    const cols = result.columns || [];
    return `<h1>${esc(result.label || 'Relatrio')}</h1>${result.savedName ? `<div class="muted">Relatorio salvo: ${esc(result.savedName)}</div>` : ''}<div class="muted">Período: ${result.params.from ? esc(dateBR(result.params.from)) : 'início'} a ${result.params.to ? esc(dateBR(result.params.to)) : 'hoje'}${result.params.q ? ` · Busca: ${esc(result.params.q)}` : ''} · Gerado em ${esc(dtBR(result.generatedAt))}</div>
      <table><thead><tr>${cols.map((c) => `<th${c.cls ? ` class="${c.cls}"` : ''}>${esc(c.l)}</th>`).join('')}</tr></thead><tbody>${(result.rows || []).map((r) => `<tr>${r.map((c, i) => `<td${cols[i]?.cls ? ` class="${cols[i].cls}"` : ''}>${esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}">Nenhum registro.</td></tr>`}</tbody></table>
      <div class="muted">${(result.rows || []).length} registro(s). Relatorio gerado pelo Daggo ERP.</div>`;
  }

  function autoSaveReportResult(result) {
    if (!result || !result.dataset) return false;
    const list = arr('savedReports');
    const key = [result.dataset, result.params?.from || '', result.params?.to || '', result.params?.q || '', todaySP()].join('|');
    const name = `Auto - ${result.label || result.dataset || 'Relat?rio'} (${todaySP()})`;
    const existing = list.find(r => r && r.auto && r.autoKey === key);
    const rec = {
      id: existing?.id || uid('rep'),
      name: existing?.name || name,
      dataset: result.dataset,
      label: result.label || result.dataset || 'Relat?rio',
      params: result.params || {},
      columns: result.columns || [],
      rows: Array.isArray(result.rows) ? result.rows : [],
      summary: result.summary || null,
      generatedAt: result.generatedAt || new Date().toISOString(),
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      auto: true,
      autoKey: key
    };
    if (existing) Object.assign(existing, rec); else list.push(rec);
    return true;
  }

  async function renderRelatorio(ctx, opts = {}) {
    await ensureErp();
    const uiKey = ctx.route;
    const ui = state.ui[uiKey] || (state.ui[uiKey] = { dataset: 'vendas', from: '', to: '', q: '', result: null });
    if (!ui.result) {
      try {
        ui.result = await runReport(ui.dataset, { from: ui.from, to: ui.to, q: ui.q });
        if (autoSaveReportResult(ui.result)) { try { await saveErp(); } catch {} }
      } catch (err) { if (err.status === 401 || err.status === 403) throw err; }
    }
    const r = ui.result;
    const actionsEl = ctx.setActions(`<button class="btn ghost" type="button" data-print-report><span class="mi">print</span>Imprimir</button><button class="btn ghost" type="button" data-export-report><span class="mi">download</span>Exportar CSV</button>${opts.saved ? '<button class="btn primary" type="button" data-save-report><span class="mi">bookmark_add</span>Salvar relatório</button>' : ''}`);
    ctx.root.innerHTML = `${hintHtml('info', opts.saved ? 'Monte relatórios escolhendo a fonte de dados, o período e uma busca. Salve os relatórios que usa com frequência para reabri-los depois.' : 'Escolha a fonte de dados, o período e gere o relatório. Você pode imprimir ou exportar em CSV.')}
      <div class="card"><div class="card-head"><h3><span class="mi">tune</span>Filtros do relatório</h3></div><div class="card-body"><div class="form-grid cols-3">
        <div class="field"><label for="repDataset">Relatrio</label><select class="select" id="repDataset">${REPORT_DATASETS.map((d) => `<option value="${d.id}"${ui.dataset === d.id ? ' selected' : ''}>${esc(d.label)}</option>`).join('')}</select></div>
        <div class="field"><label for="repFrom">De</label><input class="input" type="date" id="repFrom" value="${esc(ui.from)}"></div>
        <div class="field"><label for="repTo">Até</label><input class="input" type="date" id="repTo" value="${esc(ui.to)}"></div>
        <div class="field span2"><label for="repQ">Busca no resultado</label><input class="input" id="repQ" value="${esc(ui.q)}" placeholder="Ex.: cliente, produto, status..."></div>
        <div class="field" style="justify-content:flex-end"><label>&nbsp;</label><button class="btn primary" type="button" data-generate><span class="mi">play_arrow</span>Gerar relatório</button></div>
      </div></div></div>
      <div class="card"><div class="card-head"><h3><span class="mi">assessment</span>${esc(r.savedName || r.label || 'Resultado')}</h3><span class="toolbar-count">${r ? `${(r.rows || []).length} registro(s)${r.params.from || r.params.to ? ` · ${r.params.from ? dateBR(r.params.from) : 'início'} a ${r.params.to ? dateBR(r.params.to) : 'hoje'}` : ''}` : ''}</span></div><div class="card-body">
        ${r ? `${r.summary.length ? kpiGrid(r.summary) : ''}${reportTableHtml(r)}` : '<div class="empty"><span class="mi">assessment</span><strong>Nenhum relatório gerado.</strong></div>'}
      </div></div>
      ${opts.saved ? `<div class="card"><div class="card-head"><h3><span class="mi">bookmarks</span>Relatorios salvos</h3><span class="toolbar-count">${arr('savedReports').length} salvo(s)</span></div><div class="card-body">
        ${tableHtml([{ l: 'Nome' }, { l: 'Relatrio' }, { l: 'Filtros' }, { l: 'Registros', cls: 'num' }, { l: 'Salvo em' }], arr('savedReports').slice().reverse().map((s) => `<tr><td><strong>${esc(s.name)}</strong></td><td>${esc(s.label || s.dataset || '—')}</td><td>${esc(s.params.from ? dateBR(s.params.from) : 'início')} a ${esc(s.params.to ? dateBR(s.params.to) : 'hoje')}${s.params.q ? ` · busca: ${esc(s.params.q)}` : ''}</td><td class="num">${esc(fmtNum((s.rows || []).length))}</td><td class="nowrap">${esc(dtBR(s.createdAt))}</td><td class="actions"><button class="icon-btn" type="button" data-open-saved="${esc(s.id)}" title="Abrir relatório"><span class="mi">visibility</span></button><button class="icon-btn danger" type="button" data-del-saved="${esc(s.id)}" title="Excluir"><span class="mi">delete</span></button></td></tr>`).join(''), 'Nenhum relatório salvo ainda.', true)}
      </div></div>` : ''}`;
    ctx.root.querySelector('[data-generate]').addEventListener('click', async (e) => {
      ui.dataset = ctx.root.querySelector('#repDataset').value;
      ui.from = ctx.root.querySelector('#repFrom').value;
      ui.to = ctx.root.querySelector('#repTo').value;
      ui.q = ctx.root.querySelector('#repQ').value.trim();
      const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="mi spin">sync</span>Gerando...';
      try {
        ui.result = await runReport(ui.dataset, { from: ui.from, to: ui.to, q: ui.q });
        if (autoSaveReportResult(ui.result)) { try { await saveErp(); } catch {} }
        await renderRoute();
      }
      catch (err) { btn.disabled = false; btn.innerHTML = '<span class="mi">play_arrow</span>Gerar relatório'; if (err.status === 401 || err.status === 403) { openTokenModal(); return; } toast(err.message || 'Erro ao gerar relatório.', 'error'); }
    });
    actionsEl.querySelector('[data-print-report]')?.addEventListener('click', () => { if (!ui.result) { toast('Gere o relatório antes de imprimir.', 'info'); return; } printDocument(ui.result.savedName || ui.result.label || 'Relatrio', reportPrintHtml(ui.result)); });
    actionsEl.querySelector('[data-export-report]')?.addEventListener('click', () => { if (!ui.result) { toast('Gere o relatório antes de exportar.', 'info'); return; } const cols = ui.result.columns || []; downloadFile(`relatorio-${ui.result.dataset || 'daggo'}.csv`, toCSV(cols.map((c) => c.l), ui.result.rows || []), 'text/csv;charset=utf-8'); toast('Relatorio exportado em CSV.'); });
    actionsEl.querySelector('[data-save-report]')?.addEventListener('click', () => {
      if (!ui.result) { toast('Gere o relatório antes de salvar.', 'info'); return; }
      openForm({
        title: 'Salvar relatório', subtitle: 'O relatório fica guardado com os filtros e o resultado do momento em que foi salvo.',
        fields: [{ k: 'name', l: 'Nome do relatório', req: true, full: true }], values: { name: `${ui.result.label} — ${dateBR(todaySP())}` }, submitLabel: 'Salvar relatório',
        onSubmit: async (out) => {
          arr('savedReports').push({ id: uid('rep'), name: out.name, dataset: ui.result.dataset, label: ui.result.label, params: ui.result.params, columns: ui.result.columns, rows: ui.result.rows, summary: ui.result.summary, generatedAt: ui.result.generatedAt, createdAt: new Date().toISOString() });
          await saveErp();
          toast('Relatorio salvo.');
          await renderRoute();
        }
      });
    });
    ctx.root.addEventListener('click', async (e) => {
      const open = e.target.closest('[data-open-saved]'); const del = e.target.closest('[data-del-saved]');
      if (open) {
        const s = arr('savedReports').find((x) => x.id === open.getAttribute('data-open-saved')); if (!s) return;
        ui.result = { ...s, savedName: s.name };
        ui.dataset = s.dataset || ui.dataset; ui.from = s.params.from || ''; ui.to = s.params.to || ''; ui.q = s.params.q || '';
        await renderRoute();
      }
      if (del) {
        const s = arr('savedReports').find((x) => x.id === del.getAttribute('data-del-saved')); if (!s) return;
        const ok = await confirmDialog('Excluir relatório salvo', `Excluir o relatório salvo "${s.name}"?`, 'Excluir'); if (!ok) return;
        const list = arr('savedReports'); const i = list.findIndex((x) => x.id === s.id); if (i >= 0) list.splice(i, 1);
        try { await saveErp(); toast('Relatorio salvo excluído.'); await renderRoute(); } catch (err) { toast(err.message || 'Erro ao excluir.', 'error'); }
      }
    });
  }

  async function renderHistoricoEntregas(ctx) {
    await ensureErp();
    const deliveries = (arr('deliveries') || []).slice().sort((a,b)=>String(b.createdAt||b.date||'').localeCompare(String(a.createdAt||a.date||'')));
    let sales = [];
    try { const sd = await getSales(); sales = Array.isArray(sd.vendas) ? sd.vendas : (Array.isArray(sd) ? sd : []); } catch {}
    const bySale = new Map((Array.isArray(sales)?sales:[]).map(s=>[String(s.id), s]));
    const rows = deliveries.map(d => {
      const sale = bySale.get(String(d.saleId||''));
      const cliente = deliveryCustomerName(d) || sale?.cliente?.nome || '—';
      const pedido = d.saleId || '—';
      const entregador = d.driverName || d.driver || d.entregador || d.delivererName || d.courierName || d.motorista || '?';
      const saiuEm = d.leftAt || d.sentAt || d.outAt || d.dispatchedAt || d.startedAt || '';
      const entregueEm = d.deliveredAt || d.completedAt || d.finishedAt || '';
      const dataSaida = d.leftDate || (saiuEm ? String(saiuEm).slice(0,10) : (d.createdAt ? String(d.createdAt).slice(0,10) : ''));
      const dataReceb = d.deliveredDate || (entregueEm ? String(entregueEm).slice(0,10) : '');
      const status = String(d.status||'').toLowerCase();
      const statusLabel = (status.includes('final')||status.includes('entregue')||status.includes('conclu')) ? 'Entregue' : (status.includes('rota')||status.includes('caminho')||status.includes('saiu') ? 'A caminho' : (status.includes('prepar') ? 'Preparando' : (d.status || 'Pendente')));
      return `<tr>
        <td class="nowrap">${esc(dateBR(dataSaida) || '?')}</td>
        <td class="nowrap">${esc(saiuEm ? dtBR(saiuEm) : (d.createdAt ? dtBR(d.createdAt) : '?'))}</td>
        <td>${esc(cliente)}</td>
        <td class="nowrap"><strong>${esc(pedido)}</strong></td>
        <td>${esc(entregador)}</td>
        <td>${badge(statusLabel)}</td>
        <td class="nowrap">${esc(entregueEm ? dtBR(entregueEm) : '?')}</td>
        <td class="nowrap">${esc(dateBR(dataReceb) || '?')}</td>
      </tr>`;
    }).join('');
    ctx.setActions(`<a class="btn ghost" href="#/vendas-entregas"><span class="mi">local_shipping</span>Abrir entregas</a>`);
    ctx.root.innerHTML = `${hintHtml('info','Histórico de entregas: pedido/cliente, entregador, data e horário de saída para entrega e data/horário de recebimento.')}
      <div class="card"><div class="card-body">
        <div class="toolbar"><span class="toolbar-count">${deliveries.length} entrega(s)</span></div>
        ${tableHtml([{l:'Data saída'},{l:'Horário saída'},{l:'Cliente'},{l:'Pedido'},{l:'Entregador'},{l:'Status entrega'},{l:'Horário recebimento'},{l:'Data recebimento'}], rows || `<tr><td colspan="8"><div class="empty"><span class="mi">local_shipping</span><strong>Nenhuma entrega registrada.</strong><p>Quando houver entregas, elas aparecerão aqui.</p></div></td></tr>`, 'Nenhuma entrega registrada.', false)}
      </div></div>`;
  }
  async function renderRelatorioNovos(ctx) { return renderRelatorio(ctx, { saved: true }); }

  // ============================================================
  // Pessoas — clientes (cadastro completo + histórico)
  // ============================================================

  function customerFormDefaults() {
    return {
      nome: '', telefone: '', email: '', cpfCnpj: '', cidade: '', endereco: '', classificacao: '', limiteCredito: 0, toleranciaDias: 0, bloqueado: false, observacao: '',
      codigo: '', tipoCliente: 'Pessoa física', apelido: '', dataNascimento: '', rg: '', inscricaoEstadual: '', tipoTel: 'Celular', contato: '',
      situacao: 'Pendente', originalEmail: '', origem: 'erp',
      cep: '', estado: '', numero: '', complemento: '', bairro: '', referencia: '',
      enderecos: [], telefones: [], emails: [], anotacoes: []
    };
  }

  async function renderClienteCadastro(ctx) {
    await ensureErp();
    const srcForm = state.customerForm && typeof state.customerForm === 'object' ? state.customerForm : null;
    const c = { ...customerFormDefaults(), ...(srcForm || {}) };
    if (c._editing && !srcForm?.situacao) c.situacao = 'Ativo';
    const statusValue = customerStatus(c);
    const isNew = !c._editing;
    // hydrate flat address from first endereco if present
    const e0 = Array.isArray(c.enderecos) && c.enderecos[0] ? c.enderecos[0] : null;
    if (e0) {
      c.cep = c.cep || e0.cep || '';
      c.estado = c.estado || e0.estado || '';
      c.cidade = c.cidade || e0.cidade || '';
      c.endereco = c.endereco || e0.endereco || '';
      c.numero = c.numero || e0.numero || e0.nmero || '';
      c.complemento = c.complemento || e0.complemento || '';
      c.bairro = c.bairro || e0.bairro || '';
      c.referencia = c.referencia || e0.referencia || '';
    }
    // hydrate phone/email extras
    const t0 = Array.isArray(c.telefones) && c.telefones[0] ? c.telefones[0] : null;
    if (t0) { c.tipoTel = c.tipoTel || t0.tipo || 'Celular'; c.telefone = c.telefone || t0.numero || t0.nmero || ''; c.contato = c.contato || t0.contato || ''; }
    const em0 = Array.isArray(c.emails) && c.emails[0] ? c.emails[0] : null;
    if (em0) { c.email = c.email || em0.email || ''; }

    const actionsEl = ctx.setActions(`
      <button class="btn" type="button" id="cliBack"><span class="mi">arrow_back</span>Voltar</button>
      <button class="btn primary" type="button" id="cliSave"><span class="mi">save</span>Salvar cliente</button>
    `);

    const tipoOpts = ['Pessoa física', 'Pessoa jurídica', 'Estrangeiro'].map(v => `<option value="${esc(v)}"${v===(c.tipoCliente||'Pessoa física')?' selected':''}>${esc(v)}</option>`).join('');
    const tipoTelOpts = ['Celular', 'Comercial', 'Residencial', 'WhatsApp', 'Outro'].map(v => `<option value="${esc(v)}"${v===(c.tipoTel||'Celular')?' selected':''}>${esc(v)}</option>`).join('');
    const classOpts = ['<option value="">Sem classificação</option>'].concat(classOptions().map(x => `<option value="${esc(x)}"${x===String(c.classificacao||'')?' selected':''}>${esc(x)}</option>`)).join('');

    ctx.root.innerHTML = `
      <div class="cad-page">
        <form id="cliForm" novalidate>
          <div class="card cad-card">
            <div class="cad-section-head" style="margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid #eef0f3;">
              <div>
                <h3 style="font-size:16px;color:#2f3a4a;"><span class="mi" style="font-size:18px;vertical-align:-3px;margin-right:6px;color:var(--orange);">person</span>${isNew ? 'Novo cliente' : 'Editar cliente'}</h3>
                <p class="muted">Cadastro de cliente no padrão do Velo.</p>
              </div>
            </div>

            <div class="cad-section-title">Informações gerais</div>
            <div class="cad-grid">
              <label class="field cad-col-2"><span>Código</span><input class="input" id="cCodigo" value="${esc(c.codigo||c.cdigo||'')}" placeholder="Automático" autocomplete="off"></label>
              <label class="field cad-col-3"><span>Tipo de cliente</span><select class="input" id="cTipo">${tipoOpts}</select></label>
              <label class="field cad-col-3" id="cDocWrap"><span id="cDocLabel">CPF</span><input class="input" id="cCpfCnpj" value="${esc(c.cpfCnpj||'')}" placeholder="Somente números" autocomplete="off"></label>
              <label class="field cad-col-2"><span>Situação</span>
                <select class="input" id="cSituacao">
                  ${['Pendente', 'Ativo', 'Inativo'].map((s) => `<option value="${s}"${statusValue === s ? ' selected' : ''}>${s}</option>`).join('')}
                </select>
              </label>

              <label class="field cad-col-6"><span>Nome <b class="req">*</b></span><input class="input" id="cNome" value="${esc(c.nome||'')}" placeholder="Nome do cliente" autocomplete="off"></label>
              <label class="field cad-col-3"><span>Apelido</span><input class="input" id="cApelido" value="${esc(c.apelido||'')}" placeholder="Apelido" autocomplete="off"></label>
              <label class="field cad-col-3" id="cNascWrap"><span>Data de nascimento</span><input class="input" id="cNasc" type="date" value="${esc(String(c.dataNascimento||'').slice(0,10))}"></label>

              <label class="field cad-col-3"><span>RG</span><input class="input" id="cRg" value="${esc(c.rg||'')}" placeholder="RG" autocomplete="off"></label>
              <label class="field cad-col-3"><span>Inscrição estadual</span><input class="input" id="cIE" value="${esc(c.inscricaoEstadual||'')}" placeholder="Inscrição estadual" autocomplete="off"></label>
              <label class="field cad-col-2"><span>Tipo tel.</span><select class="input" id="cTipoTel">${tipoTelOpts}</select></label>
              <label class="field cad-col-2"><span>Telefone</span><input class="input" id="cTelefone" value="${esc(c.telefone||'')}" placeholder="Somente números" autocomplete="off"></label>
              <label class="field cad-col-4"><span>E-mail</span><input class="input" id="cEmail" type="email" value="${esc(c.email||'')}" placeholder="email@exemplo.com" autocomplete="off"></label>
              <label class="field cad-col-4"><span>Contato</span><input class="input" id="cContato" value="${esc(c.contato||'')}" placeholder="Pessoa de contato" autocomplete="off"></label>
            </div>
          </div>

          <details class="card cad-card" style="padding:0;" open>
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;">
              <div><h3>Endereço <span class="muted" style="font-weight:500;">(opcional)</span></h3></div>
              <span class="mi" style="color:#777;">expand_more</span>
            </summary>
            <div style="padding:0 18px 18px;">
              <div class="cad-grid">
                <label class="field cad-col-2"><span>CEP</span><input class="input" id="cCep" value="${esc(c.cep||'')}" placeholder="00000-000" autocomplete="off"></label>
                <label class="field cad-col-4"><span>Endereço</span><input class="input" id="cEndereco" value="${esc(c.endereco||'')}" placeholder="Rua, Avenida..." autocomplete="off"></label>
                <label class="field cad-col-2"><span>Número</span><input class="input" id="cNumero" value="${esc(c.numero||c.nmero||'')}" placeholder="Nº" autocomplete="off"></label>
                <label class="field cad-col-4"><span>Complemento</span><input class="input" id="cComplemento" value="${esc(c.complemento||'')}" placeholder="Apto, sala..." autocomplete="off"></label>
                <label class="field cad-col-3"><span>Bairro</span><input class="input" id="cBairro" value="${esc(c.bairro||'')}" placeholder="Bairro" autocomplete="off"></label>
                <label class="field cad-col-3"><span>Cidade</span><input class="input" id="cCidade" value="${esc(c.cidade||'')}" placeholder="Cidade" autocomplete="off"></label>
                <label class="field cad-col-2"><span>Estado</span><input class="input" id="cEstado" value="${esc(c.estado||'')}" placeholder="UF" maxlength="2" autocomplete="off"></label>
                <label class="field cad-col-4"><span>Referência</span><input class="input" id="cReferencia" value="${esc(c.referencia||'')}" placeholder="Ponto de referência" autocomplete="off"></label>
              </div>
            </div>
          </details>

          <details class="card cad-card" style="padding:0;">
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;">
              <div><h3>Outras informações <span class="muted" style="font-weight:500;">(opcional)</span></h3></div>
              <span class="mi" style="color:#777;">expand_more</span>
            </summary>
            <div style="padding:0 18px 18px;">
              <div class="cad-grid">
                <label class="field cad-col-3"><span>Classificação de cliente</span><select class="input" id="cClass">${classOpts}</select></label>
                <label class="field cad-col-3"><span>Limite de crédito</span><input class="input" id="cLimite" type="number" step="0.01" min="0" value="${esc(num(c.limiteCredito))}" placeholder="0,00"></label>
                <label class="field cad-col-3"><span>Tolerância (dias)</span><input class="input" id="cTolerancia" type="number" step="1" min="0" value="${esc(num(c.toleranciaDias))}" placeholder="0"></label>
                <div class="field cad-col-3"><span>Bloqueado (dívida vencida)</span>
                  <label class="switch" style="margin-top:8px;"><input type="checkbox" id="cBloqueado"${c.bloqueado ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-label" id="cBloqLab">${c.bloqueado ? 'Sim' : 'Não'}</span></label>
                </div>
              </div>
            </div>
          </details>

          <details class="card cad-card" style="padding:0;">
            <summary class="cad-section-head" style="padding:16px 18px;cursor:pointer;list-style:none;">
              <div><h3>Anotações <span class="muted" style="font-weight:500;">(opcional)</span></h3></div>
              <span class="mi" style="color:#777;">expand_more</span>
            </summary>
            <div style="padding:0 18px 18px;">
              <div class="cad-grid">
                <label class="field cad-col-12"><span>Observação</span><textarea class="input" id="cObs" rows="4" placeholder="Observações sobre o cliente">${esc(c.observacao || c['observação'] || '')}</textarea></label>
              </div>
            </div>
          </details>

          <div class="cad-footer">
            <button class="btn" type="button" id="cliCancel">Cancelar</button>
            <button class="btn primary" type="submit" id="cliSaveBottom"><span class="mi">save</span>Salvar cliente</button>
          </div>
        </form>
      </div>`;

    const form = ctx.root.querySelector('#cliForm');
    const q = (id) => form.querySelector('#' + id);
    const tipo = q('cTipo');
    const docLabel = q('cDocLabel');
    const docWrap = q('cDocWrap');
    const nascWrap = q('cNascWrap');
    const syncTipo = () => {
      const v = tipo ? tipo.value : 'Pessoa física';
      const isPF = v === 'Pessoa física';
      const isPJ = v === 'Pessoa jurídica';
      if (docLabel) docLabel.textContent = isPF ? 'CPF' : (isPJ ? 'CNPJ' : 'Documento');
      const docInput = q('cCpfCnpj');
      if (docInput) docInput.placeholder = isPF ? '000.000.000-00' : (isPJ ? '00.000.000/0000-00' : 'Documento');
      if (nascWrap) nascWrap.style.display = isPF ? '' : (isPJ ? '' : '');
      const nascLabel = nascWrap ? nascWrap.querySelector('span') : null;
      if (nascLabel) nascLabel.textContent = isPJ ? 'Data de fundação' : 'Data de nascimento';
    };
    if (tipo) tipo.addEventListener('change', syncTipo);
    syncTipo();

    const bloq = q('cBloqueado');
    const bloqLab = q('cBloqLab');
    if (bloq) bloq.addEventListener('change', () => { if (bloqLab) bloqLab.textContent = bloq.checked ? 'Sim' : 'Não'; });


    // CEP -> auto-preenche endere?o (cliente)
    bindCepLookup(q('cCep'), (data) => {
      if (data.cep && q('cCep')) q('cCep').value = data.cep;
      const set = (ids, val) => { if (!val) return; for (const id of ids) { const el = q(id); if (el) { el.value = val; break; } } };
      set(['cEndereco','cEndereao','cLogradouro'], data.address);
      set(['cBairro'], data.neighborhood);
      set(['cCidade'], data.city);
      set(['cEstado','cUF'], data.state);
      if (data.complement && q('cComplemento') && !q('cComplemento').value) q('cComplemento').value = data.complement;
    });
    const goBack = () => { location.hash = '#/clientes'; };
    const backBtn = actionsEl ? actionsEl.querySelector('#cliBack') : null;
    if (backBtn) backBtn.addEventListener('click', goBack);
    const cancelBtn = ctx.root.querySelector('#cliCancel');
    if (cancelBtn) cancelBtn.addEventListener('click', goBack);

    async function save(e) {
      if (e && e.preventDefault) e.preventDefault();
      const nome = (q('cNome').value || '').trim();
      if (!nome) { toast('Informe o nome do cliente.', 'error'); q('cNome').focus(); return; }
      const tipoCliente = (q('cTipo').value || 'Pessoa física').trim();
      const situacao = ['Pendente', 'Ativo', 'Inativo'].includes(q('cSituacao')?.value) ? q('cSituacao').value : (isNew ? 'Pendente' : statusValue);
      const payload = {
        ...c,
        nome,
        codigo: (q('cCodigo').value || '').trim(),
        tipoCliente,
        cpfCnpj: (q('cCpfCnpj').value || '').trim(),
        situacao,
        apelido: (q('cApelido').value || '').trim(),
        dataNascimento: (q('cNasc').value || '').trim(),
        rg: (q('cRg').value || '').trim(),
        inscricaoEstadual: (q('cIE').value || '').trim(),
        tipoTel: (q('cTipoTel').value || 'Celular').trim(),
        telefone: (q('cTelefone').value || '').trim(),
        email: (q('cEmail').value || '').trim(),
        contato: (q('cContato').value || '').trim(),
        cep: (q('cCep').value || '').trim(),
        endereco: (q('cEndereco').value || '').trim(),
        numero: (q('cNumero').value || '').trim(),
        complemento: (q('cComplemento').value || '').trim(),
        bairro: (q('cBairro').value || '').trim(),
        cidade: (q('cCidade').value || '').trim(),
        estado: (q('cEstado').value || '').trim().toUpperCase(),
        referencia: (q('cReferencia').value || '').trim(),
        classificacao: (q('cClass').value || '').trim(),
        limiteCredito: num(q('cLimite').value),
        toleranciaDias: num(q('cTolerancia').value),
        bloqueado: !!(q('cBloqueado') && q('cBloqueado').checked),
        observacao: (q('cObs').value || '').trim(),
        originalEmail: c.originalEmail || c.email || '',
        originalTelefone: c.originalTelefone || c.telefone || '',
        originalNome: c.originalNome || c.nome || '',
        origem: c.origem || 'erp'
      };
      delete payload['observação'];
      delete payload['cdigo'];
      delete payload['nmero'];
      // also send structured arrays (backend supports them)
      payload.enderecos = (payload.cep || payload.endereco || payload.cidade || payload.bairro || payload.numero)
        ? [{ cep: payload.cep, estado: payload.estado, cidade: payload.cidade, endereco: payload.endereco, numero: payload.numero, complemento: payload.complemento, bairro: payload.bairro, referencia: payload.referencia }]
        : [];
      payload.telefones = (payload.telefone || payload.contato)
        ? [{ tipo: payload.tipoTel, numero: payload.telefone, contato: payload.contato }]
        : [];
      payload.emails = payload.email
        ? [{ email: payload.email, contato: payload.contato }]
        : [];
      try {
        await api('/api/customers/upsert', { method: 'POST', body: JSON.stringify({ cliente: payload }) });
        invalidateCustomers();
        toast(isNew ? (situacao === 'Pendente' ? 'Cliente cadastrado como Pendente. Consulte e ative em Novos cadastros.' : 'Cliente cadastrado.') : 'Cliente atualizado.');
        location.hash = situacao === 'Pendente' ? '#/fin-novos-cadastros' : '#/clientes';
      } catch (err) {
        toast(err.message || 'Erro ao salvar cliente.', 'error');
      }
    }

    form.addEventListener('submit', save);
    const saveBtn = actionsEl ? actionsEl.querySelector('#cliSave') : null;
    if (saveBtn) saveBtn.addEventListener('click', save);
  }

  function openCustomerForm(cust) {
    const isNew = !cust;
    const values = isNew
      ? { nome: '', telefone: '', email: '', cpfCnpj: '', cidade: '', endereco: '', classificacao: '', limiteCredito: 0, toleranciaDias: 0, bloqueado: false, observacao: '' }
      : { nome: cust.nome || '', telefone: cust.telefone || '', email: cust.email || '', cpfCnpj: cust.cpfCnpj || '', cidade: cust.cidade || '', endereco: cust.endereco || '', classificacao: cust.classificacao || '', limiteCredito: num(cust.limiteCredito), toleranciaDias: num(cust.toleranciaDias), bloqueado: !!cust.bloqueado, observacao: cust.observacao || cust['observação'] || '' };
    const fields = [
      { k: 'nome', l: 'Nome / razão social', req: true },
      { k: 'telefone', l: 'Telefone / WhatsApp', ph: 'Ex.: 35999990000' },
      { k: 'email', l: 'E-mail', ph: 'cliente@email.com' },
      { k: 'cpfCnpj', l: 'CPF / CNPJ', ph: 'Somente números' },
      { k: 'cidade', l: 'Cidade' },
      { k: 'endereco', l: 'Endereço' },
      { k: 'classificacao', l: 'Classificação de cliente', t: 'select', opts: () => classOptions() },
      { k: 'limiteCredito', l: 'Limite de crédito', t: 'money' },
      { k: 'toleranciaDias', l: 'Tolerância (dias)', t: 'number', help: 'Dias de tolerância após o vencimento antes de considerar dívida em atraso.' },
      { k: 'bloqueado', l: 'Cliente bloqueado (dívida vencida)', t: 'check' },
      { k: 'observacao', l: 'Observação', t: 'textarea', full: true }
    ];
    openForm({
      title: isNew ? 'Novo cliente' : 'Editar cliente',
      subtitle: 'O cadastro fica disponível para o PDV e para o ERP. Classificação, limite, tolerância e bloqueio controlam o crédito do cliente.',
      fields, values, submitLabel: isNew ? 'Cadastrar cliente' : 'Salvar alterações',
      onSubmit: async (out) => {
        const nome = String(out.nome || '').trim();
        if (nome.length < 2) throw new Error('Informe o nome do cliente.');
        const payload = { ...out, nome, email: String(out.email || '').trim(), telefone: String(out.telefone || '').trim(), originalEmail: cust.email || '', originalTelefone: cust.telefone || '', originalNome: cust.nome || '', origem: cust.origem || 'erp' };
        await api('/api/customers/upsert', { method: 'POST', body: JSON.stringify({ cliente: payload }) });
        invalidateCustomers();
        toast(isNew ? 'Cliente cadastrado.' : 'Cliente atualizado.');
        await renderRoute();
      }
    });
  }
  function customerCityLabel(c) {
    const city = String(c?.cidade || '').trim();
    const uf = String(c?.estado || '').trim().toUpperCase();
    if (!city && !uf) return '';
    if (!city) return uf;
    if (!uf) return city;
    const tail = city.split(/[\s,\-/]+/).filter(Boolean).pop() || '';
    if (tail.toUpperCase() === uf) return city;
    return `${city} - ${uf}`;
  }
  function customerAddressLabel(c) {
    const street = String(c?.endereco || '').trim();
    const numero = String(c?.numero || '').trim();
    const bairro = String(c?.bairro || '').trim();
    const complemento = String(c?.complemento || '').trim();
    const cep = String(c?.cep || '').trim();
    let line = street;
    if (numero) line = line ? `${line}, ${numero}` : numero;
    if (complemento) line = line ? `${line} - ${complemento}` : complemento;
    const parts = [];
    if (line) parts.push(line);
    if (bairro && !line.toLowerCase().includes(bairro.toLowerCase())) parts.push(bairro);
    if (cep) parts.push(`CEP ${cep}`);
    return parts.join(' - ');
  }
  function formatCustomerDocument(value) {
    const d = digits(value);
    if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    return String(value || '').trim() || '—';
  }
  function customerStatus(c) {
    const s = norm(c?.situacao || '').trim();
    if (s === 'pendente') return 'Pendente';
    if (s === 'inativo') return 'Inativo';
    return 'Ativo';
  }
  function customerStatusBadge(c) {
    const s = customerStatus(c);
    const cls = s === 'Pendente' ? 'amber' : s === 'Inativo' ? 'red' : 'green';
    return `<span class="badge ${cls}">${esc(s)}</span>`;
  }
  function customerLookupPayload(c) {
    return {
      key: String(c?.email || c?.telefone || c?.nome || ''),
      email: c?.email || '',
      telefone: c?.telefone || '',
      nome: c?.nome || ''
    };
  }
  function syncCustomerCache(updated) {
    if (!updated || !Array.isArray(state.customersData)) return;
    const idx = state.customersData.findIndex((x) => {
      if (updated.email && String(x.email || '').toLowerCase() === String(updated.email || '').toLowerCase()) return true;
      if (updated.telefone && digits(x.telefone) && digits(x.telefone) === digits(updated.telefone)) return true;
      return updated.nome && String(x.nome || '').trim().toLowerCase() === String(updated.nome || '').trim().toLowerCase();
    });
    if (idx >= 0) state.customersData[idx] = { ...state.customersData[idx], ...updated };
  }
  function showCreditCheckResult(cust, result, onDone) {
    const ok = result?.status === 'ok';
    const isPendente = customerStatus(cust) === 'Pendente';
    const modeNote = result?.modo === 'externo'
      ? `Consulta realizada via <strong>${esc(result.provedor || 'SPC / Serasa')}</strong>.`
      : `A integração com SPC/Serasa não está configurada no servidor. Foi feita a <strong>análise rápida interna</strong> (validação de CPF/CNPJ, bloqueio e contas vencidas). Para consultar os birôs, configure em <a href="#/config-consulta-credito"><strong>Configurações → Consulta SPC/Serasa</strong></a>.`;
    const statusBadge = ok
      ? '<span class="badge green"><span class="mi">verified</span>Sem restrições</span>'
      : '<span class="badge red"><span class="mi">warning</span>Com restrições</span>';
    const checks = (result?.checagens || []).map((c) => `<div class="mini-item"><span class="mi" style="color:${c.ok ? 'var(--green)' : 'var(--red)'}">${c.ok ? 'check_circle' : 'error'}</span><div><strong>${esc(c.label || '')}</strong><small>${esc(c.detail || '')}</small></div></div>`).join('');
    const restricoes = (result?.restricoes || []).length
      ? `<div class="section-label" style="margin-top:12px"><span class="mi">warning</span>Restrições encontradas</div><div class="tags">${result.restricoes.map((r) => `<span class="badge red">${esc(r)}</span>`).join('')}</div>`
      : '';
    const body = `
      <div class="hint" style="margin-bottom:12px;${ok ? '' : 'border-color:#f3c7c1;background:#fff6f4;'}">
        <span class="mi" style="color:${ok ? 'var(--green)' : 'var(--red)'}">${ok ? 'verified_user' : 'report_problem'}</span>
        <div style="flex:1">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:4px"><strong>${ok ? 'Tudo OK na consulta' : 'Atenção na consulta'}</strong>${statusBadge}</div>
          <p style="margin:0 0 4px">${esc(result?.resumo || '')}</p>
          <small class="muted">${esc(result?.provedor || '')} • ${esc(dtBR(result?.consultadoEm))}</small>
        </div>
      </div>
      <div class="card" style="margin-bottom:12px"><div class="card-body" style="padding:12px 14px">${checks || '<span class="muted">Sem detalhes adicionais.</span>'}</div></div>
      ${restricoes}
      <div class="hint info" style="margin-top:12px"><span class="mi">info</span><div>${modeNote}</div></div>`;
    const foot = `
      <button class="btn" type="button" data-credit-close>Fechar</button>
      ${isPendente && !ok ? '<button class="btn" type="button" data-credit-force><span class="mi">how_to_reg</span>Ativar mesmo assim</button>' : ''}
      ${isPendente && ok ? '<button class="btn primary" type="button" data-credit-activate><span class="mi">how_to_reg</span>Ativar cliente</button>' : ''}`;
    openModal({
      title: 'Resultado da consulta',
      subtitle: `${cust.nome || 'Cliente'} • ${result?.documentoLabel || 'Documento'} ${formatCustomerDocument(result?.documento || cust.cpfCnpj)}`,
      size: 'lg',
      body,
      foot,
      onMount(m) {
        m.querySelector('[data-credit-close]')?.addEventListener('click', closeModal);
        m.querySelector('[data-credit-activate]')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.innerHTML = '<span class="mi spin">sync</span>Ativando...';
          await activateCustomer(cust, false, onDone);
        });
        m.querySelector('[data-credit-force]')?.addEventListener('click', async () => {
          const yes = await confirmDialog('Ativar mesmo assim', 'A consulta encontrou restrições. Deseja ativar o cliente mesmo assim?', 'Ativar cliente', false);
          if (!yes) { showCreditCheckResult(cust, result, onDone); return; }
          await activateCustomer(cust, true, onDone);
        });
      }
    });
  }
  async function activateCustomer(cust, force, onDone, opts = {}) {
    try {
      const payload = { ...customerLookupPayload(cust), force: !!force };
      if (opts && opts.limit !== undefined && opts.limit !== null && Number.isFinite(Number(opts.limit))) {
        payload.limiteCredito = Math.max(0, Number(opts.limit) || 0);
      }
      const res = await api('/api/customers/activate', {
        method: 'POST',
        body: JSON.stringify({ cliente: payload })
      });
      if (res?.customer) syncCustomerCache(res.customer);
      invalidateCustomers();
      closeModal();
      toast(opts?.successMessage || 'Cliente ativado e disponível em Clientes.');
      if (typeof onDone === 'function') await onDone(res?.customer || null);
      else await renderRoute();
      return res?.customer || null;
    } catch (err) {
      toast(err.message || 'Não foi possível ativar o cliente.', 'error');
      return null;
    }
  }
  function openCreditLimitInfo(cust) {
    if (!cust) return;
    const info = cust.creditoLiberacao || {};
    const eligible = info.elegivel === true;
    const reasons = Array.isArray(info.motivos) ? info.motivos.filter(Boolean) : [];
    const restrictions = Array.isArray(info.restricoes) ? info.restricoes.filter(Boolean) : [];
    const whenText = eligible
      ? `Liberação imediata — ${dateBR(info.liberacaoEm || todaySP())}`
      : info.previsaoLiberacao
        ? `Previsão de liberação: ${dateBR(info.previsaoLiberacao)}`
        : 'Sem previsão de liberação';
    const whenBadge = eligible
      ? '<span class="badge green">Disponível agora</span>'
      : info.previsaoLiberacao
        ? '<span class="badge amber">Aguardando 3 meses</span>'
        : '<span class="badge red">Indisponível</span>';
    const limitValue = eligible ? num(info.limiteLiberar || 0) : num(info.limitePrevisto || 0);
    const limitLabel = eligible ? 'Limite que será liberado' : 'Limite previsto (quando liberar)';
    const limitHtml = eligible
      ? `<div style="font-size:30px;font-weight:800;color:var(--green);line-height:1.1;">${esc(money(info.limiteLiberar || 0))}</div>
         <div class="muted" style="font-size:12px;margin-top:4px;">Calculado pela média mensal de compras do cliente (${esc(money(info.mediaMensal || 0))}).</div>`
      : `<div style="font-size:26px;font-weight:800;color:#8b7770;line-height:1.1;">${limitValue > 0 ? esc(money(limitValue)) : '—'}</div>
         <div class="muted" style="font-size:12px;margin-top:4px;">${restrictions.length ? 'Limite bloqueado enquanto houver restrições no cadastro.' : 'Valor estimado pela média mensal; será confirmado quando o cliente completar os requisitos.'}</div>`;
    const reasonsHtml = reasons.length
      ? `<div style="margin-top:8px"><div style="font-size:11px;font-weight:700;color:#8a3c36;margin-bottom:4px;text-transform:uppercase;letter-spacing:.4px;">Pendências para liberar o crédito</div><div class="tags">${reasons.map((r) => `<span class="badge red">${esc(r)}</span>`).join(' ')}</div></div>`
      : '';
    const currentLimit = num(cust.limiteCredito || 0);
    const alreadyReleased = eligible && currentLimit === limitValue && !!cust.creditoLiberadoEm;
    const releasedNote = alreadyReleased
      ? `<div class="muted" style="font-size:12px;margin-top:7px;"><strong style="color:var(--green)">Limite já liberado</strong> em ${esc(dtBR(cust.creditoLiberadoEm))}.</div>`
      : eligible
        ? `<div class="muted" style="font-size:12px;margin-top:7px;">Clique em <strong>Liberar limite</strong> para aplicar esse valor ao cadastro do cliente.</div>`
        : '';
    const body = `
      <div class="hint" style="margin-bottom:12px;${eligible ? 'border-color:#bfe6cc;background:#f0fbf4;' : 'border-color:#f6dfc9;background:#fff8f0;'}">
        <span class="mi" style="color:${eligible ? 'var(--green)' : '#d97706'}">${eligible ? 'payments' : 'money_off'}</span>
        <div style="flex:1">
          <strong>${eligible ? (alreadyReleased ? 'Crédito liberado para este cliente' : 'Crédito disponível para liberação') : 'Crédito ainda não liberado'}</strong>
          <p style="margin:3px 0 0">${esc(eligible ? 'Cliente com mais de 3 meses de compras sem nenhum atraso e sem restrições.' : 'O ícone de dinheiro fica apagado até o cliente cumprir a regra: mais de 3 meses de compras sem nenhum atraso e sem restrições.')}</p>
          ${reasonsHtml}
        </div>
      </div>
      <div class="section-label" style="margin-top:0"><span class="mi">event</span>Quando será liberado</div>
      <div class="card" style="margin-bottom:10px"><div class="card-body" style="padding:12px 14px">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">${whenBadge}<strong>${esc(whenText)}</strong></div>
        <div class="muted" style="font-size:12px;margin-top:6px;">Regra: ${esc(info.regra || 'Mais de 3 meses de compras sem nenhum atraso e sem restrições.')}</div>
        ${info.dataElegibilidade ? `<div class="muted" style="font-size:12px;margin-top:2px;">Data em que completa 3 meses de compras: ${esc(dateBR(info.dataElegibilidade))}</div>` : ''}
      </div></div>
      <div class="section-label"><span class="mi">payments</span>${esc(limitLabel)}</div>
      <div class="card" style="margin-bottom:10px"><div class="card-body" style="padding:12px 14px">${limitHtml}${releasedNote}</div></div>
      <div class="section-label"><span class="mi">person</span>Dados usados no cálculo</div>
      <div class="kv kv-customer" style="margin-bottom:4px">
        <dt>Cliente</dt><dd>${esc(cust.nome || '—')}</dd>
        <dt>CPF/CNPJ</dt><dd>${esc(formatCustomerDocument(cust.cpfCnpj))}</dd>
        <dt>Limite atual</dt><dd>${esc(money(currentLimit))}</dd>
        <dt>Compras registradas</dt><dd>${esc(fmtNum(info.quantidadeCompras || 0))}</dd>
        <dt>Total comprado</dt><dd>${esc(money(info.totalCompras || 0))}</dd>
        <dt>Tempo de compras</dt><dd>${esc(String(info.mesesCompras || 0))} mês(es)</dd>
        <dt>Primeira compra</dt><dd>${esc(info.primeiraCompra ? dateBR(info.primeiraCompra) : '—')}</dd>
        <dt>Última compra</dt><dd>${esc(info.ultimaCompra ? dateBR(info.ultimaCompra) : '—')}</dd>
        <dt>Média mensal de compras</dt><dd>${esc(money(info.mediaMensal || 0))}</dd>
      </div>`;
    const foot = eligible
      ? `<button class="btn" type="button" data-credit-info-close>Fechar</button>${alreadyReleased
          ? `<button class="btn" type="button" disabled><span class="mi">check_circle</span>Limite já liberado</button>`
          : `<button class="btn primary" type="button" data-credit-release><span class="mi">payments</span>Liberar ${esc(money(info.limiteLiberar || 0))}</button>`}`
      : `<button class="btn" type="button" data-credit-info-close>Fechar</button>`;
    openModal({
      title: 'Limite de crédito',
      subtitle: `${cust.nome || 'Cliente'} • ${formatCustomerDocument(cust.cpfCnpj)}`,
      size: 'lg',
      body,
      foot,
      onMount(m) {
        m.querySelector('[data-credit-info-close]')?.addEventListener('click', closeModal);
        m.querySelector('[data-credit-release]')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.innerHTML = '<span class="mi spin">sync</span>Liberando limite...';
          try {
            const res = await api('/api/customers/release-credit', {
              method: 'POST',
              body: JSON.stringify({ cliente: customerLookupPayload(cust) })
            });
            if (res?.customer) syncCustomerCache(res.customer);
            invalidateCustomers();
            toast(`Limite de ${money(info.limiteLiberar || 0)} liberado para ${cust.nome || 'o cliente'}.`);
            closeModal();
            await renderRoute();
          } catch (err) {
            toast(err.message || 'Não foi possível liberar o limite.', 'error');
            btn.disabled = false;
            btn.innerHTML = `<span class="mi">payments</span>Liberar ${esc(money(info.limiteLiberar || 0))}`;
          }
        });
      }
    });
  }
  function openApproveCustomer(cust, initial = {}) {
    if (!cust) return;
    const cc = cust.consultaCredito;
    const limitValue = initial && initial.limit !== undefined && initial.limit !== null && initial.limit !== ''
      ? initial.limit
      : num(cust.limiteCredito || 0);
    const restricoes = Array.isArray(cc?.restricoes) ? cc.restricoes.filter(Boolean) : [];
    let pendTitle = '';
    let pendDesc = '';
    let pendTone = 'amber';
    let pendIcon = 'pending_actions';
    if (cust.bloqueado) {
      pendTone = 'red'; pendIcon = 'block';
      pendTitle = 'Cliente bloqueado';
      pendDesc = 'Existe bloqueio no cadastro deste cliente. Desbloqueie antes de liberar.';
    } else if (!cc || !cc.consultadoEm) {
      pendTone = 'amber'; pendIcon = 'manage_search';
      pendTitle = 'Pendência: consulta SPC/Serasa não realizada';
      pendDesc = 'Faça a consulta do cliente antes de liberar o cadastro.';
    } else if (cc.status === 'ok') {
      pendTone = 'green'; pendIcon = 'verified_user';
      pendTitle = 'Sem pendências';
      pendDesc = cc.resumo || 'Nenhuma restrição encontrada na consulta.';
    } else {
      pendTone = 'red'; pendIcon = 'report_problem';
      pendTitle = 'Cliente com pendências';
      pendDesc = cc.resumo || 'A consulta encontrou restrições para este cliente.';
    }
    const pendStyle = pendTone === 'green'
      ? 'border-color:#bfe6cc;background:#f0fbf4;'
      : pendTone === 'red'
        ? 'border-color:#f3c7c1;background:#fff6f4;'
        : 'border-color:#f6dfc9;background:#fff8f0;';
    const pendIconColor = pendTone === 'green' ? 'var(--green)' : pendTone === 'red' ? 'var(--red)' : '#d97706';
    const ccLabel = cc && cc.consultadoEm
      ? `${cc.status === 'ok' ? '<span class="badge green">Sem restrições</span>' : '<span class="badge red">Com restrições</span>'} <span class="muted">${esc(cc.provedor || '')} • ${esc(dtBR(cc.consultadoEm))}</span>`
      : '<span class="badge">Não realizada</span>';
    const addressLabel = customerAddressLabel(cust);
    const restricoesHtml = restricoes.length
      ? `<div style="margin-top:8px"><div style="font-size:11px;font-weight:700;color:#8a3c36;margin-bottom:4px;text-transform:uppercase;letter-spacing:.4px;">Restrições encontradas</div><div class="tags">${restricoes.map((r) => `<span class="badge red">${esc(r)}</span>`).join(' ')}</div></div>`
      : '';
    const body = `
      <div class="hint" style="margin-bottom:12px;${pendStyle}">
        <span class="mi" style="color:${pendIconColor}">${pendIcon}</span>
        <div style="flex:1">
          <strong>${esc(pendTitle)}</strong>
          <p style="margin:3px 0 0">${esc(pendDesc)}</p>
          ${restricoesHtml}
        </div>
      </div>
      <div class="section-label" style="margin-top:0"><span class="mi">person</span>Informações do cliente</div>
      <div class="kv kv-customer" style="margin-bottom:12px">
        ${cust.codigo ? `<dt>Código</dt><dd>${esc(cust.codigo)}</dd>` : ''}
        <dt>Telefone</dt><dd>${esc(cust.telefone || '—')}</dd>
        <dt>E-mail</dt><dd>${esc(cust.email || '—')}</dd>
        <dt>CPF/CNPJ</dt><dd>${esc(formatCustomerDocument(cust.cpfCnpj))}</dd>
        <dt>Cidade / UF</dt><dd>${esc(customerCityLabel(cust) || '—')}</dd>
        <dt>Endereço</dt><dd>${esc(addressLabel || '—')}</dd>
        <dt>Situação atual</dt><dd>${customerStatusBadge(cust)}${cust.bloqueado ? ' <span class="badge red">Bloqueado</span>' : ''}</dd>
        <dt>Consulta SPC/Serasa</dt><dd>${ccLabel}</dd>
        <dt>Limite atual</dt><dd>${esc(money(cust.limiteCredito || 0))}</dd>
      </div>
      <div class="card" style="margin-bottom:4px"><div class="card-body" style="padding:12px 14px">
        <div class="section-label" style="margin-top:0"><span class="mi">payments</span>Limite de crédito a liberar</div>
        <label class="field"><span>Escolha o valor do limite (R$)</span>
          <input class="input" id="approveLimit" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(limitValue)}" placeholder="0,00">
          <small class="help">Informe o valor máximo de crédito que será liberado para este cliente. Use 0 para liberar sem limite. Clientes com restrição ou sem consulta OK só podem ser liberados com limite 0.</small>
        </label>
      </div></div>
      <div class="hint info" style="margin-top:10px"><span class="mi">info</span><div>Ao clicar em <strong>Liberar</strong>, o cliente sai de <strong>Novos cadastros</strong> e passa para a aba <strong>Clientes</strong> com situação <strong>Ativo</strong>.</div></div>`;
    const foot = `
      <button class="btn" type="button" data-approve-close>Fechar</button>
      <button class="btn primary" type="button" data-approve-release><span class="mi">how_to_reg</span>Liberar</button>`;
    openModal({
      title: 'Aprovar cliente',
      subtitle: `${cust.nome || 'Cliente'} • ${formatCustomerDocument(cust.cpfCnpj)}`,
      size: 'lg',
      body,
      foot,
      onMount(m) {
        m.classList.add('customer-detail-modal');
        m.querySelector('[data-approve-close]')?.addEventListener('click', closeModal);
        m.querySelector('[data-approve-release]')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const limitRaw = m.querySelector('#approveLimit')?.value;
          const limit = Number(String(limitRaw ?? '0').replace(',', '.')) || 0;
          if (limit < 0) { toast('Informe um limite válido (0 ou maior).', 'error'); return; }
          if (cust.bloqueado) { toast('Desbloqueie o cliente antes de liberar.', 'error'); return; }
          const consultada = !!(cc && cc.consultadoEm);
          const consultaOk = !!(consultada && cc.status === 'ok');
          const comRestricao = !!(consultada && cc.status !== 'ok');
          if (limit > 0 && !consultaOk) {
            await alertDialog(
              'Limite não permitido',
              comRestricao
                ? 'Este cliente possui restrições na consulta SPC/Serasa e não pode receber limite de crédito. O site não vai liberar o cadastro com limite. Para liberar mesmo assim, informe limite R$ 0,00 (sem limite).'
                : 'Este cliente ainda não possui consulta SPC/Serasa com resultado OK e não pode receber limite de crédito. O site não vai liberar o cadastro com limite. Para liberar mesmo assim, informe limite R$ 0,00 (sem limite) ou faça a consulta primeiro.',
              'Entendi'
            );
            openApproveCustomer(cust, { limit: limitRaw });
            return;
          }
          let force = false;
          if (limit <= 0) {
            const yes = await confirmDialog(
              'Você tem certeza?',
              'Você tem certeza que quer liberar esse cliente? Ele está com a situação Pendente ou possui restrições. O cliente será liberado sem limite de crédito.',
              'Sim, liberar cliente',
              false
            );
            if (!yes) { openApproveCustomer(cust, { limit: '0' }); return; }
            force = true;
          } else if (!consultaOk) {
            return;
          }
          btn.disabled = true;
          btn.innerHTML = '<span class="mi spin">sync</span>Liberando...';
          const updated = await activateCustomer(cust, force, async () => { await renderRoute(); }, {
            limit,
            successMessage: limit > 0
              ? 'Cliente liberado com limite de crédito e disponível em Clientes.'
              : 'Cliente liberado sem limite de crédito e disponível em Clientes.'
          });
          if (!updated) {
            btn.disabled = false;
            btn.innerHTML = '<span class="mi">how_to_reg</span>Liberar';
          }
        });
      }
    });
  }
  async function consultCustomerCredit(cust, opts = {}) {
    if (!digits(cust?.cpfCnpj)) {
      const goEdit = await confirmDialog('CPF/CNPJ obrigatório', 'Para consultar SPC/Serasa é necessário informar o CPF ou CNPJ do cliente. Deseja abrir o cadastro para preencher?', 'Editar cliente', false);
      if (goEdit) {
        state.customerForm = { ...customerFormDefaults(), ...cust, originalEmail: cust.email || '', originalTelefone: cust.telefone || '', originalNome: cust.nome || '', _editing: true };
        location.hash = '#/cliente-cadastro';
      }
      return;
    }
    const onDone = opts.onDone || (async () => { await renderRoute(); });
    openModal({
      title: 'Consultar cliente',
      subtitle: `${cust.nome || 'Cliente'} • SPC / Serasa`,
      body: `<div class="empty" style="padding:26px 10px"><span class="mi spin">sync</span><strong>Consultando cliente...</strong><p>Validando documento e verificando restrições.</p></div>`,
      foot: `<button class="btn" type="button" data-credit-close>Fechar</button>`,
      onMount(m) { m.querySelector('[data-credit-close]')?.addEventListener('click', closeModal); }
    });
    try {
      const res = await api('/api/customers/credit-check', {
        method: 'POST',
        body: JSON.stringify({ cliente: customerLookupPayload(cust) })
      });
      const updated = res?.customer || cust;
      if (res?.customer) syncCustomerCache(res.customer);
      if (typeof onDone === 'function') { try { await onDone(); } catch { /* ignore */ } }
      showCreditCheckResult(updated, res?.result || {}, onDone);
    } catch (err) {
      toast(err.message || 'Não foi possível consultar o cliente.', 'error');
      if (typeof opts.onDone === 'function') await opts.onDone();
      else closeModal();
    }
  }

  function openCustomerDetail(cust) {
    const compras = cust.compras || [];
    const addressLabel = customerAddressLabel(cust);
    const cc = cust.consultaCredito;
    const isPendente = customerStatus(cust) === 'Pendente';
    const ccLabel = cc && cc.consultadoEm
      ? `${cc.status === 'ok' ? '<span class="badge green">Sem restrições</span>' : '<span class="badge red">Com restrições</span>'} <span class="muted">${esc(cc.provedor || '')} • ${esc(dtBR(cc.consultadoEm))}</span>${cc.resumo ? `<span class="sub">${esc(cc.resumo)}</span>` : ''}`
      : '<span class="badge">Não realizada</span>';
    const kv = `<div class="kv kv-customer" style="margin-bottom:12px">
      ${cust.codigo ? `<dt>Código</dt><dd>${esc(cust.codigo)}</dd>` : ''}
      <dt>Telefone</dt><dd>${esc(cust.telefone || '—')}</dd>
      <dt>E-mail</dt><dd>${esc(cust.email || '—')}</dd>
      <dt>CPF/CNPJ</dt><dd>${esc(formatCustomerDocument(cust.cpfCnpj))}</dd>
      <dt>Cidade / UF</dt><dd>${esc(customerCityLabel(cust) || '—')}</dd>
      <dt>Endereço</dt><dd>${esc(addressLabel || '—')}</dd>
      ${cust.referencia ? `<dt>Referência</dt><dd>${esc(cust.referencia)}</dd>` : ''}
      <dt>Classificação</dt><dd>${esc(cust.classificacao || '—')}</dd>
      <dt>Limite de crédito</dt><dd>${esc(money(cust.limiteCredito || 0))}</dd>
      <dt>Tolerância</dt><dd>${esc(fmtNum(cust.toleranciaDias || 0))} dia(s)</dd>
      <dt>Situação</dt><dd>${customerStatusBadge(cust)}${cust.bloqueado ? ' <span class="badge red">Bloqueado</span>' : ''}</dd>
      <dt>Consulta SPC/Serasa</dt><dd>${ccLabel}</dd>
      <dt>Observação</dt><dd>${esc(cust.observacao || cust['observação'] || '—')}</dd>
    </div>
    <div class="section-label"><span class="mi">history</span>Historico de compras (${compras.length})</div>
    ${tableHtml([{ l: 'Data' }, { l: 'Venda' }, { l: 'Pagamento' }, { l: 'Itens', cls: 'num' }, { l: 'Total', cls: 'num' }], compras.map((s) => `<tr><td class="nowrap">${esc(dtBR(s.criadoEm))}</td><td class="nowrap"><strong>${esc(s.id)}</strong></td><td>${badge(payLabelSale(s))}</td><td class="num">${esc(fmtNum((s.itens || []).length))}</td><td class="num strong">${esc(money(s.total))}</td></tr>`).join(''), 'Nenhuma compra registrada para este cliente.', false)}`;
    const foot = `<button class="btn" type="button" data-close>Fechar</button><button class="btn" type="button" data-credit-cust><span class="mi">manage_search</span>Consultar cliente</button>${isPendente && cc?.status === 'ok' ? '<button class="btn primary" type="button" data-activate-cust><span class="mi">how_to_reg</span>Ativar cliente</button>' : ''}<button class="btn ${isPendente && cc?.status === 'ok' ? '' : 'primary'}" type="button" data-edit-cust><span class="mi">edit</span>Editar cliente</button>`;
    openModal({
      title: cust.nome || 'Cliente', subtitle: `Cliente desde ${cust.criadoEm ? dateBR(spDay(cust.criadoEm)) : '—'}`, size: 'lg', body: kv, foot,
      onMount(m) {
        m.classList.add('customer-detail-modal');
        m.querySelector('[data-close]')?.addEventListener('click', closeModal);
        m.querySelector('[data-edit-cust]')?.addEventListener('click', () => { closeModal(); openCustomerForm(cust); });
        m.querySelector('[data-credit-cust]')?.addEventListener('click', () => { consultCustomerCredit(cust, { onDone: async () => { await renderRoute(); } }); });
        m.querySelector('[data-activate-cust]')?.addEventListener('click', async () => { await activateCustomer(cust, false, async () => { await renderRoute(); }); });
      }
    });
  }
  async function renderClientes(ctx) {
    await ensureErp(); const customers = await getCustomers(true);
    const ui = state.ui['clientes'] || (state.ui['clientes'] = { q: '', cls: '', status: '' });
    if (ui.status === undefined) ui.status = '';
    const actionsEl = ctx.setActions(`
      <a class="btn" href="#/fin-novos-cadastros"><span class="mi">pending_actions</span>Novos cadastros</a>
      <button class="btn primary" type="button" data-new-cust><span class="mi">person_add</span>Novo cliente</button>
    `);
    const listAll = () => customers.slice().sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
    const customerKey = (c) => String(c.email || c.telefone || c.nome || '');
    ctx.root.innerHTML = `${hintHtml('info', 'Cadastro completo de clientes usado pelo PDV e pelo ERP. Clientes novos entram como <strong>Pendente</strong>: consulte no SPC/Serasa e ative para liberar o cliente aqui. O ícone de <strong>dinheiro</strong> fica apagado para clientes com restrições e só acende após <strong>mais de 3 meses de compras sem nenhum atraso</strong>; o sistema acompanha as vendas registradas e, quando o cliente cumpre os requisitos, clique no ícone para ver o valor calculado e <strong>liberar o limite</strong>.')}
      <div id="cliPendingBanner"></div>
      <div id="cliKpis"></div>
      <div class="card"><div class="card-body">
        <div class="toolbar">
          <div class="input-search"><span class="mi">search</span><input class="input" id="cliSearch" placeholder="Buscar por nome, telefone, e-mail, cidade..." value="${esc(ui.q)}" autocomplete="off"></div>
          <select class="select" id="cliStatus" style="max-width:190px">
            <option value=""${ui.status === '' ? ' selected' : ''}>Ativos e inativos</option>
            <option value="ativo"${ui.status === 'ativo' ? ' selected' : ''}>Ativos</option>
            <option value="inativo"${ui.status === 'inativo' ? ' selected' : ''}>Inativos</option>
            <option value="pendente"${ui.status === 'pendente' ? ' selected' : ''}>Pendentes</option>
            <option value="todos"${ui.status === 'todos' ? ' selected' : ''}>Todos</option>
          </select>
          <select class="select" id="cliCls" style="max-width:210px"><option value="">Todas as classificações</option>${classOptions().map((c) => `<option value="${esc(c)}"${ui.cls === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
          <span class="toolbar-count" id="cliCount"></span>
        </div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Cliente</th><th>Contato</th><th>Cidade / UF</th><th>Classificação</th><th class="num">Limite</th><th class="num">Compras</th><th class="num">Total comprado</th><th>Situação</th><th></th></tr></thead><tbody id="cliBody"></tbody></table></div>
      </div></div>`;
    function paint() {
      const q = norm(ui.q || '').trim();
      const allBase = listAll();
      const activeBase = allBase.filter((c) => customerStatus(c) !== 'Pendente');
      const pending = allBase.filter((c) => customerStatus(c) === 'Pendente');
      const scope = ui.status === '' ? activeBase : (ui.status === 'todos' ? allBase : allBase.filter((c) => customerStatus(c) === (ui.status === 'ativo' ? 'Ativo' : ui.status === 'inativo' ? 'Inativo' : 'Pendente')));
      const list = scope.filter((c) => {
        if (ui.cls && String(c.classificacao || '') !== ui.cls) return false;
        if (!q) return true;
        return norm(`${c.nome} ${c.telefone} ${c.email} ${c.cidade} ${c.estado} ${customerCityLabel(c)} ${c.cpfCnpj} ${c.classificacao} ${customerStatus(c)}`).includes(q);
      });
      ctx.root.querySelector('#cliCount').textContent = `${list.length} de ${scope.length} cliente(s)`;
      const banner = ctx.root.querySelector('#cliPendingBanner');
      if (banner) banner.innerHTML = pending.length
        ? hintHtml('pending_actions', `${pending.length} cliente(s) novo(s) com situação <strong>Pendente</strong> aguardando consulta e aprovação. <a href="#/fin-novos-cadastros"><strong>Abrir novos cadastros</strong></a>`)
        : '';
      const totalComprado = sumBy(activeBase, (c) => (c.historicoCompras?.total || c.histricoCompras?.total || 0));
      const bloqueados = activeBase.filter((c) => c.bloqueado).length;
      ctx.root.querySelector('#cliKpis').innerHTML = kpiGrid([
        { label: 'Clientes cadastrados', value: String(activeBase.length), sub: pending.length ? `${pending.length} pendente(s) de aprovação` : `${arr('customerClasses').length} classificação(ões) disponível(is)`, icon: 'group', tone: 'dark' },
        { label: 'Pendentes de aprovação', value: String(pending.length), sub: 'consulte no SPC/Serasa e ative', icon: 'pending_actions', tone: pending.length ? 'amber' : '' },
        { label: 'Total comprado', value: money(totalComprado), sub: 'somatório do histórico de compras', icon: 'payments', tone: 'green' },
        { label: 'Clientes com compras', value: String(activeBase.filter((c) => ((c.historicoCompras?.quantidade || c.histricoCompras?.quantidade || 0)) > 0).length), sub: 'pelo menos uma venda registrada', icon: 'shopping_bag', tone: 'blue' },
        { label: 'Bloqueados / em atraso', value: String(bloqueados), sub: 'bloqueio manual de crédito', icon: 'block', tone: bloqueados ? 'red' : '' }
      ]);
      const body = ctx.root.querySelector('#cliBody');
      body.innerHTML = list.map((c) => {
        const compras = c.historicoCompras || c.histricoCompras || { quantidade: 0, total: 0 };
        const key = customerKey(c);
        const cc = c.consultaCredito;
        const ccInfo = cc && cc.consultadoEm
          ? `<span class="sub">Consulta: ${cc.status === 'ok' ? '<strong style="color:var(--green)">OK</strong>' : '<strong style="color:var(--red)">restrição</strong>'} • ${esc(dtBR(cc.consultadoEm))}</span>`
          : '';
        const canActivate = customerStatus(c) === 'Pendente' && cc?.status === 'ok';
        const creditOn = c.creditoLiberacao?.elegivel === true;
        const creditTitle = creditOn
          ? 'Crédito disponível — ver quando e quanto será liberado'
          : 'Crédito não liberado — ver motivo e previsão';
        return `<tr>
          <td><strong>${esc(c.nome)}</strong>${c.email ? `<span class="sub">${esc(c.email)}</span>` : ''}</td>
          <td>${esc(c.telefone || '—')}${c.cpfCnpj ? `<span class="sub">${esc(formatCustomerDocument(c.cpfCnpj))}</span>` : ''}</td>
          <td>${esc(customerCityLabel(c) || '—')}</td>
          <td>${c.classificacao ? `<span class="badge orange">${esc(c.classificacao)}</span>` : '—'}</td>
          <td class="num">${num(c.limiteCredito) > 0 ? esc(money(c.limiteCredito)) : '—'}</td>
          <td class="num">${esc(fmtNum(compras.quantidade || 0))}</td>
          <td class="num strong">${esc(money(compras.total || 0))}</td>
          <td>${customerStatusBadge(c)}${c.bloqueado ? ' <span class="badge red">Bloqueado</span>' : ''}${ccInfo}</td>
          <td class="actions">
            <button class="icon-btn" type="button" data-view="${esc(key)}" title="Visualizar cadastro e histórico"><span class="mi">visibility</span></button>
            <button class="icon-btn credit-toggle ${creditOn ? 'credit-on' : 'credit-off'}" type="button" data-credit-money="${esc(key)}" title="${esc(creditTitle)}" aria-disabled="${creditOn ? 'false' : 'true'}"><span class="mi">payments</span></button>
            ${canActivate ? `<button class="btn sm primary" type="button" data-activate="${esc(key)}" title="Ativar cliente"><span class="mi">how_to_reg</span>Ativar</button>` : ''}
            <button class="icon-btn" type="button" data-toggle-block="${esc(key)}" title="${c.bloqueado ? 'Desbloquear cliente' : 'Bloquear cliente'}"><span class="mi">${c.bloqueado ? 'lock_open' : 'lock'}</span></button>
            <button class="icon-btn" type="button" data-edit="${esc(key)}" title="Editar"><span class="mi">edit</span></button>
            <button class="icon-btn danger" type="button" data-del="${esc(key)}" title="Excluir cliente"><span class="mi">delete</span></button>
          </td>
        </tr>`;
      }).join('') || `<tr><td colspan="9"><div class="empty"><span class="mi">group</span><strong>${scope.length ? 'Nenhum cliente para o filtro.' : (pending.length && ui.status === '' ? 'Nenhum cliente ativo ou inativo ainda.' : 'Nenhum cliente cadastrado.')}</strong><p>${scope.length ? 'Tente outro termo de busca ou classificação.' : 'Cadastre o primeiro cliente no botão acima.'}</p></div></td></tr>`;
    }
    paint();
    ctx.root.querySelector('#cliSearch').addEventListener('input', (e) => { ui.q = e.target.value; paint(); });
    ctx.root.querySelector('#cliCls').addEventListener('change', (e) => { ui.cls = e.target.value; paint(); });
    ctx.root.querySelector('#cliStatus').addEventListener('change', (e) => { ui.status = e.target.value; paint(); });
    actionsEl.querySelector('[data-new-cust]').addEventListener('click', () => { state.customerForm = { ...customerFormDefaults(), _editing: false }; location.hash = '#/cliente-cadastro'; });
    ctx.root.querySelector('#cliBody').addEventListener('click', async (e) => {
      const view = e.target.closest('[data-view]'); const creditMoney = e.target.closest('[data-credit-money]'); const activate = e.target.closest('[data-activate]'); const edit = e.target.closest('[data-edit]'); const tgl = e.target.closest('[data-toggle-block]'); const del = e.target.closest('[data-del]');
      const el = view || creditMoney || activate || edit || tgl || del;
      const key = el?.getAttribute(view ? 'data-view' : creditMoney ? 'data-credit-money' : activate ? 'data-activate' : edit ? 'data-edit' : tgl ? 'data-toggle-block' : 'data-del');
      if (key == null) return;
      const c = customers.find((x) => customerKey(x) === key);
      if (!c) return;
      if (view) { openCustomerDetail(c); return; }
      if (creditMoney) { openCreditLimitInfo(c); return; }
      if (activate) { await activateCustomer(c, false, async () => { await renderRoute(); }); return; }
      if (edit) { state.customerForm = { ...customerFormDefaults(), ...c, originalEmail: c.email || '', originalTelefone: c.telefone || '', originalNome: c.nome || '', _editing: true }; location.hash = '#/cliente-cadastro'; return; }
      if (del) {
        const ok = await confirmDialog('Excluir cliente', `Deseja excluir o cliente "${c.nome}"? O histórico de vendas não será apagado.`, 'Excluir');
        if (!ok) return;
        try {
          await api('/api/customers/delete', { method: 'POST', body: JSON.stringify({ key: customerKey(c), email: c.email || '', telefone: c.telefone || '', nome: c.nome || '' }) });
          invalidateCustomers();
          state.customersData = null;
          toast('Cliente excluído.');
          await renderRoute();
        } catch (err) { toast(err.message || 'Erro ao excluir cliente.', 'error'); }
        return;
      }
      if (tgl) {
        try {
          await api('/api/customers/upsert', { method: 'POST', body: JSON.stringify({ cliente: { ...c, bloqueado: !c.bloqueado, originalEmail: c.email || '', originalTelefone: c.telefone || '', originalNome: c.nome || '' } }) });
          invalidateCustomers();
          toast(c.bloqueado ? 'Cliente desbloqueado.' : 'Cliente bloqueado.');
          await renderRoute();
        } catch (err) { toast(err.message || 'Erro ao atualizar cliente.', 'error'); }
      }
    });
  }

  async function renderNovosCadastros(ctx) {
    await ensureErp();
    const customers = await getCustomers(true);
    const ui = state.ui['fin-novos-cadastros'] || (state.ui['fin-novos-cadastros'] = { q: '', status: 'pendente' });
    if (!ui.status) ui.status = 'pendente';
    const actionsEl = ctx.setActions(`
      <button class="btn ghost" type="button" data-refresh-novos><span class="mi">refresh</span>Atualizar</button>
      <a class="btn primary" href="#/clientes"><span class="mi">group</span>Clientes</a>
    `);
    const fromNew = () => customers
      .filter((c) => norm(c?.origem || '').startsWith('pdv') || customerStatus(c) === 'Pendente')
      .sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
    const customerKey = (c) => String(c.email || c.telefone || c.nome || '');
    ctx.root.innerHTML = `${hintHtml('person_add', 'Novos clientes cadastrados pelo PDV (e demais cadastros novos) entram com situação <strong>Pendente</strong>. Faça a consulta rápida no SPC/Serasa; se estiver tudo OK, clique no ícone verde de <strong>Aprovar</strong> para escolher o limite e liberar o cadastro na aba <strong>Clientes</strong>.', 'blue')}
      <div id="novosKpis"></div>
      <div class="card"><div class="card-body">
        <div class="toolbar">
          <div class="input-search"><span class="mi">search</span><input class="input" id="novosSearch" placeholder="Buscar por nome, telefone, cidade, bairro..." value="${esc(ui.q || '')}" autocomplete="off"></div>
          <select class="select" id="novosStatus" style="max-width:180px">
            <option value="pendente"${ui.status === 'pendente' ? ' selected' : ''}>Pendentes</option>
            <option value="ativo"${ui.status === 'ativo' ? ' selected' : ''}>Ativados</option>
            <option value="inativo"${ui.status === 'inativo' ? ' selected' : ''}>Inativos</option>
            <option value="todos"${ui.status === 'todos' ? ' selected' : ''}>Todos</option>
          </select>
          <span class="toolbar-count" id="novosCount"></span>
        </div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Cadastrado em</th><th>Cliente</th><th>Contato</th><th>Endereço</th><th>Cidade / UF</th><th>Situação</th><th></th></tr></thead><tbody id="novosBody"></tbody></table></div>
      </div></div>`;
    function paint() {
      const base = fromNew();
      const pendentes = base.filter((c) => customerStatus(c) === 'Pendente');
      const ativados = base.filter((c) => customerStatus(c) === 'Ativo');
      const scope = ui.status === 'todos'
        ? base
        : base.filter((c) => customerStatus(c) === (ui.status === 'ativo' ? 'Ativo' : ui.status === 'inativo' ? 'Inativo' : 'Pendente'));
      const q = norm(ui.q || '').trim();
      const list = scope.filter((c) => !q || norm(`${c.codigo || ''} ${c.nome || ''} ${c.apelido || ''} ${c.telefone || ''} ${c.email || ''} ${c.cpfCnpj || ''} ${c.endereco || ''} ${c.numero || ''} ${c.complemento || ''} ${c.bairro || ''} ${c.cidade || ''} ${c.estado || ''} ${c.cep || ''} ${c.referencia || ''} ${customerStatus(c)}`).includes(q));
      const today = todaySP();
      const withAddress = base.filter((c) => c.endereco || c.cidade || c.cep || c.bairro).length;
      ctx.root.querySelector('#novosCount').textContent = `${list.length} de ${scope.length} cadastro(s)`;
      ctx.root.querySelector('#novosKpis').innerHTML = kpiGrid([
        { label: 'Pendentes de aprovação', value: String(pendentes.length), sub: `${base.length} cadastro(s) no total`, icon: 'pending_actions', tone: pendentes.length ? 'amber' : '' },
        { label: 'Ativados', value: String(ativados.length), sub: 'já disponíveis em Clientes', icon: 'how_to_reg', tone: 'green' },
        { label: 'Hoje', value: String(base.filter((c) => spDay(c.criadoEm) === today).length), sub: 'cadastrados hoje', icon: 'today', tone: 'blue' },
        { label: 'Com endereço', value: String(withAddress), sub: 'rua, bairro ou CEP informados', icon: 'location_on', tone: 'dark' }
      ]);
      const body = ctx.root.querySelector('#novosBody');
      body.innerHTML = list.map((c) => {
        const key = customerKey(c);
        const subCliente = [c.codigo ? `Cód. ${c.codigo}` : '', c.apelido || '', c.tipoCliente || '', norm(c.origem || '').startsWith('pdv') ? 'PDV' : 'ERP'].filter(Boolean).join(' • ');
        const end = customerAddressLabel(c);
        const cc = c.consultaCredito;
        const ccInfo = cc && cc.consultadoEm
          ? `<span class="sub">Consulta: ${cc.status === 'ok' ? '<strong style="color:var(--green)">OK</strong>' : '<strong style="color:var(--red)">restrição</strong>'} • ${esc(cc.provedor || '')} • ${esc(dtBR(cc.consultadoEm))}</span>`
          : '<span class="sub">Consulta SPC/Serasa não realizada</span>';
        const isPendente = customerStatus(c) === 'Pendente';
        const canApprove = isPendente && cc?.status === 'ok' && !c.bloqueado;
        const approveTitle = !isPendente
          ? (customerStatus(c) === 'Ativo' ? 'Cliente já aprovado' : 'Ative o cliente antes de aprovar')
          : (c.bloqueado
            ? 'Desbloqueie o cliente para aprovar'
            : (cc?.status === 'ok' ? 'Aprovar cliente e mover para Clientes' : 'Consulte o cliente com resultado OK para aprovar'));
        return `<tr>
          <td class="nowrap">${esc(dtBR(c.criadoEm))}</td>
          <td><strong>${esc(c.nome || '—')}</strong>${subCliente ? `<span class="sub">${esc(subCliente)}</span>` : ''}</td>
          <td>${esc(c.telefone || '—')}${c.email ? `<span class="sub">${esc(c.email)}</span>` : ''}${c.cpfCnpj ? `<span class="sub">${esc(formatCustomerDocument(c.cpfCnpj))}</span>` : ''}</td>
          <td>${esc(end || '—')}${c.referencia ? `<span class="sub">Ref.: ${esc(c.referencia)}</span>` : ''}</td>
          <td>${esc(customerCityLabel(c) || '—')}</td>
          <td>${customerStatusBadge(c)}${c.bloqueado ? ' <span class="badge red">Bloqueado</span>' : ''}${ccInfo}</td>
          <td class="actions">
            <button class="icon-btn" type="button" data-novos-view="${esc(key)}" title="Visualizar cadastro"><span class="mi">visibility</span></button>
            <button class="icon-btn" type="button" data-novos-credit="${esc(key)}" title="Consultar cliente no SPC/Serasa"><span class="mi">manage_search</span></button>
            <button class="icon-btn" type="button" data-novos-edit="${esc(key)}" title="Editar cadastro"><span class="mi">edit</span></button>
            <button class="icon-btn approve" type="button" data-novos-activate="${esc(key)}" title="${esc(approveTitle)}"><span class="mi">how_to_reg</span></button>
            <button class="icon-btn ${c.bloqueado ? '' : 'danger'}" type="button" data-novos-block="${esc(key)}" title="${c.bloqueado ? 'Desbloquear cliente' : 'Bloquear cliente'}"><span class="mi">${c.bloqueado ? 'lock_open' : 'lock'}</span></button>
          </td>
        </tr>`;
      }).join('') || `<tr><td colspan="7"><div class="empty"><span class="mi">person_add</span><strong>${scope.length ? 'Nenhum cadastro para o filtro.' : (ui.status === 'pendente' ? 'Nenhum cadastro pendente de aprovação.' : 'Nenhum cadastro novo encontrado.')}</strong><p>${scope.length ? 'Tente outro termo de busca ou situação.' : 'Quando um vendedor cadastrar um cliente no PDV, ele aparecerá aqui como Pendente.'}</p></div></td></tr>`;
    }
    paint();
    ctx.root.querySelector('#novosSearch').addEventListener('input', (e) => { ui.q = e.target.value; paint(); });
    ctx.root.querySelector('#novosStatus').addEventListener('change', (e) => { ui.status = e.target.value; paint(); });
    actionsEl.querySelector('[data-refresh-novos]')?.addEventListener('click', async () => {
      invalidateCustomers();
      try { await getCustomers(true); toast('Lista atualizada.'); await renderRoute(); } catch (err) { toast(err.message || 'Não foi possível atualizar.', 'error'); }
    });
    ctx.root.querySelector('#novosBody').addEventListener('click', async (e) => {
      const view = e.target.closest('[data-novos-view]');
      const credit = e.target.closest('[data-novos-credit]');
      const edit = e.target.closest('[data-novos-edit]');
      const activate = e.target.closest('[data-novos-activate]');
      const block = e.target.closest('[data-novos-block]');
      const el = view || credit || edit || activate || block;
      if (!el || el.disabled) return;
      const key = el.getAttribute(view ? 'data-novos-view' : credit ? 'data-novos-credit' : edit ? 'data-novos-edit' : activate ? 'data-novos-activate' : 'data-novos-block');
      if (key == null) return;
      const c = (state.customersData || []).find((x) => customerKey(x) === key);
      if (!c) return;
      if (view) { openCustomerDetail(c); return; }
      if (credit) { consultCustomerCredit(c, { onDone: async () => { await renderRoute(); } }); return; }
      if (activate) {
        if (customerStatus(c) !== 'Pendente') {
          toast(customerStatus(c) === 'Ativo' ? 'Cliente já aprovado.' : 'Ative o cliente antes de aprovar.', 'info');
          return;
        }
        openApproveCustomer(c);
        return;
      }
      if (block) {
        try {
          await api('/api/customers/upsert', { method: 'POST', body: JSON.stringify({ cliente: { ...c, bloqueado: !c.bloqueado, originalEmail: c.email || '', originalTelefone: c.telefone || '', originalNome: c.nome || '', origem: c.origem || 'pdv' } }) });
          invalidateCustomers();
          toast(c.bloqueado ? 'Cliente desbloqueado.' : 'Cliente bloqueado.');
          await renderRoute();
        } catch (err) { toast(err.message || 'Erro ao atualizar cliente.', 'error'); }
        return;
      }
      state.customerForm = { ...customerFormDefaults(), ...c, originalEmail: c.email || '', originalTelefone: c.telefone || '', originalNome: c.nome || '', _editing: true };
      location.hash = '#/cliente-cadastro';
    });
  }

  // ============================================================
  // Estoque — movimentações, trocas, produção
  // ============================================================
  const MOVE_TYPES = [{ value: 'entrada', label: 'Entrada' }, { value: 'sada', label: 'Saída' }, { value: 'ajuste', label: 'Ajuste' }, { value: 'transferencia', label: 'Transferência (sem alterar saldo)' }];
  function moveDelta(m) {
    const q = num(m.qty);
    if (m.type === 'entrada' || m.type === 'producao') return Math.abs(q);
    if (m.type === 'sada') return -Math.abs(q);
    if (m.type === 'ajuste') return q;
    return 0;
  }
  function moveBadge(type) {
    const t = norm(type);
    const cls = t === 'entrada' || t === 'producao' ? 'green' : t === 'sada' ? 'red' : t === 'ajuste' ? 'amber' : 'blue';
    return `<span class="badge ${cls}">${esc(type || '—')}</span>`;
  }

  async function renderMovimentacaoCadastro(ctx) {
    await ensureErp(); await getProducts();
    const f = state.movForm && typeof state.movForm === 'object' ? state.movForm : { cdigo:'', tipo:'Entrada', estoque:'Principal', motivo:'', itens:[] };
    if (!Array.isArray(f.itens)) f.itens = [];
    const actionsEl = ctx.setActions(`
      <button class="btn" type="button" id="mvBack"><span class="mi">arrow_back</span>Voltar</button>
      <button class="btn primary" type="button" id="mvSave"><span class="mi">save</span>Salvar movimentação</button>
    `);
    const prods = mergedProducts().filter(p => p.active !== false);
    const prodOpts = ['<option value="">Pesquise por código, cód. barras, produto ou referência</option>'].concat(prods.map(p => {
      const key = productKey(p);
      const label = `${p.code ? p.code + ' - ' : ''}${p.name}`;
      return `<option value="${esc(key)}">${esc(label)}</option>`;
    })).join('');
    const tipoOpts = ['Entrada','Saída','Transferência'].map(v => `<option value="${esc(v)}"${v===(f.tipo||'Entrada')?' selected':''}>${esc(v)}</option>`).join('');
    const estoqueOpts = ['Principal'].map(v => `<option value="${esc(v)}"${v===(f.estoque||'Principal')?' selected':''}>${esc(v)}</option>`).join('');

    function renderItens() {
      const body = ctx.root.querySelector('#mvItensBody');
      const empty = ctx.root.querySelector('#mvItensEmpty');
      if (!body) return;
      if (!f.itens.length) {
        body.innerHTML = '';
        if (empty) empty.style.display = '';
        return;
      }
      if (empty) empty.style.display = 'none';
      body.innerHTML = f.itens.map((it, idx) => `
        <tr>
          <td>${idx + 1}</td>
          <td>${esc(it.code || '—')}</td>
          <td>${esc(it.barcode || '—')}</td>
          <td><strong>${esc(it.name || '—')}</strong></td>
          <td class="num">${esc(fmtNum(it.qty || 0))}</td>
          <td class="num">${esc(money(it.cost || 0))}</td>
          <td class="num">${esc(money(num(it.cost || 0) * num(it.qty || 0)))}</td>
          <td class="actions"><button class="icon-btn danger" type="button" data-rm="${idx}" title="Remover"><span class="mi">delete</span></button></td>
        </tr>`).join('');
    }

    ctx.root.innerHTML = `
      <div class="cad-page">
        <form id="mvForm" novalidate>
          <div class="card cad-card">
            <div class="cad-section-head" style="margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid #eef0f3;">
              <div>
                <h3 style="font-size:16px;color:#2f3a4a;"><span class="mi" style="font-size:18px;vertical-align:-3px;margin-right:6px;color:var(--orange);">swap_horiz</span>Nova movimentação</h3>
                <p class="muted">Defina se a movimentação é de entrada ou saída e o estoque de origem, se necessário descreva o motivo da movimentação.</p>
              </div>
            </div>

            <div class="cad-section-title">Movimentação</div>
            <div class="cad-grid">
              <label class="field cad-col-2"><span>Código</span><input class="input" id="mvCdigo" type="number" value="${esc(f.cdigo||'')}" placeholder="Automático"></label>
              <label class="field cad-col-4"><span>Tipo de Movimentação</span><select class="input" id="mvTipo">${tipoOpts}</select></label>
              <label class="field cad-col-3"><span>Estoque</span><select class="input" id="mvEstoque">${estoqueOpts}</select></label>
              <label class="field cad-col-3"><span>Motivo da movimentação</span><input class="input" id="mvMotivo" value="${esc(f.motivo||'')}" placeholder="" autocomplete="off"></label>
            </div>
          </div>

          <div class="card cad-card">
            <div class="cad-section-title">Produtos</div>
            <div class="cad-checks" style="gap:10px 18px;margin-bottom:14px;">
              <label class="switch"><input type="checkbox" id="mvNoDup"><span class="switch-ui"></span><span class="switch-desc">Não verificar produtos repetidos na movimentação</span></label>
              <label class="switch"><input type="checkbox" id="mvNoQty"><span class="switch-ui"></span><span class="switch-desc">Adicionar sem passar pela quantidade</span></label>
            </div>
            <div class="cad-grid" style="align-items:end;">
              <label class="field cad-col-7"><span>Produto</span><select class="input" id="mvProd">${prodOpts}</select></label>
              <label class="field cad-col-3"><span>Quantidade</span><input class="input" id="mvQty" type="number" step="0.01" min="0" value="1" placeholder="0 (Un)"></label>
              <div class="field cad-col-2"><button class="btn primary" type="button" id="mvAddItem" style="width:100%;"><span class="mi">add</span>Adicionar</button></div>
            </div>

            <div class="table-wrap" style="margin-top:14px;">
              <table class="table">
                <thead><tr><th>#</th><th>Código</th><th>Código de barras</th><th>Produto</th><th class="num">Quantidade</th><th class="num">Custo un.</th><th class="num">Custo total</th><th></th></tr></thead>
                <tbody id="mvItensBody"></tbody>
              </table>
              <div id="mvItensEmpty" class="empty" style="padding:28px 16px;"><span class="mi">inventory_2</span><strong>Nenhum produto adicionado.</strong><p>Os produtos adicionados à movimentação serão mostrados aqui.</p></div>
            </div>
          </div>

          <div class="cad-footer">
            <button class="btn" type="button" id="mvCancel">Cancelar</button>
            <button class="btn primary" type="submit" id="mvSaveBottom"><span class="mi">save</span>Salvar movimentação</button>
          </div>
        </form>
      </div>`;

    renderItens();

    const goBack = () => { location.hash = '#/estoque-movimentacoes'; };
    (actionsEl ? actionsEl.querySelector('#mvBack') : null)?.addEventListener('click', goBack);
    ctx.root.querySelector('#mvCancel')?.addEventListener('click', goBack);

    ctx.root.querySelector('#mvAddItem')?.addEventListener('click', () => {
      const sel = ctx.root.querySelector('#mvProd');
      const qtyEl = ctx.root.querySelector('#mvQty');
      const key = sel ? sel.value : '';
      const qty = num(qtyEl ? qtyEl.value : 0);
      const noQty = !!ctx.root.querySelector('#mvNoQty')?.checked;
      if (!key) { toast('Selecione um produto.', 'error'); sel.focus(); return; }
      if (!noQty && qty <= 0) { toast('Informe a quantidade.', 'error'); qtyEl.focus(); return; }
      const prod = mergedProducts().find(p => productKey(p) === key);
      if (!prod) { toast('Produto não encontrado.', 'error'); return; }
      const noDup = !!ctx.root.querySelector('#mvNoDup')?.checked;
      if (!noDup) {
        const ex = f.itens.find(it => it.key === key);
        if (ex) { ex.qty = round2(num(ex.qty) + (qty || 1)); renderItens(); if (qtyEl) qtyEl.value = '1'; return; }
      }
      f.itens.push({ key, code: prod.code || '', barcode: prod.barcode || '', name: prod.name || '', qty: round2(qty || 1), cost: num(prod.cost || 0) });
      renderItens();
      if (qtyEl) qtyEl.value = '1';
      if (sel) sel.value = '';
    });

    ctx.root.querySelector('#mvItensBody')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rm]');
      if (!btn) return;
      const idx = Number(btn.getAttribute('data-rm'));
      if (idx >= 0 && idx < f.itens.length) { f.itens.splice(idx, 1); renderItens(); }
    });

    async function save(e) {
      if (e && e.preventDefault) e.preventDefault();
      const tipoLabel = String(ctx.root.querySelector('#mvTipo')?.value || 'Entrada');
      const motivo = String(ctx.root.querySelector('#mvMotivo')?.value || '').trim();
      const estoque = String(ctx.root.querySelector('#mvEstoque')?.value || 'Principal').trim();
      if (!f.itens.length) { toast('Adicione pelo menos um produto à movimentação.', 'error'); return; }
      const type = tipoLabel === 'Saída' ? 'sada' : (tipoLabel === 'Transferência' ? 'transferencia' : 'entrada');
      try {
        for (const it of f.itens) {
          const delta = type === 'sada' ? -Math.abs(num(it.qty)) : (type === 'entrada' ? Math.abs(num(it.qty)) : 0);
          if (type !== 'transferencia') applyStockDelta(it.key || it.code || it.name, delta, it.name);
          addStockMove({ date: todaySP(), type, productCode: it.code || '', productName: it.name || '', qty: round2(it.qty), fromLocation: type === 'sada' ? estoque : '', toLocation: type === 'entrada' ? estoque : '', note: motivo, user: ((erp().users[0]?.name || '') || '') });
        }
        await saveErp();
        toast('Movimentação salva.');
        state.movForm = { cdigo:'', tipo:'Entrada', estoque:'Principal', motivo:'', itens:[] };
        location.hash = '#/estoque-movimentacoes';
      } catch (err) {
        toast(err.message || 'Erro ao salvar movimentação.', 'error');
      }
    }

    ctx.root.querySelector('#mvForm')?.addEventListener('submit', save);
    (actionsEl ? actionsEl.querySelector('#mvSave') : null)?.addEventListener('click', save);
  }

  async function renderMovimentacoes(ctx) {
    await ensureErp(); await getProducts();
    const ui = state.ui['movimentacoes'] || (state.ui['movimentacoes'] = { q: '', type: '' });
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-new-move><span class="mi">add</span>Nova movimentação</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Entradas, saídas e ajustes de estoque dos produtos cadastrados. Cada movimentação atualiza o saldo do produto no cadastro do ERP; transferências entre locais ficam apenas registradas. Excluir uma movimentação estorna o saldo correspondente.')}
      <div id="movKpis"></div>
      <div class="card"><div class="card-body">
        <div class="toolbar">
          <div class="input-search"><span class="mi">search</span><input class="input" id="movSearch" placeholder="Buscar por produto, observação, usuário..." value="${esc(ui.q)}" autocomplete="off"></div>
          <select class="select" id="movType" style="max-width:200px"><option value="">Todos os tipos</option>${MOVE_TYPES.map((t) => `<option value="${t.value}"${ui.type === t.value ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}<option value="producao"${ui.type === 'producao' ? ' selected' : ''}>Produção</option></select>
          <span class="toolbar-count" id="movCount"></span>
        </div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Data</th><th>Tipo</th><th>Produto</th><th class="num">Qtd</th><th>Origem → destino</th><th>Usuário</th><th>Observação</th><th></th></tr></thead><tbody id="movBody"></tbody></table></div>
      </div></div>`;
    function paint() {
      const all = arr('stockMoves');
      const q = norm(ui.q || '').trim();
      const list = all.filter((m) => {
        if (ui.type && m.type !== ui.type) return false;
        if (!q) return true;
        return norm(`${m.productCode} ${m.productName} ${m.note} ${m.user} ${m.fromLocation} ${m.toLocation} ${m.type}`).includes(q);
      }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.id).localeCompare(String(a.id)));
      ctx.root.querySelector('#movCount').textContent = `${list.length} de ${all.length} movimentação(ões)`;
      const entradas = all.filter((m) => m.type === 'entrada' || m.type === 'producao');
      const saidas = all.filter((m) => m.type === 'sada');
      const ajustes = all.filter((m) => m.type === 'ajuste');
      ctx.root.querySelector('#movKpis').innerHTML = kpiGrid([
        { label: 'Entradas', value: fmtNum(sumBy(entradas, (m) => Math.abs(num(m.qty)))), sub: `${entradas.length} movimentação(ões)`, icon: 'south_west', tone: 'green' },
        { label: 'Saídas', value: fmtNum(sumBy(saidas, (m) => Math.abs(num(m.qty)))), sub: `${saidas.length} movimentação(ões)`, icon: 'north_east', tone: 'red' },
        { label: 'Ajustes', value: fmtNum(sumBy(ajustes, (m) => Math.abs(num(m.qty)))), sub: `${ajustes.length} ajuste(s) de saldo`, icon: 'tune', tone: 'amber' },
        { label: 'Transferências', value: String(all.filter((m) => m.type === 'transferencia').length), sub: `${all.length} movimentação(ões) no total`, icon: 'swap_horiz', tone: 'blue' }
      ]);
      const body = ctx.root.querySelector('#movBody');
      body.innerHTML = list.map((m) => `<tr>
        <td class="nowrap">${esc(dateBR(m.date))}</td>
        <td>${moveBadge(m.type)}</td>
        <td><strong>${esc(m.productName || '—')}</strong>${m.productCode ? `<span class="sub">${esc(m.productCode)}</span>` : ''}</td>
        <td class="num strong">${num(m.qty) > 0 && m.type !== 'sada' ? '+' : ''}${esc(fmtNum(m.qty))}</td>
        <td>${esc(m.fromLocation || '—')}${m.toLocation ? ` → ${esc(m.toLocation)}` : ''}</td>
        <td>${esc(m.user || '—')}</td>
        <td>${esc(m.note || '—')}</td>
        <td class="actions"><button class="icon-btn danger" type="button" data-del="${esc(m.id)}" title="${m.type === 'transferencia' ? 'Excluir registro' : 'Excluir e estornar estoque'}"><span class="mi">delete</span></button></td>
      </tr>`).join('') || `<tr><td colspan="8"><div class="empty"><span class="mi">swap_vert</span><strong>${all.length ? 'Nenhuma movimentação para o filtro.' : 'Nenhuma movimentação registrada.'}</strong><p>${all.length ? 'Ajuste a busca ou o tipo.' : 'Lance a primeira movimentação no botão acima.'}</p></div></td></tr>`;
    }
    paint();
    ctx.root.querySelector('#movSearch').addEventListener('input', (e) => { ui.q = e.target.value; paint(); });
    ctx.root.querySelector('#movType').addEventListener('change', (e) => { ui.type = e.target.value; paint(); });
    actionsEl.querySelector('[data-new-move]').addEventListener('click', () => {
      state.movForm = { cdigo:'', tipo:'Entrada', estoque:'Principal', motivo:'', itens:[] };
      location.hash = '#/estoque-movimentacao-cadastro';
      return;
      openForm({
        title: 'Nova movimentação de estoque', subtitle: 'Entrada soma ao estoque, saída subtrai e ajuste soma o valor informado (use negativo para baixar).',
        fields: [
          { k: 'date', l: 'Data', t: 'date', req: true },
          { k: 'type', l: 'Tipo de movimentação', t: 'select', opts: MOVE_TYPES, req: true },
          { k: 'product', l: 'Produto', t: 'select', opts: () => productOptions(), req: true },
          { k: 'qty', l: 'Quantidade', t: 'number', req: true, help: 'Para ajuste, informe a diferença (ex.: -2 para baixar 2 unidades).' },
          { k: 'fromLocation', l: 'Local de origem', ph: 'Opcional (ex.: Depósito)' },
          { k: 'toLocation', l: 'Local de destino', ph: 'Opcional (ex.: Loja)' },
          { k: 'user', l: 'Usuário / responsável', ph: 'Ex.: Administrador' },
          { k: 'note', l: 'Observação', t: 'textarea', full: true }
        ],
        values: { date: todaySP(), type: 'entrada', product: '', qty: 1, fromLocation: '', toLocation: '', user: (arr('users')[0]?.name || ''), note: '' },
        submitLabel: 'Lançar movimentação',
        onSubmit: async (out) => {
          const p = findMergedProduct(out.product);
          if (!p) throw new Error('Selecione um produto válido.');
          const type = out.type; const qtyRaw = num(out.qty);
          if (type === 'ajuste') { if (qtyRaw === 0) throw new Error('Informe uma quantidade de ajuste diferente de zero.'); }
          else if (type !== 'transferencia' && qtyRaw <= 0) throw new Error('Informe uma quantidade maior que zero.');
          if (type === 'transferencia' && qtyRaw <= 0) throw new Error('Informe uma quantidade maior que zero.');
          const qty = type === 'ajuste' ? round2(qtyRaw) : round2(Math.abs(qtyRaw));
          const delta = type === 'entrada' ? qty : type === 'sada' ? -qty : type === 'ajuste' ? qty : 0;
          if (delta !== 0) {
            applyStockDelta(productKey(p), delta);
            if (num(p.stock) + delta < 0) { /* permite saldo negativo, apenas informa no toast */ }
          }
          addStockMove({ date: out.date || todaySP(), type, productCode: p.code || '', productName: p.name, qty, fromLocation: out.fromLocation || '', toLocation: out.toLocation || '', note: out.note || '', user: out.user || '' });
          await saveErp();
          toast(`Movimentação lançada. Estoque de ${p.name}: ${fmtNum(p.stock)}.`);
          await renderRoute();
        }
      });
    });
    ctx.root.querySelector('#movBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-del]'); if (!btn) return;
      const m = arr('stockMoves').find((x) => x.id === btn.getAttribute('data-del')); if (!m) return;
      const delta = moveDelta(m);
      const msg = delta !== 0
        ? `Excluir a movimentação de ${m.type} de "${m.productName}" (${fmtNum(m.qty)})? O estoque será estornado em ${-delta > 0 ? '+' : ''}${fmtNum(-delta)} unidade(s).`
        : `Excluir a transferência de "${m.productName}"? O saldo de estoque não é alterado.`;
      const ok = await confirmDialog('Excluir movimentação', msg, 'Excluir'); if (!ok) return;
      try {
        if (delta !== 0) applyStockDelta(m.productCode || m.productName, -delta, m.productName);
        const list = arr('stockMoves'); const i = list.findIndex((x) => x.id === m.id); if (i >= 0) list.splice(i, 1);
        await saveErp();
        toast('Movimentação excluída e estoque atualizado.');
        await renderRoute();
      } catch (err) { toast(err.message || 'Erro ao excluir movimentação.', 'error'); }
    });
  }

  // ---------- Trocas e devoluções ----------
  async function renderTrocas(ctx) {
    await ensureErp(); const sd = await getSales();
    const vendas = sd.vendas || [];
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-new-return><span class="mi">assignment_return</span>Registrar troca/devolução</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Registre devoluções e trocas vinculadas (ou não) a uma venda. Ao marcar <strong>repor itens no estoque</strong>, os produtos da venda voltam ao saldo e uma movimentação de entrada é criada.')}
      <div id="retKpis"></div>
      <div class="card"><div class="card-body"><div id="retTable"></div></div></div>`;
    function paint() {
      const list = arr('returns').slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      const repostos = list.filter((r) => (r.items || []).length > 0).length;
      ctx.root.querySelector('#retKpis').innerHTML = kpiGrid([
        { label: 'Devoluções / trocas', value: String(list.length), sub: 'registros no histórico', icon: 'assignment_return', tone: 'dark' },
        { label: 'Valor devolvido', value: money(sumBy(list, (r) => r.total)), sub: 'soma dos valores', icon: 'payments', tone: 'amber' },
        { label: 'Com itens repostos', value: String(repostos), sub: 'voltaram ao estoque', icon: 'inventory_2', tone: 'green' },
        { label: 'Vinculadas a vendas', value: String(list.filter((r) => r.saleId).length), sub: 'com venda de origem', icon: 'receipt_long', tone: 'blue' }
      ]);
      ctx.root.querySelector('#retTable').innerHTML = tableHtml([{ l: 'Data' }, { l: 'Venda' }, { l: 'Cliente' }, { l: 'Itens repostos', cls: 'num' }, { l: 'Valor', cls: 'num' }, { l: 'Motivo' }], list.map((r) => `<tr><td class="nowrap">${esc(dateBR(r.date))}</td><td class="nowrap">${esc(r.saleId || '—')}</td><td>${esc(r.customer || '—')}</td><td class="num">${esc(fmtNum((r.items || []).length))}</td><td class="num strong">${esc(money(r.total))}</td><td>${esc(r.reason || '—')}</td><td class="actions"><button class="icon-btn danger" type="button" data-del="${esc(r.id)}" title="Excluir registro"><span class="mi">delete</span></button></td></tr>`).join(''), 'Nenhuma troca ou devolução registrada.', true);
    }
    paint();
    actionsEl.querySelector('[data-new-return]').addEventListener('click', () => {
      const saleOpts = vendas.slice().sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || ''))).slice(0, 150).map((s) => ({ value: s.id, label: `${s.id} • ${dtBR(s.criadoEm)} • ${s.cliente.nome || 'Consumidor final'} • ${money(s.total)}` }));
      openForm({
        title: 'Registrar troca ou devolução', subtitle: 'Selecione a venda de origem para repor os itens no estoque; cliente e valor são preenchidos com os dados da venda se ficarem vazios/zero.',
        fields: [
          { k: 'saleId', l: 'Venda de origem', t: 'select', opts: saleOpts },
          { k: 'date', l: 'Data', t: 'date', req: true },
          { k: 'customer', l: 'Cliente', ph: 'Preenchido pela venda se ficar vazio' },
          { k: 'total', l: 'Valor devolvido', t: 'money', help: 'Se ficar 0 e houver venda vinculada, usa o total da venda.' },
          { k: 'reason', l: 'Motivo da troca/devolução', req: true, full: true },
          { k: 'restock', l: 'Repor os itens da venda no estoque', t: 'check', def: true }
        ],
        values: { saleId: '', date: todaySP(), customer: '', total: 0, reason: '', restock: true },
        submitLabel: 'Registrar devolução',
        onSubmit: async (out) => {
          const sale = out.saleId ? vendas.find((s) => s.id === out.saleId) : null;
          const customer = String(out.customer || '').trim() || sale.cliente.nome || '';
          if (!customer) throw new Error('Informe o cliente ou selecione uma venda de origem.');
          const total = round2(num(out.total) > 0 ? num(out.total) : num(sale.total));
          if (total <= 0) throw new Error('Informe o valor devolvido.');
          let items = [];
          if (out.restock && sale) {
            const date = out.date || todaySP();
            for (const it of (sale.itens || [])) {
              const qty = Math.abs(num(it.qtd));
              if (!qty) continue;
              const p = applyStockDelta(it.code || it.nome, qty, it.nome || 'Produto');
              addStockMove({ date, type: 'entrada', productCode: it.code || p.code || '', productName: it.nome || p.name || '', qty, note: `Devolução da venda ${sale.id}`, user: (arr('users')[0]?.name || '') });
              items.push({ code: it.code || '', nome: it.nome || '', qtd: qty });
            }
          }
          arr('returns').push({ id: uid('ret'), date: out.date || todaySP(), saleId: sale.id || '', customer, total, reason: out.reason, items });
          await saveErp();
          toast(items.length ? `Devolução registrada e ${items.length} item(ns) reposto(s) no estoque.` : 'Devolução registrada.');
          await renderRoute();
        }
      });
    });
    ctx.root.querySelector('#retTable').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-del]'); if (!btn) return;
      const r = arr('returns').find((x) => x.id === btn.getAttribute('data-del')); if (!r) return;
      const ok = await confirmDialog('Excluir troca/devolução', `Excluir o registro de ${r.customer || 'cliente'} (${money(r.total)})? O estoque não é estornado automaticamente — use Movimentaes de estoque se precisar.`, 'Excluir'); if (!ok) return;
      const list = arr('returns'); const i = list.findIndex((x) => x.id === r.id); if (i >= 0) list.splice(i, 1);
      try { await saveErp(); toast('Registro excluído.'); await renderRoute(); } catch (err) { toast(err.message || 'Erro ao excluir.', 'error'); }
    });
  }

  // ---------- Produção ----------
  function genInputCode(list) {
    let max = 0;
    for (const i of list) { const m = /^INS-(\d+)$/i.exec(String(i.code || '')); if (m) max = Math.max(max, Number(m[1])); }
    return `INS-${String(max + 1).padStart(3, '0')}`;
  }
  function openProductionInputForm(rec = null) {
    state.inputForm = rec
      ? { id: rec.id, code: rec.code || '', name: rec.name || '', supplier: rec.supplier || '', unit: rec.unit || 'Un', cost: num(rec.cost), stock: num(rec.stock), minStock: num(rec.minStock), note: rec.note || '' }
      : { id: '', code: '', name: '', supplier: '', unit: 'Un', cost: 0, stock: 0, minStock: 0, note: '' };
    location.hash = '#/estoque-insumo-cadastro';
  }

  async function renderInsumoCadastro(ctx) {
    await ensureErp(); await getProducts();
    const f = state.inputForm && typeof state.inputForm === 'object'
      ? state.inputForm
      : { id: '', code: '', name: '', supplier: '', unit: 'Un', cost: 0, stock: 0, minStock: 0, note: '' };
    const suppliers = arr('suppliers').filter((s) => s.active !== false && s.name).slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'));
    const rec = f.id ? (arr('productionInputs').find((x) => x.id === f.id) || null) : null;
    const isNew = !rec;
    const saveLabel = isNew ? 'Cadastrar insumo' : 'Salvar alterações';
    const actionsEl = ctx.setActions(`
      <button class="btn" type="button" id="piBack"><span class="mi">arrow_back</span>Voltar</button>
      <button class="btn primary" type="button" id="piSave"><span class="mi">save</span>${saveLabel}</button>
    `);
    const unitOpts = ['Un', 'Kg', 'g', 'L', 'ml', 'Caixa', 'Pacote', 'Galão']
      .map((v) => `<option value="${esc(v)}"${v === (f.unit || 'Un') ? ' selected' : ''}>${esc(v)}</option>`).join('');
    const nextCode = genInputCode(arr('productionInputs'));

    ctx.root.innerHTML = `
      <div class="cad-page">
        <form id="piForm" novalidate>
          <div class="card cad-card">
            <div class="cad-section-head" style="margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid #eef0f3;">
              <div>
                <h3 style="font-size:16px;color:#2f3a4a;"><span class="mi" style="font-size:18px;vertical-align:-3px;margin-right:6px;color:var(--orange);">category</span>${isNew ? 'Novo insumo' : 'Editar insumo'}</h3>
                <p class="muted">Insumos/matérias-primas usados na fabricação dos seus produtos. Eles não aparecem no PDV e são descontados do estoque ao registrar a produção.</p>
              </div>
            </div>

            <div class="cad-section-title">Insumo</div>
            <div class="cad-grid">
              <label class="field cad-col-2"><span>Código</span><input class="input" id="piCode" type="text" value="${esc(f.code || '')}" placeholder="Automático (${esc(nextCode)})" autocomplete="off"></label>
              <label class="field cad-col-6"><span>Nome do insumo</span><input class="input" id="piName" type="text" value="${esc(f.name || '')}" placeholder="Ex.: Essência Lavanda, Frasco 1L, Rótulo..." autocomplete="off"></label>
              <label class="field cad-col-4"><span>Unidade</span><select class="input" id="piUnit">${unitOpts}</select></label>
              <label class="field cad-col-12"><span>Observação</span><textarea class="input" id="piNote" rows="3" placeholder="Opcional">${esc(f.note || '')}</textarea></label>
            </div>
          </div>

          <div class="card cad-card">
            <div class="cad-section-title">Fornecedor</div>
            <div class="cad-grid">
              <label class="field cad-col-8"><span>Nome do fornecedor</span><input class="input" id="piSupplier" type="text" list="piSupplierList" value="${esc(f.supplier || '')}" placeholder="Selecione ou digite o nome do fornecedor" autocomplete="off"></label>
              <div class="field cad-col-4"><span>Cadastro de fornecedores</span><a class="btn" href="#/fornecedores" style="width:100%;justify-content:center;"><span class="mi">store</span>Fornecedores</a></div>
            </div>
            <datalist id="piSupplierList">${suppliers.map((s) => `<option value="${esc(s.name)}"></option>`).join('')}</datalist>
            <p class="muted" style="margin:12px 0 0;font-size:12px;">${suppliers.length ? `${suppliers.length} fornecedor(es) cadastrado(s). Escolha um na lista ou digite um novo nome.` : 'Nenhum fornecedor cadastrado ainda. Digite o nome ou cadastre em Pessoas → Fornecedor.'}</p>
          </div>

          <div class="card cad-card">
            <div class="cad-section-title">Estoque e custo</div>
            <div class="cad-grid">
              <label class="field cad-col-4"><span>Custo unitário (R$)</span><input class="input" id="piCost" type="number" step="0.01" min="0" value="${esc(num(f.cost))}" placeholder="0,00"></label>
              <label class="field cad-col-4"><span>Estoque atual</span><input class="input" id="piStock" type="number" step="0.01" value="${esc(num(f.stock))}" placeholder="0"></label>
              <label class="field cad-col-4"><span>Estoque mínimo</span><input class="input" id="piMinStock" type="number" step="0.01" min="0" value="${esc(num(f.minStock))}" placeholder="0"></label>
            </div>
            <p class="muted" id="piPreview" style="margin:14px 0 0;font-size:12px;"></p>
          </div>

          <div class="cad-footer">
            <button class="btn" type="button" id="piCancel">Cancelar</button>
            <button class="btn primary" type="submit" id="piSaveBottom"><span class="mi">save</span>${saveLabel}</button>
          </div>
        </form>
      </div>`;

    function paintPreview() {
      const cost = num(ctx.root.querySelector('#piCost')?.value);
      const stock = num(ctx.root.querySelector('#piStock')?.value);
      const minStock = num(ctx.root.querySelector('#piMinStock')?.value);
      const unit = ctx.root.querySelector('#piUnit')?.value || 'Un';
      const st = stock <= 0 ? 'Sem estoque' : (minStock > 0 && stock <= minStock ? 'Estoque baixo' : 'Disponível');
      ctx.root.querySelector('#piPreview').textContent = `Valor em estoque: ${money(stock * cost)} • Quantidade: ${fmtNum(stock)} ${unit} • Situação: ${st}`;
    }
    paintPreview();
    ['#piCost', '#piStock', '#piMinStock'].forEach((sel) => ctx.root.querySelector(sel)?.addEventListener('input', paintPreview));
    ctx.root.querySelector('#piUnit')?.addEventListener('change', paintPreview);

    const goBack = () => { state.inputForm = null; location.hash = '#/estoque-produtos-producao'; };
    (actionsEl ? actionsEl.querySelector('#piBack') : null)?.addEventListener('click', goBack);
    ctx.root.querySelector('#piCancel')?.addEventListener('click', goBack);

    async function save(e) {
      if (e && e.preventDefault) e.preventDefault();
      const name = String(ctx.root.querySelector('#piName')?.value || '').trim();
      if (!name) { toast('Informe o nome do insumo.', 'error'); ctx.root.querySelector('#piName')?.focus(); return; }
      const rawCode = String(ctx.root.querySelector('#piCode')?.value || '').trim();
      const list = arr('productionInputs');
      const code = rawCode || (rec && rec.code ? rec.code : genInputCode(list));
      if (list.some((x) => x !== rec && norm(x.code) === norm(code) && norm(code))) {
        toast(`Já existe um insumo com o código ${code}.`, 'error');
        ctx.root.querySelector('#piCode')?.focus();
        return;
      }
      const supplierName = String(ctx.root.querySelector('#piSupplier')?.value || '').trim();
      const supMatch = supplierName ? arr('suppliers').find((s) => norm(s.name) === norm(supplierName)) : null;
      const target = rec || { id: uid('ins') };
      Object.assign(target, {
        code, name,
        supplier: supplierName,
        supplierId: supMatch ? supMatch.id : '',
        unit: String(ctx.root.querySelector('#piUnit')?.value || 'Un'),
        cost: round2(num(ctx.root.querySelector('#piCost')?.value)),
        stock: round2(num(ctx.root.querySelector('#piStock')?.value)),
        minStock: round2(num(ctx.root.querySelector('#piMinStock')?.value)),
        note: String(ctx.root.querySelector('#piNote')?.value || '').trim()
      });
      if (!rec) list.push(target);
      try {
        await saveErp();
        state.inputForm = null;
        toast(isNew ? 'Insumo cadastrado.' : 'Insumo atualizado.');
        location.hash = '#/estoque-produtos-producao';
      } catch (err) {
        toast(err.message || 'Erro ao salvar insumo.', 'error');
      }
    }

    ctx.root.querySelector('#piForm')?.addEventListener('submit', save);
    (actionsEl ? actionsEl.querySelector('#piSave') : null)?.addEventListener('click', save);
  }

  // ---------- Fórmulas (fichas técnicas) ----------
  function genFormulaCode(list) {
    let max = 0;
    for (const f of list) { const m = /^FRM-(\d+)$/i.exec(String(f.code || '')); if (m) max = Math.max(max, Number(m[1])); }
    return `FRM-${String(max + 1).padStart(3, '0')}`;
  }
  function formulaInsumoCost(it) {
    const cur = arr('productionInputs').find((x) => x.id === it.id);
    return cur ? num(cur.cost) : num(it.cost);
  }
  function formulaCost(f) {
    return sumBy(Array.isArray(f?.insumos) ? f.insumos : [], (it) => num(it.qty) * formulaInsumoCost(it));
  }
  function openFormulaForm(rec = null) {
    const ui = state.ui['estoqueFormulas'] || (state.ui['estoqueFormulas'] = { q: '', tab: 'list' });
    ui.tab = 'create';
    state.formulaForm = rec
      ? {
          id: rec.id, code: rec.code || '', name: rec.name || '', productKey: rec.productKey || '',
          yieldQty: num(rec.yieldQty) || 1,
          insumos: (Array.isArray(rec.insumos) ? rec.insumos : []).map((x) => ({ id: x.id, code: x.code || '', name: x.name || '', unit: x.unit || 'Un', qty: num(x.qty), cost: num(x.cost) })),
          note: rec.note || ''
        }
      : { id: '', code: '', name: '', productKey: '', yieldQty: 1, insumos: [], note: '' };
    
  }

  async function renderRecipeCreationTab(ctx, ui) {
    await ensureErp(true); await getProducts(true);
    const f = state.formulaForm && typeof state.formulaForm === 'object'
      ? state.formulaForm
      : { id: '', code: '', name: '', productKey: '', yieldQty: 1, insumos: [], note: '' };
    if (!Array.isArray(f.insumos)) f.insumos = [];
    const rec = f.id ? (arr('productionFormulas').find((x) => x.id === f.id) || null) : null;
    const isNew = !rec;
    const saveLabel = isNew ? 'Cadastrar receita' : 'Salvar alterações';
    const nextCode = genFormulaCode(arr('productionFormulas'));
    const prodOpts = ['<option value="">— Nenhum / receita genérica —</option>'].concat(
      mergedProducts().slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR')).map((p) => {
        const key = productKey(p);
        const label = `${p.code ? p.code + ' - ' : ''}${p.name}`;
        return `<option value="${esc(key)}"${key === (f.productKey || '') ? ' selected' : ''}>${esc(label)}</option>`;
      })
    ).join('');
    const nameOpts = mergedProducts().slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR')).map((p) => {
      const key = productKey(p);
      const label = p.code ? `${p.code} - ${p.name}` : (p.name || '');
      return `<option value="${esc(p.name || '')}" data-code="${esc(p.code || '')}" data-key="${esc(key)}">${esc(label)}</option>`;
    }).join('');
    const inputOpts = ['<option value="">Selecione o insumo / matéria-prima</option>'].concat(
      arr('productionInputs').slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR')).map((i) => {
        const unit = i.unit || 'Un';
        return `<option value="${esc(i.id)}">${esc(`${i.code ? i.code + ' - ' : ''}${i.name} (${fmtNum(i.stock)} ${unit})`)}</option>`;
      })
    ).join('');

    ctx.setActions(`
      <button class="btn ghost" type="button" data-tab-switch="list"><span class="mi">science</span>Fórmulas</button>
      <button class="btn primary" type="button" data-tab-switch="create"><span class="mi">add_circle</span>Criação de Receitas</button>
    `);

    ctx.root.innerHTML = `
      ${hintHtml('science', '<strong>Criação de Receitas</strong>: Monte a ficha técnica dos seus produtos industriais ou fabricados, definindo o rendimento do lote e os insumos/matérias-primas consumidos.', 'blue')}
      <div class="tabs" style="margin-bottom:16px;display:flex;gap:10px;border-bottom:1px solid #eef0f3;padding-bottom:10px;">
        <button class="btn sm ghost" type="button" data-tab-switch="list"><span class="mi">science</span>Fórmulas Cadastradas</button>
        <button class="btn sm primary" type="button" data-tab-switch="create"><span class="mi">add_circle</span>Criação de Receitas</button>
      </div>
      <form id="fmForm" novalidate>
        <div class="card cad-card">
          <div class="cad-section-head" style="margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid #eef0f3;">
            <div>
              <h3 style="font-size:16px;color:#2f3a4a;"><span class="mi" style="font-size:18px;vertical-align:-3px;margin-right:6px;color:var(--orange);">science</span>${isNew ? 'Nova receita / fórmula' : 'Editar receita / fórmula'}</h3>
              <p class="muted">Defina o nome da receita, o produto fabricado, o rendimento do lote e os insumos.</p>
            </div>
          </div>
          <div class="cad-grid">
            <label class="field cad-col-2"><span>Código</span><input class="input" id="fmCode" type="text" value="${esc(f.code || '')}" placeholder="Automático (${esc(nextCode)})" autocomplete="off"></label>
            <label class="field cad-col-5"><span>Nome da receita</span><select class="input" id="fmName" placeholder="Escolha o produto..."><option value="">— Escolha um produto —</option>${nameOpts}</select></label>
            <label class="field cad-col-3"><span>Produto fabricado</span><input class="input" id="fmProduct" list="fmProductList" value="${esc(f.productName || '')}" placeholder="Produto fabricado..."><datalist id="fmProductList">${prodOpts}</datalist></label>
            <label class="field cad-col-2"><span>Rendimento do lote</span><input class="input" id="fmYield" type="number" step="0.01" min="0.01" value="${esc(num(f.yieldQty) || 1)}" placeholder="1"></label>
            <label class="field cad-col-12"><span>Observação</span><textarea class="input" id="fmNote" rows="2" placeholder="Opcional (modo de preparo, validade...)">${esc(f.note || '')}</textarea></label>
          </div>
        </div>
        <div class="card cad-card">
          <div class="cad-section-title">Insumos da receita</div>
          <div class="cad-grid" style="align-items:end;">
            <label class="field cad-col-5"><span>Insumo / matéria-prima</span><select class="input" id="fmInput">${inputOpts}</select></label>
            <label class="field cad-col-2"><span>Quantidade</span><input class="input" id="fmQty" type="number" step="0.01" min="0" value="1" placeholder="0"></label>
            <label class="field cad-col-2"><span>Unidade</span><select class="input" id="fmItemUnit"><option value="un">un</option><option value="lt">lt</option><option value="lts">lts</option><option value="g">g</option><option value="kg">kg</option><option value="ml">ml</option></select></label>
            <div class="field cad-col-3"><button class="btn primary" type="button" id="fmAddItem" style="width:100%;"><span class="mi">add</span>Adicionar</button></div>
          </div>
          <div class="table-wrap" style="margin-top:14px;">
            <table class="table">
              <thead><tr><th>#</th><th>Código</th><th>Insumo</th><th class="num">Quantidade</th><th class="num">Unidade</th><th class="num">Custo un.</th><th class="num">Custo total</th><th></th></tr></thead>
              <tbody id="fmItemsBody"></tbody>
            </table>
            <div id="fmItemsEmpty" class="empty" style="padding:28px 16px;"><span class="mi">science</span><strong>Nenhum insumo na receita.</strong><p>Selecione os insumos e quantidades usadas.</p></div>
          </div>
          <p class="muted" id="fmSummary" style="margin:14px 0 0;font-size:12px;"></p>
        </div>
        <div class="cad-footer" style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;">
          <button class="btn ghost" type="button" data-tab-switch="list">Cancelar</button>
          <button class="btn primary" type="submit"><span class="mi">save</span>${saveLabel}</button>
        </div>
      </form>
    `;

    function renderItems() {
      const body = ctx.root.querySelector('#fmItemsBody');
      const empty = ctx.root.querySelector('#fmItemsEmpty');
      if (!body) return;
      if (!f.insumos.length) {
        body.innerHTML = '';
        if (empty) empty.style.display = '';
      } else {
        if (empty) empty.style.display = 'none';
        body.innerHTML = f.insumos.map((it, idx) => {
          const cost = formulaInsumoCost(it);
          const unit = it.unit || 'Un';
          return `<tr>
            <td>${idx + 1}</td>
            <td class="nowrap">${esc(it.code || '—')}</td>
            <td><strong>${esc(it.name || 'Insumo')}</strong></td>
            <td class="num">${esc(fmtNum(it.qty))}</td>
            <td class="num">${esc(it.unit || 'unidade')}</td>
            <td class="num">${esc(money(cost))}</td>
            <td class="num strong">${esc(money(num(it.qty) * cost))}</td>
            <td class="actions"><button class="icon-btn danger" type="button" data-rm="${idx}" title="Remover"><span class="mi">delete</span></button></td>
          </tr>`;
        }).join('');
      }
      const total = formulaCost(f);
      const yieldQty = num(ctx.root.querySelector('#fmYield')?.value) || 1;
      const sumEl = ctx.root.querySelector('#fmSummary');
      if (sumEl) {
        sumEl.textContent = f.insumos.length
          ? `Custo do lote: ${money(total)} • Rendimento: ${fmtNum(yieldQty)} unidades. • Custo por unidade produzida: ${money(total / yieldQty)}`
          : `Adicione os insumos usados neste lote para calcular o custo da receita.`;
      }
    }
    renderItems();
    ctx.root.querySelector('#fmYield')?.addEventListener('input', renderItems);
    ctx.root.querySelector('#fmAddItem')?.addEventListener('click', () => {
      const sel = ctx.root.querySelector('#fmInput');
      const qtyEl = ctx.root.querySelector('#fmQty');
      const unitEl = ctx.root.querySelector('#fmItemUnit');
      const id = sel ? sel.value : '';
      const qty = num(qtyEl ? qtyEl.value : 0);
      const unit = unitEl ? unitEl.value : 'unidade';
      if (!id) { toast('Selecione um insumo.', 'error'); sel?.focus(); return; }
      if (qty <= 0) { toast('Informe uma quantidade maior que zero.', 'error'); qtyEl?.focus(); return; }
      const input = arr('productionInputs').find((x) => x.id === id);
      if (!input) { toast('Insumo não encontrado.', 'error'); return; }
      const ex = f.insumos.find((it) => it.id === id);
      if (ex) ex.qty = round2(num(ex.qty) + qty);
      else f.insumos.push({ id: input.id, code: input.code || '', name: input.name || '', unit: unit, qty: round2(qty), cost: num(input.cost) });
      renderItems();
      if (qtyEl) qtyEl.value = '1';
      if (sel) sel.value = '';
    });
    ctx.root.querySelector('#fmItemsBody')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rm]');
      if (!btn) return;
      const idx = Number(btn.getAttribute('data-rm'));
      if (idx >= 0 && idx < f.insumos.length) { f.insumos.splice(idx, 1); renderItems(); }
    });

    ctx.root.querySelectorAll('[data-tab-switch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.tab = btn.getAttribute('data-tab-switch');
        if (ui.tab === 'list') state.formulaForm = null;
        renderRoute();
      });
    });

    ctx.root.querySelector('#fmName')?.addEventListener('change', () => {
      const nameInput = ctx.root.querySelector('#fmName');
      const codeInput = ctx.root.querySelector('#fmCode');
      const selectedOpt = nameInput?.options[nameInput.selectedIndex] || null;
      if (selectedOpt && selectedOpt.value) {
        const code = selectedOpt.getAttribute('data-code');
        const key = selectedOpt.getAttribute('data-key');
        if (codeInput) codeInput.value = code || '';
        f.productKey = key || '';
        f.productCode = code || '';
      } else {
        if (codeInput) codeInput.value = '';
        f.productKey = '';
        f.productCode = '';
      }
    });

    ctx.root.querySelector('#fmForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = String(ctx.root.querySelector('#fmName')?.value || '').trim();
      if (!name) { toast('Informe o nome da receita.', 'error'); ctx.root.querySelector('#fmName')?.focus(); return; }
      if (!f.insumos.length) { toast('Adicione pelo menos um insumo à receita.', 'error'); return; }
      const yieldQty = round2(num(ctx.root.querySelector('#fmYield')?.value));
      if (yieldQty <= 0) { toast('Informe um rendimento maior que zero.', 'error'); ctx.root.querySelector('#fmYield')?.focus(); return; }
      const rawCode = String(ctx.root.querySelector('#fmCode')?.value || '').trim();
      const list = arr('productionFormulas');
      const code = rawCode || (rec && rec.code ? rec.code : genFormulaCode(list));
      if (list.some((x) => x !== rec && norm(x.code) === norm(code) && norm(code))) {
        toast(`Já existe uma fórmula com o código ${code}.`, 'error');
        ctx.root.querySelector('#fmCode')?.focus();
        return;
      }
      const productTyped = String(ctx.root.querySelector('#fmProduct')?.value || '').trim();
      let prod = null;
      if (productTyped) {
        prod = findMergedProduct(productTyped);
        if (!prod) {
          const all = mergedProducts();
          prod = all.find((p) => norm(p.name || '') === norm(productTyped) || String(p.code || '') === productTyped) || null;
        }
      }
      const target = rec || { id: uid('frm') };
      Object.assign(target, {
        code, name,
        productKey: prod ? productKey(prod) : '',
        productCode: prod ? (prod.code || '') : '',
        productName: prod ? (prod.name || '') : productTyped,
        yieldQty,
        insumos: f.insumos.map((it) => ({ ...it, cost: formulaInsumoCost(it) })),
        note: String(ctx.root.querySelector('#fmNote')?.value || '').trim()
      });
      if (!rec) list.push(target);
      try {
        await saveErp();
        state.formulaForm = null;
        ui.tab = 'list';
        toast(isNew ? 'Receita cadastrada com sucesso.' : 'Receita atualizada com sucesso.');
        await renderRoute();
      } catch (err) {
        toast(err.message || 'Erro ao salvar receita.', 'error');
      }
    });
  }

  async function renderRecipeCreationTab(ctx, ui) {
    await ensureErp(true); await getProducts(true);
    const f = state.formulaForm && typeof state.formulaForm === 'object'
      ? state.formulaForm
      : { id: '', code: '', name: '', productKey: '', yieldQty: 1, insumos: [], note: '' };
    if (!Array.isArray(f.insumos)) f.insumos = [];
    const rec = f.id ? (arr('productionFormulas').find((x) => x.id === f.id) || null) : null;
    const isNew = !rec;
    const saveLabel = isNew ? 'Cadastrar receita' : 'Salvar alterações';
    ctx.setActions(`
      <button class="btn ghost" type="button" data-tab-switch="list"><span class="mi">science</span>Fórmulas Cadastradas</button>
      <button class="btn primary" type="button" id="fmSaveTop"><span class="mi">save</span>${saveLabel}</button>
    `);
    const nextCode = genFormulaCode(arr('productionFormulas'));
    const prodOpts = ['<option value="">— Nenhum / receita genérica —</option>'].concat(
      mergedProducts().slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR')).map((p) => {
        const key = productKey(p);
        const label = `${p.code ? p.code + ' - ' : ''}${p.name}`;
        return `<option value="${esc(key)}"${key === (f.productKey || '') ? ' selected' : ''}>${esc(label)}</option>`;
      })
    ).join('');
    const nameOpts = mergedProducts().slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR')).map((p) => {
      const key = productKey(p);
      const label = p.code ? `${p.code} - ${p.name}` : (p.name || '');
      return `<option value="${esc(p.name || '')}" data-code="${esc(p.code || '')}" data-key="${esc(key)}">${esc(label)}</option>`;
    }).join('');
    const inputOpts = ['<option value="">Selecione o insumo / matéria-prima</option>'].concat(
      arr('productionInputs').slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR')).map((i) => {
        const unit = i.unit || 'Un';
        return `<option value="${esc(i.id)}">${esc(`${i.code ? i.code + ' - ' : ''}${i.name} (${fmtNum(i.stock)} ${unit})`)}</option>`;
      })
    ).join('');

    ctx.root.innerHTML = `
      ${hintHtml('science', '<strong>Criação de Receitas</strong>: Monte a ficha técnica dos seus produtos, definindo o rendimento do lote, o produto fabricado e os insumos consumidos.', 'blue')}
      <div class="tabs" style="margin-bottom:16px;display:flex;gap:10px;border-bottom:1px solid #eef0f3;padding-bottom:10px;">
        <button class="btn sm ghost" type="button" data-tab-switch="list"><span class="mi">science</span>Fórmulas Cadastradas</button>
        <button class="btn sm primary" type="button" data-tab-switch="create"><span class="mi">add_circle</span>Criação de Receitas</button>
      </div>
      <form id="fmForm" novalidate>
        <div class="card cad-card">
          <div class="cad-section-head" style="margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid #eef0f3;">
            <div>
              <h3 style="font-size:16px;color:#2f3a4a;"><span class="mi" style="font-size:18px;vertical-align:-3px;margin-right:6px;color:var(--orange);">science</span>${isNew ? 'Nova receita' : 'Editar receita'}</h3>
              <p class="muted">Defina o nome da receita, o produto fabricado, o rendimento do lote e os insumos.</p>
            </div>
          </div>
          <div class="cad-grid">
            <label class="field cad-col-2"><span>Código</span><input class="input" id="fmCode" type="text" value="${esc(f.code || '')}" placeholder="Automático (${esc(nextCode)})" autocomplete="off"></label>
            <label class="field cad-col-5"><span>Nome da receita</span><select class="input" id="fmName" placeholder="Escolha o produto..."><option value="">— Escolha um produto —</option>${nameOpts}</select></label>
            <label class="field cad-col-3"><span>Produto fabricado</span><input class="input" id="fmProduct" list="fmProductList" value="${esc(f.productName || '')}" placeholder="Produto fabricado..."><datalist id="fmProductList">${prodOpts}</datalist></label>
            <label class="field cad-col-2"><span>Rendimento do lote</span><input class="input" id="fmYield" type="number" step="0.01" min="0.01" value="${esc(num(f.yieldQty) || 1)}" placeholder="1"></label>
            <label class="field cad-col-12"><span>Observação</span><textarea class="input" id="fmNote" rows="2" placeholder="Opcional (modo de preparo, validade...)">${esc(f.note || '')}</textarea></label>
          </div>
        </div>
        <div class="card cad-card" style="margin-top:14px;">
          <div class="cad-section-title">Insumos da receita</div>
          <div class="cad-grid" style="align-items:end;">
            <label class="field cad-col-5"><span>Insumo / matéria-prima</span><select class="input" id="fmInput">${inputOpts}</select></label>
            <label class="field cad-col-2"><span>Quantidade</span><input class="input" id="fmQty" type="number" step="0.01" min="0" value="1" placeholder="0"></label>
            <label class="field cad-col-2"><span>Unidade</span><select class="input" id="fmItemUnit"><option value="un">un</option><option value="lt">lt</option><option value="lts">lts</option><option value="g">g</option><option value="kg">kg</option><option value="ml">ml</option></select></label>
            <div class="field cad-col-3"><button class="btn primary" type="button" id="fmAddItem" style="width:100%;"><span class="mi">add</span>Adicionar</button></div>
          </div>
          <div class="table-wrap" style="margin-top:14px;">
            <table class="table">
              <thead><tr><th>#</th><th>Código</th><th>Insumo</th><th class="num">Quantidade</th><th class="num">Unidade</th><th class="num">Custo un.</th><th class="num">Custo total</th><th></th></tr></thead>
              <tbody id="fmItemsBody"></tbody>
            </table>
            <div id="fmItemsEmpty" class="empty" style="padding:28px 16px;"><span class="mi">science</span><strong>Nenhum insumo na receita.</strong><p>Selecione os insumos e quantidades usadas.</p></div>
          </div>
          <p class="muted" id="fmSummary" style="margin:14px 0 0;font-size:12px;"></p>
        </div>
        <div class="cad-footer" style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;">
          <button class="btn ghost" type="button" data-tab-switch="list">Cancelar</button>
          <button class="btn primary" type="submit"><span class="mi">save</span>${saveLabel}</button>
        </div>
      </form>
    `;

    function renderItems() {
      const body = ctx.root.querySelector('#fmItemsBody');
      const empty = ctx.root.querySelector('#fmItemsEmpty');
      if (!body) return;
      if (!f.insumos.length) {
        body.innerHTML = '';
        if (empty) empty.style.display = '';
      } else {
        if (empty) empty.style.display = 'none';
        body.innerHTML = f.insumos.map((it, idx) => {
          const cost = formulaInsumoCost(it);
          const unit = it.unit || 'Un';
          return `<tr>
            <td>${idx + 1}</td>
            <td class="nowrap">${esc(it.code || '—')}</td>
            <td><strong>${esc(it.name || 'Insumo')}</strong></td>
            <td class="num">${esc(fmtNum(it.qty))}</td>
            <td class="num">${esc(it.unit || 'unidade')}</td>
            <td class="num">${esc(money(cost))}</td>
            <td class="num strong">${esc(money(num(it.qty) * cost))}</td>
            <td class="actions"><button class="icon-btn danger" type="button" data-rm="${idx}" title="Remover"><span class="mi">delete</span></button></td>
          </tr>`;
        }).join('');
      }
      const total = formulaCost(f);
      const yieldQty = num(ctx.root.querySelector('#fmYield')?.value) || 1;
      const sumEl = ctx.root.querySelector('#fmSummary');
      if (sumEl) {
        sumEl.textContent = f.insumos.length
          ? `Custo do lote: ${money(total)} • Rendimento: ${fmtNum(yieldQty)} unidades. • Custo por unidade produzida: ${money(total / yieldQty)}`
          : `Adicione os insumos usados neste lote para calcular o custo da receita.`;
      }
    }
    renderItems();
    ctx.root.querySelector('#fmYield')?.addEventListener('input', renderItems);
    ctx.root.querySelector('#fmAddItem')?.addEventListener('click', () => {
      const sel = ctx.root.querySelector('#fmInput');
      const qtyEl = ctx.root.querySelector('#fmQty');
      const unitEl = ctx.root.querySelector('#fmItemUnit');
      const id = sel ? sel.value : '';
      const qty = num(qtyEl ? qtyEl.value : 0);
      const unit = unitEl ? unitEl.value : 'unidade';
      if (!id) { toast('Selecione um insumo.', 'error'); sel?.focus(); return; }
      if (qty <= 0) { toast('Informe uma quantidade maior que zero.', 'error'); qtyEl?.focus(); return; }
      const input = arr('productionInputs').find((x) => x.id === id);
      if (!input) { toast('Insumo não encontrado.', 'error'); return; }
      const ex = f.insumos.find((it) => it.id === id);
      if (ex) ex.qty = round2(num(ex.qty) + qty);
      else f.insumos.push({ id: input.id, code: input.code || '', name: input.name || '', unit: unit, qty: round2(qty), cost: num(input.cost) });
      renderItems();
      if (qtyEl) qtyEl.value = '1';
      if (sel) sel.value = '';
    });
    ctx.root.querySelector('#fmItemsBody')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rm]');
      if (!btn) return;
      const idx = Number(btn.getAttribute('data-rm'));
      if (idx >= 0 && idx < f.insumos.length) { f.insumos.splice(idx, 1); renderItems(); }
    });

    ctx.root.querySelectorAll('[data-tab-switch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.tab = btn.getAttribute('data-tab-switch');
        if (ui.tab === 'list') state.formulaForm = null;
        renderRoute();
      });
    });

    ctx.root.querySelector('#fmName')?.addEventListener('change', () => {
      const nameInput = ctx.root.querySelector('#fmName');
      const codeInput = ctx.root.querySelector('#fmCode');
      const selectedOpt = nameInput?.options[nameInput.selectedIndex] || null;
      if (selectedOpt && selectedOpt.value) {
        const code = selectedOpt.getAttribute('data-code');
        const key = selectedOpt.getAttribute('data-key');
        if (codeInput) codeInput.value = code || '';
        f.productKey = key || '';
        f.productCode = code || '';
      } else {
        if (codeInput) codeInput.value = '';
        f.productKey = '';
        f.productCode = '';
      }
    });

    async function save(e) {
      if (e && e.preventDefault) e.preventDefault();
      const name = String(ctx.root.querySelector('#fmName')?.value || '').trim();
      if (!name) { toast('Informe o nome da receita.', 'error'); ctx.root.querySelector('#fmName')?.focus(); return; }
      if (!f.insumos.length) { toast('Adicione pelo menos um insumo à receita.', 'error'); return; }
      const yieldQty = round2(num(ctx.root.querySelector('#fmYield')?.value));
      if (yieldQty <= 0) { toast('Informe um rendimento maior que zero.', 'error'); ctx.root.querySelector('#fmYield')?.focus(); return; }
      const rawCode = String(ctx.root.querySelector('#fmCode')?.value || '').trim();
      const list = arr('productionFormulas');
      const code = rawCode || (rec && rec.code ? rec.code : genFormulaCode(list));
      if (list.some((x) => x !== rec && norm(x.code) === norm(code) && norm(code))) {
        toast(`Já existe uma fórmula com o código ${code}.`, 'error');
        ctx.root.querySelector('#fmCode')?.focus();
        return;
      }
      const productTyped = String(ctx.root.querySelector('#fmProduct')?.value || '').trim();
      let prod = null;
      if (productTyped) {
        prod = findMergedProduct(productTyped);
        if (!prod) {
          const all = mergedProducts();
          prod = all.find((p) => norm(p.name || '') === norm(productTyped) || String(p.code || '') === productTyped) || null;
        }
      }
      const target = rec || { id: uid('frm') };
      Object.assign(target, {
        code, name,
        productKey: prod ? productKey(prod) : '',
        productCode: prod ? (prod.code || '') : '',
        productName: prod ? (prod.name || '') : productTyped,
        yieldQty,
        insumos: f.insumos.map((it) => ({ ...it, cost: formulaInsumoCost(it) })),
        note: String(ctx.root.querySelector('#fmNote')?.value || '').trim()
      });
      if (!rec) list.push(target);
      try {
        await saveErp();
        state.formulaForm = null;
        ui.tab = 'list';
        toast(isNew ? 'Receita cadastrada.' : 'Receita atualizada.');
        renderRoute();
      } catch (err) {
        toast(err.message || 'Erro ao salvar receita.', 'error');
      }
    }

    ctx.root.querySelector('#fmForm')?.addEventListener('submit', save);
    ctx.root.querySelector('#fmSaveTop')?.addEventListener('click', save);
  }

  
  async function renderFormulas(ctx) {
    await ensureErp(true); await getProducts(true);
    const ui = state.ui['estoqueFormulas'] || (state.ui['estoqueFormulas'] = { q: '', tab: 'list' });
    if (ui.tab === 'create') {
      await renderRecipeCreationTab(ctx, ui);
      return;
    }
    ctx.setActions(``);
    ctx.root.innerHTML = `${hintHtml('science', 'As <strong>fórmulas e receitas (fichas técnicas)</strong> definem os insumos e quantidades usados na fabricação de cada produto. Ao registrar a produção, a receita preenche automaticamente os insumos consumidos.', 'blue')}
      <div id="fmKpis"></div>
      <div class="card"><div class="card-head"><h3><span class="mi">science</span>Fórmulas e Receitas</h3><span class="toolbar-count" id="fmCount"></span></div><div class="card-body">
        <div class="toolbar">
          <div class="input-search"><span class="mi">search</span><input class="input" id="fmSearch" placeholder="Buscar por código, receita ou produto..." value="${esc(ui.q || '')}" autocomplete="off"></div>
          <a class="btn sm ghost" href="#/estoque-produtos-producao"><span class="mi">category</span>Insumos / matérias-primas</a>
          <button class="btn sm primary" type="button" data-tab-switch="create"><span class="mi">add_circle</span>Nova fórmula</button>
        </div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Código</th><th>Receita / Fórmula</th><th>Produto</th><th class="num">Rendimento</th><th class="num">Insumos</th><th class="num">Custo do lote</th><th class="num">Custo/un.</th><th></th></tr></thead><tbody id="fmBody"></tbody></table></div>
      </div></div>`;
    function paint() {
      const all = arr('productionFormulas');
      const q = norm(ui.q || '').trim();
      const list = all.filter((x) => {
        if (!q) return true;
        return norm(`${x.code || ''} ${x.name || ''} ${x.productName || ''} ${x.productCode || ''} ${(x.insumos || []).map((i) => i.name).join(' ')}`).includes(q);
      }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
      const costs = all.map((x) => formulaCost(x));
      const linked = all.filter((x) => x.productKey).length;
      ctx.root.querySelector('#fmKpis').innerHTML = kpiGrid([
        { label: 'Fórmulas e receitas', value: String(all.length), sub: `${linked} vinculada(s) a produtos`, icon: 'science', tone: 'dark' },
        { label: 'Insumos nas receitas', value: String(sumBy(all, (x) => (x.insumos || []).length)), sub: 'itens somados entre as receitas', icon: 'category', tone: 'blue' },
        { label: 'Custo médio do lote', value: money(costs.length ? sumBy(costs, (c) => c) / costs.length : 0), sub: 'média das receitas cadastradas', icon: 'payments', tone: 'amber' }
      ]);
      ctx.root.querySelector('#fmCount').textContent = `${list.length} de ${all.length} receita(s)`;
      ctx.root.querySelector('#fmBody').innerHTML = list.map((x) => {
        const yieldQty = num(x.yieldQty) || 1;
        const cost = formulaCost(x);
        const unitCost = cost / yieldQty;
        const ins = Array.isArray(x.insumos) ? x.insumos : [];
        return `<tr>
          <td class="nowrap"><strong>${esc(x.code || '—')}</strong></td>
          <td><strong>${esc(x.name || 'Receita')}</strong>${x.note ? `<span class="sub">${esc(x.note)}</span>` : ''}${ins.length ? `<span class="sub">${esc(ins.map((i) => `${i.name} ${fmtNum(i.qty)}${i.unit || ''}`).join(' + '))}</span>` : ''}</td>
          <td>${x.productName ? `<strong>${esc(x.productName)}</strong>${x.productCode ? `<span class="sub">${esc(x.productCode)}</span>` : ''}` : '<span class="muted">Genérica</span>'}</td>
          <td class="num">${esc(fmtNum(yieldQty))}</td>
          <td class="num">${ins.length}</td>
          <td class="num">${esc(money(cost))}</td>
          <td class="num strong">${esc(money(unitCost))}</td>
          <td class="actions">
            ${x.productKey ? `<button class="icon-btn" type="button" data-produce-formula="${esc(x.id)}" title="Visualizar receita"><span class="mi">visibility</span></button>` : ''}
            <button class="icon-btn" type="button" data-edit-formula="${esc(x.id)}" title="Editar receita"><span class="mi">edit</span></button>
            <button class="icon-btn danger" type="button" data-del-formula="${esc(x.id)}" title="Excluir receita"><span class="mi">delete</span></button>
          </td>
        </tr>`;
      }).join('') || `<tr><td colspan="8"><div class="empty"><span class="mi">science</span><strong>${all.length ? 'Nenhuma receita para a busca.' : 'Nenhuma receita cadastrada.'}</strong><p>${all.length ? 'Tente outro termo.' : 'Clique em “Criação de Receitas” na aba superior para montar a ficha técnica e criar suas receitas.'}</p></div></td></tr>`;
    }
    paint();
    ctx.root.querySelector('#fmSearch').addEventListener('input', (e) => { ui.q = e.target.value; paint(); });
    ctx.root.querySelectorAll('[data-tab-switch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.tab = btn.getAttribute('data-tab-switch');
        if (ui.tab === 'create') state.formulaForm = null;
        renderRoute();
      });
    });
    ctx.root.querySelector('#fmBody').addEventListener('click', async (e) => {
      const editBtn = e.target.closest('[data-edit-formula]');
      if (editBtn) {
        const rec = arr('productionFormulas').find((x) => x.id === editBtn.getAttribute('data-edit-formula'));
        if (rec) {
          state.formulaForm = rec;
          ui.tab = 'create';
          renderRoute();
        }
        return;
      }
      const produceBtn = e.target.closest('[data-produce-formula]');
      if (produceBtn) {
        const rec = arr('productionFormulas').find((x) => x.id === produceBtn.getAttribute('data-produce-formula'));
        if (rec) {
          const ins = Array.isArray(rec.insumos) ? rec.insumos : [];
          const totalCost = sumBy(ins, (i) => num(i.qty) * num(i.cost));
          const insHtml = ins.length
            ? `<table class="table"><thead><tr><th>Insumo</th><th class="num">Qtd.</th><th class="num">Unit.</th><th class="num">Custo un.</th><th class="num">Subtotal</th></tr></thead><tbody>${ins.map((i) => `<tr><td><strong>${esc(i.name || i.code)}</strong></td><td class="num">${fmtNum(num(i.qty))}</td><td class="num">${esc(i.unit || 'Un')}</td><td class="num">${money(num(i.cost))}</td><td class="num">${money(num(i.qty) * num(i.cost))}</td></tr>`).join('')}</tbody></table>`
            : `<div class="empty"><span class="mi">category</span><p>Nenhum insumo cadastrado nesta receita.</p></div>`;
          openModal({
            title: `${esc(rec.name || 'Receita')}${rec.code ? ` (${esc(rec.code)})` : ''}`,
            subtitle: rec.productName ? `Produto: ${esc(rec.productName)}${rec.productCode ? ` [${esc(rec.productCode)}]` : ''}` : 'Genérica',
            body: `${insHtml}<div style="margin-top:8px;padding-top:8px;border-top:1px solid #eef0f3"><strong>Rendimento do lote:</strong> ${fmtNum(num(rec.yieldQty) || 1)} ${esc(rec.yieldUnit || 'unidades')}<br><strong>Custo total do lote:</strong> ${money(totalCost)}<br><strong>Custo por unidade:</strong> ${money(totalCost / (num(rec.yieldQty) || 1))}</div>`
          });
        }
        return;
      }
      const delBtn = e.target.closest('[data-del-formula]');
      if (!delBtn) return;
      const list = arr('productionFormulas');
      const rec = list.find((x) => x.id === delBtn.getAttribute('data-del-formula'));
      if (!rec) return;
      const ok = await confirmDialog('Excluir receita', `Excluir a receita "${rec.name}"? As produções já registradas não são alteradas.`, 'Excluir');
      if (!ok) return;
      try {
        const idx = list.findIndex((x) => x.id === rec.id);
        if (idx >= 0) list.splice(idx, 1);
        await saveErp();
        toast('Receita excluída.');
        await renderRoute();
      } catch (err) { toast(err.message || 'Erro ao excluir receita.', 'error'); }
    });
  }

  function openProductionForm(prefill = '') {
    const inputList = arr('productionInputs').slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
    const pickerHtml = inputList.length
      ? `<div class="table-wrap" style="margin-top:4px"><table class="table"><thead><tr><th></th><th>Insumo</th><th class="num">Estoque atual</th><th style="width:150px">Quantidade usada</th></tr></thead><tbody>${inputList.map((i) => {
          const unit = i.unit || 'Un';
          return `<tr data-input-row data-id="${esc(i.id)}"><td><input type="checkbox" data-input-check aria-label="Usar ${esc(i.name)}"></td><td><strong>${esc(i.name)}</strong><span class="sub">${esc(i.code || '')}${i.code ? ' • ' : ''}${esc(unit)}${num(i.cost) > 0 ? ` • custo ${esc(money(i.cost))}` : ''}${i.supplier ? ` • fornecedor ${esc(i.supplier)}` : ''}</span></td><td class="num">${esc(fmtNum(i.stock))} ${esc(unit)}</td><td><input class="input" type="number" min="0" step="any" data-input-qty placeholder="0" disabled></td></tr>`;
        }).join('')}</tbody></table></div><span class="help">Selecione os insumos/matérias-primas usados neste lote. A quantidade usada é descontada do estoque de insumos.</span>`
      : `<div class="hint" style="margin:0"><span class="mi">inventory</span><div>Nenhum insumo cadastrado. Cadastre matérias-primas na aba <strong>Estoque de produção</strong> para vinculá-las à produção.</div></div>`;
    let modalEl = null;
    const formulas = arr('productionFormulas');
    const formulaOpts = [{ value: '', label: 'Não aplicar fórmula' }].concat(formulas.map((fm) => ({
      value: fm.id,
      label: `${fm.code ? fm.code + ' - ' : ''}${fm.name}${fm.productName ? ' (' + fm.productName + ')' : ''}`
    })));
    const formulaFields = formulas.length
      ? [{ k: 'formula', l: 'Fórmula (preenche os insumos usados)', t: 'select', opts: formulaOpts, full: true }]
      : [];
    const initialFormula = state.formulaPrefill || '';
    state.formulaPrefill = '';
    openForm({
      title: 'Lançar fórmula', subtitle: 'A quantidade informada será somada ao estoque do produto selecionado. Os insumos usados são descontados do estoque de insumos.',
      fields: [
        { k: 'date', l: 'Data', t: 'date', req: true },
        { k: 'product', l: 'Produto produzido', t: 'select', opts: () => productOptions(), req: true },
        { k: 'qty', l: 'Quantidade produzida', t: 'number', req: true },
        { k: 'cost', l: 'Custo unitário de produção', t: 'money' },
        ...formulaFields,
        { k: 'insumos', l: 'Insumos / matérias-primas utilizados', t: 'html', html: pickerHtml, full: true },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ],
      values: { date: todaySP(), product: prefill || '', qty: 1, cost: 0, formula: initialFormula, note: '' }, submitLabel: 'Lançar produção',
      onMount(m) {
        modalEl = m;
        m.querySelectorAll('[data-input-row]').forEach((row) => {
          const cb = row.querySelector('[data-input-check]');
          const qtyEl = row.querySelector('[data-input-qty]');
          if (!cb || !qtyEl) return;
          cb.addEventListener('change', () => {
            qtyEl.disabled = !cb.checked;
            if (cb.checked) { if (!qtyEl.value) qtyEl.value = '1'; qtyEl.focus(); } else { qtyEl.value = ''; }
          });
          qtyEl.addEventListener('input', () => { if (Number(qtyEl.value) > 0) cb.checked = true; });
        });
        const formulaSel = m.querySelector('#f_formula');
        const qtyProdEl = m.querySelector('#f_qty');
        if (formulaSel) {
          const clearRows = () => {
            m.querySelectorAll('[data-input-row]').forEach((row) => {
              const cb = row.querySelector('[data-input-check]');
              const qtyEl = row.querySelector('[data-input-qty]');
              if (cb) cb.checked = false;
              if (qtyEl) { qtyEl.disabled = true; qtyEl.value = ''; }
            });
          };
          const applyFormula = (id) => {
            clearRows();
            if (!id) return;
            const fm = arr('productionFormulas').find((x) => x.id === id);
            if (!fm) return;
            const qtyProd = num(qtyProdEl?.value) || 1;
            const factor = qtyProd / (num(fm.yieldQty) || 1);
            const missing = [];
            for (const it of (fm.insumos || [])) {
              let row = m.querySelector(`[data-input-row][data-id="${String(it.id).replace(/"/g, '\\"')}"]`);
              if (!row) {
                row = Array.from(m.querySelectorAll('[data-input-row]')).find((r) => {
                  const inp = arr('productionInputs').find((x) => x.id === r.getAttribute('data-id'));
                  return inp && norm(inp.name) === norm(it.name);
                });
              }
              if (!row) { missing.push(it.name || 'insumo'); continue; }
              const cb = row.querySelector('[data-input-check]');
              const qtyEl = row.querySelector('[data-input-qty]');
              if (cb) cb.checked = true;
              if (qtyEl) { qtyEl.disabled = false; qtyEl.value = String(round2(num(it.qty) * factor)); }
            }
            if (missing.length) toast(`Insumo(s) da fórmula não encontrado(s): ${missing.join(', ')}.`, 'warn');
          };
          formulaSel.addEventListener('change', () => applyFormula(formulaSel.value || ''));
          if (qtyProdEl) qtyProdEl.addEventListener('input', () => { if (formulaSel.value) applyFormula(formulaSel.value); });
          const prodSel = m.querySelector('#f_product');
          if (prodSel) {
            prodSel.addEventListener('change', () => {
              const match = arr('productionFormulas').find((x) => x.productKey && x.productKey === prodSel.value);
              if (match) { formulaSel.value = match.id; applyFormula(match.id); }
              else if (formulaSel.value) { formulaSel.value = ''; clearRows(); }
            });
          }
          if (!formulaSel.value && prodSel) {
            const match = arr('productionFormulas').find((x) => x.productKey && x.productKey === prodSel.value);
            if (match) formulaSel.value = match.id;
          }
          if (formulaSel.value) applyFormula(formulaSel.value);
        }
      },
      onSubmit: async (out) => {
        const p = findMergedProduct(out.product);
        if (!p) throw new Error('Selecione um produto válido.');
        const qty = round2(num(out.qty));
        if (qty <= 0) throw new Error('Informe uma quantidade maior que zero.');
        const used = [];
        if (modalEl) {
          for (const row of modalEl.querySelectorAll('[data-input-row]')) {
            const cb = row.querySelector('[data-input-check]');
            const qtyEl = row.querySelector('[data-input-qty]');
            if (!cb || !cb.checked) continue;
            const want = round2(num(qtyEl?.value));
            if (want <= 0) throw new Error('Informe a quantidade usada do insumo selecionado.');
            const rec = arr('productionInputs').find((x) => x.id === row.getAttribute('data-id'));
            if (!rec) continue;
            if (num(rec.stock) < want) throw new Error(`Estoque insuficiente de "${rec.name}" (disponível ${fmtNum(rec.stock)} ${rec.unit || 'Un'}).`);
            used.push({ rec, want });
          }
        }
        applyStockDelta(productKey(p), qty);
        const updatedProduct = findMergedProduct(productKey(p));
        const newStock = updatedProduct ? updatedProduct.stock : round2(num(p.stock) + qty);
        for (const { rec, want } of used) rec.stock = round2(num(rec.stock) - want);
        const usedSummary = used.length ? ` • Insumos: ${used.map(({ rec, want }) => `${rec.name} ${fmtNum(want)}${rec.unit || 'Un'}`).join(', ')}` : '';
        addStockMove({ date: out.date || todaySP(), type: 'producao', productCode: p.code || '', productName: p.name, qty, fromLocation: 'Produção', note: out.note || 'Produção registrada', user: (arr('users')[0]?.name || '') });
        arr('productions').push({
          id: uid('prod'), date: out.date || todaySP(), productCode: p.code || '', productName: p.name, qty, cost: round2(out.cost), note: out.note || '',
          inputs: used.map(({ rec, want }) => ({ id: rec.id, code: rec.code || '', name: rec.name, unit: rec.unit || 'Un', qty: want, cost: num(rec.cost) }))
        });
        await saveErp();
        toast(`Produção registrada. Estoque de ${p.name}: ${fmtNum(newStock)}.${usedSummary}`);
        await renderRoute();
      }
    });
  }

  async function renderProducao(ctx) {
    await ensureErp(true); await getProducts(true);
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-new-product><span class="mi">add</span>nova produção</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Registre a produção (fabricação/industrialização) de um produto. A quantidade produzida entra no estoque e gera uma movimentação do tipo <strong>producao</strong>.')}
      <div id="prodKpis"></div>
      <div class="card"><div class="card-body"><div id="prodTable"></div></div></div>`;
    function paint() {
      const list = arr('productions').slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      ctx.root.querySelector('#prodKpis').innerHTML = kpiGrid([
        { label: 'Produções registradas', value: String(list.length), sub: 'ordens de produção', icon: 'science', tone: 'dark' },
        { label: 'Quantidade produzida', value: fmtNum(sumBy(list, (p) => p.qty)), sub: 'soma das quantidades', icon: 'inventory_2', tone: 'green' },
        { label: 'Custo de produção', value: money(sumBy(list, (p) => num(p.qty) * num(p.cost))), sub: 'quantidade × custo unitário', icon: 'payments', tone: 'amber' }
      ]);
      ctx.root.querySelector('#prodTable').innerHTML = tableHtml([{ l: 'Data' }, { l: 'Produto' }, { l: 'Qtd produzida', cls: 'num' }, { l: 'Custo unit.', cls: 'num' }, { l: 'Custo total', cls: 'num' }, { l: 'Obs.' }], list.map((p) => `<tr><td class="nowrap">${esc(dateBR(p.date))}</td><td><strong>${esc(p.productName || '—')}</strong>${p.productCode ? `<span class="sub">${esc(p.productCode)}</span>` : ''}${Array.isArray(p.inputs) && p.inputs.length ? `<span class="sub">Insumos: ${esc(p.inputs.map((x) => `${x.name} ${fmtNum(x.qty)}${x.unit || ''}`).join(', '))}</span>` : ''}</td><td class="num">${esc(fmtNum(p.qty))}</td><td class="num">${esc(money(p.cost))}</td><td class="num strong">${esc(money(num(p.qty) * num(p.cost)))}</td><td>${esc(p.note || '—')}</td><td class="actions"><button class="icon-btn danger" type="button" data-del="${esc(p.id)}" title="Excluir registro"><span class="mi">delete</span></button></td></tr>`).join(''), 'Nenhuma produção registrada.', true);
    }
    paint();
    actionsEl.querySelector('[data-new-product]').addEventListener('click', () => { openNewProductionProduct(); location.hash = '#/estoque-producao'; });
    const prefill = state.producaoPrefill || '';
    state.producaoPrefill = '';
    if (prefill) {
      const prod = findMergedProduct(prefill);
      if (prod) openProductionForm(productKey(prod));
    }
    ctx.root.querySelector('#prodTable').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-del]'); if (!btn) return;
      const rec = arr('productions').find((x) => x.id === btn.getAttribute('data-del')); if (!rec) return;
      const ok = await confirmDialog('Excluir produção', `Excluir a produção de ${fmtNum(rec.qty)} un. de "${rec.productName}"? O estoque do produto${Array.isArray(rec.inputs) && rec.inputs.length ? ' e dos insumos usados' : ''} não é estornado automaticamente — para baixar, lance uma saída ou ajuste.`, 'Excluir'); if (!ok) return;
      const list = arr('productions'); const i = list.findIndex((x) => x.id === rec.id); if (i >= 0) list.splice(i, 1);
      try { await saveErp(); toast('Produção excluída.'); await renderRoute(); } catch (err) { toast(err.message || 'Erro ao excluir.', 'error'); }
    });
  }

  // ---------- Estoque de produção ----------
  async function renderEstoqueProducao(ctx) {
    await ensureErp(true); await getProducts(true);
    const ui = state.ui['estoqueProdProducao'] || (state.ui['estoqueProdProducao'] = { qIn: '' });
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-new-prod><span class="mi">add</span>Lançar fórmula</button>`);
    ctx.root.innerHTML = `${hintHtml('visibility', 'Cadastre e acompanhe os <strong>insumos / matérias-primas</strong> usados na criação das suas fórmulas. Elas <strong>não aparecem no PDV</strong> e são descontadas do estoque ao selecioná-las em <strong>Lançar fórmula</strong>.', 'blue')}
      <div class="card"><div class="card-head"><h3><span class="mi">category</span>Insumos / matérias-primas</h3><span class="toolbar-count" id="eiCount"></span></div><div class="card-body">
        <div class="toolbar">
          <div class="input-search"><span class="mi">search</span><input class="input" id="eiSearch" placeholder="Buscar insumo por código ou nome..." value="${esc(ui.qIn || '')}" autocomplete="off"></div>
          <a class="btn sm ghost" href="#/estoque-formulas"><span class="mi">science</span>Fórmulas</a>
          <button class="btn sm primary" type="button" data-new-input><span class="mi">add</span>Novo insumo</button>
        </div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Código</th><th>Insumo</th><th>Fornecedor</th><th class="num">Custo unit.</th><th class="num">Estoque</th><th class="num">Mínimo</th><th>Status</th><th></th></tr></thead><tbody id="eiBody"></tbody></table></div>
      </div></div>`;
    function paintInputs() {
      const all = arr('productionInputs').slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
      const q = norm(ui.qIn || '').trim();
      const list = !q ? all : all.filter((i) => norm(`${i.code || ''} ${i.name || ''}`).includes(q));
      const low = all.filter((i) => num(i.stock) <= 0 || (num(i.minStock) > 0 && num(i.stock) <= num(i.minStock))).length;
      const stockValue = sumBy(all, (i) => num(i.stock) * num(i.cost));
      ctx.root.querySelector('#eiCount').textContent = `${list.length} de ${all.length} insumo(s) • ${low} em alerta • valor em estoque ${money(stockValue)}`;
      ctx.root.querySelector('#eiBody').innerHTML = list.map((i) => {
        const unit = i.unit || 'Un';
        const st = num(i.stock) <= 0
          ? '<span class="badge red">Sem estoque</span>'
          : (num(i.minStock) > 0 && num(i.stock) <= num(i.minStock) ? '<span class="badge amber">Baixo</span>' : '<span class="badge green">Disponível</span>');
        return `<tr>
          <td class="nowrap"><strong>${esc(i.code || '—')}</strong></td>
          <td><strong>${esc(i.name || 'Insumo')}</strong>${i.note ? `<span class="sub">${esc(i.note)}</span>` : ''}</td>
          <td>${esc(i.supplier || '—')}</td>
          <td class="num">${num(i.cost) > 0 ? esc(money(i.cost)) : '—'}</td>
          <td class="num strong">${esc(fmtNum(i.stock))} <span class="sub" style="display:inline;">${esc(unit)}</span></td>
          <td class="num">${num(i.minStock) > 0 ? esc(fmtNum(i.minStock)) : '—'}</td>
          <td>${st}</td>
          <td class="actions"><button class="icon-btn" type="button" data-edit-input="${esc(i.id)}" title="Editar insumo"><span class="mi">edit</span></button><button class="icon-btn danger" type="button" data-del-input="${esc(i.id)}" title="Excluir insumo"><span class="mi">delete</span></button></td>
        </tr>`;
      }).join('') || `<tr><td colspan="8"><div class="empty"><span class="mi">category</span><strong>${all.length ? 'Nenhum insumo para a busca.' : 'Nenhum insumo cadastrado.'}</strong><p>${all.length ? 'Tente outro termo.' : 'Cadastre matérias-primas e embalagens em “Novo insumo” para usá-las ao registrar a produção.'}</p></div></td></tr>`;
    }
    paintInputs();
    ctx.root.querySelector('#eiSearch').addEventListener('input', (e) => { ui.qIn = e.target.value; paintInputs(); });
    ctx.root.querySelector('[data-new-input]').addEventListener('click', () => openProductionInputForm());
    ctx.root.querySelector('#eiBody').addEventListener('click', async (e) => {
      const editBtn = e.target.closest('[data-edit-input]');
      if (editBtn) {
        const rec = arr('productionInputs').find((x) => x.id === editBtn.getAttribute('data-edit-input'));
        if (rec) openProductionInputForm(rec);
        return;
      }
      const delBtn = e.target.closest('[data-del-input]');
      if (!delBtn) return;
      const list = arr('productionInputs');
      const rec = list.find((x) => x.id === delBtn.getAttribute('data-del-input'));
      if (!rec) return;
      const ok = await confirmDialog('Excluir insumo', `Excluir o insumo "${rec.name}"? As produções já registradas mantêm o histórico de uso.`, 'Excluir');
      if (!ok) return;
      try {
        const idx = list.findIndex((x) => x.id === rec.id);
        if (idx >= 0) list.splice(idx, 1);
        await saveErp();
        toast('Insumo excluído.');
        await renderRoute();
      } catch (err) { toast(err.message || 'Erro ao excluir insumo.', 'error'); }
    });
    actionsEl.querySelector('[data-new-prod]').addEventListener('click', () => openProductionForm());
  }

  // ============================================================
  // Financeiro — contas a receber / pagar, extrato, conciliação
  // ============================================================
  function payMethodLabel(v) {
    const k = String(v || '').trim().toLowerCase();
    const map = {
      pix: 'Pix', dinheiro: 'Dinheiro', cash: 'Dinheiro', boleto: 'Boleto',
      a_prazo: 'A prazo (boleto)', crediario: 'Crediário', boleto_prazo: 'A prazo (boleto)',
      cartao_credito: 'Cartão de crédito', 'cartão de crédito': 'Cartão de crédito', credito: 'Cartão de crédito',
      cartao_debito: 'Cartão de débito', 'cartão de débito': 'Cartão de débito', debito: 'Cartão de débito',
      transferencia: 'Transferência', 'transferência': 'Transferência', outro: 'Outro'
    };
    if (!k) return '';
    return map[k] || (v ? String(v) : '');
  }
  const REC_FIELDS = [
    { k: 'dueDate', l: 'Vencimento', t: 'date', req: true },
    { k: 'customer', l: 'Cliente', req: true },
    { k: 'description', l: 'Descrição', ph: 'Ex.: Pedido 1023 / serviço / parcela 1/3' },
    { k: 'amount', l: 'Valor', t: 'money', req: true },
    { k: 'status', l: 'Status', t: 'select', opts: ['pendente', 'pago', 'cancelado'] },
    { k: 'paidAt', l: 'Data do recebimento', t: 'date' },
    { k: 'method', l: 'Forma de recebimento', t: 'select', opts: ['Dinheiro', 'Pix', 'Cartão de crédito', 'Cartão de débito', 'Boleto', 'A prazo (boleto)', 'Transferência', 'Outro'] }
  ];
  const PAY_FIELDS = [
    { k: 'dueDate', l: 'Vencimento', t: 'date', req: true },
    { k: 'supplier', l: 'Fornecedor / credor', req: true },
    { k: 'description', l: 'Descrição', ph: 'Ex.: NF 1234 / aluguel / matéria-prima' },
    { k: 'amount', l: 'Valor', t: 'money', req: true },
    { k: 'status', l: 'Status', t: 'select', opts: ['pendente', 'pago', 'cancelado'] },
    { k: 'paidAt', l: 'Data do pagamento', t: 'date' }
  ];
  async function renderReceber(ctx) {
    await ensureErp();
    const ui = state.ui['finReceber'] || (state.ui['finReceber'] = { q: '', status: '' });
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-new-rec><span class="mi">add</span>Nova conta a receber</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Controle local de contas a receber: vencimento, cliente, valor e baixa do recebimento. Contas em aberto com vencimento passado aparecem como <strong>vencidas</strong> e geram alerta no Incio.')}
      <div id="recKpis"></div>
      <div class="card"><div class="card-body">
        <div class="toolbar">
          <div class="input-search"><span class="mi">search</span><input class="input" id="recSearch" placeholder="Buscar por cliente ou descrição..." value="${esc(ui.q)}" autocomplete="off"></div>
          <select class="select" id="recStatus" style="max-width:190px">${[['', 'Todos os status'], ['aberto', 'Em aberto'], ['vencido', 'Vencidos'], ['pago', 'Recebidos'], ['cancelado', 'Cancelados']].map(([v, l]) => `<option value="${v}"${ui.status === v ? ' selected' : ''}>${l}</option>`).join('')}</select>
          <span class="toolbar-count" id="recCount"></span>
        </div>
        <div id="recTable"></div>
      </div></div>`;
    const isOpen = (r) => r.status !== 'pago' && r.status !== 'cancelado';
    const isLate = (r) => isOpen(r) && r.dueDate && r.dueDate < todaySP();
    function paint() {
      const all = arr('receivables').slice().sort((a, b) => {
        const da = String(a.dueDate || '9999-99-99');
        const db = String(b.dueDate || '9999-99-99');
        return da.localeCompare(db) || String(a.customer||'').localeCompare(String(b.customer||''));
      });
      const q = norm(ui.q || '').trim();
      const list = all.filter((r) => {
        if (ui.status === 'aberto' && !isOpen(r)) return false;
        if (ui.status === 'vencido' && !isLate(r)) return false;
        if (['pago', 'cancelado'].includes(ui.status) && r.status !== ui.status) return false;
        if (!q) return true;
        return norm(`${r.customer} ${r.description} ${r.method} ${payMethodLabel(r.method)} ${r.status}`).includes(q);
      });
      const open = all.filter(isOpen); const late = all.filter(isLate); const paid = all.filter((r) => r.status === 'pago');
      ctx.root.querySelector('#recKpis').innerHTML = kpiGrid([
        { label: 'Em aberto', value: money(sumBy(open, (r) => r.amount)), sub: `${open.length} conta(s)`, icon: 'request_quote', tone: 'amber' },
        { label: 'Vencidos', value: money(sumBy(late, (r) => r.amount)), sub: `${late.length} conta(s) vencida(s)`, icon: 'event_busy', tone: late.length ? 'red' : 'green' },
        { label: 'Recebidos', value: money(sumBy(paid, (r) => r.amount)), sub: `${paid.length} baixa(s) registrada(s)`, icon: 'task_alt', tone: 'green' },
        { label: 'Total lançado', value: money(sumBy(all, (r) => r.amount)), sub: `${all.length} conta(s) no controle`, icon: 'receipt_long', tone: 'blue' }
      ]);
      ctx.root.querySelector('#recCount').textContent = `${list.length} de ${all.length} conta(s)`;
      ctx.root.querySelector('#recTable').innerHTML = tableHtml([{ l: 'Vencimento' }, { l: 'Cliente' }, { l: 'Descrição' }, { l: 'Valor', cls: 'num' }, { l: 'Status' }, { l: 'Recebido em' }, { l: 'Forma' }], list.map((r) => `<tr>
        <td class="nowrap">${esc(dateBR(r.dueDate))}</td>
        <td><strong>${esc(r.customer || '—')}</strong></td>
        <td>${esc(r.description || '—')}</td>
        <td class="num strong">${esc(money(r.amount))}</td>
        <td>${badge(isLate(r) ? 'vencido' : (r.status || 'pendente'))}</td>
        <td class="nowrap">${r.paidAt ? esc(dateBR(r.paidAt)) : '—'}</td>
        <td>${esc(r.method || '—')}</td>
        <td class="actions">
          ${isOpen(r) ? `<button class="icon-btn" type="button" data-act="paid" data-id="${esc(r.id)}" title="Registrar recebimento"><span class="mi">task_alt</span></button>` : (r.status === 'pago' ? `<button class="icon-btn" type="button" data-act="reopen" data-id="${esc(r.id)}" title="Reabrir (estornar baixa)"><span class="mi">undo</span></button>` : '')}
          <button class="icon-btn" type="button" data-act="whatsapp" data-id="${esc(r.id)}" title="Enviar cobrança por WhatsApp"><span class="mi">chat</span></button>
          <button class="icon-btn" type="button" data-act="edit" data-id="${esc(r.id)}" title="Editar"><span class="mi">edit</span></button>
          <button class="icon-btn danger" type="button" data-act="del" data-id="${esc(r.id)}" title="Excluir"><span class="mi">delete</span></button>
        </td>
      </tr>`).join(''), 'Nenhuma conta a receber para os filtros.', true);
    }
    function openRecForm(item) {
      const isNew = !item;
      const values = isNew ? { dueDate: todaySP(), customer: '', description: '', amount: 0, status: 'pendente', paidAt: '', method: '' } : { status: 'pendente', ...item, method: payMethodLabel(item.method) || item.method || '' };
      openForm({
        title: isNew ? 'Nova conta a receber' : 'Editar conta a receber', fields: REC_FIELDS, values, submitLabel: isNew ? 'Cadastrar conta' : 'Salvar alterações',
        onSubmit: async (out) => {
          if (!(num(out.amount) > 0)) throw new Error('Informe um valor maior que zero.');
          if (out.status === 'pago' && !out.paidAt) out.paidAt = todaySP();
          if (out.status !== 'pago') out.paidAt = '';
          const rec = isNew ? { id: uid('rec'), ...out } : { ...item, ...out };
          const list = arr('receivables');
          if (isNew) list.push(rec); else { const i = list.findIndex((x) => x.id === item.id); if (i >= 0) list[i] = rec; }
          await saveErp();
          toast(isNew ? 'Conta a receber cadastrada.' : 'Conta a receber atualizada.');
          await renderRoute();
        }
      });
    }
    paint();
    ctx.root.querySelector('#recSearch').addEventListener('input', (e) => { ui.q = e.target.value; paint(); });
    ctx.root.querySelector('#recStatus').addEventListener('change', (e) => { ui.status = e.target.value; paint(); });
    actionsEl.querySelector('[data-new-rec]').addEventListener('click', () => openRecForm(null));
    ctx.root.querySelector('#recTable').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-act]'); if (!btn) return;
      const r = arr('receivables').find((x) => x.id === btn.getAttribute('data-id')); if (!r) return;
      const act = btn.getAttribute('data-act');
      if (act === 'edit') { openRecForm(r); return; }
      try {
        if (act === 'paid') { r.status = 'pago'; r.paidAt = todaySP(); await saveErp(); toast('Recebimento registrado.'); paint(); }
        else if (act === 'reopen') { r.status = 'pendente'; r.paidAt = ''; await saveErp(); toast('Conta reaberta.'); paint(); }
        else if (act === 'whatsapp') {
          btn.disabled = true;
          try {
            const token = (state.token || localStorage.getItem('daggo_pdv_admin_token') || localStorage.getItem('daggo:pdvToken') || localStorage.getItem('daggo_admin_token') || localStorage.getItem('adminToken') || '');
            const resp = await fetch(apiBase() + '/api/finance/receivables/' + encodeURIComponent(r.id) + '/charge-whatsapp', {
              method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': token }, body: JSON.stringify({})
            });
            const out = await resp.json().catch(()=> ({}));
            if (!resp.ok) throw new Error(out?.error || 'Falha ao enviar cobrança');
            toast('Cobrança enviada pelo WhatsApp.');
          } finally { btn.disabled = false; }
        }
        else if (act === 'del') {
          const ok = await confirmDialog('Excluir conta a receber', `Excluir a conta de ${r.customer || 'cliente'} no valor de ${money(r.amount)}?`, 'Excluir'); if (!ok) return;
          const list = arr('receivables'); const i = list.findIndex((x) => x.id === r.id); if (i >= 0) list.splice(i, 1);
          await saveErp(); toast('Conta excluída.'); paint();
        }
      } catch (err) { toast(err.message || 'Erro ao salvar.', 'error'); }
    });
  }

  async function renderPagar(ctx) {
    await ensureErp();
    const ui = state.ui['finPagar'] || (state.ui['finPagar'] = { q: '', status: '' });
    const actionsEl = ctx.setActions(`<button class="btn primary" type="button" data-new-pay><span class="mi">add</span>Nova conta a pagar</button>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Controle local de contas a pagar: vencimento, fornecedor, valor e baixa do pagamento. Contas em aberto com vencimento passado aparecem como <strong>vencidas</strong>.')}
      <div id="payKpis"></div>
      <div class="card"><div class="card-body">
        <div class="toolbar">
          <div class="input-search"><span class="mi">search</span><input class="input" id="paySearch" placeholder="Buscar por fornecedor ou descrição..." value="${esc(ui.q)}" autocomplete="off"></div>
          <select class="select" id="payStatus" style="max-width:190px">${[['', 'Todos os status'], ['aberto', 'Em aberto'], ['vencido', 'Vencidos'], ['pago', 'Pagos'], ['cancelado', 'Cancelados']].map(([v, l]) => `<option value="${v}"${ui.status === v ? ' selected' : ''}>${l}</option>`).join('')}</select>
          <span class="toolbar-count" id="payCount"></span>
        </div>
        <div id="payTable"></div>
      </div></div>`;
    const isOpen = (p) => p.status !== 'pago' && p.status !== 'cancelado';
    const isLate = (p) => isOpen(p) && p.dueDate && p.dueDate < todaySP();
    function paint() {
      const all = arr('payables').slice().sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
      const q = norm(ui.q || '').trim();
      const list = all.filter((p) => {
        if (ui.status === 'aberto' && !isOpen(p)) return false;
        if (ui.status === 'vencido' && !isLate(p)) return false;
        if (['pago', 'cancelado'].includes(ui.status) && p.status !== ui.status) return false;
        if (!q) return true;
        return norm(`${p.supplier} ${p.description} ${p.status}`).includes(q);
      });
      const open = all.filter(isOpen); const late = all.filter(isLate); const paid = all.filter((p) => p.status === 'pago');
      ctx.root.querySelector('#payKpis').innerHTML = kpiGrid([
        { label: 'Em aberto', value: money(sumBy(open, (p) => p.amount)), sub: `${open.length} conta(s)`, icon: 'request_quote', tone: 'amber' },
        { label: 'Vencidos', value: money(sumBy(late, (p) => p.amount)), sub: `${late.length} conta(s) vencida(s)`, icon: 'event_busy', tone: late.length ? 'red' : 'green' },
        { label: 'Pagos', value: money(sumBy(paid, (p) => p.amount)), sub: `${paid.length} baixa(s) registrada(s)`, icon: 'task_alt', tone: 'green' },
        { label: 'Total lançado', value: money(sumBy(all, (p) => p.amount)), sub: `${all.length} conta(s) no controle`, icon: 'receipt_long', tone: 'blue' }
      ]);
      ctx.root.querySelector('#payCount').textContent = `${list.length} de ${all.length} conta(s)`;
      ctx.root.querySelector('#payTable').innerHTML = tableHtml([{ l: 'Vencimento' }, { l: 'Fornecedor' }, { l: 'Descrição' }, { l: 'Valor', cls: 'num' }, { l: 'Status' }, { l: 'Pago em' }], list.map((p) => `<tr>
        <td class="nowrap">${esc(dateBR(p.dueDate))}</td>
        <td><strong>${esc(p.supplier || '—')}</strong></td>
        <td>${esc(p.description || '—')}</td>
        <td class="num strong">${esc(money(p.amount))}</td>
        <td>${badge(isLate(p) ? 'vencido' : (p.status || 'pendente'))}</td>
        <td class="nowrap">${p.paidAt ? esc(dateBR(p.paidAt)) : '—'}</td>
        <td class="actions">
          ${isOpen(p) ? `<button class="icon-btn" type="button" data-act="paid" data-id="${esc(p.id)}" title="Registrar pagamento"><span class="mi">task_alt</span></button>` : (p.status === 'pago' ? `<button class="icon-btn" type="button" data-act="reopen" data-id="${esc(p.id)}" title="Reabrir (estornar baixa)"><span class="mi">undo</span></button>` : '')}
          <button class="icon-btn" type="button" data-act="edit" data-id="${esc(p.id)}" title="Editar"><span class="mi">edit</span></button>
          <button class="icon-btn danger" type="button" data-act="del" data-id="${esc(p.id)}" title="Excluir"><span class="mi">delete</span></button>
        </td>
      </tr>`).join(''), 'Nenhuma conta a pagar para os filtros.', true);
    }
    function openPayForm(item) {
      const isNew = !item;
      const values = isNew ? { dueDate: todaySP(), supplier: '', description: '', amount: 0, status: 'pendente', paidAt: '' } : { status: 'pendente', ...item };
      openForm({
        title: isNew ? 'Nova conta a pagar' : 'Editar conta a pagar', fields: PAY_FIELDS, values, submitLabel: isNew ? 'Cadastrar conta' : 'Salvar alterações',
        onSubmit: async (out) => {
          if (!(num(out.amount) > 0)) throw new Error('Informe um valor maior que zero.');
          if (out.status === 'pago' && !out.paidAt) out.paidAt = todaySP();
          if (out.status !== 'pago') out.paidAt = '';
          const rec = isNew ? { id: uid('pay'), ...out } : { ...item, ...out };
          const list = arr('payables');
          if (isNew) list.push(rec); else { const i = list.findIndex((x) => x.id === item.id); if (i >= 0) list[i] = rec; }
          await saveErp();
          toast(isNew ? 'Conta a pagar cadastrada.' : 'Conta a pagar atualizada.');
          await renderRoute();
        }
      });
    }
    paint();
    ctx.root.querySelector('#paySearch').addEventListener('input', (e) => { ui.q = e.target.value; paint(); });
    ctx.root.querySelector('#payStatus').addEventListener('change', (e) => { ui.status = e.target.value; paint(); });
    actionsEl.querySelector('[data-new-pay]').addEventListener('click', () => openPayForm(null));
    ctx.root.querySelector('#payTable').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-act]'); if (!btn) return;
      const p = arr('payables').find((x) => x.id === btn.getAttribute('data-id')); if (!p) return;
      const act = btn.getAttribute('data-act');
      if (act === 'edit') { openPayForm(p); return; }
      try {
        if (act === 'paid') { p.status = 'pago'; p.paidAt = todaySP(); await saveErp(); toast('Pagamento registrado.'); paint(); }
        else if (act === 'reopen') { p.status = 'pendente'; p.paidAt = ''; await saveErp(); toast('Conta reaberta.'); paint(); }
        else if (act === 'del') {
          const ok = await confirmDialog('Excluir conta a pagar', `Excluir a conta de ${p.supplier || 'fornecedor'} no valor de ${money(p.amount)}?`, 'Excluir'); if (!ok) return;
          const list = arr('payables'); const i = list.findIndex((x) => x.id === p.id); if (i >= 0) list.splice(i, 1);
          await saveErp(); toast('Conta excluída.'); paint();
        }
      } catch (err) { toast(err.message || 'Erro ao salvar.', 'error'); }
    });
  }

  // ---------- Extrato de caixa (lançamentos) ----------
  async function renderExtratoCaixa(ctx) {
    await ensureErp();
    const accounts = arr('bankAccounts');
    const movs = arr('cashMovements');
    const chips = accounts.map((a) => {
      const m = movs.filter((x) => norm(x.account || '') === norm(a.name));
      const ent = sumBy(m.filter((x) => x.type === 'entrada'), (x) => x.amount);
      const sai = sumBy(m.filter((x) => x.type === 'sada'), (x) => x.amount);
      const saldo = round2(num(a.balance) + ent - sai);
      return `<div class="stat-chip"><span class="mi">account_balance</span><div><small>${esc(a.name)}${a.bank ? ` • ${esc(a.bank)}` : ''} (${esc(a.type || 'Caixa')})</small><strong style="display:block">${esc(money(saldo))}</strong></div></div>`;
    }).join('');
    const extraHtml = `<div class="stat-strip" title="Saldo cadastrado da conta + entradas − saídas dos lançamentos abaixo">${chips || '<div class="stat-chip"><span class="mi">account_balance</span><div><small>Nenhuma conta cadastrada</small><strong style="display:block">Cadastre em Contas Bancárias</strong></div></div>'}</div>`;
    await renderCrud(ctx, {
      collection: 'cashMovements', idPrefix: 'cxa', addLabel: 'Novo lançamento',
      intro: 'Livro caixa do ERP: entradas e saídas por conta e categoria. O saldo exibido no topo soma o saldo cadastrado de cada conta (Financeiro → Auxiliares → Cadastro de contas) com as entradas menos as saídas dos lançamentos.',
      introIcon: 'account_balance_wallet',
      extraHtml,
      fields: [
        { k: 'date', l: 'Data', t: 'date', req: true },
        { k: 'type', l: 'Tipo', t: 'select', opts: [{ value: 'entrada', label: 'Entrada' }, { value: 'sada', label: 'Saída' }], req: true },
        { k: 'description', l: 'Descrição', req: true },
        { k: 'amount', l: 'Valor', t: 'money', req: true },
        { k: 'account', l: 'Conta / caixinha', t: 'select', opts: () => bankAccountOptions() },
        { k: 'category', l: 'Categoria', t: 'select', opts: () => categoryOptions() },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ],
      defaults: () => ({ date: todaySP(), type: 'entrada', account: arr('bankAccounts')[0]?.name || 'Caixa', category: arr('financeCategories')[0]?.name || '' }),
      formTitle: 'Novo lançamento de caixa', editTitle: 'Editar lançamento de caixa', formSubtitle: 'Entradas somam ao caixa; saídas subtraem.',
      beforeSave: (rec) => {
        if (!(num(rec.amount) > 0)) throw new Error('Informe um valor maior que zero.');
        rec.amount = round2(rec.amount);
        return rec;
      },
      columns: [
        { k: 'date', l: 'Data', t: 'date' },
        { k: 'type', l: 'Tipo', get: (m) => (m.type === 'entrada' ? '<span class="badge green">Entrada</span>' : '<span class="badge red">Saída</span>') },
        { k: 'description', l: 'Descrição', get: (m) => `<strong>${esc(m.description || '—')}</strong>${m.note ? `<span class="sub">${esc(m.note)}</span>` : ''}` },
        { k: 'category', l: 'Categoria' },
        { k: 'account', l: 'Conta' },
        { k: 'amount', l: 'Valor', cls: 'num', get: (m) => `<strong style="color:${m.type === 'entrada' ? 'var(--green)' : 'var(--red)'}">${m.type === 'entrada' ? '+' : '−'} ${esc(money(m.amount))}</strong>` }
      ],
      filters: [
        { k: 'type', l: 'Tipo', opts: [{ value: 'entrada', label: 'Entradas' }, { value: 'sada', label: 'Saídas' }] },
        { k: 'account', l: 'Conta', opts: () => accounts.map((a) => a.name) }
      ],
      summary: (items) => {
        const ent = sumBy(items.filter((m) => m.type === 'entrada'), (m) => m.amount);
        const sai = sumBy(items.filter((m) => m.type === 'sada'), (m) => m.amount);
        return [
          { label: 'Entradas', value: money(ent), sub: `${items.filter((m) => m.type === 'entrada').length} lançamento(s)`, icon: 'south_west', tone: 'green' },
          { label: 'Saídas', value: money(sai), sub: `${items.filter((m) => m.type === 'sada').length} lançamento(s)`, icon: 'north_east', tone: 'red' },
          { label: 'Saldo dos lançamentos', value: money(ent - sai), sub: 'entradas − saídas', icon: 'savings', tone: ent - sai < 0 ? 'red' : 'blue' },
          { label: 'Lançamentos', value: String(items.length), sub: 'registros no livro caixa', icon: 'receipt_long' }
        ];
      },
      emptyText: 'Nenhum lançamento de caixa registrado.', searchPlaceholder: 'Buscar por descrição, categoria, conta...', exportCsv: true
    });
  }

  // ---------- Conciliação de cartões ----------
  async function renderConciliacaoCartoes(ctx) {
    await ensureErp(); const sd = await getSales();
    const vendas = sd.vendas || [];
    await renderCrud(ctx, {
      collection: 'cardReconciliations', idPrefix: 'cardrec', addLabel: 'Novo registro',
      intro: 'Conferência entre as vendas recebidas em cartão e os valores liquidados pela operadora. Use <strong>Gerar das vendas</strong> para criar registros pendentes a partir das vendas dos últimos 30 dias e depois marque cada um como conciliado.',
      introIcon: 'credit_card',
      actionsHtml: `<button class="btn" type="button" data-custom-action><span class="mi">auto_awesome</span>Gerar das vendas (30 dias)</button>`,
      onAction: async (helper) => {
        const today = todaySP();
        const fromD = new Date(); fromD.setDate(fromD.getDate() - 29);
        const from = spDay(fromD.toISOString());
        const map = new Map();
        for (const s of vendas) {
          const cardPays = (Array.isArray(s.pagamentos) && s.pagamentos.length ? s.pagamentos : [{ metodo: s.pagamento, valor: s.total }])
            .filter((p) => ['cartao_credito', 'cartao_debito'].includes(p.metodo));
          if (!cardPays.length) continue;
          const day = spDay(s.criadoEm);
          if (!day || day < from || day > today) continue;
          for (const cp of cardPays) {
            const val = num(cp.valor);
            if (val <= 0) continue;
            const card = cp.metodo === 'cartao_credito' ? 'Cartão de crédito' : 'Cartão de débito';
            const key = `${day}|${card}`;
            const prev = map.get(key) || { date: day, card, gross: 0, count: 0 };
            prev.gross = round2(prev.gross + val); prev.count += 1;
            map.set(key, prev);
          }
        }
        if (!map.size) { toast('Nenhuma venda em cartão nos últimos 30 dias.', 'info'); return; }
        const existing = new Set(arr('cardReconciliations').map((r) => `${r.date}|${norm(r.card)}`));
        let added = 0;
        for (const g of map.values()) {
          if (existing.has(`${g.date}|${norm(g.card)}`)) continue;
          const pm = arr('paymentMethods').find((m) => norm(m.name) === norm(g.card)) || arr('paymentMethods').find((m) => (g.card.includes('crédito') ? m.type === 'cartao_credito' : m.type === 'cartao_debito'));
          const feePct = num(pm.feePct);
          const fees = round2(g.gross * feePct / 100);
          arr('cardReconciliations').push({ id: uid('cardrec'), date: g.date, card: g.card, gross: g.gross, fees, net: round2(g.gross - fees), status: 'pendente' });
          added++;
        }
        if (!added) { toast('Os dias com vendas em cartão já possuem registro de conciliação.', 'info'); return; }
        await helper.persist();
        toast(`${added} registro(s) de conciliação gerado(s) a partir das vendas.`);
        await helper.refresh();
      },
      fields: [
        { k: 'date', l: 'Data da venda / recebível', t: 'date', req: true },
        { k: 'card', l: 'Cartão / operadora', t: 'select', opts: ['Cartão de crédito', 'Cartão de débito', 'Outro'], req: true },
        { k: 'gross', l: 'Valor bruto vendido', t: 'money', req: true },
        { k: 'fees', l: 'Taxas descontadas', t: 'money' },
        { k: 'net', l: 'Valor líquido a receber', t: 'money', help: 'Se ficar 0, será calculado como bruto − taxas.' },
        { k: 'status', l: 'Status', t: 'select', opts: ['pendente', 'conciliado', 'divergente'] }
      ],
      defaults: () => ({ date: todaySP(), card: 'Cartão de crédito', gross: 0, fees: 0, net: 0, status: 'pendente' }),
      formTitle: 'Novo registro de conciliação', editTitle: 'Editar conciliação', formSubtitle: 'Compare o valor bruto vendido com o líquido informado pela operadora.',
      beforeSave: (rec) => {
        if (!(num(rec.gross) >= 0)) throw new Error('Valor bruto inválido.');
        if (!num(rec.net)) rec.net = round2(num(rec.gross) - num(rec.fees));
        return rec;
      },
      columns: [
        { k: 'date', l: 'Data', t: 'date' },
        { k: 'card', l: 'Cartão', strong: true },
        { k: 'gross', l: 'Bruto', t: 'money', cls: 'num' },
        { k: 'fees', l: 'Taxas', t: 'money', cls: 'num' },
        { k: 'net', l: 'Líquido', t: 'money', cls: 'num' },
        { k: 'status', l: 'Status', t: 'badge' }
      ],
      rowExtra: [{ icon: 'task_alt', title: 'Marcar como conciliado', show: (r) => r.status !== 'conciliado', onClick: async (r, helper) => { r.status = 'conciliado'; await helper.persist(); helper.toast('Registro conciliado.'); await helper.refresh(); } }],
      summary: (items) => {
        const pend = items.filter((r) => r.status !== 'conciliado');
        return [
          { label: 'Bruto conciliado', value: money(sumBy(items.filter((r) => r.status === 'conciliado'), (r) => r.gross)), sub: `${items.filter((r) => r.status === 'conciliado').length} registro(s) conciliado(s)`, icon: 'task_alt', tone: 'green' },
          { label: 'Pendente de conciliação', value: money(sumBy(pend, (r) => r.net)), sub: `${pend.length} registro(s)`, icon: 'pending_actions', tone: 'amber' },
          { label: 'Taxas', value: money(sumBy(items, (r) => r.fees)), sub: 'descontadas pelas operadoras', icon: 'percent', tone: 'red' },
          { label: 'Registros', value: String(items.length), sub: 'controle local', icon: 'credit_card', tone: 'blue' }
        ];
      },
      emptyText: 'Nenhum registro de conciliação de cartões.', exportCsv: true, searchPlaceholder: 'Buscar por cartão ou status...'
    });
  }

  // ---------- Documentos fiscais emitidos (registro local) ----------
  async function renderFiscalDocs(ctx) {
    await ensureErp();
    const ui = state.ui['fiscalDocs'] || (state.ui['fiscalDocs'] = { q: '', kind: '' });
    ctx.setActions(`<a class="btn ghost" href="#/vendas-nfce"><span class="mi">note_add</span>Pedido NFC-e</a><a class="btn primary" href="#/vendas-nfe"><span class="mi">receipt_long</span>Emitir em vendas</a>`);
    ctx.root.innerHTML = `${hintHtml('info', 'Documentos fiscais registrados localmente (numeração, série, venda de origem e status). Nenhum documento é transmitido à SEFAZ: a emissão oficial depende de certificado digital e integração fiscal habilitada.')}
      <div id="fdKpis"></div>
      <div class="card"><div class="card-body">
        <div class="toolbar">
          <div class="input-search"><span class="mi">search</span><input class="input" id="fdSearch" placeholder="Buscar por cliente, venda, número..." value="${esc(ui.q)}" autocomplete="off"></div>
          <select class="select" id="fdKind" style="max-width:170px"><option value="">Todos os tipos</option>${['NFC-e', 'NF-e'].map((k) => `<option value="${k}"${ui.kind === k ? ' selected' : ''}>${k}</option>`).join('')}</select>
          <span class="toolbar-count" id="fdCount"></span>
        </div>
        <div id="fdTable"></div>
      </div></div>`;
    function paint() {
      const all = arr('fiscalDocs').slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.id).localeCompare(String(a.id)));
      const q = norm(ui.q || '').trim();
      const list = all.filter((d) => {
        if (ui.kind && d.kind !== ui.kind) return false;
        if (!q) return true;
        return norm(`${d.kind} ${d.number} ${d.series} ${d.customer} ${d.saleId} ${d.status} ${d.note}`).includes(q);
      });
      const pend = all.filter((d) => /pendente/i.test(d.status || ''));
      ctx.root.querySelector('#fdKpis').innerHTML = kpiGrid([
        { label: 'Documentos registrados', value: String(all.length), sub: `${all.filter((d) => d.kind === 'NFC-e').length} NFC-e • ${all.filter((d) => d.kind === 'NF-e').length} NF-e`, icon: 'receipt_long', tone: 'dark' },
        { label: 'Valor registrado', value: money(sumBy(all.filter((d) => d.status !== 'cancelada'), (d) => d.total)), sub: 'documentos não cancelados', icon: 'payments', tone: 'green' },
        { label: 'Pendentes de transmissão', value: String(pend.length), sub: 'registro local, sem envio à SEFAZ', icon: 'hourglass_top', tone: pend.length ? 'amber' : 'blue' },
        { label: 'Cancelados', value: String(all.filter((d) => d.status === 'cancelada').length), sub: 'cancelados no controle local', icon: 'cancel', tone: 'red' }
      ]);
      ctx.root.querySelector('#fdCount').textContent = `${list.length} de ${all.length} documento(s)`;
      ctx.root.querySelector('#fdTable').innerHTML = tableHtml([{ l: 'Tipo' }, { l: 'Número' }, { l: 'Série' }, { l: 'Data' }, { l: 'Cliente' }, { l: 'Venda' }, { l: 'Valor', cls: 'num' }, { l: 'Status' }], list.map((d) => `<tr>
        <td>${badge(d.kind || '—')}</td>
        <td class="nowrap"><strong>${esc(d.number || '—')}</strong></td>
        <td>${esc(d.series || '—')}</td>
        <td class="nowrap">${esc(dateBR(d.date))}</td>
        <td>${esc(d.customer || '—')}</td>
        <td class="nowrap">${esc(d.saleId || '—')}</td>
        <td class="num strong">${esc(money(d.total))}</td>
        <td>${badge(d.status || 'pendente')}${d.note ? `<span class="sub">${esc(String(d.note).slice(0, 60))}${String(d.note).length > 60 ? '…' : ''}</span>` : ''}</td>
        <td class="actions">
          ${!/autorizad|emitid/i.test(String(d.status||'')) ? `<button class="icon-btn" type="button" data-act="autorizar" data-id="${esc(d.id)}" title="Marcar como autorizada"><span class="mi">check_circle</span></button>` : ''}
          ${d.status !== 'cancelada' ? `<button class="icon-btn" type="button" data-act="cancel" data-id="${esc(d.id)}" title="Cancelar registro (local)"><span class="mi">cancel</span></button>` : ''}
          <button class="icon-btn" type="button" data-act="sale" data-id="${esc(d.id)}" title="Abrir venda de origem"><span class="mi">open_in_new</span></button>
          <button class="icon-btn danger" type="button" data-act="del" data-id="${esc(d.id)}" title="Excluir registro"><span class="mi">delete</span></button>
        </td>
      </tr>`).join(''), 'Nenhum documento fiscal registrado. Emita um documento a partir das telas Pedido NFC-e ou NF-e.', true);
    }
    paint();
    ctx.root.querySelector('#fdSearch').addEventListener('input', (e) => { ui.q = e.target.value; paint(); });
    ctx.root.querySelector('#fdKind').addEventListener('change', (e) => { ui.kind = e.target.value; paint(); });
    ctx.root.querySelector('#fdTable').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-act]'); if (!btn) return;
      const d = arr('fiscalDocs').find((x) => x.id === btn.getAttribute('data-id')); if (!d) return;
      const act = btn.getAttribute('data-act');
      try {
        if (act === 'autorizar') {
          d.status = 'autorizada';
          d.note = `Autorizada em ${dateBR(todaySP())}. ${d.note || ''}`.trim();

          // cria entrega automaticamente ao autorizar
          try {
            const deliveries = arr('deliveries');
            const sid = String(d.saleId || '').trim();
            const exists = deliveries.some(x => sid && String(x.saleId||'') === sid);
            if (!exists) {
              let sale = null;
              if (sid) {
                try {
                  const sd = await getSales();
                  sale = (Array.isArray(sd) ? sd : (sd?.vendas || [])).find(s => String(s.id) === sid) || null;
                } catch {}
              }
              const ps = arr('preSales').find(p => String(p.saleId||'')===sid || String(p.id||'')===sid) || null;
              const saleCli = (sale && sale.cliente && typeof sale.cliente === 'object') ? sale.cliente : {};
              const saleCliName = typeof sale?.cliente === 'string' ? sale.cliente : (saleCli.nome || '');
              let customers = [];
              try { customers = await getCustomers(); } catch {}
              const customerName = String(d.customer || saleCliName || ps?.customer || 'Cliente').trim() || 'Cliente';
              const rawPhone = String(saleCli.telefone || ps?.phone || '').trim();
              const phoneDigits = rawPhone.replace(/\D/g, '');
              const found = customers.find((c) => phoneDigits && String(c?.telefone || c?.phone || '').replace(/\D/g, '') === phoneDigits)
                || customers.find((c) => norm(c?.nome || c?.name || '') === norm(customerName));
              const address = String(found?.endereco || found?.address || [found?.logradouro, found?.numero, found?.bairro, found?.cidade].filter(Boolean).join(', ') || '').trim();
              const city = String(found?.cidade || found?.city || '').trim();
              const items = Array.isArray(sale?.itens) ? sale.itens : (Array.isArray(ps?.items) ? ps.items : []);
              deliveries.unshift({
                id: `dlv-${Date.now().toString(36)}${Math.random().toString(36).slice(2,8)}`,
                saleId: sid || '',
                customer: customerName,
                customerName,
                phone: String(found?.telefone || found?.phone || rawPhone || '').trim(),
                address,
                city,
                status: 'preparando',
                createdAt: new Date().toISOString(),
                origin: 'nf-autorizada',
                total: Number(d.total || sale?.total || ps?.total || 0),
                items: items.map(it => ({ name: it.name || it.nome, qty: it.qty || it.qtd, code: it.code || '' }))
              });
            }
          } catch {}

          await saveErp(); toast('NF-e autorizada e entrega criada.'); paint();
        } else if (act === 'cancel') {
          const ok = await confirmDialog('Cancelar documento fiscal', `Cancelar localmente o registro da ${d.kind} nº ${d.number || '—'}? Nenhum evento é enviado à SEFAZ.`, 'Cancelar registro', false); if (!ok) return;
          d.status = 'cancelada'; d.note = `Cancelado localmente em ${dateBR(todaySP())}. ${d.note || ''}`.trim();
          await saveErp(); toast('Documento cancelado no controle local.'); paint();
        } else if (act === 'del') {
          const ok = await confirmDialog('Excluir documento fiscal', `Excluir o registro local da ${d.kind} nº ${d.number || '—'}?`, 'Excluir'); if (!ok) return;
          const list = arr('fiscalDocs'); const i = list.findIndex((x) => x.id === d.id); if (i >= 0) list.splice(i, 1);
          await saveErp(); toast('Registro excluído.'); paint();
        } else if (act === 'sale') {
          if (!d.saleId) { toast('Documento sem venda vinculada.', 'info'); return; }
          const sd = await getSales(); const sale = (sd.vendas || []).find((s) => s.id === d.saleId);
          if (sale) openSaleModal(sale); else toast('Venda de origem não encontrada.', 'info');
        }
      } catch (err) { toast(err.message || 'Erro ao atualizar documento.', 'error'); }
    });
  }

  // ============================================================
  // Pessoas / produtos / estoque / vendas / financeiro — cadastros CRUD
  // ============================================================
  function classOptions() { return arr('customerClasses').filter((c) => c.active !== false).map((c) => c.name); }
  function bankAccountOptions() { return arr('bankAccounts').map((a) => a.name); }
  function categoryOptions() { return arr('financeCategories').map((c) => c.name); }
  function supplierOptions() { return arr('suppliers').map((s) => s.name); }
  function osStatusOptions() { const l = arr('osStatuses').map((x) => x.name).filter(Boolean); return l.length ? l : ['Aberta', 'Em andamento', 'Concluída', 'Cancelada']; }
  function userNameOptions() { return arr('users').map((u) => u.name); }
  function colorBadge(color) { const c = String(color || '').trim(); return c ? `<span class="badge ${esc(c === 'orange' ? 'orange' : c)}">${esc(c)}</span>` : '—'; }

  const PRICE_TABLE_TYPES = [{ value: 'percentual', label: 'Acréscimo percentual' }, { value: 'desconto', label: 'Desconto percentual' }, { value: 'margem', label: 'Margem sobre o custo' }];

  const OS_CRUD = {
    collection: 'serviceOrders', idPrefix: 'os', addLabel: 'Nova ordem de serviço',
    intro: 'Ordens de serviço com cliente, descrição do serviço, técnico responsável, valor e situação. O status é escolhido entre as situações cadastradas em <strong>Situação de OS</strong>.',
    introIcon: 'build_circle',
    fields: [
      { k: 'date', l: 'Data de abertura', t: 'date', req: true },
      { k: 'customer', l: 'Cliente', req: true },
      { k: 'description', l: 'Descrição do serviço', t: 'textarea', full: true, req: true },
      { k: 'status', l: 'Situação', t: 'select', opts: () => osStatusOptions(), req: true },
      { k: 'technician', l: 'Técnico responsável' },
      { k: 'total', l: 'Valor do serviço', t: 'money' }
    ],
    defaults: () => ({ date: todaySP(), status: osStatusOptions()[0] || 'Aberta', total: 0 }),
    formTitle: 'Nova ordem de serviço', editTitle: 'Editar ordem de serviço', formSubtitle: 'Registro local da OS. A emissão de NFS-e depende de integração fiscal configurada.',
    columns: [
      { k: 'date', l: 'Data', t: 'date' },
      { k: 'customer', l: 'Cliente', strong: true },
      { k: 'description', l: 'Serviço' },
      { k: 'technician', l: 'Técnico' },
      { k: 'total', l: 'Valor', t: 'money', cls: 'num' },
      { k: 'status', l: 'Situação', t: 'badge' }
    ],
    filters: [{ k: 'status', l: 'Situação', opts: () => osStatusOptions() }],
    searchKeys: ['customer', 'description', 'technician', 'status'],
    summary: (items) => {
      const abertas = items.filter((o) => !/conclu|cancel/i.test(norm(o.status || '')));
      return [
        { label: 'Ordens de serviço', value: String(items.length), sub: `${abertas.length} em aberto`, icon: 'build_circle', tone: 'dark' },
        { label: 'Em aberto', value: String(abertas.length), sub: 'não concluídas nem canceladas', icon: 'pending_actions', tone: abertas.length ? 'amber' : 'green' },
        { label: 'Valor total', value: money(sumBy(items, (o) => o.total)), sub: 'somatório das OS', icon: 'payments', tone: 'blue' }
      ];
    },
    exportCsv: true, emptyText: 'Nenhuma ordem de serviço cadastrada.', searchPlaceholder: 'Buscar por cliente, serviço, técnico...'
  };
  const OS_STATUS_CRUD = {
    collection: 'osStatuses', idPrefix: 'ost', addLabel: 'Nova situação',
    intro: 'Situações disponíveis para as ordens de serviço (ex.: Aberta, Em andamento, Concluída, Cancelada). A cor define o destaque visual.',
    introIcon: 'label',
    fields: [
      { k: 'name', l: 'Nome da situação', req: true },
      { k: 'color', l: 'Cor', t: 'select', opts: ['amber', 'blue', 'green', 'red', 'orange'] },
      { k: 'active', l: 'Ativa', t: 'check', def: true }
    ],
    defaults: () => ({ color: 'amber', active: true }),
    columns: [
      { k: 'name', l: 'Situação', strong: true },
      { k: 'color', l: 'Cor', get: (x) => colorBadge(x.color) },
      { k: 'active', l: 'Ativa', t: 'bool' }
    ],
    exportCsv: true, emptyText: 'Nenhuma situação de OS cadastrada.'
  };

  // Campos comuns de cadastro completo de pessoas (entregador e vendedor)
  const PERSON_FIELDS = () => [
    { k: '_secPerson', l: 'Dados pessoais', t: 'section', icon: 'person' },
    { k: 'name', l: 'Nome completo', req: true },
    { k: 'cpf', l: 'CPF' },
    { k: 'rg', l: 'RG' },
    { k: 'birthDate', l: 'Data de nascimento', t: 'date' },
    { k: 'phone', l: 'Telefone / WhatsApp' },
    { k: 'email', l: 'E-mail', t: 'email' },
    { k: '_secAddress', l: 'Endereço', t: 'section', icon: 'location_on' },
    { k: 'cep', l: 'CEP' },
    { k: 'address', l: 'Rua / Avenida', full: true },
    { k: 'number', l: 'Número' },
    { k: 'complement', l: 'Complemento' },
    { k: 'neighborhood', l: 'Bairro' },
    { k: 'city', l: 'Cidade' },
    { k: 'state', l: 'UF', ph: 'Ex.: SP' }
  ];
  const SHIFT_OPTS = () => arr('shifts').filter((s) => s.active !== false).map((s) => s.name);

  const CRUD_SCREENS = {
    // ---------- Pessoas ----------
    fornecedores: {
      collection: 'suppliers', idPrefix: 'sup', addLabel: 'Novo fornecedor',
      intro: 'Cadastro de fornecedor (modelo completo). Aqui você pode registrar fornecedor de produto/serviço/transporte e também marcar como cliente/funcionário.',
      introIcon: 'local_shipping',
      formIntro: '<div class="hint" style="margin:0 0 12px 0"><span class="mi">info</span><div>Aqui voc? pode tornar o seu fornecedor tamb?m como cliente e/ou funcion?rio.</div></div>',
      fields: [
        { k: '_secTipoPessoa', l: 'Tipo de pessoa', t: 'section', icon: 'badge', desc: 'Aqui voc? pode tornar o seu fornecedor tamb?m como cliente e/ou funcion?rio.' },
        { k: 'fornecedorProduto', l: 'Fornecedor de produto', cl:'Sim', t: 'check', def: true },
        { k: 'fornecedorServico', l: 'Fornecedor de serviço', cl:'Sim', t: 'check', def: false },
        { k: 'fornecedorTransporte', l: 'Fornecedor de transporte', cl:'Sim', t: 'check', def: false },
        { k: 'tambemCliente', l: 'Cliente', cl:'Sim', t: 'check', def: false },
        { k: 'tambemFuncionario', l: 'Funcionário', cl:'Sim', t: 'check', def: false },

        { k: '_secInfo', l: 'Informações gerais', t: 'section', icon: 'person' },
        { k: 'codigo', l: 'Código', ph:'Código (opcional)' },
        { k: 'tipoFornecedor', l: 'Tipo de fornecedor', t:'select', opts:['Pessoa física','Pessoa jurídica'] },
        { k: 'doc', l: 'CPF / CNPJ', ph:'Somente números' },
        { k: 'active', l: 'Situação', cl:'Ativo', t: 'check', def: true },
        { k: 'name', l: 'Nome / Razão social', req: true },
        { k: 'apelido', l: 'Apelido / Nome fantasia' },
        { k: 'dataNascimento', l: 'Data de nascimento', t:'date' },
        { k: 'rg', l: 'RG' },
        { k: 'cnh', l: 'CNH' },
        { k: 'tipoTel', l: 'Tipo tel.', t:'select', opts:['Celular','Comercial','Residencial','WhatsApp'] },
        { k: 'phone', l: 'Telefone', ph:'Somente números' },
        { k: 'email', l: 'E-mail' },
        { k: 'contato', l: 'Contato' },

        { k: '_secEnd', l: 'Endereço (opcional)', t: 'section', icon: 'location_on' },
        { k: 'cep', l: 'CEP' },
        { k: 'address', l: 'Endereço' },
        { k: 'number', l: 'Número' },
        { k: 'complement', l: 'Complemento' },
        { k: 'neighborhood', l: 'Bairro' },
        { k: 'city', l: 'Cidade' },
        { k: 'state', l: 'UF' },

        { k: '_secObs', l: 'Anotações (opcional)', t: 'section', icon: 'notes' },
        { k: 'obs', l: 'Anotações', t: 'textarea', full: true }
      ],
      defaults: () => ({ active: true, tipoFornecedor:'Pessoa física', tipoTel:'Celular', fornecedorProduto:true, fornecedorServico:false, fornecedorTransporte:false, tambemCliente:false, tambemFuncionario:false }),
      columns: [
        { k: 'name', l: 'Fornecedor', strong: true },
        { k: 'doc', l: 'CPF/CNPJ' },
        { k: 'phone', l: 'Telefone' },
        { k: 'email', l: 'E-mail' },
        { k: 'city', l: 'Cidade' },
        { k: 'active', l: 'Ativo', t: 'bool' }
      ],
      searchKeys: ['name', 'doc', 'phone', 'email', 'city', 'obs', 'apelido', 'contato', 'codigo'],
      exportCsv: true, emptyText: 'Nenhum fornecedor cadastrado.', searchPlaceholder: 'Buscar por nome, documento, cidade...'
    },
    entregadores: {
      collection: 'drivers', idPrefix: 'drv', addLabel: 'Novo entregador',
      intro: 'Cadastre cada entregador com um <strong>código próprio</strong> para entrar no app <a href="entregador.html" target="_blank" rel="noopener"><strong>Daggo Entregas</strong></a>. Deixe o código vazio para gerar automaticamente; depois copie e envie ao entregador. Desmarque <strong>Ativo</strong> para bloquear o acesso.',
      introIcon: 'delivery_dining',
      fields: [
        ...PERSON_FIELDS(),
        { k: '_secDriver', l: 'CNH, veículo e trabalho', t: 'section', icon: 'local_shipping' },
        { k: 'cnh', l: 'Número da CNH' },
        { k: 'cnhCategory', l: 'Categoria CNH', t: 'select', opts: ['A', 'B', 'AB', 'C', 'D', 'E'] },
        { k: 'cnhExpiry', l: 'Validade da CNH', t: 'date' },
        { k: 'vehicle', l: 'Tipo de veículo', ph: 'Ex.: Moto, Van, Fiorino, Carro' },
        { k: 'vehicleModel', l: 'Modelo do veículo' },
        { k: 'plate', l: 'Placa' },
        { k: 'shift', l: 'Turno', t: 'select', opts: SHIFT_OPTS },
        { k: 'hireDate', l: 'Data de admissão', t: 'date' },
        { k: 'obs', l: 'Observações', t: 'textarea', full: true },
        { k: '_secAccess', l: 'Acesso ao app Daggo Entregas', t: 'section', icon: 'key' },
        { k: 'accessCode', l: 'Código de acesso ao app', ph: 'Vazio = gerar automaticamente', help: 'Código usado no login do app Daggo Entregas. Copie na tabela e envie ao entregador.' },
        { k: 'active', l: 'Ativo', cl: 'Ativo (permite entrar no app)', t: 'check', def: true }
      ],
      defaults: () => ({ active: true, accessCode: '' }),
      beforeSave: (rec) => {
        const list = arr('drivers');
        rec.name = String(rec.name || '').trim();
        if (!rec.name) throw new Error('Informe o nome do entregador.');
        rec.cpf = String(rec.cpf || '').trim();
        if (rec.cpf && list.some((x) => x.id !== rec.id && String(x.cpf || '').trim() === rec.cpf)) {
          throw new Error(`Já existe um entregador com o CPF ${rec.cpf}.`);
        }
        rec.accessCode = String(rec.accessCode || '').trim();
        if (!rec.accessCode) rec.accessCode = genAccessCode('ENT', list.filter((x) => x.id !== rec.id));
        if (list.some((x) => x.id !== rec.id && String(x.accessCode || '').trim() === rec.accessCode)) {
          throw new Error(`O código "${rec.accessCode}" já está em uso por outro entregador.`);
        }
        return rec;
      },
      columns: [
        { k: 'name', l: 'Entregador', strong: true },
        { k: 'accessCode', l: 'Código do app', get: accessCodeCell },
        { k: 'phone', l: 'Telefone' },
        { k: 'vehicle', l: 'Veículo' },
        { k: 'plate', l: 'Placa' },
        { k: 'city', l: 'Cidade' },
        { k: 'active', l: 'Ativo', t: 'bool' }
      ],
      filters: [{ k: 'active', l: 'Ativo', opts: [{ value: 'true', label: 'Ativos' }, { value: 'false', label: 'Inativos' }] }],
      rowExtra: [
        {
          icon: (item) => item.active === false ? 'lock_open' : 'block',
          title: (item) => item.active === false ? 'Desbloquear acesso' : 'Bloquear acesso',
          className: (item) => item.active === false ? '' : 'warn',
          onClick: async (item, helper) => {
            item.active = item.active === false ? true : false;
            await helper.persist();
            helper.toast(item.active ? 'Acesso desbloqueado.' : 'Acesso bloqueado.', 'success');
            await helper.refresh();
          }
        }
      ],
      searchKeys: ['name', 'cpf', 'rg', 'phone', 'email', 'cep', 'address', 'neighborhood', 'city', 'state', 'cnh', 'vehicle', 'vehicleModel', 'plate', 'shift', 'accessCode', 'obs'],
      exportCsv: true, emptyText: 'Nenhum entregador cadastrado.', searchPlaceholder: 'Buscar por nome, CPF, telefone, veículo, placa ou código...'
    },
    vendedores: {
      collection: 'sellers', idPrefix: 'sel', addLabel: 'Novo vendedor',
      intro: 'Cadastre cada vendedor com um <strong>código próprio</strong> para entrar no app <a href="pdv.html" target="_blank" rel="noopener"><strong>Daggo PDV</strong></a>. O nome cadastrado é o que aparece nas vendas e nos relatórios. Deixe o código vazio para gerar automaticamente.',
      introIcon: 'badge',
      fields: [
        ...PERSON_FIELDS(),
        { k: 'obs', l: 'Observações', t: 'textarea', full: true },
        { k: '_secAccess', l: 'Acesso ao app Daggo PDV', t: 'section', icon: 'key' },
        { k: 'accessCode', l: 'Código de acesso ao PDV', ph: 'Vazio = gerar automaticamente', help: 'Código usado no login do app Daggo PDV. Copie na tabela e envie ao vendedor.' },
        { k: 'active', l: 'Ativo', cl: 'Ativo (permite entrar no PDV)', t: 'check', def: true }
      ],
      defaults: () => ({ active: true, accessCode: '' }),
      beforeSave: (rec) => {
        const list = arr('sellers');
        rec.name = String(rec.name || '').trim();
        if (!rec.name) throw new Error('Informe o nome do vendedor.');
        if (list.some((x) => x.id !== rec.id && norm(x.name) === norm(rec.name))) {
          throw new Error(`Já existe um vendedor com o nome "${rec.name}".`);
        }
        rec.cpf = String(rec.cpf || '').trim();
        if (rec.cpf && list.some((x) => x.id !== rec.id && String(x.cpf || '').trim() === rec.cpf)) {
          throw new Error(`Já existe um vendedor com o CPF ${rec.cpf}.`);
        }
        rec.accessCode = String(rec.accessCode || '').trim();
        if (!rec.accessCode) rec.accessCode = genAccessCode('VND', list.filter((x) => x.id !== rec.id));
        if (list.some((x) => x.id !== rec.id && String(x.accessCode || '').trim() === rec.accessCode)) {
          throw new Error(`O código "${rec.accessCode}" já está em uso por outro vendedor.`);
        }
        return rec;
      },
      columns: [
        { k: 'name', l: 'Vendedor', strong: true },
        { k: 'accessCode', l: 'Código do PDV', get: accessCodeCell },
        { k: 'phone', l: 'Telefone' },
        { k: 'email', l: 'E-mail' },
        { k: 'city', l: 'Cidade' },
        { k: 'active', l: 'Ativo', t: 'bool' }
      ],
      filters: [{ k: 'active', l: 'Ativo', opts: [{ value: 'true', label: 'Ativos' }, { value: 'false', label: 'Inativos' }] }],
      rowExtra: [
        {
          icon: (item) => item.active === false ? 'lock_open' : 'block',
          title: (item) => item.active === false ? 'Desbloquear acesso' : 'Bloquear acesso',
          className: (item) => item.active === false ? '' : 'warn',
          onClick: async (item, helper) => {
            item.active = item.active === false ? true : false;
            await helper.persist();
            helper.toast(item.active ? 'Acesso desbloqueado.' : 'Acesso bloqueado.', 'success');
            await helper.refresh();
          }
        }
      ],
      searchKeys: ['name', 'cpf', 'rg', 'phone', 'email', 'cep', 'address', 'neighborhood', 'city', 'state', 'accessCode', 'obs'],
      exportCsv: true, emptyText: 'Nenhum vendedor cadastrado.', searchPlaceholder: 'Buscar por nome, CPF, telefone, cidade ou código...'
    },
    'clientes-classificacoes': {
      collection: 'customerClasses', idPrefix: 'cc', addLabel: 'Nova classificação',
      intro: 'Classificações de cliente (ex.: Varejo, Atacado, VIP) com tolerância de dias, bloqueio por dívida vencida e desconto padrão.',
      introIcon: 'groups',
      fields: [
        { k: 'name', l: 'Nome da classificação', req: true },
        { k: 'toleranceDays', l: 'Tolerância (dias)', t: 'number' },
        { k: 'blockOverdue', l: 'Bloquear cliente com dívida vencida', t: 'check', def: true },
        { k: 'discountPct', l: 'Desconto padrão (%)', t: 'number' },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ toleranceDays: 0, blockOverdue: true, discountPct: 0, active: true }),
      columns: [
        { k: 'name', l: 'Classificação', strong: true },
        { k: 'toleranceDays', l: 'Tolerância (dias)', t: 'num', cls: 'num' },
        { k: 'blockOverdue', l: 'Bloqueia vencidos', t: 'bool' },
        { k: 'discountPct', l: 'Desconto', t: 'pct', cls: 'num' },
        { k: 'active', l: 'Ativa', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhuma classificação de cliente cadastrada.'
    },
    usuarios: {
      collection: 'users', idPrefix: 'usr', addLabel: 'Novo usuário',
      intro: 'Usuários do sistema com perfil, PIN de acesso, permissões e turnos. Gerencie pelo cadastro completo (estilo ficha).',
      introIcon: 'manage_accounts',
      fields: [
        { k: 'name', l: 'Nome', req: true },
        { k: 'role', l: 'Perfil', t: 'select', opts: [{ value: 'admin', label: 'Administrador' }, { value: 'gerente', label: 'Gerente' }, { value: 'vendedor', label: 'Vendedor' }, { value: 'caixa', label: 'Caixa / operador de PDV' }, { value: 'usuario', label: 'Usuário' }], req: true },
        { k: 'pin', l: 'PIN / senha', ph: 'Opcional' },
        { k: 'permissions', l: 'Permissões', t: 'csv', ph: 'pdv, vendas, financeiro, relatorios (ou *)' },
        { k: 'shifts', l: 'Turnos', t: 'csv', ph: 'Ex.: Turno livre' },
        { k: 'production', l: 'Produção', t: 'check' },
        { k: 'active', l: 'Ativo', t: 'check', def: true }
      ],
      defaults: () => ({ role: 'usuario', permissions: ['pdv'], shifts: [], active: true, production: false, accessCode: '' }),
      columns: [
        { k: 'name', l: 'Usuário', strong: true },
        { k: 'role', l: 'Perfil', t: 'badge' },
        { k: 'permissions', l: 'Permissões', get: (u) => esc((u.permissions || []).join(', ') || '?') },
        { k: 'shifts', l: 'Turnos', get: (u) => esc((u.shifts || []).join(', ') || '?') },
        { k: 'production', l: 'Produção', get: (u) => u.production ? '<span class="badge green">Sim</span>' : '<span class="badge">Não</span>' },
        { k: 'accessCode', l: 'Código Produção', get: (u) => u.production ? accessCodeCell(u) : '<span class="badge">—</span>' },
        { k: 'active', l: 'Ativo', t: 'bool' }
      ],
      filters: [{ k: 'role', l: 'Perfil', opts: ['admin', 'gerente', 'vendedor', 'caixa', 'usuario'] }, { k: 'production', l: 'Produção', opts: [{ value: 'true', label: 'Com Produção' }, { value: 'false', label: 'Sem Produção' }] }, { k: 'active', l: 'Ativo', opts: [{ value: 'true', label: 'Ativos' }, { value: 'false', label: 'Inativos' }] }],
      searchKeys: ['name', 'role', 'accessCode', (u) => (u.permissions || []).join(' '), (u) => (u.shifts || []).join(' ')],
      exportCsv: true, emptyText: 'Nenhum usuário cadastrado.',
      rowExtra: [
        {
          icon: (item) => item.active === false ? 'lock_open' : 'block',
          title: (item) => item.active === false ? 'Desbloquear acesso' : 'Bloquear acesso',
          className: (item) => item.active === false ? '' : 'warn',
          onClick: async (item, helper) => {
            item.active = item.active === false ? true : false;
            await helper.persist();
            helper.toast(item.active ? 'Usu?rio desbloqueado.' : 'Usu?rio bloqueado.', 'success');
            await helper.refresh();
          }
        }
      ],
      onNew: () => openUserForm(null),
      onEdit: (item) => openUserForm(item)
    },
    'usuarios-grupos': {
      collection: 'accessGroups', idPrefix: 'ag', addLabel: 'Novo grupo de acesso',
      intro: 'Grupos de acesso com conjunto de permissões (lista separada por vírgula; use <code>*</code> para tudo).',
      introIcon: 'admin_panel_settings',
      fields: [
        { k: 'name', l: 'Nome do grupo', req: true },
        { k: 'description', l: 'Descrição' },
        { k: 'permissions', l: 'Permissões', t: 'csv', ph: 'pdv, vendas, financeiro...' },
        { k: 'active', l: 'Ativo', t: 'check', def: true }
      ],
      defaults: () => ({ permissions: ['pdv'], active: true }),
      columns: [
        { k: 'name', l: 'Grupo', strong: true },
        { k: 'description', l: 'Descrição' },
        { k: 'permissions', l: 'Permissões', get: (g) => esc((g.permissions || []).join(', ') || '—') },
        { k: 'active', l: 'Ativo', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhum grupo de acesso cadastrado.'
    },
    'usuarios-turnos': {
      collection: 'shifts', idPrefix: 'sh', addLabel: 'Novo turno',
      intro: 'Turnos de trabalho com horário de início/fim, dias e usuário responsável.',
      introIcon: 'schedule',
      fields: [
        { k: 'name', l: 'Nome do turno', req: true },
        { k: 'start', l: 'Início', t: 'time' },
        { k: 'end', l: 'Fim', t: 'time' },
        { k: 'days', l: 'Dias', ph: 'Ex.: Seg a Sex' },
        { k: 'userId', l: 'Usuário responsável', t: 'select', opts: () => arr('users').map((u) => ({ value: u.id, label: u.name })) },
        { k: 'active', l: 'Ativo', t: 'check', def: true }
      ],
      defaults: () => ({ start: '08:00', end: '18:00', days: 'Seg a Sex', active: true }),
      columns: [
        { k: 'name', l: 'Turno', strong: true },
        { k: 'start', l: 'Início' },
        { k: 'end', l: 'Fim' },
        { k: 'days', l: 'Dias' },
        { k: 'userId', l: 'Usuário', get: (s) => esc(arr('users').find((u) => u.id === s.userId)?.name || s.userId || '—') },
        { k: 'active', l: 'Ativo', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhum turno cadastrado.'
    },
    // ---------- Produtos ----------
    'produtos-grupos': {
      collection: 'groups', idPrefix: 'grp', addLabel: 'Novo grupo',
      intro: 'Grupos de produtos usados para organizar o catálogo (ex.: Saneantes, Higiene, Embalagens).',
      introIcon: 'category',
      fields: [{ k: 'name', l: 'Nome do grupo', req: true }, { k: 'active', l: 'Ativo', t: 'check', def: true }],
      defaults: () => ({ active: true }),
      columns: [{ k: 'name', l: 'Grupo', strong: true }, { k: 'active', l: 'Ativo', t: 'bool' }],
      exportCsv: true, emptyText: 'Nenhum grupo de produto cadastrado.'
    },
    'produtos-marcas': {
      collection: 'brands', idPrefix: 'brd', addLabel: 'Nova marca',
      intro: 'Marcas dos produtos do catálogo.',
      introIcon: 'sell',
      fields: [{ k: 'name', l: 'Nome da marca', req: true }, { k: 'active', l: 'Ativa', t: 'check', def: true }],
      defaults: () => ({ active: true }),
      columns: [{ k: 'name', l: 'Marca', strong: true }, { k: 'active', l: 'Ativa', t: 'bool' }],
      exportCsv: true, emptyText: 'Nenhuma marca cadastrada.'
    },
    'produtos-unidades': {
      collection: 'productUnits', idPrefix: 'un', addLabel: 'Nova unidade',
      intro: 'Unidades de medida dos produtos (UN, CX, FD, L, KG...). As casas decimais indicam quantas casas o campo de quantidade deve aceitar.',
      introIcon: 'straighten',
      fields: [
        { k: 'name', l: 'Nome da unidade', req: true },
        { k: 'abbr', l: 'Sigla', ph: 'Ex.: UN' },
        { k: 'decimals', l: 'Casas decimais', t: 'number' },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ decimals: 0, active: true }),
      columns: [
        { k: 'name', l: 'Unidade', strong: true },
        { k: 'abbr', l: 'Sigla' },
        { k: 'decimals', l: 'Casas decimais', t: 'num', cls: 'num' },
        { k: 'active', l: 'Ativa', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhuma unidade cadastrada.'
    },
    'produtos-grupos-tributarios': {
      collection: 'taxGroups', idPrefix: 'tg', addLabel: 'Novo grupo tributário',
      intro: 'Grupos tributários dos produtos, com o regime/enquadramento fiscal. Parâmetros de imposto são referência local; o cálculo oficial depende do contador e do emissor fiscal.',
      introIcon: 'account_balance',
      fields: [
        { k: 'name', l: 'Nome do grupo', req: true },
        { k: 'scheme', l: 'Regime / enquadramento', ph: 'Ex.: Simples Nacional/MEI' },
        { k: 'active', l: 'Ativo', t: 'check', def: true }
      ],
      defaults: () => ({ scheme: 'Simples Nacional/MEI', active: true }),
      columns: [{ k: 'name', l: 'Grupo tributário', strong: true }, { k: 'scheme', l: 'Regime' }, { k: 'active', l: 'Ativo', t: 'bool' }],
      exportCsv: true, emptyText: 'Nenhum grupo tributário cadastrado.'
    },
    'produtos-tabelas-preao': {
      collection: 'priceTables', idPrefix: 'pt', addLabel: 'Nova tabela de preços',
      intro: 'Tabelas de preço com percentual de acréscimo, desconto ou margem sobre o custo. Use o botão <strong>Aplicar</strong> de cada linha para reajustar os preços do catálogo do PDV.',
      introIcon: 'price_change',
      fields: [
        { k: 'name', l: 'Nome da tabela', req: true },
        { k: 'calcType', l: 'Tipo de cálculo', t: 'select', opts: PRICE_TABLE_TYPES, req: true },
        { k: 'percent', l: 'Percentual (%)', t: 'number', req: true },
        { k: 'items', l: 'Aplicar somente a (códigos ou nomes)', t: 'csv', full: true, ph: 'DG-001, DG-002 (vazio = todos os produtos)', help: 'Lista opcional. Para margem sobre o custo, produtos sem custo cadastrado não são alterados.' },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ calcType: 'percentual', percent: 0, items: [], active: true }),
      columns: [
        { k: 'name', l: 'Tabela', strong: true },
        { k: 'calcType', l: 'Cálculo', get: (t) => esc(PRICE_TABLE_TYPES.find((x) => x.value === t.calcType)?.label || t.calcType || '—') },
        { k: 'percent', l: 'Percentual', cls: 'num', get: (t) => esc(fmtPct(t.percent)) },
        { k: 'items', l: 'Produtos', get: (t) => esc((t.items || []).join(', ') || 'Todos') },
        { k: 'active', l: 'Ativa', t: 'bool' }
      ],
      rowExtra: [{
        icon: 'play_circle', title: 'Aplicar tabela ao catálogo do PDV',
        onClick: async (t, helper) => {
          const pct = num(t.percent);
          if (!pct) { helper.toast('Informe um percentual diferente de zero na tabela.', 'info'); return; }
          const label = PRICE_TABLE_TYPES.find((x) => x.value === t.calcType)?.label || t.calcType;
          const ok = await helper.confirm('Aplicar tabela de preços', `Aplicar "${t.name}" (${label} de ${fmtNum(pct)}%) aos preços de venda do catálogo do PDV`, 'Aplicar tabela', false);
          if (!ok) return;
          const list = await getProducts(true);
          const extras = arr('products');
          const only = (t.items || []).map((x) => norm(x)).filter(Boolean);
          let changed = 0;
          const next = list.map((p) => {
            const old = round2(p.price);
            let nv = old;
            if (only.length && !only.includes(norm(p.code)) && !only.includes(norm(p.name))) return { ...p };
            if (t.calcType === 'desconto') nv = round2(old * (1 - pct / 100));
            else if (t.calcType === 'margem') {
              const ex = extras.find((x) => norm(x.code) === norm(p.code)) || extras.find((x) => norm(x.name) === norm(p.name));
              const cost = num(ex.cost);
              if (cost > 0) nv = round2(cost * (1 + pct / 100));
            } else nv = round2(old * (1 + pct / 100));
            if (!(nv >= 0) || nv > 999999 || Math.abs(nv - old) < 0.005) return { ...p };
            changed++;
            return { ...p, price: nv };
          });
          if (!changed) { helper.toast('Nenhum preço foi alterado com esta tabela.', 'info'); return; }
          const res = await api('/api/products', { method: 'POST', body: JSON.stringify({ produtos: next }) });
          state.productsData = res.produtos || next;
          for (const p of state.productsData) {
            const ex = extras.find((x) => norm(x.code) === norm(p.code) || (!x.code && norm(x.name) === norm(p.name)));
            if (ex) ex.price = p.price;
          }
          await saveErp();
          helper.toast(`${changed} preço(s) atualizado(s) no catálogo do PDV.`);
          await helper.refresh();
        }
      }],
      exportCsv: true, emptyText: 'Nenhuma tabela de preços cadastrada.'
    },
    'produtos-estoque-multiempresas': {
      collection: 'multiStocks', idPrefix: 'mst', addLabel: 'Novo saldo multiempresa',
      intro: 'Saldos de estoque por empresa e local, para operação com mais de uma empresa ou depósito. Este controle é paralelo ao estoque principal do cadastro de produtos.',
      introIcon: 'apartment',
      fields: [
        { k: 'productName', l: 'Produto', req: true },
        { k: 'company', l: 'Empresa' },
        { k: 'location', l: 'Local / depósito' },
        { k: 'stock', l: 'Quantidade em estoque', t: 'number' },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ],
      defaults: () => ({ company: (arr('companies')[0]?.name || 'Daggo Química'), stock: 0 }),
      columns: [
        { k: 'productName', l: 'Produto', strong: true },
        { k: 'company', l: 'Empresa' },
        { k: 'location', l: 'Local' },
        { k: 'stock', l: 'Estoque', t: 'num', cls: 'num' },
        { k: 'note', l: 'Observação' }
      ],
      exportCsv: true, emptyText: 'Nenhum saldo multiempresa cadastrado.', searchPlaceholder: 'Buscar por produto, empresa, local...'
    },
    'produtos-grades': {
      collection: 'productGrades', idPrefix: 'grd', addLabel: 'Nova grade',
      intro: 'Opções de grade (variações) para produtos do tipo grade, por exemplo tamanho, fragrância ou cor. Informe as opções separadas por vírgula.',
      introIcon: 'grid_view',
      fields: [
        { k: 'name', l: 'Nome da grade', req: true },
        { k: 'options', l: 'Opções', t: 'csv', ph: 'Ex.: 500ml, 1L, 5L' },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ options: [], active: true }),
      columns: [
        { k: 'name', l: 'Grade', strong: true },
        { k: 'options', l: 'Opções', get: (g) => esc((g.options || []).join(', ') || '—') },
        { k: 'active', l: 'Ativa', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhuma grade cadastrada.'
    },
    'produtos-aliquotas': {
      collection: 'aliquots', idPrefix: 'alq', addLabel: 'Nova alíquota',
      intro: 'Alíquotas de referência (%%) por tipo de imposto ou grupo tributário. São parâmetros locais para consulta e relatórios; o cálculo fiscal oficial é responsabilidade do emissor/contador.',
      introIcon: 'percent',
      fields: [
        { k: 'name', l: 'Nome / imposto', req: true, ph: 'Ex.: ICMS interno, PIS, COFINS' },
        { k: 'percent', l: 'Alíquota (%)', t: 'number', req: true },
        { k: 'note', l: 'Observação', t: 'textarea', full: true },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ percent: 0, active: true }),
      columns: [
        { k: 'name', l: 'Alíquota', strong: true },
        { k: 'percent', l: '%', cls: 'num', get: (a) => esc(fmtPct(a.percent)) },
        { k: 'note', l: 'Observação' },
        { k: 'active', l: 'Ativa', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhuma alíquota cadastrada.'
    },
    // ---------- Estoque (configurações / MDF-e) ----------
    'estoque-mdfe': {
      collection: 'manifestos', idPrefix: 'mdf', addLabel: 'Novo manifesto',
      intro: 'Controle local do Manifesto do Destinatário (MD-e): registre a chave/documento, o emitente e a situação do manifesto. A transmissão ao ambiente nacional da SEFAZ depende de certificado digital e integração habilitada.',
      introIcon: 'local_shipping',
      fields: [
        { k: 'date', l: 'Data', t: 'date', req: true },
        { k: 'supplier', l: 'Emitente / transportador', req: true },
        { k: 'doc', l: 'Chave / documento', ph: 'Chave de acesso ou nº do MDF-e' },
        { k: 'total', l: 'Valor', t: 'money' },
        { k: 'status', l: 'Situação', t: 'select', opts: [{ value: 'pendente', label: 'Pendente de manifestação' }, { value: 'ciencia', label: 'Ciência da operação' }, { value: 'confirmado', label: 'Confirmado' }, { value: 'desconhecido', label: 'Desconhecido' }, { value: 'nao_manifestado', label: 'Não manifestado' }] },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ],
      defaults: () => ({ date: todaySP(), status: 'pendente', total: 0 }),
      columns: [
        { k: 'date', l: 'Data', t: 'date' },
        { k: 'supplier', l: 'Emitente', strong: true },
        { k: 'doc', l: 'Documento' },
        { k: 'total', l: 'Valor', t: 'money', cls: 'num' },
        { k: 'status', l: 'Situação', t: 'badge' },
        { k: 'note', l: 'Observação' }
      ],
      exportCsv: true, emptyText: 'Nenhum manifesto registrado.', searchPlaceholder: 'Buscar por emitente, documento, observação...'
    },
    'estoque-locais': {
      collection: 'stockLocations', idPrefix: 'loc', addLabel: 'Novo local de estoque',
      intro: 'Locais de estocagem (loja, depósito, caminhão) usados nas movimentações de estoque.',
      introIcon: 'warehouse',
      fields: [
        { k: 'name', l: 'Nome do local', req: true },
        { k: 'company', l: 'Empresa' },
        { k: 'active', l: 'Ativo', t: 'check', def: true }
      ],
      defaults: () => ({ company: (arr('companies')[0]?.name || 'Daggo Química'), active: true }),
      columns: [{ k: 'name', l: 'Local', strong: true }, { k: 'company', l: 'Empresa' }, { k: 'active', l: 'Ativo', t: 'bool' }],
      exportCsv: true, emptyText: 'Nenhum local de estoque cadastrado.'
    },
    // ---------- Vendas ----------
    'vendas-inutilizacao': {
      collection: 'inutilizations', idPrefix: 'inut', addLabel: 'Nova inutilização',
      intro: 'Registro local de inutilização de numeração de notas. Guarde a faixa, a justificativa e o protocolo retornado pela SEFAZ. O envio do evento de inutilização depende do emissor fiscal configurado.',
      introIcon: 'block',
      fields: [
        { k: 'kind', l: 'Tipo de documento', t: 'select', opts: ['NFC-e', 'NF-e'], req: true },
        { k: 'series', l: 'Série', ph: 'Ex.: 1' },
        { k: 'numberFrom', l: 'Número inicial', t: 'number', req: true },
        { k: 'numberTo', l: 'Número final', t: 'number', req: true },
        { k: 'date', l: 'Data', t: 'date', req: true },
        { k: 'reason', l: 'Justificativa', t: 'textarea', full: true, req: true },
        { k: 'status', l: 'Situação', t: 'select', opts: ['pendente', 'homologada', 'rejeitada'] },
        { k: 'protocol', l: 'Protocolo SEFAZ', ph: 'Preencha após o retorno oficial' }
      ],
      defaults: () => ({ kind: 'NFC-e', series: '1', date: todaySP(), status: 'pendente', numberFrom: 1, numberTo: 1 }),
      beforeSave: (rec) => {
        const a = Math.round(num(rec.numberFrom)); const b = Math.round(num(rec.numberTo));
        if (a < 1 || b < a) throw new Error('Informe uma faixa de numeração válida (inicial menor ou igual ao final).');
        rec.numberFrom = a; rec.numberTo = b;
        if (String(rec.reason || '').trim().length < 15) throw new Error('A justificativa precisa ter pelo menos 15 caracteres.');
        return rec;
      },
      columns: [
        { k: 'kind', l: 'Tipo', t: 'badge' },
        { k: 'series', l: 'Série' },
        { l: 'Numeração', get: (i) => `${esc(fmtNum(i.numberFrom))} a ${esc(fmtNum(i.numberTo))}` },
        { k: 'date', l: 'Data', t: 'date' },
        { k: 'status', l: 'Situação', t: 'badge' },
        { k: 'protocol', l: 'Protocolo' },
        { k: 'reason', l: 'Justificativa' }
      ],
      exportCsv: true, emptyText: 'Nenhuma inutilização registrada.', searchPlaceholder: 'Buscar por justificativa, protocolo, série...'
    },
    'vendas-marketplace': {
      collection: 'marketplaces', idPrefix: 'mkt', addLabel: 'Novo intermediador',
      intro: 'Intermediadores/marketplaces usados nas vendas (ex.: Mercado Livre, Shopee, Nuvemshop). A comissão é referência local para relatórios.',
      introIcon: 'storefront',
      fields: [
        { k: 'name', l: 'Nome do intermediador', req: true },
        { k: 'doc', l: 'CNPJ / identificador' },
        { k: 'commissionPct', l: 'Comissao (%)', t: 'number' },
        { k: 'active', l: 'Ativo', t: 'check', def: true },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ],
      defaults: () => ({ commissionPct: 0, active: true }),
      columns: [
        { k: 'name', l: 'Intermediador', strong: true },
        { k: 'doc', l: 'CNPJ' },
        { k: 'commissionPct', l: 'Comissao', t: 'pct', cls: 'num' },
        { k: 'active', l: 'Ativo', t: 'bool' },
        { k: 'note', l: 'Observação' }
      ],
      exportCsv: true, emptyText: 'Nenhum intermediador cadastrado.'
    },
    'vendas-prevendas': {
      collection: 'preSales', idPrefix: 'pv', addLabel: 'Nova pré-venda',
      intro: 'Pré-vendas, orçamentos e pedidos em aberto. Ao <strong>Faturar</strong> uma pré-venda, ela é marcada como faturada e uma conta a receber é criada para acompanhamento no financeiro.',
      introIcon: 'request_quote',
      fields: [
        { k: 'date', l: 'Data', t: 'date', req: true },
        { k: 'customer', l: 'Cliente', req: true },
        { k: 'seller', l: 'Vendedor', t: 'select', opts: () => arr('sellers').map((s) => s.name) },
        { k: 'status', l: 'Situação', t: 'select', opts: ['orcamento', 'aberta', 'faturada', 'cancelada'], req: true },
        { k: 'total', l: 'Valor total', t: 'money', req: true },
        { k: 'note', l: 'Observação / itens', t: 'textarea', full: true }
      ],
      defaults: () => ({ date: todaySP(), status: 'orcamento', total: 0 }),
      beforeSave: (rec) => { rec.total = round2(rec.total); return rec; },
      columns: [
        { k: 'date', l: 'Data', t: 'date' },
        { k: 'customer', l: 'Cliente', strong: true },
        { k: 'seller', l: 'Vendedor' },
        { k: 'total', l: 'Total', t: 'money', cls: 'num' },
        { k: 'method', l: 'Pagamento' },
        { k: 'status', l: 'Situação', t: 'badge' },
        { k: 'note', l: 'Observação' }
      ],
      filters: [{ k: 'status', l: 'Situação', opts: ['orcamento', 'aberta', 'faturada', 'cancelada'] }],
      rowExtra: [{
        icon: 'point_of_sale', title: 'Faturar pr-venda (gera conta a receber, NF-e e pedido)',
        show: (p) => !/faturad|cancel/i.test(p.status || ''),
        onClick: async (p, helper) => {
          const ok = await helper.confirm('Faturar pré-venda', `Faturar a pré-venda de ${p.customer || 'cliente'} no valor de ${money(p.total)}? Será criada conta a receber e também gerada entrega, NF-e e pedido.`, 'Faturar', false);
          if (!ok) return;
          p.status = 'faturada';
          const total = round2(num(p.total));

          // Entrega será criada depois (fluxo: Pré-venda -> NF-e/Pedidos/Emissão -> Entrega)

          // Resolve venda PDV vinculada (para Pedido/NF-e/Emissão)
          let saleId = p.saleId || '';
          let linkedSale = null;
          const token = (state.token || localStorage.getItem('daggo_pdv_admin_token') || localStorage.getItem('daggo:pdvToken') || localStorage.getItem('daggo_admin_token') || localStorage.getItem('adminToken') || '');
          if (!saleId) {
            try {
              const rs = await fetch(apiBase() + '/api/sales', { headers: { 'x-admin-token': token } });
              const sd = await rs.json().catch(()=>({}));
              const list = Array.isArray(sd.vendas) ? sd.vendas : (Array.isArray(sd) ? sd : []);
              const match = list.find(s => String(s.origem||'')==='pdv' && String((s.cliente&&s.cliente.nome)||'').trim().toLowerCase()===String(p.customer||'').trim().toLowerCase() && Math.abs(Number(s.total||0)-Number(p.total||0))<0.01 && /aguardando|aberta|aprovado|pendente/i.test(String(s.status||'')));
              if (match) { saleId = match.id; p.saleId = match.id; p.origin = 'pdv'; linkedSale = match; }
            } catch {}
          }
          if (saleId && !linkedSale) {
            try {
              const rs = await fetch(apiBase() + '/api/sales', { headers: { 'x-admin-token': token } });
              const sd = await rs.json().catch(()=>({}));
              const list = Array.isArray(sd.vendas) ? sd.vendas : (Array.isArray(sd) ? sd : []);
              linkedSale = list.find(s => String(s.id) === String(saleId)) || null;
            } catch {}
          }

          // Se a venda já foi recebida/paga (ou não ? a prazo), marca conta a receber como paga ao faturar
          const rawPay = linkedSale ? linkedSale.pagamento : null;
          const pay = (rawPay && typeof rawPay === 'object' && !Array.isArray(rawPay)) ? rawPay : {};
          const metodo = String(
            (typeof rawPay === 'string' ? rawPay : '') ||
            pay.metodo || pay.forma || pay.method || pay.tipo ||
            (Array.isArray(pay.metodos) ? (typeof pay.metodos[0] === 'string' ? pay.metodos[0] : (pay.metodos[0]?.metodo || pay.metodos[0]?.forma || '')) : '') ||
            ''
          ).toLowerCase().trim();
          const isPrazo = metodo === 'a_prazo' || metodo === 'crediario' || metodo === 'boleto_prazo';
          const awaiting = /aguardando|pendente_aprovacao/i.test(String((linkedSale && linkedSale.status) || ''));
          const isPaidSale = !!pay.aprovado || (/conclu/i.test(String((linkedSale && linkedSale.status) || '')) && !awaiting);
          // A prazo/boleto não confirmado fica pendente; venda já recebida ou pré-venda manual faturada fica paga
          const recStatus = (isPrazo || (linkedSale && awaiting && !pay.aprovado)) ? 'pendente' : 'pago';
          arr('receivables').push({ id: uid('rec'), dueDate: todaySP(), customer: p.customer || 'Cliente', description: `Pré-venda ${p.id}`, amount: total, status: recStatus, paidAt: recStatus === 'pago' ? todaySP() : '', method: payMethodLabel(metodo) || metodo || '' });

          // NF-e (registro local)
          const nfeNumber = String((arr('fiscalDocs').filter(d=>d.kind==='NF-e').length || 0) + 1).padStart(6,'0');
          arr('fiscalDocs').unshift({
            id: uid('fd'),
            kind: 'NF-e',
            series: '1',
            number: nfeNumber,
            saleId: saleId || '',
            customer: p.customer || 'Cliente',
            total: total,
            status: 'pendente',
            issueDate: todaySP(),
            createdAt: new Date().toISOString(),
            note: `Gerada ao faturar pr-venda ${p.id}`
          });

          // Pedido / atualiza venda para aparecer em Pedidos / NF-e / Emissão de NF-e
          if (saleId) {
            try {
              await fetch(apiBase() + '/api/sales/' + encodeURIComponent(saleId) + '/status', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-admin-token': token },
                body: JSON.stringify({ status: 'concluida', fulfillmentStatus: 'faturada' })
              });
            } catch {}
          }

          await helper.persist();
          helper.toast('Pré-venda faturada: NF-e/pedido gerados (Pedidos, NF-e e Emissão de NF-e).');
          await helper.refresh();
        }
      }, {
        icon: 'visibility',
        title: 'Visualizar compra completa e conferir o pagamento',
        onClick: async (p) => { await openPreSaleDetail(p); }
      }],
      exportCsv: true, emptyText: 'Nenhuma pré-venda cadastrada.', searchPlaceholder: 'Buscar por cliente, vendedor, observação...'
    },
    'vendas-prevendas-relacao': {
      collection: 'preSales', idPrefix: 'pvr', canAdd: false, canEdit: false, canDelete: false,
      intro: 'Relação consolidada das pré-vendas por situação, com filtro e exportação em CSV. Para editar ou faturar, use a tela <a href="#/vendas-prevendas"><strong>Pré-venda</strong></a>.',
      introIcon: 'list_alt',
      columns: [
        { k: 'date', l: 'Data', t: 'date' },
        { k: 'customer', l: 'Cliente', strong: true },
        { k: 'seller', l: 'Vendedor' },
        { k: 'total', l: 'Total', t: 'money', cls: 'num' },
        { k: 'method', l: 'Pagamento' },
        { k: 'status', l: 'Situação', t: 'badge' },
        { k: 'note', l: 'Observação' }
      ],
      filters: [{ k: 'status', l: 'Situação', opts: ['orcamento', 'aberta', 'faturada', 'cancelada'] }],
      summary: (items) => [
        { label: 'Pré-vendas', value: String(items.length), sub: 'registros no total', icon: 'request_quote', tone: 'dark' },
        { label: 'Em aberto', value: money(sumBy(items.filter((p) => !/faturad|cancel/i.test(p.status || '')), (p) => p.total)), sub: `${items.filter((p) => !/faturad|cancel/i.test(p.status || '')).length} orçamento(s)/pedido(s)`, icon: 'pending_actions', tone: 'amber' },
        { label: 'Faturadas', value: money(sumBy(items.filter((p) => /faturad/i.test(p.status || '')), (p) => p.total)), sub: `${items.filter((p) => /faturad/i.test(p.status || '')).length} convertida(s)`, icon: 'task_alt', tone: 'green' },
        { label: 'Canceladas', value: String(items.filter((p) => /cancel/i.test(p.status || '')).length), sub: 'registros cancelados', icon: 'cancel', tone: 'red' }
      ],
      exportCsv: true, emptyText: 'Nenhuma pré-venda registrada.', searchPlaceholder: 'Buscar por cliente, vendedor...'
    },
    'vendas-formas-recebimento': {
      collection: 'paymentMethods', idPrefix: 'pm', addLabel: 'Nova forma de recebimento',
      intro: 'Formas de recebimento aceitas nas vendas, com a taxa percentual cobrada pela operadora (usada na conciliação de cartões).',
      introIcon: 'payments',
      fields: [
        { k: 'name', l: 'Nome da forma', req: true },
        { k: 'type', l: 'Tipo', t: 'select', opts: ['dinheiro', 'pix', 'cartao_credito', 'cartao_debito', 'crediario', 'boleto', 'vale', 'transferencia', 'outro'], req: true },
        { k: 'feePct', l: 'Taxa (%)', t: 'number' },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ type: 'pix', feePct: 0, active: true }),
      columns: [
        { k: 'name', l: 'Forma de recebimento', strong: true },
        { k: 'type', l: 'Tipo', t: 'badge' },
        { k: 'feePct', l: 'Taxa', t: 'pct', cls: 'num' },
        { k: 'active', l: 'Ativa', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhuma forma de recebimento cadastrada.'
    },
    'vendas-prazos-recebimento': {
      collection: 'paymentTerms', idPrefix: 'pt', addLabel: 'Novo prazo',
      intro: 'Prazos de recebimento (à vista, 30 dias, parcelado) com quantidade de dias e parcelas.',
      introIcon: 'event',
      fields: [
        { k: 'name', l: 'Nome do prazo', req: true },
        { k: 'days', l: 'Prazo total (dias)', t: 'number' },
        { k: 'installments', l: 'Parcelas', t: 'number' },
        { k: 'active', l: 'Ativo', t: 'check', def: true }
      ],
      defaults: () => ({ days: 0, installments: 1, active: true }),
      columns: [
        { k: 'name', l: 'Prazo', strong: true },
        { k: 'days', l: 'Dias', t: 'num', cls: 'num' },
        { k: 'installments', l: 'Parcelas', t: 'num', cls: 'num' },
        { k: 'active', l: 'Ativo', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhum prazo de recebimento cadastrado.'
    },
    'vendas-operadoras': {
      collection: 'cardOperators', idPrefix: 'op', addLabel: 'Nova operadora',
      intro: 'Operadoras de cartão (adquirentes) com taxa percentual e prazo de repasse.',
      introIcon: 'credit_card',
      fields: [
        { k: 'name', l: 'Nome da operadora', req: true },
        { k: 'feePct', l: 'Taxa (%)', t: 'number' },
        { k: 'days', l: 'Prazo de repasse (dias)', t: 'number' },
        { k: 'note', l: 'Observação', t: 'textarea', full: true },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ feePct: 0, days: 30, active: true }),
      columns: [
        { k: 'name', l: 'Operadora', strong: true },
        { k: 'feePct', l: 'Taxa', t: 'pct', cls: 'num' },
        { k: 'days', l: 'Repasse (dias)', t: 'num', cls: 'num' },
        { k: 'note', l: 'Observação' },
        { k: 'active', l: 'Ativa', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhuma operadora de cartão cadastrada.'
    },
    'vendas-comissoes-grupos': {
      collection: 'commissionGroups', idPrefix: 'cg', addLabel: 'Novo grupo de comissão',
      intro: 'Percentual de comissão por vendedor/grupo. O <strong>Relatorio de comissão</strong> usa primeiro o percentual do cadastro de vendedores e, se não houver, o grupo de comissão com o mesmo nome do vendedor da venda.',
      introIcon: 'workspace_premium',
      fields: [
        { k: 'name', l: 'Nome do grupo', req: true },
        { k: 'seller', l: 'Vendedor', t: 'select', opts: () => arr('sellers').map((s) => s.name) },
        { k: 'pct', l: 'Comissao (%)', t: 'number', req: true },
        { k: 'active', l: 'Ativo', t: 'check', def: true }
      ],
      defaults: () => ({ pct: 0, active: true }),
      columns: [
        { k: 'name', l: 'Grupo', strong: true },
        { k: 'seller', l: 'Vendedor' },
        { k: 'pct', l: 'Comissao', cls: 'num', get: (g) => esc(fmtPct(g.pct)) },
        { k: 'active', l: 'Ativo', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhum grupo de comissão cadastrado.'
    },
    // ---------- Financeiro ----------
    'fin-remessas': {
      collection: 'remittances', idPrefix: 'rem', addLabel: 'Nova remessa',
      intro: 'Controle de remessas de boletos. Use <strong>Gerar remessa (CSV)</strong> para baixar um arquivo com os boletos em aberto e registrar a remessa no histórico. O arquivo é local: o envio ao banco exige integração habilitada.',
      introIcon: 'upload_file',
      actionsHtml: `<button class="btn" type="button" data-custom-action><span class="mi">download</span>Gerar remessa (CSV)</button>`,
      onAction: async (helper) => {
        const pending = arr('boletos').filter((b) => b.status !== 'pago' && b.status !== 'cancelado');
        if (!pending.length) { helper.toast('Nenhum boleto em aberto para gerar remessa.', 'info'); return; }
        const rows = pending.map((b) => [b.customer || '', b.description || '', num(b.amount).toFixed(2).replace('.', ','), dateBR(b.dueDate), b.linha || '', b.status || 'pendente']);
        downloadFile(`remessa-boletos-${todaySP()}.csv`, toCSV(['Sacado', 'Descrição', 'Valor', 'Vencimento', 'Linha digitavel', 'Status'], rows), 'text/csv;charset=utf-8');
        arr('remittances').push({ id: uid('rem'), date: todaySP(), bank: 'Arquivo local', agreement: '', seq: arr('remittances').length + 1, count: pending.length, total: sumBy(pending, (b) => b.amount), status: 'gerada', note: `Remessa gerada localmente com ${pending.length} boleto(s) em aberto (sem envio bancário)` });
        await helper.persist();
        helper.toast(`${pending.length} boleto(s) incluído(s) na remessa local.`);
        await helper.refresh();
      },
      fields: [
        { k: 'date', l: 'Data', t: 'date', req: true },
        { k: 'bank', l: 'Banco', ph: 'Ex.: Banco do Brasil' },
        { k: 'agreement', l: 'Convênio / carteira' },
        { k: 'seq', l: 'Sequencial', t: 'number' },
        { k: 'status', l: 'Situação', t: 'select', opts: [{ value: 'gerada', label: 'Gerada' }, { value: 'enviada', label: 'Enviada ao banco' }, { value: 'retorno_processado', label: 'Retorno processado' }] },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ],
      defaults: () => ({ date: todaySP(), seq: 1, status: 'gerada' }),
      columns: [
        { k: 'date', l: 'Data', t: 'date' },
        { k: 'bank', l: 'Banco', strong: true },
        { k: 'agreement', l: 'Convênio' },
        { k: 'seq', l: 'Seq.', t: 'num', cls: 'num' },
        { l: 'Boletos', cls: 'num', get: (r) => esc(fmtNum(r.count || 0)) },
        { l: 'Valor', cls: 'num', get: (r) => `<strong>${esc(money(r.total || 0))}</strong>` },
        { k: 'status', l: 'Situação', t: 'badge' },
        { k: 'note', l: 'Observação' }
      ],
      exportCsv: true, emptyText: 'Nenhuma remessa registrada.', searchPlaceholder: 'Buscar por banco, convênio...'
    },
    'fin-conciliacao-boletos': {
      collection: 'boletoConciliations', idPrefix: 'bconc', addLabel: 'Novo registro',
      intro: 'Conciliação de boletos: confira os títulos liquidados pelo banco com os boletos cadastrados no sistema e registre as divergências. O retorno bancário automático depende de integração habilitada.',
      introIcon: 'rule',
      fields: [
        { k: 'date', l: 'Data da conciliação', t: 'date', req: true },
        { k: 'customer', l: 'Sacado / cliente' },
        { k: 'description', l: 'Descrição / nosso número' },
        { k: 'amount', l: 'Valor', t: 'money' },
        { k: 'status', l: 'Situação', t: 'select', opts: [{ value: 'pendente', label: 'Pendente' }, { value: 'conciliado', label: 'Conciliado' }, { value: 'divergente', label: 'Divergente' }] },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ],
      defaults: () => ({ date: todaySP(), status: 'pendente', amount: 0 }),
      columns: [
        { k: 'date', l: 'Data', t: 'date' },
        { k: 'customer', l: 'Cliente', strong: true },
        { k: 'description', l: 'Descrição' },
        { k: 'amount', l: 'Valor', t: 'money', cls: 'num' },
        { k: 'status', l: 'Situação', t: 'badge' },
        { k: 'note', l: 'Observação' }
      ],
      exportCsv: true, emptyText: 'Nenhuma conciliação de boleto registrada.'
    },
    'fin-contas': {
      collection: 'bankAccounts', idPrefix: 'ba', addLabel: 'Nova conta',
      intro: 'Contas bancárias e caixinhas. O saldo cadastrado aqui é somado às movimentações do <strong>Extrato de caixa</strong> para mostrar o saldo atual por conta.',
      introIcon: 'account_balance',
      fields: [
        { k: 'name', l: 'Nome da conta / caixinha', req: true },
        { k: 'bank', l: 'Banco / instituição' },
        { k: 'type', l: 'Tipo de conta', t: 'select', opts: ['Caixa', 'Conta corrente', 'Poupança', 'Cartão', 'Investimento'], req: true },
        { k: 'agency', l: 'Agência' },
        { k: 'account', l: 'Conta' },
        { k: 'balance', l: 'Saldo cadastrado', t: 'money' },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ type: 'Caixa', balance: 0, active: true }),
      columns: [
        { k: 'name', l: 'Conta', strong: true },
        { k: 'bank', l: 'Banco' },
        { k: 'type', l: 'Tipo' },
        { k: 'agency', l: 'Agência' },
        { k: 'account', l: 'Conta' },
        { k: 'balance', l: 'Saldo', t: 'money', cls: 'num' },
        { k: 'active', l: 'Ativa', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhuma conta ou caixinha cadastrada.'
    },
    'fin-categorias': {
      collection: 'financeCategories', idPrefix: 'fc', addLabel: 'Nova categoria',
      intro: 'Categorias de receitas e despesas usadas no extrato de caixa e nos relatórios financeiros.',
      introIcon: 'label',
      fields: [
        { k: 'name', l: 'Nome da categoria', req: true },
        { k: 'type', l: 'Tipo', t: 'select', opts: [{ value: 'receita', label: 'Receita' }, { value: 'despesa', label: 'Despesa' }], req: true },
        { k: 'parent', l: 'Categoria pai', ph: 'Ex.: Receitas, Despesas' },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ type: 'despesa', active: true }),
      columns: [
        { k: 'name', l: 'Categoria', strong: true },
        { k: 'type', l: 'Tipo', t: 'badge' },
        { k: 'parent', l: 'Categoria pai' },
        { k: 'active', l: 'Ativa', t: 'bool' }
      ],
      filters: [{ k: 'type', l: 'Tipo', opts: [{ value: 'receita', label: 'Receitas' }, { value: 'despesa', label: 'Despesas' }] }],
      exportCsv: true, emptyText: 'Nenhuma categoria financeira cadastrada.'
    },
    'fin-centros-custo': {
      collection: 'costCenters', idPrefix: 'cs', addLabel: 'Novo centro de custo',
      intro: 'Centros de custo para rateio de despesas e receitas.',
      introIcon: 'account_tree',
      fields: [{ k: 'name', l: 'Nome do centro de custo', req: true }, { k: 'active', l: 'Ativo', t: 'check', def: true }],
      defaults: () => ({ active: true }),
      columns: [{ k: 'name', l: 'Centro de custo', strong: true }, { k: 'active', l: 'Ativo', t: 'bool' }],
      exportCsv: true, emptyText: 'Nenhum centro de custo cadastrado.'
    },
    // ---------- Catalogo ----------
    'catalogo-taxas': {
      collection: 'deliveryRates', idPrefix: 'tx', addLabel: 'Nova taxa de entrega',
      intro: 'Taxas de entrega por bairro/região e pedido mínimo para o catálogo digital.',
      introIcon: 'delivery_dining',
      fields: [
        { k: 'name', l: 'Bairro / região', req: true },
        { k: 'city', l: 'Cidade' },
        { k: 'fee', l: 'Taxa de entrega', t: 'money' },
        { k: 'minOrder', l: 'Pedido mínimo', t: 'money' },
        { k: 'note', l: 'Observação', t: 'textarea', full: true },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ fee: 0, minOrder: 0, active: true }),
      columns: [
        { k: 'name', l: 'Região', strong: true },
        { k: 'city', l: 'Cidade' },
        { k: 'fee', l: 'Taxa', t: 'money', cls: 'num' },
        { k: 'minOrder', l: 'Pedido mínimo', t: 'money', cls: 'num' },
        { k: 'active', l: 'Ativa', t: 'bool' },
        { k: 'note', l: 'Observação' }
      ],
      exportCsv: true, emptyText: 'Nenhuma taxa de entrega cadastrada.'
    },
    'catalogo-monitor': {
      collection: 'catalogOrders', idPrefix: 'ped', addLabel: 'Novo pedido do catálogo',
      intro: 'Monitor de pedidos recebidos pelo catálogo digital. Use o botão de avançar para percorrer as etapas <strong>novo → preparo → entrega → concluído</strong>.',
      introIcon: 'receipt_long',
      fields: [
        { k: 'date', l: 'Data do pedido', t: 'date', req: true },
        { k: 'customer', l: 'Cliente', req: true },
        { k: 'phone', l: 'Telefone' },
        { k: 'items', l: 'Itens do pedido', t: 'textarea', full: true },
        { k: 'total', l: 'Valor total', t: 'money' },
        { k: 'status', l: 'Situação', t: 'select', opts: ['novo', 'preparo', 'entrega', 'concludo', 'cancelado'], req: true },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ],
      defaults: () => ({ date: todaySP(), status: 'novo', total: 0 }),
      columns: [
        { k: 'date', l: 'Data', t: 'date' },
        { k: 'customer', l: 'Cliente', strong: true },
        { k: 'phone', l: 'Telefone' },
        { k: 'total', l: 'Total', t: 'money', cls: 'num' },
        { k: 'status', l: 'Situação', t: 'badge' },
        { k: 'note', l: 'Observação' }
      ],
      filters: [{ k: 'status', l: 'Situação', opts: ['novo', 'preparo', 'entrega', 'concludo', 'cancelado'] }],
      rowExtra: [{
        icon: 'skip_next', title: 'Avançar situação do pedido',
        show: (p) => ['novo', 'preparo', 'entrega'].includes(norm(p.status)),
        onClick: async (p, helper) => {
          const next = { novo: 'preparo', preparo: 'entrega', entrega: 'concludo' }[norm(p.status)];
          if (!next) return;
          p.status = next;
          await helper.persist();
          helper.toast(`Pedido de ${p.customer || 'cliente'} avançou para "${next}".`);
          await helper.refresh();
        }
      }],
      exportCsv: true, emptyText: 'Nenhum pedido do catálogo registrado.', searchPlaceholder: 'Buscar por cliente, telefone, itens...'
    },
    // ---------- Fidelidade ----------
    'fidelidade-regras': {
      collection: 'loyaltyRules', idPrefix: 'lr', addLabel: 'Nova regra',
      intro: 'Regras de funcionamento do programa de fidelidade (ex.: pontos em datas especiais, restrições de resgate, validade). São anotações de referência para a operação.',
      introIcon: 'rule',
      fields: [
        { k: 'name', l: 'Nome da regra', req: true },
        { k: 'description', l: 'Descrição', t: 'textarea', full: true },
        { k: 'note', l: 'Observação', t: 'textarea', full: true },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ active: true }),
      columns: [
        { k: 'name', l: 'Regra', strong: true },
        { k: 'description', l: 'Descrição' },
        { k: 'note', l: 'Observação' },
        { k: 'active', l: 'Ativa', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhuma regra de fidelidade cadastrada.'
    },
    'fidelidade-premios': {
      collection: 'rewards', idPrefix: 'rw', addLabel: 'Novo prêmio',
      intro: 'Prêmios e cashback que podem ser resgatados com pontos. O estoque é baixado a cada resgate em <a href="#/fidelidade-resgates"><strong>Resgatar prêmios/cashback</strong></a>.',
      introIcon: 'card_giftcard',
      fields: [
        { k: 'name', l: 'Nome do prêmio', req: true },
        { k: 'points', l: 'Pontos necessários', t: 'number', req: true },
        { k: 'stock', l: 'Estoque disponível', t: 'number' },
        { k: 'note', l: 'Descrição / observação', t: 'textarea', full: true },
        { k: 'active', l: 'Ativo', t: 'check', def: true }
      ],
      defaults: () => ({ points: 0, stock: 0, active: true }),
      beforeSave: (rec) => {
        if (num(rec.points) < 0) throw new Error('Os pontos necessários não podem ser negativos.');
        rec.points = round2(rec.points); rec.stock = Math.max(0, round2(num(rec.stock)));
        return rec;
      },
      columns: [
        { k: 'name', l: 'Prêmio', strong: true },
        { k: 'points', l: 'Pontos', t: 'num', cls: 'num' },
        { k: 'stock', l: 'Estoque', t: 'num', cls: 'num' },
        { k: 'note', l: 'Descrição' },
        { k: 'active', l: 'Ativo', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhum prêmio cadastrado.'
    },
    // ---------- Configuracoes ----------
    'config-campos': {
      collection: 'customFields', idPrefix: 'cf', addLabel: 'Novo campo personalizado',
      intro: 'Campos personalizados adicionais por módulo (ex.: cliente, produto, ordem de serviço). Servem como catálogo de campos extras do sistema.',
      introIcon: 'input',
      fields: [
        { k: 'module', l: 'Módulo', t: 'select', opts: ['Cliente', 'Fornecedor', 'Produto', 'Venda', 'Ordem de serviço', 'Outro'], req: true },
        { k: 'name', l: 'Nome do campo', req: true },
        { k: 'type', l: 'Tipo do campo', t: 'select', opts: ['texto', 'nmero', 'data', 'lista', 'checkbox'], req: true },
        { k: 'options', l: 'Opções (para lista)', ph: 'Separadas por vírgula' },
        { k: 'note', l: 'Observação', t: 'textarea', full: true },
        { k: 'active', l: 'Ativo', t: 'check', def: true }
      ],
      defaults: () => ({ module: 'Cliente', type: 'texto', active: true }),
      columns: [
        { k: 'module', l: 'Módulo', strong: true },
        { k: 'name', l: 'Campo' },
        { k: 'type', l: 'Tipo' },
        { k: 'options', l: 'Opções' },
        { k: 'active', l: 'Ativo', t: 'bool' }
      ],
      filters: [{ k: 'module', l: 'Módulo', opts: ['Cliente', 'Fornecedor', 'Produto', 'Venda', 'Ordem de serviço', 'Outro'] }],
      exportCsv: true, emptyText: 'Nenhum campo personalizado cadastrado.'
    },
    'config-empresas': {
      collection: 'companies', idPrefix: 'emp', addLabel: 'Nova empresa',
      intro: 'Empresas do grupo. A primeira empresa é usada como referência em vendas, estoque multiempresas e locais de estoque.',
      introIcon: 'business',
      fields: [
        { k: 'name', l: 'Nome / razão social', req: true },
        { k: 'cnpj', l: 'CNPJ' },
        { k: 'city', l: 'Cidade' },
        { k: 'state', l: 'UF', ph: 'Ex.: MG' },
        { k: 'note', l: 'Observação', t: 'textarea', full: true },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ state: 'MG', active: true }),
      columns: [
        { k: 'name', l: 'Empresa', strong: true },
        { k: 'cnpj', l: 'CNPJ' },
        { k: 'city', l: 'Cidade' },
        { k: 'state', l: 'UF' },
        { k: 'active', l: 'Ativa', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhuma empresa cadastrada.'
    },
    'config-faturas': {
      collection: 'veloInvoices', idPrefix: 'inv', addLabel: 'Nova fatura',
      intro: 'Controle local das faturas de assinatura/serviço do sistema gerencial. Marque como paga para acompanhar o histórico.',
      introIcon: 'request_quote',
      fields: [
        { k: 'description', l: 'Descrição', req: true },
        { k: 'date', l: 'Data da fatura', t: 'date', req: true },
        { k: 'dueDate', l: 'Vencimento', t: 'date', req: true },
        { k: 'amount', l: 'Valor', t: 'money', req: true },
        { k: 'status', l: 'Situação', t: 'select', opts: ['pendente', 'paga', 'vencida', 'cancelada'], req: true },
        { k: 'paidAt', l: 'Pago em', t: 'date' },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ],
      defaults: () => ({ date: todaySP(), dueDate: todaySP(), status: 'pendente', amount: 0 }),
      columns: [
        { k: 'description', l: 'Fatura', strong: true },
        { k: 'date', l: 'Data', t: 'date' },
        { k: 'dueDate', l: 'Vencimento', t: 'date' },
        { k: 'amount', l: 'Valor', t: 'money', cls: 'num' },
        { k: 'status', l: 'Situação', t: 'badge' },
        { k: 'paidAt', l: 'Pago em', t: 'date' }
      ],
      rowExtra: [{
        icon: 'task_alt', title: 'Marcar fatura como paga',
        show: (f) => f.status !== 'paga' && f.status !== 'cancelada',
        onClick: async (f, helper) => {
          f.status = 'paga'; f.paidAt = todaySP();
          await helper.persist();
          helper.toast('Fatura marcada como paga.');
          await helper.refresh();
        }
      }],
      exportCsv: true, emptyText: 'Nenhuma fatura registrada.', searchPlaceholder: 'Buscar por descrição, situação...'
    },
    'config-email-xml': {
      collection: 'xmlEmails', idPrefix: 'xmail', addLabel: 'Novo e-mail',
      intro: 'E-mails do contador que devem receber os XMLs dos documentos fiscais. O envio automático depende de servidor de e-mail configurado e integração fiscal habilitada; aqui fica o cadastro dos destinatários.',
      introIcon: 'alternate_email',
      fields: [
        { k: 'email', l: 'E-mail', req: true, ph: 'contador@escritorio.com.br' },
        { k: 'kind', l: 'Documentos', t: 'select', opts: ['Todos', 'NF-e', 'NFC-e', 'NFS-e', 'CT-e'] },
        { k: 'note', l: 'Observação', t: 'textarea', full: true },
        { k: 'active', l: 'Ativo', t: 'check', def: true }
      ],
      defaults: () => ({ kind: 'Todos', active: true }),
      columns: [
        { k: 'email', l: 'E-mail', strong: true },
        { k: 'kind', l: 'Documentos' },
        { k: 'note', l: 'Observação' },
        { k: 'active', l: 'Ativo', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhum e-mail cadastrado.'
    },
    // ---------- Ordens de serviço ----------
    'ordem-servico': OS_CRUD,
    'ordem-servico-situacoes': OS_STATUS_CRUD,
    // ---------- Serviços ----------
    'servico-catalogo': {
      collection: 'services', idPrefix: 'srv', addLabel: 'Novo serviço',
      intro: 'Catalogo de serviços prestados, com preço de referência e duração estimada, para uso em orçamentos e ordens de serviço.',
      introIcon: 'handyman',
      fields: [
        { k: 'name', l: 'Nome do serviço', req: true },
        { k: 'price', l: 'Preço', t: 'money' },
        { k: 'duration', l: 'Duração estimada (min)', t: 'number' },
        { k: 'note', l: 'Descrição', t: 'textarea', full: true },
        { k: 'active', l: 'Ativo', t: 'check', def: true }
      ],
      defaults: () => ({ price: 0, duration: 60, active: true }),
      columns: [
        { k: 'name', l: 'Serviço', strong: true },
        { k: 'price', l: 'Preço', t: 'money', cls: 'num' },
        { k: 'duration', l: 'Duração (min)', t: 'num', cls: 'num' },
        { k: 'note', l: 'Descrição' },
        { k: 'active', l: 'Ativo', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhum serviço cadastrado.'
    },
    'servico-ordem-servico': { ...OS_CRUD, addLabel: 'Nova ordem de serviço' },
    'servico-status': OS_STATUS_CRUD,
    // ---------- Nuvemshop (listas locais) ----------
    'nuvemshop-pedidos': {
      collection: 'nuvemshopOrders', idPrefix: 'nvp', addLabel: 'Novo pedido',
      intro: 'Pedidos da loja Nuvemshop registrados localmente (número, cliente, valor e situação). A sincronização automática com a Nuvemshop depende da integração configurada em Nuvemshop → Configuracoes.',
      introIcon: 'shopping_bag',
      fields: [
        { k: 'number', l: 'Número do pedido', req: true, ph: 'Ex.: #1042' },
        { k: 'date', l: 'Data', t: 'date', req: true },
        { k: 'customer', l: 'Cliente', req: true },
        { k: 'total', l: 'Valor', t: 'money' },
        { k: 'status', l: 'Situação', t: 'select', opts: ['pendente', 'pago', 'enviado', 'entregue', 'cancelado'], req: true },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ],
      defaults: () => ({ date: todaySP(), status: 'pendente', total: 0 }),
      columns: [
        { k: 'number', l: 'Pedido', strong: true },
        { k: 'date', l: 'Data', t: 'date' },
        { k: 'customer', l: 'Cliente' },
        { k: 'total', l: 'Valor', t: 'money', cls: 'num' },
        { k: 'status', l: 'Situação', t: 'badge' },
        { k: 'note', l: 'Observação' }
      ],
      filters: [{ k: 'status', l: 'Situação', opts: ['pendente', 'pago', 'enviado', 'entregue', 'cancelado'] }],
      exportCsv: true, emptyText: 'Nenhum pedido Nuvemshop registrado.', searchPlaceholder: 'Buscar por pedido, cliente...'
    },
    'nuvemshop-estoque': {
      collection: 'nuvemshopStock', idPrefix: 'nvs', addLabel: 'Novo item de estoque',
      intro: 'Estoque espelhado da loja Nuvemshop (SKU, quantidade e situação de sincronização). A baixa automática no site depende da integração habilitada.',
      introIcon: 'inventory_2',
      fields: [
        { k: 'product', l: 'Produto', req: true },
        { k: 'sku', l: 'SKU / código' },
        { k: 'stock', l: 'Estoque na loja', t: 'number' },
        { k: 'syncedAt', l: 'Sincronizado em', t: 'date' },
        { k: 'status', l: 'Situação', t: 'select', opts: ['pendente', 'sincronizado', 'erro'], req: true },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ],
      defaults: () => ({ stock: 0, syncedAt: todaySP(), status: 'pendente' }),
      columns: [
        { k: 'product', l: 'Produto', strong: true },
        { k: 'sku', l: 'SKU' },
        { k: 'stock', l: 'Estoque', t: 'num', cls: 'num' },
        { k: 'syncedAt', l: 'Sincronizado em', t: 'date' },
        { k: 'status', l: 'Situação', t: 'badge' }
      ],
      exportCsv: true, emptyText: 'Nenhum estoque Nuvemshop registrado.'
    },
    'nuvemshop-categorias': {
      collection: 'nuvemshopCategories', idPrefix: 'nvc', addLabel: 'Nova categoria',
      intro: 'Categorias de produtos da loja Nuvemshop (nome, identificador externo e categoria pai).',
      introIcon: 'category',
      fields: [
        { k: 'name', l: 'Nome da categoria', req: true },
        { k: 'externalId', l: 'ID na Nuvemshop' },
        { k: 'parent', l: 'Categoria pai' },
        { k: 'active', l: 'Ativa', t: 'check', def: true }
      ],
      defaults: () => ({ active: true }),
      columns: [
        { k: 'name', l: 'Categoria', strong: true },
        { k: 'externalId', l: 'ID externo' },
        { k: 'parent', l: 'Categoria pai' },
        { k: 'active', l: 'Ativa', t: 'bool' }
      ],
      exportCsv: true, emptyText: 'Nenhuma categoria Nuvemshop cadastrada.'
    }
  };

  // ============================================================
  // Configuracoes (formulários) e telas diversas
  // ============================================================
  const CONFIG_SCREENS = {
    'catalogo-config': {
      key: 'catalogConfig', cardTitle: 'Configuracoes do catálogo digital', cardIcon: 'storefront', savedMsg: 'Configuracoes do catálogo salvas.',
      intro: 'Dados exibidos na vitrine/catálogo digital: título, descrição, contato de WhatsApp, exibição de preços e opções de entrega/retirada. O catálogo é uma configuração local; publicar em domínio próprio depende de hospedagem externa.',
      fields: [
        { k: 'enabled', l: 'Catalogo habilitado', t: 'check' },
        { k: 'title', l: 'Título do catálogo', req: true },
        { k: 'description', l: 'Descrição', t: 'textarea', full: true },
        { k: 'whatsapp', l: 'WhatsApp de pedidos', ph: 'Ex.: 35999990000' },
        { k: 'showPrice', l: 'Exibir preços no catálogo', t: 'check' },
        { k: 'delivery', l: 'Aceitar entrega', t: 'check' },
        { k: 'pickup', l: 'Aceitar retirada na loja', t: 'check' },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ]
    },
    'fidelidade-config': {
      key: 'loyaltyConfig', cardTitle: 'Configurações de fidelidade', cardIcon: 'card_giftcard', savedMsg: 'Configurações de fidelidade salvas.',
      intro: 'Defina se o programa está ativo, quantos pontos o cliente ganha por real comprado, o percentual de cashback, a validade dos pontos e o mínimo para resgate. O saldo de cada cliente é calculado pelo histórico de compras do PDV em <a href="#/fidelidade-resgates"><strong>Resgatar prêmios/cashback</strong></a>.',
      fields: [
        { k: 'enabled', l: 'Programa de fidelidade ativo', t: 'check' },
        { k: 'pointsPerReal', l: 'Pontos por R$ 1,00 em compras', t: 'number', step: '0.01' },
        { k: 'cashbackPct', l: 'Cashback (%)', t: 'number', step: '0.01' },
        { k: 'expiryDays', l: 'Validade dos pontos (dias, 0 = sem validade)', t: 'number' },
        { k: 'minRedeem', l: 'Mínimo de pontos para resgate', t: 'number' }
      ],
      beforeSave: (next) => {
        if (num(next.pointsPerReal) < 0 || num(next.cashbackPct) < 0 || num(next.expiryDays) < 0 || num(next.minRedeem) < 0) throw new Error('Os valores não podem ser negativos.');
        if (num(next.cashbackPct) > 100) throw new Error('O cashback não pode passar de 100%.');
        erp().loyalty = { ...(erp().loyalty || {}), enabled: !!next.enabled, pointsPerReal: round2(next.pointsPerReal) };
        return next;
      }
    },
    'config-gerais': {
      key: 'generalConfig', cardTitle: 'Configurações gerais da empresa', cardIcon: 'settings', savedMsg: 'Configurações gerais salvas.',
      intro: 'Identificação da empresa, regime tributário e preferências do sistema. O nome da empresa aparece no topo do ERP e nos comprovantes impressos.',
      sections: [
        {
          title: 'Informações gerais da empresa', icon: 'settings',
          desc: 'Identificação da empresa, regime tributário e preferências do sistema. O nome da empresa aparece no topo do ERP e nos comprovantes impressos.',
          fields: [
            { k: 'companyName', l: 'Nome da empresa', req: true, col: 'cad-col-4' },
            { k: 'cnpj', l: 'CNPJ', ph: 'Somente números', col: 'cad-col-4' },
            { k: 'regime', l: 'Regime tributário', t: 'select', col: 'cad-col-4', opts: ['Simples Nacional', 'Simples Nacional/MEI', 'Lucro Presumido', 'Lucro Real'] },
            { k: 'timezone', l: 'Fuso horário', t: 'select', col: 'cad-col-4', opts: ['America/Sao_Paulo', 'America/Manaus', 'America/Belem', 'America/Cuiaba', 'America/Fortaleza', 'America/Recife'] },
            { k: 'currency', l: 'Moeda', t: 'select', col: 'cad-col-2', opts: ['BRL', 'USD', 'EUR'] },
            { k: 'lowStockAlert', l: 'Exibir alertas de estoque baixo', t: 'check', col: 'cad-col-3' }
          ]
        },
        {
          title: 'Entregas e acesso', icon: 'local_shipping',
          desc: 'Endereço de origem das rotas e código de acesso do app do entregador.',
          fields: [
            { k: 'factoryAddress', l: 'Endereço da fábrica (origem das entregas)', col: 'cad-col-6', ph: 'Rua, número, cidade - UF', help: 'Ponto de partida das rotas de entrega exibidas em Vendas é Entregas e no app Daggo Entregas.' },
            { k: 'deliveryAccessCode', l: 'Código geral do app do entregador (opcional)', t: 'password', col: 'cad-col-6', ph: 'Código compartilhado, se desejar', help: 'O ideal é dar um código individual a cada entregador em Pessoas é Equipe é Entregador. Se ficar vazio, valem os códigos individuais (ou DELIVERY_DRIVER_TOKEN no .env).' }
          ]
        },
        {
          title: 'Observações', icon: 'notes',
          fields: [
            { k: 'note', l: 'Observação', t: 'textarea', full: true }
          ]
        }
      ],
      fields: [
        { k: 'companyName', l: 'Nome da empresa', req: true },
        { k: 'cnpj', l: 'CNPJ' },
        { k: 'regime', l: 'Regime tributário', t: 'select', opts: ['Simples Nacional', 'Simples Nacional/MEI', 'Lucro Presumido', 'Lucro Real'] },
        { k: 'timezone', l: 'Fuso horário', t: 'select', opts: ['America/Sao_Paulo', 'America/Manaus', 'America/Belem', 'America/Cuiaba', 'America/Fortaleza', 'America/Recife'] },
        { k: 'currency', l: 'Moeda', t: 'select', opts: ['BRL', 'USD', 'EUR'] },
        { k: 'lowStockAlert', l: 'Exibir alertas de estoque baixo', t: 'check' },
        { k: 'factoryAddress', l: 'Endereço da fábrica (origem das entregas)' },
        { k: 'deliveryAccessCode', l: 'Código geral do app do entregador (opcional)' },
        { k: 'note', l: 'Observação', t: 'textarea' }
      ],
      beforeSave: (next) => { if (erp().settings) erp().settings.storeName = next.companyName; return next; }
    },
    'config-certificado': {
      key: 'digitalCert', cardTitle: 'Certificado digital A1', cardIcon: 'verified_user', savedMsg: 'Dados do certificado salvos.',
      intro: 'Controle local do certificado digital A1 usado para emissão fiscal. O arquivo <strong>.pfx</strong> não é enviado nem armazenado por esta tela: a instalação e o uso do certificado na SEFAZ dependem do emissor fiscal/integração habilitada no servidor. Aqui ficam apenas o nome do arquivo, a validade e a observação.',
      fields: [
        { k: 'configured', l: 'Certificado instalado/configurado no emissor', t: 'check' },
        { k: 'fileName', l: 'Nome do arquivo do certificado', ph: 'Ex.: certificado-daggo.pfx' },
        { k: 'validUntil', l: 'Validade do certificado', t: 'date' },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ]
    },
    'config-contador': {
      key: 'accountantConfig', cardTitle: 'Dados do contador', cardIcon: 'account_balance', savedMsg: 'Dados do contador salvos.',
      intro: 'Cadastro do contador responsável e preferência de envio dos XMLs fiscais. O envio automático por e-mail depende de servidor de e-mail configurado e integração fiscal habilitada; os destinatários ficam em <strong>Cadastro de e-mail XML</strong>.',
      fields: [
        { k: 'name', l: 'Nome do contador / escritório' },
        { k: 'email', l: 'E-mail' },
        { k: 'phone', l: 'Telefone' },
        { k: 'sendXml', l: 'Enviar XMLs automaticamente quando a integração estiver habilitada', t: 'check' },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ]
    },
    'config-efi': {
      key: 'efiConfig', cardTitle: 'Integração EFI (Pix e boletos)', cardIcon: 'payments', savedMsg: 'Configuração EFI salva.',
      intro: 'Credenciais da integração EFI para cobranças Pix e boletos. Os dados ficam salvos localmente no servidor do ERP. <strong>A integração não é ativada por esta tela</strong>: a geração e a consulta reais de cobranças exigem o servidor configurado com as credenciais e o certificado da EFI.',
      fields: [
        { k: 'enabled', l: 'Integração habilitada (controle local)', t: 'check' },
        { k: 'sandbox', l: 'Ambiente sandbox (testes)', t: 'check' },
        { k: 'clientId', l: 'Client ID', ph: 'Informe o Client ID da EFI' },
        { k: 'clientSecret', l: 'Client Secret', ph: 'Informe o Client Secret' },
        { k: 'pixKey', l: 'Chave Pix', ph: 'Chave Pix usada para recebimentos' }
      ]
    },
    'config-consulta-credito': {
      key: 'creditBureauConfig', cardTitle: 'Consulta SPC / Serasa', cardIcon: 'manage_search', savedMsg: 'Configuração da consulta de crédito salva.',
      intro: 'Configuração da consulta rápida de crédito usada no botão <strong>Consultar cliente</strong>. Sem endpoint configurado, o sistema faz uma análise rápida interna (validação de CPF/CNPJ, bloqueio e contas vencidas), sem consultar os birôs. Para consultar SPC Brasil ou Serasa Experian de verdade, informe o endpoint do provedor/credenciador e o token: o ERP envia um POST JSON com <code>provider</code>, <code>documento</code>, <code>tipoDocumento</code>, <code>nome</code>, <code>dataNascimento</code>, <code>email</code> e <code>telefone</code>, e espera uma resposta JSON com <code>status</code> (regular/restricao), <code>resumo</code> e <code>restricoes</code>.',
      fields: [
        { k: 'enabled', l: 'Usar integração SPC/Serasa configurada', t: 'check' },
        { k: 'provider', l: 'Provedor', t: 'select', opts: [{ value: 'spc', label: 'SPC Brasil' }, { value: 'serasa', label: 'Serasa Experian' }], col: 'cad-col-4' },
        { k: 'endpoint', l: 'Endpoint da API/credenciador', ph: 'https://...', col: 'cad-col-8' },
        { k: 'token', l: 'Token / chave de API', t: 'password', ph: 'Informe o token do provedor', col: 'cad-col-6' }
      ]
    }
  };

  async function renderNuvemshopConfig(ctx) {
    await ensureErp();
    return renderConfigForm(ctx, {
      key: 'nuvemshopConfig', cardTitle: 'Integração Nuvemshop', cardIcon: 'shopping_bag', savedMsg: 'Configuração Nuvemshop salva.',
      intro: 'Credenciais da loja Nuvemshop (Store ID e token). A configuração fica salva localmente; a sincronização automática de pedidos, estoque e categorias depende de integração habilitada no servidor. As listas abaixo são registros locais que você mantém nas telas do menu Nuvemshop.',
      fields: [
        { k: 'enabled', l: 'Integração habilitada (controle local)', t: 'check' },
        { k: 'storeId', l: 'Store ID', ph: 'ID da loja na Nuvemshop' },
        { k: 'token', l: 'Token de acesso', ph: 'Token da API da Nuvemshop' },
        { k: 'note', l: 'Observação', t: 'textarea', full: true }
      ],
      bottomHtml: () => {
        const orders = arr('nuvemshopOrders').slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 6);
        const stock = arr('nuvemshopStock').slice(0, 6);
        const cats = arr('nuvemshopCategories');
        return `<div class="two-col">
          <div class="card"><div class="card-head"><h3><span class="mi">shopping_bag</span>Últimos pedidos locais</h3><a class="btn sm ghost" href="#/nuvemshop-pedidos">Gerenciar</a></div><div class="card-body">
            ${tableHtml([{ l: 'Pedido' }, { l: 'Cliente' }, { l: 'Valor', cls: 'num' }, { l: 'Situação' }], orders.map((o) => `<tr><td><strong>${esc(o.number || '—')}</strong><span class="sub">${esc(dateBR(o.date))}</span></td><td>${esc(o.customer || '—')}</td><td class="num">${esc(money(o.total))}</td><td>${badge(o.status)}</td></tr>`).join(''), 'Nenhum pedido local registrado.', false)}
          </div></div>
          <div class="card"><div class="card-head"><h3><span class="mi">inventory_2</span>Estoque espelhado</h3><a class="btn sm ghost" href="#/nuvemshop-estoque">Gerenciar</a></div><div class="card-body">
            ${tableHtml([{ l: 'Produto' }, { l: 'SKU' }, { l: 'Estoque', cls: 'num' }, { l: 'Situação' }], stock.map((s) => `<tr><td><strong>${esc(s.product || '—')}</strong></td><td>${esc(s.sku || '—')}</td><td class="num">${esc(fmtNum(s.stock))}</td><td>${badge(s.status)}</td></tr>`).join(''), 'Nenhum item de estoque local.', false)}
          </div></div>
        </div>
        <div class="card"><div class="card-head"><h3><span class="mi">category</span>Categorias da loja</h3><span class="toolbar-count">${cats.length} categoria(s)</span></div><div class="card-body">
          ${cats.length ? `<div class="tags">${cats.map((c) => `<span class="badge ${c.active === false ? '' : 'orange'}">${esc(c.name)}${c.externalId ? ` · ${esc(c.externalId)}` : ''}</span>`).join('')}</div>` : hintHtml('info', 'Nenhuma categoria local cadastrada. Use a tela <a href="#/nuvemshop-categorias"><strong>Categorias</strong></a> para cadastrar.')}
        </div></div>`;
      }
    });
  }
  async function renderEmissaoNfe(ctx) {
    return renderSalesList(ctx, { emit: 'NF-e', note: 'Emissão de NF-e vinculada às vendas concluídas. O documento é registrado localmente com numeração, série e status pendente; a autorização na SEFAZ exige certificado digital e integração fiscal habilitada.' });
  }

  // ============================================================
  // Registro de telas, menu e roteamento
  // ============================================================
  const plainText = (html) => String(html ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const shortText = (s, n = 150) => { const t = plainText(s); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };



  async function renderFinContas(ctx) {
    await ensureErp();
    const ui = state.ui['finContas'] || (state.ui['finContas'] = { q: '', view: 'list', editingId: null, draft: null });
    const list = arr('bankAccounts');
    const users = arr('users');

    const BANKS = ['Banco do Brasil','Bradesco','Caixa Econômica Federal','Itaú','Santander','Sicoob','Sicredi','Nubank','Inter','BTG Pactual','Banco Original','C6 Bank','PagBank','Mercado Pago','Stone','Safra','Banrisul','Outro'];
    const emptyDraft = () => ({
      bank:'', name:'', active:true, agency:'', agencyDigit:'', account:'', accountDigit:'', creditLimit:0,
      type:'Conta corrente', balance:0,
      allUsersExtrato:true, allowedUsers:[],
      cards:[]
    });

    function openForm(item) {
      ui.view = 'form';
      ui.editingId = item?.id || null;
      ui.draft = item ? JSON.parse(JSON.stringify({ ...emptyDraft(), ...item })) : emptyDraft();
      render();
    }
    function closeForm() { ui.view='list'; ui.editingId=null; ui.draft=null; render(); }

    async function saveDraft() {
      const d = ui.draft;
      if (!String(d.name||'').trim()) throw new Error('Informe a descri??o da conta.');
      if (!String(d.bank||'').trim()) throw new Error('Selecione o banco.');
      d.name = String(d.name||'').trim();
      d.bank = String(d.bank||'').trim();
      d.creditLimit = round2(num(d.creditLimit));
      d.balance = round2(num(d.balance));
      d.allowedUsers = Array.isArray(d.allowedUsers) ? d.allowedUsers : [];
      d.cards = (Array.isArray(d.cards)?d.cards:[]).map(c=>({
        id: c.id || uid('card'),
        holderName: String(c.holderName||'').trim(),
        number: String(c.number||'').trim(),
        validity: String(c.validity||'').trim(),
        closingDay: String(c.closingDay||'').trim(),
        dueDay: String(c.dueDay||'').trim(),
        defaultForPurchase: !!c.defaultForPurchase
      })).filter(c=>c.holderName || c.number);

      if (ui.editingId) {
        const i = list.findIndex(x=>x.id===ui.editingId);
        const rec = { ...(i>=0?list[i]:{}), ...d, id: ui.editingId };
        if (i>=0) list[i]=rec; else list.push(rec);
      } else {
        list.push({ ...d, id: uid('ba') });
      }
      await saveErp();
      toast(ui.editingId ? 'Conta atualizada.' : 'Conta cadastrada.');
      closeForm();
    }

    function renderList() {
      ctx.setActions(`<button class="btn primary" type="button" id="btnNewBankAcc"><span class="mi">add</span>Nova conta</button>`);
      const q = norm(ui.q||'').trim();
      const rows = list.filter(x => !q || norm(`${x.name} ${x.bank} ${x.agency} ${x.account}`).includes(q));
      ctx.root.innerHTML = `${hintHtml('account_balance', 'Cadastre contas bancárias e caixinhas. O saldo/limite e os dados bancários ficam disponíveis para o financeiro.', 'blue')}
        <div class="card"><div class="card-body">
          <div class="toolbar">
            <div class="input-search"><span class="mi">search</span><input class="input" id="baSearch" placeholder="Buscar por banco, descri??o, agência..." value="${esc(ui.q||'')}" autocomplete="off"></div>
            <span class="toolbar-count">${rows.length} conta(s)</span>
          </div>
          ${tableHtml([{l:'Banco'},{l:'Descrição'},{l:'Agência'},{l:'Conta'},{l:'Limite de crédito',cls:'num'},{l:'Ativa'}], rows.map(x=>`<tr>
            <td>${esc(x.bank||'?')}</td>
            <td><strong>${esc(x.name||'?')}</strong></td>
            <td class="nowrap">${esc(x.agency||'?')}${x.agencyDigit?'-'+esc(x.agencyDigit):''}</td>
            <td class="nowrap">${esc(x.account||'?')}${x.accountDigit?'-'+esc(x.accountDigit):''}</td>
            <td class="num">${esc(money(x.creditLimit ?? x.balance ?? 0))}</td>
            <td>${badge(x.active!==false?'ativo':'inativo')}</td>
            <td class="actions">
              <button class="icon-btn" type="button" data-ba-edit="${esc(x.id)}" title="Editar"><span class="mi">edit</span></button>
              <button class="icon-btn danger" type="button" data-ba-del="${esc(x.id)}" title="Excluir"><span class="mi">delete</span></button>
            </td>
          </tr>`).join(''), 'Nenhuma conta cadastrada.', true)}
        </div></div>`;
      document.getElementById('btnNewBankAcc')?.addEventListener('click', ()=>openForm(null));
      ctx.root.querySelector('#baSearch')?.addEventListener('input', (e)=>{ ui.q=e.target.value; renderList(); });
      ctx.root.querySelectorAll('[data-ba-edit]').forEach(btn=>btn.addEventListener('click', ()=>{ const item=list.find(x=>x.id===btn.getAttribute('data-ba-edit')); if(item) openForm(item); }));
      ctx.root.querySelectorAll('[data-ba-del]').forEach(btn=>btn.addEventListener('click', async ()=>{
        const item=list.find(x=>x.id===btn.getAttribute('data-ba-del')); if(!item) return;
        const ok = await confirmDialog('Excluir conta', `Excluir a conta ${item.name||''}?`, 'Excluir'); if(!ok) return;
        const i=list.findIndex(x=>x.id===item.id); if(i>=0) list.splice(i,1);
        await saveErp(); toast('Conta excluída.'); render();
      }));
    }

    function renderForm() {
      const d = ui.draft;
      const isEdit = !!ui.editingId;
      ctx.setActions(`<button class="btn ghost" type="button" id="baBack"><span class="mi">arrow_back</span>Voltar</button><button class="btn primary" type="button" id="baSave"><span class="mi">save</span>Salvar</button>`);
      const bankOptions = ['<option value="">Escolha uma opção</option>'].concat(BANKS.map(b=>`<option value="${esc(b)}"${d.bank===b?' selected':''}>${esc(b)}</option>`)).join('');
      const usersHtml = users.length ? users.map(u=>{
        const checked = d.allUsersExtrato || (Array.isArray(d.allowedUsers) && d.allowedUsers.includes(u.id));
        const dis = d.allUsersExtrato ? ' disabled' : '';
        return `<label style="display:flex;gap:8px;align-items:center;padding:6px 0"><input type="checkbox" data-user-id="${esc(u.id)}"${checked?' checked':''}${dis}> <span>${esc(u.name||u.nome||u.id)}</span></label>`;
      }).join('') : '<div class="muted">Nenhum usuário cadastrado.</div>';

      const cards = Array.isArray(d.cards) ? d.cards : [];
      const cardsHtml = cards.map((c, idx)=>`
        <div class="card" style="margin-top:10px"><div class="card-body">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><strong>Cartão ${idx+1}</strong><button class="icon-btn danger" type="button" data-card-del="${idx}" title="Remover cartão"><span class="mi">delete</span></button></div>
          <div class="cad-grid">
            <div class="cad-field cad-col-6"><label>Nome impresso</label><input class="input" data-card="${idx}" data-k="holderName" value="${esc(c.holderName||'')}"></div>
            <div class="cad-field cad-col-6"><label>Número</label><input class="input" data-card="${idx}" data-k="number" value="${esc(c.number||'')}" placeholder="0000 0000 0000 0000"></div>
            <div class="cad-field cad-col-3"><label>Validade</label><input class="input" data-card="${idx}" data-k="validity" value="${esc(c.validity||'')}" placeholder="MM/AA"></div>
            <div class="cad-field cad-col-3"><label>Dia fechamento</label><input class="input" data-card="${idx}" data-k="closingDay" value="${esc(c.closingDay||'')}" placeholder="Ex.: 10"></div>
            <div class="cad-field cad-col-3"><label>Dia vencimento</label><input class="input" data-card="${idx}" data-k="dueDay" value="${esc(c.dueDay||'')}" placeholder="Ex.: 20"></div>
            <div class="cad-field cad-col-3"><label class="switch" style="margin-top:28px"><input type="checkbox" data-card="${idx}" data-k="defaultForPurchase"${c.defaultForPurchase?' checked':''}><span class="switch-ui"></span><span class="switch-desc">Padrão para compras</span></label></div>
          </div>
        </div></div>`).join('');

      ctx.root.innerHTML = `
        <div class="card"><div class="card-head"><h3><span class="mi">account_balance</span>${isEdit ? 'Editar conta' : 'Cadastro de Conta'}</h3></div>
        <div class="card-body">
          <h4 style="margin:0 0 14px 0">Dados da conta</h4>
          <div class="cad-grid">
            <div class="cad-field cad-col-6"><label>Banco <span style="color:#d33">*</span></label><select class="select" id="baBank">${bankOptions}</select></div>
            <div class="cad-field cad-col-6"><label>Descrição da conta <span style="color:#d33">*</span></label><input class="input" id="baName" value="${esc(d.name||'')}" placeholder="Ex.: Conta principal"></div>

            <div class="cad-field cad-col-3"><label>Situação</label>
              <label class="switch" style="margin-top:10px"><input type="checkbox" id="baActive"${d.active!==false?' checked':''}><span class="switch-ui"></span><span class="switch-label">${d.active!==false?'Ativo':'Inativo'}</span></label>
            </div>
            <div class="cad-field cad-col-3"><label>Limite de crédito</label><input class="input" id="baCreditLimit" value="${esc(fmtNum(d.creditLimit ?? 0))}" placeholder="0,00"></div>
            <div class="cad-field cad-col-6"><label>Tipo de conta</label>
              <select class="select" id="baType">${['Caixa','Conta corrente','Poupança','Cartão','Investimento'].map(t=>`<option value="${t}"${d.type===t?' selected':''}>${t}</option>`).join('')}</select>
            </div>

            <div class="cad-field cad-col-3"><label>Agência</label><input class="input" id="baAgency" value="${esc(d.agency||'')}"></div>
            <div class="cad-field cad-col-3"><label>Dígito</label><input class="input" id="baAgencyDigit" value="${esc(d.agencyDigit||'')}"></div>
            <div class="cad-field cad-col-3"><label>Conta</label><input class="input" id="baAccount" value="${esc(d.account||'')}"></div>
            <div class="cad-field cad-col-3"><label>Dígito</label><input class="input" id="baAccountDigit" value="${esc(d.accountDigit||'')}"></div>
          </div>

          <hr style="margin:18px 0;border:none;border-top:1px solid #eee">
          <h4 style="margin:0 0 10px 0">Usuários com acesso a conta</h4>
          <div class="cad-grid">
            <div class="cad-field cad-col-6">
              <label>Todos usuários com acesso ao módulo Extrato</label>
              <label class="switch" style="margin-top:10px"><input type="checkbox" id="baAllUsers"${d.allUsersExtrato?' checked':''}><span class="switch-ui"></span><span class="switch-label">${d.allUsersExtrato?'Sim':'Não'}</span></label>
            </div>
            <div class="cad-field cad-col-6">
              <label>Usuários com acesso</label>
              <div id="baUsersBox" style="margin-top:8px;max-height:180px;overflow:auto;border:1px solid #eee;border-radius:8px;padding:8px 10px">${usersHtml}</div>
            </div>
          </div>

          <hr style="margin:18px 0;border:none;border-top:1px solid #eee">
          <div style="display:flex;align-items:center;gap:10px;justify-content:space-between;flex-wrap:wrap">
            <h4 style="margin:0">Cadastro de cartões <span class="muted" style="font-weight:400">(opcional)</span></h4>
            <button class="btn ghost" type="button" id="baAddCard"><span class="mi">add</span>Adicionar cartão</button>
          </div>
          ${cardsHtml || '<div class="muted" style="margin-top:10px">Nenhum cartão cadastrado.</div>'}
        </div></div>`;

      const syncUsers = () => {
        const all = !!$('baAllUsers')?.checked;
        d.allUsersExtrato = all;
        const label = $('baAllUsers')?.closest('label')?.querySelector('.switch-label');
        if (label) label.textContent = all ? 'Sim' : 'Não';
        ctx.root.querySelectorAll('[data-user-id]').forEach(chk => { chk.disabled = all; if (all) chk.checked = true; });
      };

      document.getElementById('baBack')?.addEventListener('click', closeForm);
      document.getElementById('baSave')?.addEventListener('click', async ()=>{ try{ await saveDraft(); } catch(err){ toast(err.message||'Erro ao salvar.', 'error'); } });
      $('baBank')?.addEventListener('change', e=> d.bank = e.target.value);
      $('baName')?.addEventListener('input', e=> d.name = e.target.value);
      $('baActive')?.addEventListener('change', e=> { d.active = e.target.checked; const sp=e.target.closest('label')?.querySelector('.switch-label'); if(sp) sp.textContent=d.active?'Ativo':'Inativo'; });
      $('baCreditLimit')?.addEventListener('input', e=> d.creditLimit = moneyToNum(e.target.value));
      $('baType')?.addEventListener('change', e=> d.type = e.target.value);
      $('baAgency')?.addEventListener('input', e=> d.agency = e.target.value);
      $('baAgencyDigit')?.addEventListener('input', e=> d.agencyDigit = e.target.value);
      $('baAccount')?.addEventListener('input', e=> d.account = e.target.value);
      $('baAccountDigit')?.addEventListener('input', e=> d.accountDigit = e.target.value);
      $('baAllUsers')?.addEventListener('change', ()=>{ syncUsers(); if(!d.allUsersExtrato){ d.allowedUsers=[]; ctx.root.querySelectorAll('[data-user-id]').forEach(chk=>{ chk.checked=false; }); } });
      ctx.root.querySelectorAll('[data-user-id]').forEach(chk=>chk.addEventListener('change', ()=>{
        const id = chk.getAttribute('data-user-id');
        const set = new Set(Array.isArray(d.allowedUsers)?d.allowedUsers:[]);
        if (chk.checked) set.add(id); else set.delete(id);
        d.allowedUsers = Array.from(set);
      }));

      ctx.root.querySelector('#baAddCard')?.addEventListener('click', ()=>{ d.cards = Array.isArray(d.cards)?d.cards:[]; d.cards.push({ id:uid('card'), holderName:'', number:'', validity:'', closingDay:'', dueDay:'', defaultForPurchase:false }); renderForm(); });
      ctx.root.querySelectorAll('[data-card-del]').forEach(btn=>btn.addEventListener('click', ()=>{ const i=Number(btn.getAttribute('data-card-del')); if(Number.isFinite(i)){ d.cards.splice(i,1); renderForm(); } }));
      ctx.root.querySelectorAll('[data-card]').forEach(inp=>{
        const ev = inp.type==='checkbox' ? 'change' : 'input';
        inp.addEventListener(ev, ()=>{
          const i = Number(inp.getAttribute('data-card')); const k = inp.getAttribute('data-k');
          if (!d.cards[i]) return;
          d.cards[i][k] = inp.type==='checkbox' ? inp.checked : inp.value;
        });
      });
    }

    function render() { if (ui.view === 'form') renderForm(); else renderList(); }
    render();
  }

  async function renderConfigChaves(ctx) {
    const token = (state.token || localStorage.getItem('daggo_pdv_admin_token') || localStorage.getItem('daggo:pdvToken') || localStorage.getItem('daggo_admin_token') || localStorage.getItem('adminToken') || '');
    const headers = { 'Content-Type': 'application/json', 'x-admin-token': token };
    ctx.setActions(`<button class="btn primary" type="button" id="btnSaveKeys"><span class="mi">save</span>Salvar chaves</button>`);
    ctx.root.innerHTML = `${hintHtml('vpn_key', 'Cole aqui suas chaves de integra??o. Ao salvar, o sistema grava no <strong>.env</strong> do backend e aplica automaticamente (sem precisar procurar em vários lugares). Campos de senha/chave secreta ficam ocultos por segurança; para trocar, cole uma nova chave e salve.', 'blue')}
      <div class="card"><div class="card-body" id="keysWrap"><div class="muted">Carregando chaves...</div></div></div>`;

    let data;
    try {
      const r = await fetch(apiBase() + '/api/config/keys', { headers });
      data = await r.json().catch(()=> ({}));
      if (!r.ok) throw new Error(data?.error || ('Falha ao carregar ('+r.status+')'));
    } catch (err) {
      ctx.root.querySelector('#keysWrap').innerHTML = `<div class="empty">Não foi possível carregar as chaves: ${esc(err.message || String(err))}</div>`;
      return;
    }

    const groups = [];
    for (const item of (data.keys || [])) {
      let g = groups.find(x => x.name === item.group);
      if (!g) { g = { name: item.group, items: [] }; groups.push(g); }
      g.items.push(item);
    }

    const fieldHtml = (item) => {
      const isSecret = !!item.secret;
      const val = isSecret ? '' : (item.value || '');
      const ph = isSecret ? (item.configured ? `Configurada (${item.masked || 'oculta'}) ? cole nova para substituir` : 'Cole a chave aqui') : 'Cole/edite aqui';
      const status = item.configured ? '<span class="badge green">Configurada</span>' : '<span class="badge amber">Faltando</span>';
      const clearBtn = isSecret && item.configured ? `<label style="display:inline-flex;gap:6px;align-items:center;margin-top:6px;font-size:12px;color:#666"><input type="checkbox" data-clear="${esc(item.key)}"> Limpar chave</label>` : '';
      return `<div class="cad-field cad-col-6" style="margin-bottom:10px">
        <label style="display:block;font-weight:700;margin-bottom:6px">${esc(item.label)} ${status}</label>
        <input class="input" type="${isSecret ? 'password' : 'text'}" data-key="${esc(item.key)}" value="${esc(val)}" placeholder="${esc(ph)}" autocomplete="off" style="width:100%">
        ${clearBtn}
        <div class="muted" style="font-size:12px;margin-top:4px">${esc(item.key)}</div>
      </div>`;
    };

    ctx.root.querySelector('#keysWrap').innerHTML = groups.map(g => `
      <div style="margin-bottom:18px">
        <h3 style="margin:0 0 10px 0;display:flex;align-items:center;gap:8px"><span class="mi">folder_open</span>${esc(g.name)}</h3>
        <div class="cad-grid">${g.items.map(fieldHtml).join('')}</div>
      </div>
    `).join('') + `<div class="muted" style="font-size:12px">Arquivo: ${esc(data.file || '.env')}</div>`;

    ctx.root.querySelector('#btnSaveKeys')?.addEventListener('click', async () => {
      const btn = ctx.root.querySelector('#btnSaveKeys');
      const keys = {};
      ctx.root.querySelectorAll('[data-key]').forEach(inp => {
        const k = inp.getAttribute('data-key');
        keys[k] = inp.value;
      });
      ctx.root.querySelectorAll('[data-clear]').forEach(chk => {
        const k = chk.getAttribute('data-clear');
        if (chk.checked) keys[k + '__clear'] = true;
      });
      try {
        if (btn) { btn.disabled = true; btn.innerHTML = '<span class="mi spin">sync</span>Salvando...'; }
        const r = await fetch(apiBase() + '/api/config/keys', { method:'POST', headers, body: JSON.stringify({ keys }) });
        const out = await r.json().catch(()=> ({}));
        if (!r.ok) throw new Error(out?.error || ('Falha ao salvar ('+r.status+')'));
        toast('Chaves salvas e aplicadas.');
        await renderRoute();
      } catch (err) {
        toast(err.message || 'Erro ao salvar chaves.', 'error');
      } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<span class="mi">save</span>Salvar chaves'; }
      }
    });
  }

  const SCREENS = {
    inicio: { sub: 'Visão geral do sistema: vendas, estoque, financeiro e pendências.', render: renderInicio },
    graficos: { sub: 'Gráficos em 3D de produtos vendidos, valor recebido, cidades e mapa do Brasil. Exclusivo para administradores.', render: renderGraficos },
    clientes: { sub: 'Cadastro completo, classificação de crédito e histórico de compras.', render: renderClientes },
    'cliente-cadastro': { sub: 'Cadastro completo de cliente (padrão Velo).', render: renderClienteCadastro },
    produtos: { sub: 'Catalogo do PDV e cadastro de produtos do ERP.', render: renderProdutos },
    'produto-cadastro': { sub: 'Cadastro completo de produto (padrão Velo).', render: renderProdutoCadastro },
    'produtos-alteracao-rapida': { sub: 'Altere o preço de venda dos produtos e salve tudo de uma vez.', render: renderQuickEdit },
    'estoque-movimentacoes': { sub: 'Entradas, saídas, ajustes e transferências de estoque.', render: renderMovimentacoes },
    'estoque-movimentacao-cadastro': { sub: 'Cadastro de movimentação de estoque (padrão Velo).', render: renderMovimentacaoCadastro },
    'estoque-entrada-notas': { sub: 'Importaao de XML de NF-e e entradas manuais.', render: renderEntradaNotas },
    'estoque-trocas': { sub: 'Trocas e devoluções de vendas, com opção de repor o estoque.', render: renderTrocas },
    'estoque-producao': { sub: 'Registro de produção com entrada no estoque.', render: renderProducao },
    'estoque-balanco': { sub: 'Contagem de estoque e ajuste das divergências.', render: renderBalanco },
    'estoque-produtos-producao': { sub: 'Insumos e matérias-primas usados na criação dos produtos.', render: renderEstoqueProducao },
    'estoque-insumo-cadastro': { sub: 'Cadastro de insumo / matéria-prima (padrão Velo).', render: renderInsumoCadastro },
    'estoque-formulas': { sub: 'Fórmulas (fichas técnicas) dos produtos fabricados.', render: renderFormulas },
    'estoque-exportacao': { sub: 'Arquivos para balança e busca de preços.', render: renderExportacao },
    'estoque-etiquetas': { sub: 'Emissão de etiquetas de produtos com pré-visualização.', render: renderEtiquetas },
    'vendas-nfce': { sub: 'Vendas concluídas e registro local de NFC-e.', render: renderNfce },
    'vendas-nfe': { sub: 'Registro local de NF-e para vendas concluídas.', render: renderNfe },
    'vendas-pedidos': { sub: 'Pedidos e vendas concluídas no PDV.', render: renderPedidos },
    'vendas-emissao-nfe': { sub: 'Emissão de NF-e a partir das vendas registradas.', render: renderEmissaoNfe },
    'vendas-relacao': { sub: 'Relacao completa de vendas com filtros e exportação.', render: renderRelacaoVendas },
    'vendas-entregas': { sub: 'Acompanhe entregas (preparando, em rota, finalizada) e veja a rota da fábrica até o cliente desenhada no mapa.', render: renderEntregas },
    'vendas-resumo': { sub: 'Indicadores, gráficos e rankings das vendas.', render: renderResumoVendas },
    'vendas-documentos-fiscais': { sub: 'Documentos fiscais registrados localmente (sem transmissão).', render: renderFiscalDocs },
    'vendas-conferencia-caixa': { sub: 'Conferência das vendas do dia por forma de pagamento e fechamento.', render: renderCashClosing },
    'vendas-comissoes-relatorio': { sub: 'Comissões por vendedor no período.', render: renderCommission },
    'fin-receber': { sub: 'Contas a receber: vencimentos, baixas e atrasos.', render: renderReceber },
    'fin-pagar': { sub: 'Contas a pagar: vencimentos, baixas e atrasos.', render: renderPagar },
    'fin-extrato-caixa': { sub: 'Livro caixa com entradas e saídas por conta e categoria.', render: renderExtratoCaixa },
    'fin-extrato-categorias': { sub: 'Receitas e despesas agrupadas por categoria.', render: renderExtratoCategorias },
    'fin-conciliacao-cartoes': { sub: 'Conferência dos recebíveis de cartão com as vendas.', render: renderConciliacaoCartoes },
    'fin-importacao-contas': { sub: 'Importacao de lançamentos de caixa e contas via CSV.', render: renderImportacaoContas },
    'fin-boletos': { sub: 'Cadastro, acompanhamento e impressão de boletos (controle local).', render: (ctx) => renderBoletos(ctx, { note: 'Controle local de boletos: cadastre, acompanhe o vencimento, imprima os dados e marque como pago. A emissão bancária registrada depende de integração habilitada (Asaas/EFI).' }) },
    'fidelidade-resgates': { sub: 'Saldos de pontos dos clientes e resgate de prêmios/cashback.', render: renderFidelidadeResgates },
    'config-importacao-dados': { sub: 'Importação em massa de clientes e produtos.', render: renderImportacaoDados },
    'fin-contas': { sub: 'Cadastro de contas bancárias e caixinhas (modelo completo).', render: renderFinContas },
    'fin-novos-cadastros': { sub: 'Novos clientes cadastrados pelo PDV.', render: renderNovosCadastros },
    'config-chaves': { sub: 'Chaves e integra??es (WhatsApp, Asaas, e-mail).', render: renderConfigChaves },
    'config-download-xml': { sub: 'Armazenamento e download de XMLs fiscais.', render: renderXmlDownload },
    relatorios: { sub: 'Relatorios do sistema com filtros, exportação e impressão.', render: (ctx) => renderRelatorio(ctx, {}) },
    'relatorios-novos': { sub: 'Monte relatórios personalizados e salve para reutilizar.', render: renderRelatorioNovos },
    'relatorios-entregas-historico': { sub: 'Histrico de entregas com data/horário de saída e recebimento.', render: renderHistoricoEntregas },
    'asaas-boletos': { sub: 'Boletos com foco na integração Asaas (controle local).', render: renderBoletosAsaas },
    'asaas-vincular-conta': { sub: 'Configuração da conta Asaas para cobranças.', render: renderAsaasVincular },
    'asaas-criar-conta': { sub: 'Cadastro local de subcontas Asaas.', render: renderAsaasCriarConta },
    'nuvemshop-config': { sub: 'Integração e listas locais da Nuvemshop.', render: renderNuvemshopConfig }
  };
  for (const [id, cfg] of Object.entries(CRUD_SCREENS)) {
    SCREENS[id] = { sub: shortText(cfg.intro) || 'Cadastre, edite, pesquise e exporte os registros desta tela.', render: (ctx) => renderCrud(ctx, cfg) };
  }
  // overrides custom
  SCREENS['fin-contas'] = { sub: 'Cadastro de contas bancárias e caixinhas (modelo completo).', render: renderFinContas };
  for (const [id, cfg] of Object.entries(CONFIG_SCREENS)) {
    SCREENS[id] = { sub: shortText(cfg.intro) || 'Configuracoes do sistema.', render: (ctx) => renderConfigForm(ctx, cfg) };
  }

  // Árvore do menu — espelha os 14 grupos do Velo Sistema (cada folha tem tela própria)
  const MENU = [
    { id: 'inicio', title: 'Início', icon: 'home', leaf: true },
    {
      id: 'pessoas', title: 'Pessoas', icon: 'group', children: [
        { title: 'Pessoas', items: [{ id: 'clientes', title: 'Cliente' }, { id: 'fornecedores', title: 'Fornecedor' }, { id: 'clientes-classificacoes', title: 'Classificação de cliente' }] },
        { title: 'Equipe', items: [{ id: 'entregadores', title: 'Entregador' }, { id: 'vendedores', title: 'Vendedor' }] },
        { title: 'Usurios', items: [{ id: 'usuarios', title: 'Usurios' }, { id: 'usuarios-grupos', title: 'Grupos de acesso' }, { id: 'usuarios-turnos', title: 'Turnos' }] }
      ]
    },
    {
      id: 'produtos', title: 'Produtos', icon: 'inventory_2', children: [
        { title: 'Produtos', items: [{ id: 'produtos', title: 'Produtos' }, { id: 'produtos-alteracao-rapida', title: 'Alteração rápida' }, { id: 'produtos-grupos', title: 'Grupos' }, { id: 'produtos-marcas', title: 'Marcas' }] },
        { title: 'Auxiliares', items: [{ id: 'produtos-unidades', title: 'Unidade' }, { id: 'produtos-grupos-tributarios', title: 'Grupo tributário' }, { id: 'produtos-tabelas-preao', title: 'Tabela de preços' }, { id: 'produtos-estoque-multiempresas', title: 'Estoque multiempresas' }, { id: 'produtos-grades', title: 'Opções de grade' }, { id: 'produtos-aliquotas', title: 'Alíquota' }] }
      ]
    },
    {
      id: 'estoque', title: 'Estoque', icon: 'warehouse', children: [
        { title: 'Movimentaes', items: [{ id: 'estoque-movimentacoes', title: 'Movimentaes de estoque' }, { id: 'estoque-entrada-notas', title: 'Entrada de notas (Importaao de XML e manual)' }, { id: 'estoque-trocas', title: 'Trocas e devoluções' }, { id: 'estoque-mdfe', title: 'MD-e Manifesto Destinatário' }, { id: 'estoque-producao', title: 'Produção' }, { id: 'estoque-balanco', title: 'Balanço de produtos' }, { id: 'estoque-produtos-producao', title: 'Insumos / Matérias-primas' }] },
        { title: 'Configurações', items: [{ id: 'estoque-exportacao', title: 'Exportaao de arquivos (Arquivo para balança e busca preço)' }, { id: 'estoque-etiquetas', title: 'Emissao de etiquetas' }, { id: 'estoque-locais', title: 'Locais de estoques' }] }
      ]
    },
    {
      id: 'vendas', title: 'Vendas', icon: 'point_of_sale', children: [
        { title: 'Vendas', items: [{ id: 'vendas-nfce', title: 'Pedido NFC-e' }, { id: 'vendas-nfe', title: 'NF-e' }, { id: 'vendas-pedidos', title: 'Pedido' }, { id: 'vendas-emissao-nfe', title: 'Emissão de NF-e' }, { id: 'vendas-entregas', title: 'Entregas' }, { id: 'vendas-relacao', title: 'Relaao de vendas' }, { id: 'vendas-resumo', title: 'Resumo de vendas' }, { id: 'vendas-documentos-fiscais', title: 'Documentos Fiscais Emitidos' }, { id: 'vendas-conferencia-caixa', title: 'Conferência de caixa' }, { id: 'vendas-inutilizacao', title: 'Inutilização de notas' }, { id: 'vendas-marketplace', title: 'Intermediador Marketplace' }] },
        { title: 'Pré-venda', items: [{ id: 'vendas-prevendas', title: 'Pré-venda' }, { id: 'vendas-prevendas-relacao', title: 'Relação de Pré-venda' }] },
        { title: 'Formas e Prazos', items: [{ id: 'vendas-formas-recebimento', title: 'Formas de recebimento' }, { id: 'vendas-prazos-recebimento', title: 'Prazo de recebimento' }, { id: 'vendas-operadoras', title: 'Operadora de cartão' }] },
        { title: 'Comissões', items: [{ id: 'vendas-comissoes-grupos', title: 'Grupos de comissão' }, { id: 'vendas-comissoes-relatorio', title: 'Relatorio de comissão' }] }
      ]
    },
    {
      id: 'financeiro', title: 'Financeiro', icon: 'account_balance_wallet', children: [
        { title: 'Financeiro', items: [{ id: 'fin-receber', title: 'Contas a receber' }, { id: 'fin-pagar', title: 'Contas a pagar' }, { id: 'fin-extrato-caixa', title: 'Extrato de caixa' }, { id: 'fin-extrato-categorias', title: 'Extrato de categorias' }, { id: 'fin-conciliacao-cartoes', title: 'Conciliação de cartões' }, { id: 'fin-importacao-contas', title: 'Importacao de contas' }] },
        { title: 'Boletos', items: [{ id: 'fin-boletos', title: 'Impressão de boletos' }, { id: 'fin-remessas', title: 'Remessa de boletos' }, { id: 'fin-conciliacao-boletos', title: 'Conciliação de boletos' }] },
        { title: 'Auxiliares', items: [{ id: 'fin-contas', title: 'Cadastro de contas Bancárias e Caixinhas' }, { id: 'fin-categorias', title: 'Categorias' }, { id: 'fin-centros-custo', title: 'Centro de custo' }, { id: 'fin-novos-cadastros', title: 'Novos cadastros' }] }
      ]
    },
    {
      id: 'catalogo', title: 'Catelogo', icon: 'storefront', children: [
        { title: 'Catelogo', items: [{ id: 'catalogo-taxas', title: 'Taxas de entrega' }, { id: 'catalogo-config', title: 'Configurações' }, { id: 'catalogo-monitor', title: 'Monitor de pedidos' }] }
      ]
    },
    {
      id: 'fidelidade', title: 'Fidelidade', icon: 'card_giftcard', children: [
        { title: 'Fidelidade', items: [{ id: 'fidelidade-regras', title: 'Regras de funcionamento' }, { id: 'fidelidade-config', title: 'Configurações de fidelidade' }, { id: 'fidelidade-premios', title: 'Cadastrar prêmios' }, { id: 'fidelidade-resgates', title: 'Resgatar prêmios/cashback' }] }
      ]
    },
    {
      id: 'config', title: 'Configurações', icon: 'settings', children: [
        { title: 'Gerais', items: [{ id: 'config-gerais', title: 'Configurações gerais' }, { id: 'config-chaves', title: 'Chaves / Integrações' }, { id: 'config-certificado', title: 'Certificado digital' }, { id: 'config-campos', title: 'Campos personalizados' }, { id: 'config-importacao-dados', title: 'Importação de dados (Pessoas e produtos)' }] },
        { title: 'Minha Empresa', items: [{ id: 'config-empresas', title: 'Minhas empresas' }, { id: 'config-faturas', title: 'Faturas' }] },
        { title: 'Contador', items: [{ id: 'config-contador', title: 'Contador' }, { id: 'config-download-xml', title: 'Download de XML' }, { id: 'config-email-xml', title: 'Cadastro de e-mail XML' }] },
        { title: 'Integrações', items: [{ id: 'config-efi', title: 'EFI' }, { id: 'config-consulta-credito', title: 'Consulta SPC/Serasa' }] }
      ]
    },
    {
      id: 'ordem-servico', title: 'Ordem de Serviço', icon: 'build_circle', children: [
        { title: 'Ordem de Serviço', items: [{ id: 'ordem-servico', title: 'Ordem de Serviço' }, { id: 'ordem-servico-situacoes', title: 'Situação de OS' }] }
      ]
    },
    {
      id: 'relatorios', title: 'Relatórios', icon: 'assessment', children: [
        { title: 'Relatório', items: [{ id: 'relatorios', title: 'Relatório' }, { id: 'relatorios-novos', title: 'Relatorio (Novos)' }, { id: 'relatorios-entregas-historico', title: 'Histórico de entregas' }] }
      ]
    },
    {
      id: 'servico', title: 'Serviço', icon: 'handyman', children: [
        { title: 'Serviço', items: [{ id: 'servico-catalogo', title: 'Serviço' }, { id: 'servico-ordem-servico', title: 'Ordem de Serviço' }, { id: 'servico-status', title: 'Status OS' }] }
      ]
    },
    {
      id: 'asaas', title: 'ASAAS', icon: 'payments', children: [
        { title: 'ASAAS', items: [{ id: 'asaas-boletos', title: 'Impressão de boletos' }, { id: 'asaas-vincular-conta', title: 'Vincular conta' }, { id: 'asaas-criar-conta', title: 'Criar conta' }] }
      ]
    },
    {
      id: 'nuvemshop', title: 'Nuvemshop', icon: 'shopping_bag', children: [
        { title: 'Nuvemshop', items: [{ id: 'nuvemshop-config', title: 'Configurações' }, { id: 'nuvemshop-pedidos', title: 'Pedido Nuvemshop' }, { id: 'nuvemshop-estoque', title: 'Estoque NuvemShop' }, { id: 'nuvemshop-categorias', title: 'Categorias' }] }
      ]
    },
    { id: 'graficos', title: 'Gráficos', icon: 'bar_chart', leaf: true, adminOnly: true }
  ];
  const ROUTE_INDEX = new Map();
  for (const root of MENU) {
    if (root.leaf) { ROUTE_INDEX.set(root.id, { leafId: root.id, title: root.title, crumb: root.title, root }); continue; }
    for (const sub of (root.children || [])) {
      for (const leaf of (sub.items || [])) ROUTE_INDEX.set(leaf.id, { leafId: leaf.id, title: leaf.title, sub: sub.title, crumb: `${root.title} / ${sub.title}`, root });
    }
  }

  SCREENS['usuario-cadastro'] = { sub: 'Cadastro completo do usuário, no mesmo formato de ficha com seções.', render: renderUsuarioCadastro };
  ROUTE_INDEX.set('usuario-cadastro', { leafId: 'usuario-cadastro', title: 'Cadastro de usuário', sub: 'Pessoas / Usuários', crumb: 'Pessoas / Usuários / Cadastro', root: MENU.find(r=>r.id==='pessoas') });

  SCREENS['cliente-cadastro'] = { sub: 'Cadastro completo de cliente (padrão Velo).', render: renderClienteCadastro };
  ROUTE_INDEX.set('cliente-cadastro', { leafId: 'cliente-cadastro', title: 'Novo cliente', sub: 'Pessoas / Clientes', crumb: 'Pessoas / Clientes / Cadastro', root: MENU.find(r=>r.id==='pessoas') });

  SCREENS['produto-cadastro'] = { sub: 'Cadastro completo de produto (padrão Velo).', render: renderProdutoCadastro };
  ROUTE_INDEX.set('produto-cadastro', { leafId: 'produto-cadastro', title: 'Novo produto', sub: 'Produtos / Cadastro', crumb: 'Produtos / Cadastro / Produto', root: MENU.find(r=>r.id==='produtos') });

  SCREENS['estoque-movimentacao-cadastro'] = { sub: 'Cadastro de movimentação de estoque (padrão Velo).', render: renderMovimentacaoCadastro };
  ROUTE_INDEX.set('estoque-movimentacao-cadastro', { leafId: 'estoque-movimentacao-cadastro', title: 'Nova movimentação', sub: 'Estoque / Movimentacoes', crumb: 'Estoque / Movimentacoes / Nova', root: MENU.find(r=>r.id==='estoque') });

  SCREENS['estoque-insumo-cadastro'] = { sub: 'Cadastro de insumo / matéria-prima (padrão Velo).', render: renderInsumoCadastro };
  ROUTE_INDEX.set('estoque-insumo-cadastro', { leafId: 'estoque-insumo-cadastro', title: 'Novo insumo', sub: 'Estoque / Estoque de produção', crumb: 'Estoque / Estoque de produção / Insumo', root: MENU.find(r=>r.id==='estoque') });

  SCREENS['estoque-formulas'] = { sub: 'Fórmulas (fichas técnicas) dos produtos fabricados.', render: renderFormulas };
  ROUTE_INDEX.set('estoque-formulas', { leafId: 'estoque-formulas', title: 'Fórmulas', sub: 'Estoque / Estoque de produção', crumb: 'Estoque / Estoque de produção / Fórmulas', root: MENU.find(r=>r.id==='estoque') });
  

  function currentHashId() {
    try { return decodeURIComponent((location.hash || '').replace(/^#\/?/, '').split('?')[0]).trim() || 'inicio'; } catch { return 'inicio'; }
  }

  function renderMenu() {
    const nav = $('erpMenu');
    if (!nav) return;
    const active = state.routeInfo;
    const q = norm(state.menuQuery || '').trim();
    const matchLeaf = (leaf) => !q || norm(leaf.title || '').includes(q) || norm(leaf.id || '').includes(q);
    const matchRoot = (root) => {
      if (root.leaf) return !q || norm(root.title || '').includes(q);
      return (root.children || []).some(sub => (sub.items || []).some(matchLeaf) || (!q ? false : norm(sub.title||'').includes(q)));
    };

    const visibleMenu = MENU.filter((root) => !root.adminOnly || isAdminUser());
    const html = visibleMenu.filter(matchRoot).map((root) => {
      if (root.leaf) {
        const on = active?.root?.id === root.id;
        return `<div class="m-root${on ? ' active' : ''}"><button class="m-root-btn" type="button" data-route="${esc(root.id)}"><span class="m-root-ico"><span class="mi">${esc(root.icon)}</span></span><span class="m-root-label">${esc(root.title)}</span></button></div>`;
      }
      const isSearching = !!q;
      const open = isSearching ? true : state.openRoots.has(root.id);
      const on = active?.root?.id === root.id;
      const children = (root.children || []).map((sub) => {
        const items = (sub.items || []).filter(matchLeaf);
        if (!items.length) return '';
        return `<div class="m-sub"><div class="m-group-title">${esc(sub.title)}</div>${items.map((leaf) => `<button class="m-leaf-btn${active?.leafId === leaf.id ? ' active' : ''}" type="button" data-route="${esc(leaf.id)}">${esc(leaf.title)}</button>`).join('')}</div>`;
      }).join('');
      return `<div class="m-root${open ? ' open' : ''}${on ? ' active' : ''}">
        <button class="m-root-btn" type="button" data-root="${esc(root.id)}" aria-expanded="${open ? 'true' : 'false'}">
          <span class="m-root-ico"><span class="mi">${esc(root.icon)}</span></span>
          <span class="m-root-label">${esc(root.title)}</span>
          <span class="mi m-root-chevron">expand_more</span>
        </button>
        <div class="m-children"><div class="m-children-inner">${children}</div></div>
      </div>`;
    }).join('');

    nav.classList.toggle('searching', !!q);
    nav.innerHTML = `
      ${html || '<div class="menu-empty">Nenhum item encontrado.</div>'}
    `;
    const topSearch = $('topMenuSearch');
    if (topSearch && topSearch.value !== (state.menuQuery || '')) topSearch.value = state.menuQuery || '';

    const inp = nav.querySelector('#menuSearchInput');
    if (inp) {
      inp.addEventListener('input', (e) => {
        state.menuQuery = e.target.value;
        const pos = e.target.selectionStart;
        renderMenu();
        const inp2 = $('menuSearchInput');
        if (inp2) { inp2.focus(); inp2.setSelectionRange(pos, pos); }
      });
    }
    nav.querySelector('#menuSearchClear')?.addEventListener('click', () => { state.menuQuery = ''; renderMenu(); $('menuSearchInput')?.focus(); });
  }

  function setMenu(open) {
    state.menuOpen = !!open;
    $('erpApp')?.classList.toggle('menu-closed', !open);
  }

  function handleScreenError(root, err) { console.error('[ERP tela]', err);
    const pageActions = $('pageActions');
    if (pageActions) pageActions.innerHTML = '';
    if (err && (err.status === 401 || err.status === 403)) {
      const hasToken = Boolean(state.token);
      root.innerHTML = `<div class="card"><div class="card-body" style="text-align:center;padding:34px 18px">
        <span class="mi" style="font-size:46px;color:var(--orange)">lock</span>
        <h2 style="margin:10px 0 6px">Acesso administrativo necessário</h2>
        <p style="max-width:540px;margin:0 auto 14px;color:var(--muted);font-size:13.5px">${hasToken ? 'O token salvo neste navegador foi recusado pelo servidor. Informe novamente o token administrativo configurado no PC (variável <code>VIDEOS_ADMIN_TOKEN</code>).' : 'Esta tela usa dados protegidos do servidor (ERP, vendas, clientes, financeiro). Informe o token administrativo configurado no PC (variável <code>VIDEOS_ADMIN_TOKEN</code>) para liberar o sistema.'}</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="btn primary" type="button" data-open-token><span class="mi">key</span>Informar token do servidor</button><button class="btn ghost" type="button" data-retry><span class="mi">refresh</span>Tentar novamente</button></div>
        <p style="margin-top:14px;color:var(--muted);font-size:12px">O token fica salvo apenas neste navegador (localStorage) e é enviado no cabeçalho x-admin-token.</p>
      </div></div>`;
      return;
    }
    root.innerHTML = `${hintHtml('error', `Não foi possível carregar a tela: ${esc(err.message || 'erro inesperado')}`)}<button class="btn" type="button" data-retry><span class="mi">refresh</span>Tentar novamente</button>`;
  }

  async function renderRoute() {
    if (state._graficosTimer) { clearInterval(state._graficosTimer); state._graficosTimer = null; }
    if (state._graficosFocus) { window.removeEventListener('focus', state._graficosFocus); state._graficosFocus = null; }
    const seq = (state.renderSeq = (state.renderSeq || 0) + 1);
    const id = currentHashId();
    renderMenu(); // marca o item ativo depois; garante menu mesmo em rota inválida
    if (window.innerWidth <= 900) setMenu(false);
    const page = $('page');
    if (!page) return;
    const pageActions = $('pageActions');
    if (pageActions) pageActions.innerHTML = '';
    const holder = document.createElement('div');
    holder.className = 'page-inner';
    page.innerHTML = '';
    page.appendChild(holder);
    const info = ROUTE_INDEX.get(id);
    const screen = info ? SCREENS[id] : null;
    if (!info) {
      state.routeInfo = null;
      const t = $('pageTitle'); if (t) t.textContent = 'Tela não encontrada';
      const s = $('pageSub'); if (s) s.textContent = 'O endereço informado não corresponde a nenhum módulo do sistema.';
      const c = $('crumb'); if (c) c.textContent = 'Daggo ERP';
      document.title = 'Tela não encontrada | Daggo ERP';
      holder.innerHTML = `<div class="card"><div class="card-body"><div class="empty"><span class="mi">explore_off</span><strong>Módulo "${esc(id)}" não existe.</strong><p>Escolha um item no menu ao lado ou volte para o Início.</p><a class="btn primary" href="#/inicio"><span class="mi">home</span>Ir para o Início</a></div></div></div>`;
      return;
    }
    if (info.root && info.root.adminOnly && !isAdminUser()) {
      state.routeInfo = null;
      state.route = id;
      document.title = 'Acesso restrito | Daggo ERP';
      const crumb = $('crumb'); if (crumb) crumb.textContent = 'Daggo ERP';
      const titleEl = $('pageTitle'); if (titleEl) titleEl.textContent = 'Acesso restrito';
      const subEl = $('pageSub'); if (subEl) subEl.textContent = 'Esta tela é exclusiva para administradores.';
      holder.innerHTML = `<div class="card"><div class="card-body"><div class="empty"><span class="mi">lock</span><strong>Acesso restrito ao administrador.</strong><p>A aba Gráficos está disponível apenas para usuários com perfil de administrador.</p><a class="btn primary" href="#/inicio"><span class="mi">home</span>Ir para o Início</a></div></div></div>`;
      return;
    }
    state.routeInfo = info;
    state.route = id;
    state.openRoots.clear();
    if (info.root && !info.root.leaf) state.openRoots.add(info.root.id);
    renderMenu();
    const sc = screen || null;
    document.title = `${info.title} | Daggo ERP`;
    const crumb = $('crumb'); if (crumb) crumb.textContent = info.crumb || 'Daggo ERP';
    const titleEl = $('pageTitle'); if (titleEl) titleEl.textContent = info.title;
    const subEl = $('pageSub'); if (subEl) subEl.textContent = (sc && sc.sub) || '';
    if (!sc || typeof sc.render !== 'function') {
      holder.innerHTML = `<div class="card"><div class="card-body"><div class="empty"><span class="mi">construction</span><strong>Tela em construção.</strong><p>Este módulo ainda não possui uma tela implementada.</p></div></div></div>`;
      return;
    }
    const ctx = {
      root: holder, route: id, screen: { id, title: info.title, ...sc }, info,
      setActions(html) {
        const el = $('pageActions');
        if (seq === state.renderSeq && el) el.innerHTML = html || '';
        return el;
      }
    };
    try {
      await sc.render(ctx);
    } catch (err) {
      if (seq !== state.renderSeq) return;
      handleScreenError(holder, err);
      return;
    }
    if (seq !== state.renderSeq) return;
    if (state.erp) {
      const cl = $('companyLabel');
      if (cl) cl.textContent = erp().generalConfig?.companyName || 'Daggo Química';
    }
  }

  function openTokenModal(onSuccess) {
    openModal({
      title: 'Token do servidor', subtitle: 'Chave administrativa definida no arquivo .env do PC (VIDEOS_ADMIN_TOKEN).', size: 'sm',
      body: `<div class="token-box"><span class="mi">key</span><div><strong>Acesso protegido</strong><small>O token é enviado no cabeçalho x-admin-token em cada requisição e fica salvo somente neste navegador.</small></div></div>
        <div class="field" style="margin-top:12px"><label for="tokenInput">Token administrativo</label><input class="input" id="tokenInput" type="password" placeholder="Digite o token" value="${esc(state.token || readRememberedToken())}" autocomplete="off"></div>
        <label class="switch" for="tokenRemember" style="margin-top:10px"><input type="checkbox" id="tokenRemember"${readRememberedToken() ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-desc">Memorizar senha</span></label>
        <div id="tokenError" style="margin-top:10px"></div>`,
      foot: `<button class="btn" type="button" data-cancel-token>Cancelar</button><button class="btn primary" type="button" data-save-token><span class="mi">login</span>Entrar</button>`,
      onMount(m) {
        const input = m.querySelector('#tokenInput');
        setTimeout(() => { try { input.focus(); } catch { /* ignore */ } }, 30);
        const save = async () => {
          const val = input.value.trim();
          const errBox = m.querySelector('#tokenError');
          errBox.innerHTML = '';
          if (!val) { errBox.innerHTML = hintHtml('error', 'Informe o token administrativo.'); input.focus(); return; }
          const btn = m.querySelector('[data-save-token]');
          btn.disabled = true; btn.innerHTML = '<span class="mi spin">sync</span>Validando...';
          const prev = state.token;
          state.token = val;
          try {
            await api('/api/erp');
            const remember = Boolean(m.querySelector('#tokenRemember')?.checked);
            try {
              if (remember) {
                localStorage.setItem(TOKEN_KEY, val);
                localStorage.setItem(REMEMBER_TOKEN_KEY, val);
              } else {
                localStorage.removeItem(TOKEN_KEY);
                localStorage.removeItem(REMEMBER_TOKEN_KEY);
              }
            } catch { /* ignore */ }
            closeModal();
            invalidateAll();
            toast('Token salvo. Carregando o sistema...');
            if (typeof onSuccess === 'function') await onSuccess();
            else await renderRoute();
          } catch (err) {
            state.token = prev;
            btn.disabled = false; btn.innerHTML = '<span class="mi">login</span>Entrar';
            errBox.innerHTML = hintHtml('error', (err.status === 401 || err.status === 403) ? 'Token recusado pelo servidor. Confira o valor de VIDEOS_ADMIN_TOKEN no arquivo .env do PC.' : esc(err.message || 'Falha ao validar o token.'));
          }
        };
        m.querySelector('[data-save-token]').addEventListener('click', save);
        m.querySelector('[data-cancel-token]').addEventListener('click', closeModal);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
      }
    });
  }

  // ---------- Inicialização ----------
  function showErpAccessError(err) {
    const status = Number(err && err.status) || 0;
    const authError = status === 401 || status === 403;
    const configError = status === 503;
    const isFile = window.location.protocol === 'file:';
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.id = 'erpAccessGate';
      wrap.style.cssText = 'position:fixed;inset:0;background:rgba(15,15,15,.72);display:flex;align-items:center;justify-content:center;z-index:90;padding:16px;';
      const title = authError ? 'Acesso ao servidor negado' : configError ? 'Token administrativo não configurado' : 'Não foi possível conectar ao servidor';
      const message = authError
        ? 'O servidor recusou o token administrativo. Informe o token correto (definido em VIDEOS_ADMIN_TOKEN no .env do PC) para abrir o sistema.'
        : configError
          ? 'O servidor está rodando, mas falta configurar o token administrativo (VIDEOS_ADMIN_TOKEN) no arquivo .env. No aplicativo do PC, o arquivo deve ficar em <strong>%APPDATA%\\Daggo ERP\\.env</strong> (por exemplo, C:\\Users\\&lt;seu usuário&gt;\\AppData\\Roaming\\Daggo ERP\\.env). Depois de ajustar, reabra o aplicativo ou clique em Tentar novamente.'
          : (isFile
            ? 'O sistema foi aberto direto do arquivo (file://). Abra pelo endereço do servidor, por exemplo <a href="http://localhost:3109/erp.html" style="color:#c65a1e;font-weight:700">http://localhost:3109/erp.html</a>, com o servidor rodando.'
            : 'Verifique se o servidor está rodando no PC e tente novamente.');
      wrap.innerHTML = `<div style="width:min(460px,100%);background:#fff;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.35);padding:22px 20px;font-family:inherit;">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px"><span class="mi" style="font-size:28px;color:#c65a1e">${authError || configError ? 'key' : 'cloud_off'}</span><h2 style="margin:0;font-size:20px">${esc(title)}</h2></div>
        <p style="margin:0 0 14px;color:#555;line-height:1.45">${message}</p>
        ${configError && err && err.message ? `<p style="margin:0 0 14px;color:#777;font-size:13px">Detalhe do servidor: ${esc(err.message)}</p>` : ''}
        ${authError ? '<p style="margin:0 0 14px;color:#777;font-size:13px">Marque <strong>Memorizar senha</strong> para não precisar digitar o token de novo.</p>' : ''}
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          ${authError ? '<button class="btn primary" type="button" id="erpAccessToken"><span class="mi">key</span>Informar token</button>' : ''}
          <button class="btn" type="button" id="erpAccessRetry"><span class="mi">refresh</span>Tentar novamente</button>
        </div>
      </div>`;
      wrap.querySelector('#erpAccessRetry')?.addEventListener('click', () => { wrap.remove(); resolve(); });
      wrap.querySelector('#erpAccessToken')?.addEventListener('click', () => {
        openTokenModal(() => { wrap.remove(); resolve(); });
      });
      document.body.appendChild(wrap);
    });
  }

  async function requireUserLogin() {
    try { if (sessionStorage.getItem('daggo_erp_user_ok') === '1') return; } catch {}
    try {
      await ensureErp();
    } catch (err) {
      await showErpAccessError(err);
      return requireUserLogin();
    }
    const users = () => (arr('users').length ? arr('users') : [{ id:'admin', name:'Administrador', role:'admin', active:true, pin:'', password:'' }]);
    const activeUsers = () => users().filter(u => u && u.active !== false);
    const rememberedUser = (() => { try { return String(localStorage.getItem(REMEMBER_USER_KEY) || ''); } catch { return ''; } })();

    return await new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.id = 'erpLoginGate';
      wrap.style.cssText = 'position:fixed;inset:0;background:rgba(15,15,15,.72);display:flex;align-items:center;justify-content:center;z-index:99999;padding:16px;';
      let selectedUserId = '';
      const rememberPassword = (userId, pass, remember) => {
        const map = readRememberedPasswordMap();
        if (remember && pass) map[userId] = pass;
        else delete map[userId];
        writeRememberedPasswordMap(map);
        try {
          if (remember) localStorage.setItem(REMEMBER_USER_KEY, String(userId));
          else if (localStorage.getItem(REMEMBER_USER_KEY) === String(userId)) localStorage.removeItem(REMEMBER_USER_KEY);
        } catch { /* ignore */ }
      };
      const render = (msg='') => {
        const active = activeUsers();
        const prevDom = wrap.querySelector('#loginUser')?.value || '';
        const preferred = prevDom || selectedUserId || rememberedUser || '';
        selectedUserId = active.some(u => String(u.id) === String(preferred)) ? String(preferred) : String(active[0]?.id || '');
        const savedPassword = String(readRememberedPasswordMap()[selectedUserId] || '');
        const opts = active.map(u => `<option value="${esc(u.id)}"${String(u.id) === selectedUserId ? ' selected' : ''}>${esc(u.name || u.id)}</option>`).join('');
        wrap.innerHTML = `
          <div style="width:min(420px,100%);background:#fff;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.35);padding:22px 20px;">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px"><span class="mi" style="font-size:28px;color:#c65a1e">lock</span><h2 style="margin:0;font-size:22px">Entrar no ERP</h2></div>
            <p style="margin:0 0 14px;color:#666">Digite sua senha para abrir o sistema.</p>
            <div style="display:grid;gap:10px">
              <label style="display:grid;gap:6px;font-weight:600">Usuário
                <select class="select" id="loginUser" style="width:100%">${opts}</select>
              </label>
              <label style="display:grid;gap:6px;font-weight:600">Senha
                <input class="input" id="loginPass" type="password" autocomplete="current-password" placeholder="Digite a senha" value="${esc(savedPassword)}" style="width:100%">
              </label>
              <label class="switch" for="loginRemember"><input type="checkbox" id="loginRemember"${savedPassword ? ' checked' : ''}><span class="switch-ui"></span><span class="switch-desc">Memorizar senha</span></label>
              <div id="loginMsg" style="min-height:18px;color:#c0392b;font-size:13px">${esc(msg)}</div>
              <button class="btn primary" type="button" id="loginBtn" style="width:100%;justify-content:center"><span class="mi">login</span>Entrar</button>
            </div>
          </div>`;
        wrap.querySelector('#loginBtn')?.addEventListener('click', onLogin);
        wrap.querySelector('#loginPass')?.addEventListener('keydown', (e)=>{ if(e.key==='Enter') onLogin(); });
        wrap.querySelector('#loginUser')?.addEventListener('change', (e) => {
          selectedUserId = String(e.target.value || '');
          const saved = String(readRememberedPasswordMap()[selectedUserId] || '');
          const passEl = wrap.querySelector('#loginPass');
          if (passEl) passEl.value = saved;
          const chk = wrap.querySelector('#loginRemember');
          if (chk) chk.checked = Boolean(saved);
        });
        setTimeout(()=>wrap.querySelector('#loginPass')?.focus(), 50);
      };

      const onLogin = async () => {
        const userId = wrap.querySelector('#loginUser')?.value || '';
        const pass = String(wrap.querySelector('#loginPass')?.value || '');
        const remember = Boolean(wrap.querySelector('#loginRemember')?.checked);
        const u = users().find(x => String(x.id) === String(userId));
        if (!u) { render('Usuário não encontrado.'); return; }
        const current = String(u.password ?? u.pin ?? '');
        if (!current) {
          if (pass.trim().length < 3) { render('Defina uma senha (mínimo 3 caracteres) para este usuário.'); return; }
          u.password = pass;
          u.pin = pass;
          try { await saveErp(); } catch (err) { render(err?.message || 'Erro ao salvar senha.'); return; }
          rememberPassword(u.id, pass, remember);
          try { sessionStorage.setItem('daggo_erp_user_ok','1'); sessionStorage.setItem('daggo_erp_user_id', String(u.id)); sessionStorage.setItem('daggo_erp_user_name', String(u.name||u.id)); sessionStorage.setItem('daggo_erp_user_admin', isAdminRecord(u) ? '1' : '0'); } catch {}
          wrap.remove();
          resolve();
          return;
        }
        if (pass !== current) { render('Senha incorreta.'); return; }
        rememberPassword(u.id, pass, remember);
        try { sessionStorage.setItem('daggo_erp_user_ok','1'); sessionStorage.setItem('daggo_erp_user_id', String(u.id)); sessionStorage.setItem('daggo_erp_user_name', String(u.name||u.id)); sessionStorage.setItem('daggo_erp_user_admin', isAdminRecord(u) ? '1' : '0'); } catch {}
        wrap.remove();
        resolve();
      };

      render('');
      document.body.appendChild(wrap);
    });
  }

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
        const seen = localStorage.getItem('daggo_app_seen_version') || '';
        const current = localStorage.getItem('daggo_app_current_version') || '';
        if (!current) localStorage.setItem('daggo_app_current_version', serverVersion);
        if (updateAvailable) {
          setStatus(`Atualização disponível (${remoteVersion || serverVersion})`, '#f6c26b');
          if (labelEl) labelEl.textContent = 'Atualizar agora';
          btn.dataset.hasUpdate = '1';
          btn.title = 'Atualizar aplicativo — atualização disponível';
        } else if (current && serverVersion !== current) {
          setStatus(`Atualização disponível (${serverVersion})`, '#f6c26b');
          if (labelEl) labelEl.textContent = 'Atualizar agora';
          btn.dataset.hasUpdate = '1';
          btn.title = 'Atualizar aplicativo — atualização disponível';
        } else {
          setStatus(`App atualizado (${serverVersion})`, '#9ad29a');
          if (labelEl) labelEl.textContent = 'Verificar novamente';
          btn.dataset.hasUpdate = '0';
          btn.title = 'Atualizar aplicativo';
          localStorage.setItem('daggo_app_seen_version', serverVersion);
          localStorage.setItem('daggo_app_current_version', serverVersion);
        }
      } catch {
        setStatus('Não foi possível verificar atualizações.', '#d8a0a0');
      }
    }

    btn.addEventListener('click', async () => {
      btn.disabled = true;
      if (labelEl) labelEl.textContent = 'Atualizando...';
      setStatus('Atualizando o aplicativo...', '#f6c26b');
      toast('Verificando atualização do aplicativo...', 'info');
      try {
        // Se tiver GitHub configurado, baixa e instala pelo servidor
        let versionInfo = null;
        try {
          const vr = await fetch('/api/app/version', { cache: 'no-store' });
          versionInfo = await vr.json().catch(() => null);
        } catch {}
        if (versionInfo && versionInfo.githubRepo) {
          setStatus('Baixando atualização do GitHub...', '#f6c26b');
          const ur = await fetch('/api/app/update', {
            method: 'POST',
            headers: state.token ? { 'x-admin-token': state.token } : {}
          });
          const ud = await ur.json().catch(() => ({}));
          if (!ur.ok || !ud.ok) throw new Error(ud.error || 'Falha ao baixar/instalar atualização.');
          setStatus('Atualização instalada. Reiniciando...', '#9ad29a');
        }
        // marca vers?o e limpa cache
        try {
          const res = await fetch('/api/app/version', { cache: 'no-store' });
          const data = await res.json().catch(() => ({}));
          const serverVersion = String(data.version || 'dev');
          localStorage.setItem('daggo_app_seen_version', serverVersion);
          localStorage.setItem('daggo_app_current_version', serverVersion);
        } catch {}
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map(r => r.unregister().catch(() => {})));
        }
        if (window.caches && caches.keys) {
          const keys = await caches.keys();
          await Promise.all(keys.map(k => caches.delete(k).catch(() => {})));
        }
      } catch (e) {
        console.warn('Update error', e);
        setStatus((e && e.message) ? e.message : 'Erro ao atualizar.', '#d8a0a0');
        toast((e && e.message) ? e.message : 'Erro ao atualizar.', 'error');
        if (labelEl) labelEl.textContent = 'Tentar novamente';
        btn.disabled = false;
        return;
      }
      location.reload(true);
    });

    check();
    // check periodically
    setInterval(check, 60000);
  }

  async function init() {
    await requireUserLogin();
    initAppUpdates().catch(() => {});
    setSaveStatus('saved');
    try { await ensureErp(); } catch { /* a tela trata o erro de acesso aos dados */ }
    try { if (!localStorage.getItem('erp.menu.expandResetV5')) { ['erp.menu.collapsed','erp.menu.closed','erp.menu.open','daggo.menu.collapsed','sidebarCollapsed','menuCollapsed'].forEach(k=>localStorage.removeItem(k)); localStorage.setItem('erp.menu.expandResetV5','1'); } } catch {}
    setMenu(window.innerWidth > 900);
    renderMenu();
    $('btnMenu')?.addEventListener('click', () => setMenu(!state.menuOpen));
    $('sidebarBackdrop')?.addEventListener('click', () => setMenu(false));
    $('erpMenu')?.addEventListener('click', (e) => {
      const leaf = e.target.closest('[data-route]');
      if (leaf) {
        const id = leaf.getAttribute('data-route');
        if (window.innerWidth <= 900) setMenu(false);
        if (currentHashId() === id) renderRoute(); else location.hash = `#/${id}`;
        return;
      }
      const rootBtn = e.target.closest('[data-root]');
      if (rootBtn) {
        const rid = rootBtn.getAttribute('data-root');
        const wasOpen = state.openRoots.has(rid);
        state.openRoots.clear();
        if (!wasOpen) state.openRoots.add(rid);
        try { localStorage.setItem('erp.menu.openRoots', JSON.stringify([...state.openRoots])); } catch {}
        renderMenu();
      }
    });
    $('topMenuSearch')?.addEventListener('input', (e) => {
      state.menuQuery = e.target.value;
      renderMenu();
      const inp2 = $('menuSearchInput');
      if (inp2 && document.activeElement !== inp2) { /* keep sidebar in sync */ }
      const top = $('topMenuSearch');
      if (top) { const pos = e.target.selectionStart; top.focus(); top.setSelectionRange(pos,pos); }
    });
    $('btnRefresh')?.addEventListener('click', async () => { invalidateAll(); await renderRoute(); toast('Dados recarregados do servidor.'); });
    $('btnSave')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      try {
        btn.disabled = true;
        if (!state.erp) await ensureErp();
        await flushAutoSave();
        toast('Tudo salvo no servidor.');
      } catch (err) {
        if (err.status === 401 || err.status === 403) openTokenModal();
        else toast(err.message || 'Erro ao salvar no servidor.', 'error');
      } finally { btn.disabled = false; }
    });
    $('btnConfig')?.addEventListener('click', openTokenModal);
    document.addEventListener('click', (e) => {
      const t = e.target.closest('[data-open-token]');
      if (t) { e.preventDefault(); openTokenModal(); return; }
      const r = e.target.closest('[data-retry]');
      if (r) { e.preventDefault(); renderRoute(); }
    });
    window.addEventListener('hashchange', () => { renderRoute(); });
    await renderRoute();
  }

  // Gancho de depuração/verificação (não interfere na interface)
  try { window.__daggoErp = { SCREENS, MENU, ROUTE_INDEX, CRUD_SCREENS, CONFIG_SCREENS }; } catch { /* ignore */ }
  if (typeof document !== 'undefined' && document.getElementById && document.getElementById('erpApp')) init();
})();
