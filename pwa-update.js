(() => {
  'use strict';
  // Atualização automática da versão instalada (PWA) em PC e celular.
  // Quando uma nova versão do servidor é publicada, o service worker é atualizado,
  // ativado sem esperar e o app recarrega sozinho para usar os arquivos novos.
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;

  const CHECK_MS = 2 * 60 * 1000;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;

  function reloadForNewVersion() {
    if (reloading) return;
    reloading = true;
    location.reload();
  }

  function activateWaiting(sw) {
    if (sw && sw.state === 'installed' && navigator.serviceWorker.controller) {
      sw.postMessage({ type: 'SKIP_WAITING' });
    }
  }

  function checkUpdate() {
    if (navigator.onLine === false) return Promise.resolve();
    return navigator.serviceWorker.getRegistration()
      .then((reg) => {
        if (!reg) return navigator.serviceWorker.register('/sw.js?v=22');
        activateWaiting(reg.waiting);
        return reg.update();
      })
      .catch(() => {});
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) reloadForNewVersion();
  });

  navigator.serviceWorker.register('/sw.js?v=22').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing;
      if (sw) sw.addEventListener('statechange', () => activateWaiting(sw));
    });
    activateWaiting(reg.waiting);
    return reg.update();
  }).catch(() => {});

  window.addEventListener('online', checkUpdate);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkUpdate();
  });
  setInterval(checkUpdate, CHECK_MS);
})();
