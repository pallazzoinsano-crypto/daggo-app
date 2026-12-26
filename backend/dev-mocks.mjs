// Ambiente local de desenvolvimento: sobe Asaas, Z-API e Resend FALSOS + o backend real
// para testar o site no navegador sem gastar boleto nem mandar mensagem de verdade.
// Uso: node dev-mocks.mjs   (backend fica em http://127.0.0.1:4013)
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const readBody = (req) => new Promise((resolve) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); } });
});
const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};

const calls = { asaas: [], zapi: [], resend: [] };

const mock = (port, handler) => new Promise((resolve) => {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/__calls') return json(res, 200, calls);
    if (url.pathname === '/__reset') { calls.asaas = []; calls.zapi = []; calls.resend = []; return json(res, 200, { ok: true }); }
    let body = {};
    if (req.method === 'POST') body = await readBody(req);
    const result = await handler(req, url, body);
    json(res, result.httpStatus || 200, result.body ?? result);
  });
  server.listen(port, '127.0.0.1', () => resolve(server));
});

const asaas = await mock(4010, async (req, url, body) => {
  calls.asaas.push({ method: req.method, path: url.pathname, body });
  if (req.method === 'GET' && url.pathname === '/api/v3/customers') return { data: [] };
  if (req.method === 'POST' && url.pathname === '/api/v3/customers') return { id: 'cus_mock_1', ...body };
  if (req.method === 'POST' && url.pathname === '/api/v3/payments') {
    return { id: `pay_mock_${Date.now()}`, status: 'PENDING', invoiceUrl: 'https://sandbox.asaas.com/i/mock', bankSlipUrl: 'https://sandbox.asaas.com/b/mock', nossoNumero: '999999' };
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/v3/payments/') && url.pathname.endsWith('/pixQrCode')) {
    return {
      encodedImage: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      payload: '00020126580014BR.GOV.BCB.PIX0136cliente@teste.com5204000053039865406118.805802BR5913DAGGO QUIMICA6009SAO PAULO62070503***6304MOCK',
      expirationDate: '2026-12-28 23:59:59'
    };
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/v3/payments/') && url.pathname.endsWith('/identificationField')) {
    return { identificationField: '34191.79001 01043.510047 91020.150008 9 99990000035700', nossoNumero: '999999', barCode: '34199999900000357001790010104351004910201500089' };
  }
  return { httpStatus: 404, body: { errors: [{ description: `mock Asaas sem rota: ${req.method} ${url.pathname}` }] } };
});

const zapi = await mock(4011, async (req, url, body) => {
  calls.zapi.push({ path: url.pathname, body });
  if (req.method === 'POST' && url.pathname === '/v1/channels/CH_MOCK/messages') return { messageId: `msg_mock_${calls.zapi.length}` };
  return { httpStatus: 404, body: { error: 'not found' } };
});

const resend = await mock(4012, async (req, url, body) => {
  calls.resend.push({ path: url.pathname, body });
  if (req.method === 'POST' && url.pathname === '/emails') return { id: 'email_mock_1' };
  return { httpStatus: 404, body: { error: 'not found' } };
});

const backend = spawn(process.execPath, ['server.mjs'], {
  cwd: here,
  env: {
    ...process.env,
    PORT: '4013',
    ASAAS_BASE_URL: 'http://127.0.0.1:4010/api/v3',
    ASAAS_ENV: 'sandbox',
    ASAAS_API_KEY: 'mock_key',
    ASAAS_WEBHOOK_TOKEN: 'webhook-secret',
    ZAPI_BASE_URL: 'http://127.0.0.1:4011',
    ZAPI_CHANNEL_ID: 'CH_MOCK',
    ZAPI_SECRET_KEY: 'mock_secret',
    SELLER_WHATSAPP: '5535998612388',
    RESEND_API_KEY: 're_mock',
    RESEND_BASE_URL: 'http://127.0.0.1:4012',
    EMAIL_FROM: 'Daggo Química <financeiro@daggoquimica.com.br>',
    ORDERS_FILE: path.join(here, 'data', 'dev-orders.json')
  },
  stdio: 'inherit'
});

const shutdown = () => { backend.kill(); asaas.close(); zapi.close(); resend.close(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
