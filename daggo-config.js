/* Daggo APK — endereço do servidor e ponte de API.
   As telas rodam de dentro do APK; as chamadas /api/ vão para o servidor
   configurado aqui (PC na mesma Wi-Fi por enquanto, hospedagem depois).
   Para trocar o endereço (sem botão flutuante, para não atrapalhar o uso):
   - PDV: engrenagem no topo -> Configurações -> campo "Endereço do servidor".
   - Entregas: engrenagem no topo da tela.
   - Produção: botão "Verificar atualização" na tela "Ligar com o ERP".
   - Nos dois: link "Configurar servidor" na tela de login. */
(function () {
  'use strict';
  var KEY = 'daggo:server';
  var DEFAULT_SERVER = 'http://localhost:3000';

  function normalize(value) {
    var v = String(value || '').trim();
    if (!v) return '';
    if (!/^https?:\/\//i.test(v)) v = 'http://' + v;
    return v.replace(/\/+$/, '');
  }

  var saved = '';
  try { saved = normalize(localStorage.getItem(KEY)); } catch (e) { /* ignore */ }
  // Default to localhost:3109 (port configured in .env), fallback to 3000 if no saved value
  window.DAGGO_SERVER = saved || normalize('http://localhost:3109') || normalize(DEFAULT_SERVER);
  window.DAGGO_APK = true;

  var originalFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    try {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var rewritten = null;
      if (url.indexOf('/api/') === 0) {
        rewritten = window.DAGGO_SERVER + url;
      } else if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(url)) {
        rewritten = window.DAGGO_SERVER + url.replace(/^https?:\/\/[^/]+/i, '');
      }
      if (rewritten) {
        input = typeof input === 'string' ? rewritten : new Request(rewritten, input);
      }
    } catch (e) { /* mantém a chamada original */ }
    return originalFetch(input, init);
  };

  function saveServer(value) {
    var next = normalize(value);
    if (!next) return false;
    try { localStorage.setItem(KEY, next); } catch (e) { /* ignore */ }
    window.DAGGO_SERVER = next;
    window.alert('Servidor salvo: ' + next + '\nO app vai recarregar.');
    window.location.reload();
    return true;
  }

  function promptServer() {
    var value = window.prompt(
      'Endereço do servidor Daggo\n(PC ligado, na mesma Wi-Fi do celular)',
      window.DAGGO_SERVER
    );
    if (value === null) return;
    saveServer(value);
  }

  /* Link discreto na tela de login (no fluxo da página, nada flutuante),
     para trocar o endereço mesmo antes de conseguir entrar. */
  function addLoginServerLink() {
    if (document.getElementById('daggoServerLoginLink')) return;
    var card = document.querySelector('.login-card') ||
               document.querySelector('.login-gate') ||
               document.querySelector('.login');
    if (!card) return;
    var wrap = document.createElement('div');
    wrap.style.cssText = 'text-align:center;margin-top:14px';
    var link = document.createElement('button');
    link.id = 'daggoServerLoginLink';
    link.type = 'button';
    link.textContent = '⚙ Configurar servidor';
    link.title = 'Endereço do servidor Daggo';
    link.style.cssText = [
      'background:none', 'border:none', 'cursor:pointer',
      'color:inherit', 'opacity:.65', 'padding:8px 12px',
      'font:600 13px system-ui,sans-serif', 'text-decoration:underline'
    ].join(';');
    link.addEventListener('click', promptServer);
    wrap.appendChild(link);
    card.appendChild(wrap);
  }

  /* PDV: campo dentro do modal de Configurações que já existe
     (engrenagem no topo), no fluxo normal do formulário. */
  function addPdvConfigField() {
    var modal = document.getElementById('configModal');
    if (!modal || document.getElementById('daggoServerInput')) return false;
    var body = modal.querySelector('.modal-body');
    if (!body) return false;

    var field = document.createElement('div');
    field.className = 'field';
    field.style.marginTop = '16px';

    var label = document.createElement('label');
    label.setAttribute('for', 'daggoServerInput');
    label.textContent = 'Endereço do servidor';
    field.appendChild(label);

    var row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;align-items:stretch';

    var input = document.createElement('input');
    input.id = 'daggoServerInput';
    input.className = 'input';
    input.type = 'url';
    input.autocomplete = 'off';
    input.autocapitalize = 'off';
    input.spellcheck = false;
    input.placeholder = 'http://192.168.0.126:3109';
    input.value = window.DAGGO_SERVER;
    input.style.flex = '1';
    row.appendChild(input);

    var save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn-primary';
    save.textContent = 'Salvar servidor';
    save.addEventListener('click', function () { saveServer(input.value); });
    row.appendChild(save);
    field.appendChild(row);

    var hint = document.createElement('p');
    hint.className = 'hint-inline';
    hint.textContent = 'Endereço do PC com o ERP ligado, na mesma Wi-Fi do celular. Só mude se o IP do computador mudar.';
    field.appendChild(hint);

    body.appendChild(field);

    /* Atualização do aplicativo Android também dentro das configurações,
       além do ícone de atualizar na barra superior e do menu lateral. */
    var updateField = document.createElement('div');
    updateField.className = 'field';
    updateField.style.marginTop = '16px';

    var updateLabel = document.createElement('label');
    updateLabel.textContent = 'Atualização do aplicativo';
    updateField.appendChild(updateLabel);

    var updateBtn = document.createElement('button');
    updateBtn.type = 'button';
    updateBtn.id = 'btnAppUpdateConfig';
    updateBtn.className = 'btn-primary';
    updateBtn.style.cssText = 'width:100%;justify-content:center';
    updateBtn.innerHTML = '<span class="mi">system_update</span> Verificar atualização do app';
    updateField.appendChild(updateBtn);

    var updateHint = document.createElement('p');
    updateHint.className = 'hint-inline';
    updateHint.textContent = 'Baixa e abre o instalador do APK mais recente publicado no GitHub.';
    updateField.appendChild(updateHint);

    body.appendChild(updateField);

    /* Mantém o campo com o endereço atual ao abrir as configurações. */
    var topBtn = document.getElementById('btnConfigTop');
    if (topBtn) {
      topBtn.addEventListener('click', function () {
        input.value = window.DAGGO_SERVER;
      });
    }
    return true;
  }

  /* Entregas: engrenagem na barra superior existente, ao lado de
     Atualizar/Sair. Fica no topo, longe dos botões de ação do rodapé. */
  function addEntregasTopButton() {
    if (document.getElementById('daggoServerTopBtn')) return false;
    var actions = document.querySelector('.top-actions');
    if (!actions) return false;
    var btn = document.createElement('button');
    btn.id = 'daggoServerTopBtn';
    btn.type = 'button';
    btn.className = 'tb-btn';
    btn.title = 'Endereço do servidor';
    btn.setAttribute('aria-label', 'Endereço do servidor');
    btn.innerHTML = '<span class="mi">settings</span>';
    btn.addEventListener('click', promptServer);
    var logout = document.getElementById('btnLogout');
    if (logout && logout.parentNode === actions) {
      actions.insertBefore(btn, logout);
    } else {
      actions.appendChild(btn);
    }
    return true;
  }

  /* Produção (APK): botão de atualização do aplicativo dentro de
     "Ligar com o ERP". O "Baixar este HTML" não faz sentido dentro do APK. */
  function addProducaoUpdateField() {
    var form = document.getElementById('erpForm');
    var view = document.getElementById('view-ajustes');
    if (!form || !view) return false;
    var dl = document.getElementById('btnDownload');
    if (dl) dl.style.display = 'none';
    if (document.getElementById('daggoAppUpdatePanel')) return true;

    var panel = document.createElement('div');
    panel.id = 'daggoAppUpdatePanel';
    panel.className = 'panel';
    panel.style.cssText = 'margin-top:14px';

    var title = document.createElement('div');
    title.style.cssText = 'font-weight:700;font-size:15px;margin-bottom:4px';
    title.textContent = 'Atualização do aplicativo';
    panel.appendChild(title);

    var status = document.createElement('p');
    status.id = 'updateStatus';
    status.style.cssText = 'margin:0 0 12px;font-size:13px;color:#a8a29a';
    status.textContent = 'App Android';
    panel.appendChild(status);

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btnAppUpdateConfig';
    btn.className = 'btn-grad';
    btn.style.cssText = 'width:100%;justify-content:center;min-height:52px;padding:14px 18px;font-size:16px';
    var lbl = document.createElement('span');
    lbl.id = 'btnAppUpdateLabel';
    lbl.textContent = 'Verificar atualização';
    btn.appendChild(lbl);
    panel.appendChild(btn);

    var hint = document.createElement('p');
    hint.style.cssText = 'margin:10px 0 0;font-size:12px;color:#a8a29a;line-height:1.45';
    hint.textContent = 'Baixa e instala o APK mais recente publicado no GitHub.';
    panel.appendChild(hint);

    if (form.parentNode) form.parentNode.insertBefore(panel, form.nextSibling);
    return true;
  }

  /* No APK, os botoes de atualizar (barra superior, menu lateral, config e
     cartão de atualizações) verificam/baixam o APK novo pelo GitHub Releases
     usando a ponte nativa, em vez de tentar atualizar o servidor do PC. */
  function setupNativeUpdaterUi() {
    var nativeUpdater = window.DaggoAndroidUpdater;
    var isNative = !!(nativeUpdater && window.DAGGO_APK);
    var updateSelector = '#btnAppUpdate, #btnUpdateTop, #btnAppUpdateConfig';
    if (isNative) {
      document.addEventListener('click', function (event) {
        var target = event.target;
        if (!target || !target.closest) return;
        if (!target.closest(updateSelector)) return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        try { nativeUpdater.checkNow(); } catch (e) { /* ignore */ }
      }, true);
      var statusEl = document.getElementById('updateStatus');
      var labelEl = document.getElementById('btnAppUpdateLabel');
      var version = '';
      try { version = nativeUpdater.getVersionName(); } catch (e) { version = ''; }
      function restoreNativeText() {
        var text = version ? ('App Android versão ' + version) : 'App Android';
        if (statusEl && statusEl.textContent !== text) statusEl.textContent = text;
        if (labelEl && labelEl.textContent !== 'Verificar atualização') {
          labelEl.textContent = 'Verificar atualização';
        }
      }
      restoreNativeText();
      if (window.MutationObserver) {
        var observer = new MutationObserver(restoreNativeText);
        if (statusEl) observer.observe(statusEl, { childList: true, characterData: true, subtree: true });
        if (labelEl) observer.observe(labelEl, { childList: true, characterData: true, subtree: true });
      }
      return;
    }
    /* Fora do APK (navegador): os atalhos disparam o fluxo normal de
       atualização da página, que já existe no botão do cartão. */
    ['btnUpdateTop', 'btnAppUpdateConfig'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('click', function (event) {
        event.preventDefault();
        var webBtn = document.getElementById('btnAppUpdate');
        if (webBtn) webBtn.click();
      });
    });
  }

  function init() {
    var old = document.getElementById('daggoServerBtn');
    if (old) old.remove();
    addLoginServerLink();
    if (!addPdvConfigField()) addEntregasTopButton();
    addProducaoUpdateField();
    setupNativeUpdaterUi();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
