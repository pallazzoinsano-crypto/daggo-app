(() => {
  'use strict';
  // Daggo IA - widget de assistente compartilhado por ERP, PDV e Daggo Entregas.
  const path = window.location.pathname || '';
  const app = /entregador\.html/i.test(path) ? 'entregador' : (/pdv\.html/i.test(path) ? 'pdv' : 'erp');
  document.body.dataset.dgiaApp = app;

  const ICON = 'assets/daggo-ia.svg';
  const TITLES = {
    erp: { name: 'Daggo IA', sub: 'Assistente do ERP' },
    pdv: { name: 'Daggo IA', sub: 'Assistente do PDV' },
    entregador: { name: 'Daggo IA', sub: 'Assistente das entregas' }
  };
  const INTRO = {
    erp: 'Olá! Sou a Daggo IA. Consulto os dados reais do ERP e levo você até a tela certa. O que você precisa saber?',
    pdv: 'Olá! Sou a Daggo IA. Posso mostrar suas vendas, o catálogo e ajudar no dia a dia do PDV.',
    entregador: 'Olá! Sou a Daggo IA. Posso informar suas entregas, a origem da rota e como finalizar cada entrega.'
  };
  const DEFAULT_SUGGESTIONS = {
    erp: ['Resumo do dia', 'Vendas de hoje', 'Vendas do mês', 'Estoque baixo', 'Contas a receber vencidas', 'Contas a pagar', 'Entregas em rota', 'Produtos mais vendidos', 'Últimas vendas', 'Fechamento de caixa', 'Clientes inativos', 'Margem de lucro', 'Suporte'],
    pdv: ['Minhas vendas de hoje', 'Quantos produtos tem no catálogo?', 'Como faço uma venda?'],
    entregador: ['Quantas entregas tenho?', 'Onde fica a fábrica?', 'Como finalizo uma entrega?']
  };

  let root, panel, body, input, sendBtn, fab;
  let open = false;
  let busy = false;
  let history = [];

  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function fmtText(raw) {
    return String(raw || '').split(/\n{2,}/).map((block) => {
      const clean = String(block || '').replace(/<\/?strong>/gi, '').replace(/\*\*(.+?)\*\*/g, '$1');
      const safe = esc(clean).replace(/`([^`]+)`/g, '$1');
      return `<p>${safe.replace(/\n/g, '<br>')}</p>`;
    }).join('');
  }

  function getAuth() {
    try {
      if (app === 'erp') {
        const t = localStorage.getItem('daggo:pdvToken');
        return t ? { header: 'x-admin-token', token: t } : null;
      }
      if (app === 'pdv') {
        const a = localStorage.getItem('daggo:pdvToken');
        if (a) return { header: 'x-admin-token', token: a };
        const s = localStorage.getItem('daggo:pdvSellerToken');
        return s ? { header: 'x-seller-token', token: s } : null;
      }
      const d = localStorage.getItem('daggo:driverToken');
      return d ? { header: 'x-driver-token', token: d } : null;
    } catch { return null; }
  }

  function getContext() {
    if (app === 'erp') return (window.location.hash || '').replace(/^#\/?/, '') || 'inicio';
    if (app === 'pdv') return document.getElementById('app')?.getAttribute('data-screen') || 'home';
    const view = document.getElementById('appView');
    if (!view || view.hidden) return 'login';
    const route = document.getElementById('tabRoute');
    return route && !route.hidden ? 'route' : 'list';
  }

  function apiBase() {
    if (window.DAGGO_SERVER) return String(window.DAGGO_SERVER).replace(/\/+$/, '');
    return window.location.protocol === 'file:' ? 'http://localhost:3109' : window.location.origin;
  }

  function build() {
    if (root) return;
    root = document.createElement('div');
    root.className = 'dgia-root';
    root.hidden = true;
    root.innerHTML = `
      <div class="dgia-panel" id="dgiaPanel" hidden aria-label="Chat com a Daggo IA">
        <div class="dgia-head">
          <img src="${ICON}" alt="" aria-hidden="true">
          <div><strong>${TITLES[app].name}</strong><small>${TITLES[app].sub}</small></div>
          <button class="dgia-close" type="button" id="dgiaClose" aria-label="Fechar Daggo IA">✕</button>
        </div>
        <div class="dgia-body" id="dgiaBody"></div>
        <form class="dgia-foot" id="dgiaForm">
          <input class="dgia-input" id="dgiaInput" type="text" placeholder="Pergunte sobre seus dados..." autocomplete="off" maxlength="500" aria-label="Pergunta para a Daggo IA">
          <button class="dgia-send" id="dgiaSend" type="submit" aria-label="Enviar">➤</button>
        </form>
        <div class="dgia-note">Respostas baseadas nos dados do servidor • Ctrl+K para abrir/fechar</div>
      </div>
      <button class="dgia-fab" id="dgiaFab" type="button" title="Abrir Daggo IA (Ctrl+K)" aria-label="Abrir Daggo IA">
        <img src="${ICON}" alt="" aria-hidden="true">
      </button>`;
    document.body.appendChild(root);
    panel = root.querySelector('#dgiaPanel');
    body = root.querySelector('#dgiaBody');
    input = root.querySelector('#dgiaInput');
    sendBtn = root.querySelector('#dgiaSend');
    fab = root.querySelector('#dgiaFab');

    fab.addEventListener('click', () => setOpen(!open));
    root.querySelector('#dgiaClose').addEventListener('click', () => setOpen(false));
    root.querySelector('#dgiaForm').addEventListener('submit', (e) => { e.preventDefault(); submit(input.value); });
    body.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-dgia-question]');
      if (chip) { submit(chip.getAttribute('data-dgia-question')); return; }
      const action = e.target.closest('[data-dgia-action]');
      if (action) {
        let act = null;
        try { act = JSON.parse(action.getAttribute('data-dgia-action')); } catch { return; }
        navigate(act);
      }
    });
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        if (!getAuth()) return;
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    });
    window.addEventListener('storage', refreshAuth);
    document.addEventListener('visibilitychange', () => { refreshAuth(); if (document.visibilityState === 'visible') refreshAuth(); });
    setInterval(refreshAuth, 2500);
    resetConversation();
  }

  function resetConversation() {
    history = [];
    body.innerHTML = '';
    addBot(INTRO[app], { suggestions: DEFAULT_SUGGESTIONS[app] });
  }

  function addMessage(role, html, extra = {}) {
    const el = document.createElement('div');
    el.className = `dgia-msg ${role}`;
    el.innerHTML = html;
    if (Array.isArray(extra.blocks) && extra.blocks.length) {
      const wrap = document.createElement('div');
      wrap.className = 'dgia-blocks';
      wrap.innerHTML = extra.blocks.slice(0, 4).map((b) => `<div class="dgia-block"><span>${esc(b.label)}</span><strong>${esc(b.value)}</strong>${b.sub ? `<small>${esc(b.sub)}</small>` : ''}</div>`).join('');
      el.appendChild(wrap);
    }
    if (Array.isArray(extra.actions) && extra.actions.length) {
      const wrap = document.createElement('div');
      wrap.className = 'dgia-actions';
      wrap.innerHTML = extra.actions.map((a) => `<button type="button" class="dgia-action" data-dgia-action="${esc(JSON.stringify(a))}">${esc(a.label)}</button>`).join('');
      el.appendChild(wrap);
    }
    if (Array.isArray(extra.suggestions) && extra.suggestions.length) {
      const wrap = document.createElement('div');
      wrap.className = 'dgia-chips';
      wrap.innerHTML = extra.suggestions.slice(0, 5).map((s) => `<button type="button" class="dgia-chip" data-dgia-question="${esc(s)}">${esc(s)}</button>`).join('');
      el.appendChild(wrap);
    }
    body.appendChild(el);
    body.scrollTop = body.scrollHeight;
    return el;
  }

  function addBot(text, extra = {}) {
    addMessage('bot', fmtText(text), extra);
  }

  function navigate(action) {
    if (!action) return;
    if (action.route && app === 'erp') {
      window.location.hash = `#/${action.route}`;
      setOpen(false);
      return;
    }
    if (action.href) {
      window.open(action.href, '_blank', 'noopener');
      return;
    }
    if (action.nav && app === 'pdv') {
      const btn = document.querySelector(`[data-nav="${action.nav}"]`);
      if (btn) btn.click();
      setOpen(false);
    } else if (action.nav && app === 'entregador') {
      const btn = document.querySelector(`[data-tab="${action.nav}"]`);
      if (btn) btn.click();
      setOpen(false);
    }
  }

  function setOpen(value) {
    open = !!value && !!getAuth();
    panel.hidden = !open;
    if (fab) fab.hidden = open; // esconde o ícone quando a janela está aberta
    if (open) {
      setTimeout(() => { try { input.focus(); } catch { /* ignore */ } }, 60);
    }
  }

  function refreshAuth() {
    build();
    const authed = !!getAuth();
    root.hidden = !authed;
    if (!authed && open) setOpen(false);
    if (fab) fab.hidden = !authed || open; // ícone volta só quando a janela estiver fechada
  }

  async function submit(question) {
    const text = String(question || '').trim();
    if (!text || busy) return;
    const auth = getAuth();
    if (!auth) { addBot('Entre no app para usar a Daggo IA com seus dados.'); return; }
    busy = true;
    input.value = '';
    sendBtn.disabled = true;
    addMessage('user', esc(text).replace(/\n/g, '<br>'));
    const previous = history.slice(-8);
    history.push({ role: 'user', content: text });
    const wait = addMessage('bot', '<div class="dgia-dots"><i></i><i></i><i></i></div>');
    try {
      const res = await fetch(apiBase() + '/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [auth.header]: auth.token },
        body: JSON.stringify({ message: text, app, screen: getContext(), history: previous }),
        cache: 'no-store'
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        const msg = res.status === 401 ? 'Sua sessão expirou. Entre novamente para usar a Daggo IA.'
          : (data?.error || 'Não foi possível consultar a assistente agora. Tente novamente.');
        wait.remove();
        addBot(esc(msg));
      } else {
        wait.remove();
        addBot(data.text || 'Não consegui responder agora.', {
          blocks: data.blocks,
          actions: data.actions,
          suggestions: data.suggestions,
          note: data.note
        });
        if (data.note) {
          const last = body.lastElementChild;
          const note = document.createElement('span');
          note.className = 'dgia-note-text';
          note.textContent = data.note;
          last.appendChild(note);
        }
      }
    } catch {
      wait.remove();
      addBot('Sem conexão com o servidor. Conecte-se ao PC da Daggo para consultar seus dados.');
    } finally {
      busy = false;
      sendBtn.disabled = false;
      body.scrollTop = body.scrollHeight;
    }
  }

  window.DaggoIA = {
    refresh: refreshAuth,
    open: () => { try { build(); } catch { /* ignore */ } setOpen(true); },
    close: () => setOpen(false)
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refreshAuth);
  else refreshAuth();
})();
