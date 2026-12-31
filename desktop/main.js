const { app, BrowserWindow, dialog, shell, Notification, powerMonitor } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const http = require('http');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (err) {
  console.warn('[desktop] electron-updater indisponível:', err && err.message ? err.message : err);
}

app.setName('Daggo ERP');

const PORT = process.env.PORT || '3000';
let serverProcess = null;
let mainWindow = null;
let updateDownloaded = false;
let updateInstallStarted = false;

// Uma única instância evita dois servidores tentando usar a mesma porta.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

function projectRoot() {
  // Instalado: os arquivos do sistema ficam em resources/daggo-app.
  // Desenvolvimento (npm start em desktop): a raiz é a pasta pai de desktop.
  return app.isPackaged
    ? path.join(process.resourcesPath, 'daggo-app')
    : path.resolve(__dirname, '..');
}

function parseEnvFile(envPath) {
  const values = {};
  let text;
  try {
    text = fs.readFileSync(envPath, 'utf8');
  } catch {
    return values;
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const normalized = line.startsWith('export ') ? line.slice(7).trim() : line;
    const equals = normalized.indexOf('=');
    if (equals <= 0) continue;
    const key = normalized.slice(0, equals).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = normalized.slice(equals + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

function prepareRuntime() {
  const root = projectRoot();
  const userData = app.getPath('userData');
  const dataDir = path.join(userData, 'data');
  const envFile = app.isPackaged
    ? path.join(userData, '.env')
    : path.join(root, '.env');

  fs.mkdirSync(userData, { recursive: true });
  if (app.isPackaged) fs.mkdirSync(dataDir, { recursive: true });

  const fileEnv = parseEnvFile(envFile);
  const env = {
    ...fileEnv,
    ...process.env,
    PORT,
    ELECTRON_RUN_AS_NODE: '1',
    DAGGO_ENV_FILE: envFile
  };

  if (app.isPackaged) {
    // Dados graváveis ficam fora da pasta instalada. Atualizar ou reinstalar
    // o programa não apaga esta pasta.
    env.DAGGO_DATA_DIR = dataDir;
    env.ORDERS_FILE = path.join(dataDir, 'orders.json');
    env.VIDEOS_FILE = path.join(dataDir, 'videos.json');
    env.PHOTOS_FILE = path.join(dataDir, 'photos.json');
    env.CUSTOMERS_FILE = path.join(dataDir, 'customers.json');
    env.SALES_FILE = path.join(dataDir, 'sales.json');
    env.PRODUCTS_FILE = path.join(dataDir, 'products.json');
    env.FINANCE_FILE = path.join(dataDir, 'finance.json');
    env.ERP_FILE = path.join(dataDir, 'erp.json');
  }

  return { root, userData, dataDir, envFile, env, envExists: fs.existsSync(envFile) };
}

function writeConfigurationNote(runtime) {
  if (!app.isPackaged) return;
  const notePath = path.join(runtime.userData, 'CONFIGURACAO.txt');
  const text = [
    'Daggo ERP - configuracao local',
    '',
    `Pasta de dados: ${runtime.dataDir}`,
    `Arquivo de configuracao esperado: ${runtime.envFile}`,
    '',
    'O arquivo .env nao vai dentro do instalador.',
    'Se voce ja usa o Daggo no PC de teste, copie o .env atual para o caminho acima.',
    'Nao envie esse arquivo para ninguem: ele pode conter senhas e tokens.',
    'Sem o .env, o programa abre, mas integracoes e o token administrativo podem nao funcionar.',
    ''
  ].join('\r\n');
  try { fs.writeFileSync(notePath, text, 'utf8'); } catch {}
}

function setupAutoUpdater() {
  if (!app.isPackaged || !autoUpdater) return;

  autoUpdater.logger = console;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  const check = () => {
    if (updateDownloaded || updateInstallStarted) return;
    autoUpdater.checkForUpdates().catch((err) => {
      console.warn('[updater] falha ao verificar atualizações:', err && err.message ? err.message : err);
    });
  };

  autoUpdater.on('checking-for-update', () => console.log('[updater] verificando atualizações...'));
  autoUpdater.on('update-available', (info) => {
    console.log(`[updater] atualização disponível: ${info && info.version ? info.version : ''} — baixando em segundo plano...`);
  });
  autoUpdater.on('update-not-available', () => console.log('[updater] aplicativo já está atualizado.'));
  autoUpdater.on('download-progress', (p) => {
    if (p && typeof p.percent === 'number' && p.percent >= 100) {
      console.log('[updater] download concluído.');
    }
  });
  autoUpdater.on('update-downloaded', (info) => {
    updateDownloaded = true;
    const version = info && info.version ? info.version : '';
    console.log(`[updater] atualização ${version} baixada. Será instalada automaticamente quando o app ficar ocioso ou ao fechar.`);
    try {
      if (Notification.isSupported()) {
        new Notification({
          title: 'Daggo ERP',
          body: `Atualização ${version} baixada. O aplicativo será reiniciado sozinho quando ficar ocioso ou ao fechar.`
        }).show();
      }
    } catch { /* notificação é opcional */ }
  });
  autoUpdater.on('error', (err) => {
    console.warn('[updater] erro:', err && err.message ? err.message : err);
  });

  // Verifica ao iniciar e depois a cada 30 minutos.
  setTimeout(check, 10000);
  const checkTimer = setInterval(check, 30 * 60 * 1000);
  if (checkTimer.unref) checkTimer.unref();

  // Se o usuário ficar 2 minutos sem mexer no PC, instala e reabre o app sozinho.
  // Se estiver usando o sistema, a instalação acontece ao fechar o aplicativo (autoInstallOnAppQuit).
  const idleTimer = setInterval(() => {
    if (!updateDownloaded || updateInstallStarted || !autoUpdater) return;
    try {
      if (powerMonitor.getSystemIdleTime() >= 120) {
        updateInstallStarted = true;
        console.log('[updater] aplicativo ocioso — instalando atualização e reiniciando...');
        autoUpdater.quitAndInstall(true, true);
      }
    } catch (err) {
      console.warn('[updater] falha ao instalar em ociosidade:', err && err.message ? err.message : err);
    }
  }, 30000);
  if (idleTimer.unref) idleTimer.unref();
}

function startServer(runtime) {
  const serverPath = path.join(runtime.root, 'backend', 'server.mjs');

  // Usa o Node embutido no Electron. Assim, o computador que instalar o ERP
  // não precisa ter Node.js instalado separadamente.
  serverProcess = spawn(process.execPath, [serverPath], {
    cwd: path.join(runtime.root, 'backend'),
    env: runtime.env,
    stdio: 'inherit',
    shell: false
  });

  serverProcess.on('error', (err) => {
    console.error('[desktop] falha ao iniciar servidor:', err.message);
  });
  serverProcess.on('exit', (code) => {
    console.log('[desktop] servidor encerrou:', code);
  });
}

function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode >= 200 && res.statusCode < 500) return resolve();
        retry();
      });
      const retry = () => {
        if (Date.now() - start > timeoutMs) {
          return reject(new Error('Servidor não respondeu a tempo.'));
        }
        setTimeout(tick, 400);
      };
      req.on('error', retry);
      req.setTimeout(2000, () => req.destroy());
    };
    tick();
  });
}

// Consulta rápida em /api/health para saber se já existe um servidor na porta.
function probeServer(port) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    const req = http.get(`http://localhost:${port}/api/health`, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; if (body.length > 16384) req.destroy(); });
      res.on('end', () => {
        let data = null;
        try { data = JSON.parse(body); } catch {}
        finish({ status: res.statusCode, data });
      });
    });
    req.on('error', () => finish(null));
    req.setTimeout(1500, () => { req.destroy(); finish(null); });
  });
}

function samePath(a, b) {
  try {
    return path.resolve(String(a || '')).toLowerCase() === path.resolve(String(b || '')).toLowerCase();
  } catch {
    return false;
  }
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    autoHideMenuBar: true,
    title: 'Daggo ERP',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  await mainWindow.loadURL(`http://localhost:${PORT}/erp.html`);
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    const runtime = prepareRuntime();
    writeConfigurationNote(runtime);

    if (app.isPackaged && !runtime.envExists) {
      console.warn(`[desktop] .env não encontrado em ${runtime.envFile}. O ERP abrirá sem as configurações/integrações desse arquivo.`);
    }

    // Não se conecta a um servidor alheio que já esteja na mesma porta (ex.:
    // servidor de desenvolvimento com outra pasta de dados). Isso evita abrir
    // o app instalado mostrando dados de outra pasta ou sem gravar onde deveria.
    const alreadyRunning = await probeServer(PORT);
    if (alreadyRunning) {
      const otherDir = alreadyRunning.data && alreadyRunning.data.dataDir ? alreadyRunning.data.dataDir : '';
      dialog.showErrorBox(
        'Daggo ERP',
        `Já existe outro Daggo (ou servidor de desenvolvimento) usando a porta ${PORT}.\n\n` +
        'Feche o outro programa/servidor e abra o Daggo ERP novamente.' +
        (otherDir ? `\n\nPasta de dados do servidor que está aberto:\n${otherDir}` : '')
      );
      app.quit();
      return;
    }

    startServer(runtime);
    let serverReady = false;
    try {
      await waitForServer(`http://localhost:${PORT}/api/health`);
      serverReady = true;
    } catch (err) {
      console.error('[desktop]', err.message);
      dialog.showErrorBox(
        'Daggo ERP',
        'O servidor interno não iniciou. Feche o programa, confira se nenhum outro Daggo/ERP está aberto usando a porta 3000 e tente novamente.'
      );
    }
    if (!serverReady) {
      app.quit();
      return;
    }
    const health = await probeServer(PORT);
    const activeDataDir = health && health.data && health.data.dataDir ? health.data.dataDir : '';
    if (app.isPackaged && activeDataDir && runtime.env.DAGGO_DATA_DIR && !samePath(activeDataDir, runtime.env.DAGGO_DATA_DIR)) {
      dialog.showErrorBox(
        'Daggo ERP',
        'O servidor que respondeu na porta está usando outra pasta de dados.\n\n' +
        `Esperada: ${runtime.env.DAGGO_DATA_DIR}\nEm uso: ${activeDataDir}\n\n` +
        'Feche o outro Daggo/servidor e abra o Daggo ERP novamente.'
      );
      app.quit();
      return;
    }
    await createWindow();
    setupAutoUpdater();

    app.on('activate', async () => {
      if (BrowserWindow.getAllWindows().length === 0) await createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (serverProcess && !serverProcess.killed) {
    try { serverProcess.kill(); } catch {}
  }
});
