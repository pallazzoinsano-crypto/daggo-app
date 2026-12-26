// Teste local de idempotência offline do PDV e do Entregador.
// Uso: node backend/test-offline-idempotency.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'daggo-offline-test-'));
const files = {
  erp: path.join(tmp, 'erp.json'),
  sales: path.join(tmp, 'sales.json'),
  products: path.join(tmp, 'products.json'),
  orders: path.join(tmp, 'orders.json'),
  videos: path.join(tmp, 'videos.json'),
  photos: path.join(tmp, 'photos.json'),
  customers: path.join(tmp, 'customers.json'),
  finance: path.join(tmp, 'finance.json')
};

await fs.writeFile(files.erp, JSON.stringify({
  products: [{ id: 'prd-1', code: 'DG-1', name: 'Detergente teste', price: 10, stock: 10, active: true }],
  deliveries: [{ id: 'ent-1', customer: 'Mercado teste', address: 'Rua A, 1', city: 'Governador Valadares', status: 'preparando' }],
  drivers: [{ id: 'drv-1', name: 'Entregador teste', accessCode: 'driver-test-code', active: true }],
  generalConfig: { companyName: 'Daggo Química', factoryAddress: 'Rua da Fábrica, 1' }
}), 'utf8');
await fs.writeFile(files.sales, '[]', 'utf8');
await fs.writeFile(files.products, JSON.stringify([{ code: 'DG-1', name: 'Detergente teste', price: 10, active: true }]), 'utf8');

const freePort = () => new Promise((resolve) => {
  const server = http.createServer();
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, [path.join(here, 'server.mjs')], {
  cwd: here,
  env: {
    ...process.env,
    PORT: String(port),
    VIDEOS_ADMIN_TOKEN: 'admin-test-token',
    ERP_FILE: files.erp,
    SALES_FILE: files.sales,
    PRODUCTS_FILE: files.products,
    ORDERS_FILE: files.orders,
    VIDEOS_FILE: files.videos,
    PHOTOS_FILE: files.photos,
    CUSTOMERS_FILE: files.customers,
    FINANCE_FILE: files.finance,
    UPSTASH_REDIS_REST_URL: '',
    UPSTASH_REDIS_REST_TOKEN: ''
  },
  stdio: ['ignore', 'pipe', 'pipe']
});
let serverLog = '';
child.stdout.on('data', (chunk) => { serverLog += chunk; });
child.stderr.on('data', (chunk) => { serverLog += chunk; });

const request = async (pathname, { method = 'GET', headers = {}, body } = {}) => {
  const res = await fetch(base + pathname, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
};

try {
  let healthy = false;
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) { healthy = true; break; }
    } catch { /* servidor ainda subindo */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(healthy, true, `servidor não subiu\n${serverLog}`);

  const salePayload = {
    localId: 'pdv-test-local-123',
    criadoEm: new Date(Date.now() - 60_000).toISOString(),
    itens: [{ code: 'DG-1', nome: 'Detergente teste', qtd: 2, precoUnit: 10 }],
    desconto: 0,
    frete: 0,
    pagamentos: [{ metodo: 'dinheiro', valor: 20, parcelas: 1, valorRecebido: 20 }],
    cliente: { nome: 'Mercado teste', telefone: '' },
    vendedor: 'Teste'
  };
  const wrongSale = await request('/api/sales', {
    method: 'POST', headers: { 'x-admin-token': 'errado' }, body: salePayload
  });
  assert.equal(wrongSale.status, 401, 'PDV deve preservar autenticação');

  const [saleA, saleB] = await Promise.all([
    request('/api/sales', { method: 'POST', headers: { 'x-admin-token': 'admin-test-token' }, body: salePayload }),
    request('/api/sales', { method: 'POST', headers: { 'x-admin-token': 'admin-test-token' }, body: salePayload })
  ]);
  assert.ok([200, 201].includes(saleA.status));
  assert.ok([200, 201].includes(saleB.status));
  assert.equal(saleA.data.venda.id, saleB.data.venda.id, 'reenvio deve devolver a mesma venda');
  assert.equal([saleA.data.duplicate, saleB.data.duplicate].filter(Boolean).length, 1);

  const sales = JSON.parse(await fs.readFile(files.sales, 'utf8'));
  assert.equal(sales.length, 1, 'não pode duplicar a venda');
  assert.equal(sales[0].localId, salePayload.localId);
  let erp = JSON.parse(await fs.readFile(files.erp, 'utf8'));
  assert.equal(erp.products[0].stock, 8, 'estoque deve baixar uma única vez');
  assert.equal(erp.stockMoves.filter((move) => move.note === `Venda PDV ${sales[0].id}`).length, 1);

  const driverHeaders = { 'x-driver-token': 'driver-test-code' };
  const wrongDriver = await request('/api/driver/deliveries/ent-1/status', {
    method: 'POST', headers: { 'x-driver-token': 'errado' },
    body: { action: 'start', clientActionId: 'driver-action-start-1' }
  });
  assert.equal(wrongDriver.status, 401, 'Entregador deve preservar autenticação');

  const startBody = {
    action: 'start',
    clientActionId: 'driver-action-start-1',
    createdAt: new Date(Date.now() - 50_000).toISOString()
  };
  const startA = await request('/api/driver/deliveries/ent-1/status', { method: 'POST', headers: driverHeaders, body: startBody });
  const startB = await request('/api/driver/deliveries/ent-1/status', { method: 'POST', headers: driverHeaders, body: startBody });
  assert.equal(startA.status, 200);
  assert.equal(startB.status, 200);
  assert.equal(startA.data.duplicate, false);
  assert.equal(startB.data.duplicate, true);
  assert.equal(startA.data.startedAt, startB.data.startedAt);

  const finishBody = {
    action: 'finish',
    clientActionId: 'driver-action-finish-1',
    createdAt: new Date(Date.now() - 40_000).toISOString()
  };
  const finishA = await request('/api/driver/deliveries/ent-1/status', { method: 'POST', headers: driverHeaders, body: finishBody });
  const finishB = await request('/api/driver/deliveries/ent-1/status', { method: 'POST', headers: driverHeaders, body: finishBody });
  assert.equal(finishA.data.status, 'finalizada');
  assert.equal(finishB.data.duplicate, true);
  assert.equal(finishA.data.deliveredAt, finishB.data.deliveredAt);

  const reused = await request('/api/driver/deliveries/ent-1/status', {
    method: 'POST', headers: driverHeaders,
    body: { action: 'reopen', clientActionId: 'driver-action-finish-1' }
  });
  assert.equal(reused.status, 409, 'mesmo código não pode ser reutilizado para outra ação');

  erp = JSON.parse(await fs.readFile(files.erp, 'utf8'));
  assert.equal(erp.deliveries[0].status, 'finalizada');
  assert.equal(erp.driverActionLog.length, 2, 'log deve ter só start + finish, sem duplicar reenvios');

  console.log('OK: PDV idempotente por localId, estoque baixado uma vez e Entregador idempotente por clientActionId.');
} finally {
  child.kill('SIGTERM');
  await new Promise((resolve) => child.once('exit', resolve));
  await fs.rm(tmp, { recursive: true, force: true });
}
