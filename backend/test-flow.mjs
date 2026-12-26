// Teste de ponta a ponta do backend usando Asaas, Z-API e Resend simulados localmente.
// Uso: node test-flow.mjs
import http from 'node:http';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ordersFile = path.join(os.tmpdir(), `daggo-orders-test-${Date.now()}.json`);
const videosFile = path.join(os.tmpdir(), `daggo-videos-test-${Date.now()}.json`);
const photosFile = path.join(os.tmpdir(), `daggo-photos-test-${Date.now()}.json`);
const customersFile = path.join(os.tmpdir(), `daggo-customers-test-${Date.now()}.json`);

const readBody = (req) => new Promise((resolve) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
  });
});

const startMock = (handler) => new Promise((resolve) => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    Promise.resolve(handler(req)).then((result) => {
      if (result === undefined) return;
      res.writeHead(result.httpStatus || 200);
      res.end(JSON.stringify(result.body ?? result));
    }).catch((error) => {
      res.writeHead(500);
      res.end(JSON.stringify({ error: error.message }));
    });
  });
  server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
});

const freePort = () => new Promise((resolve) => {
  const server = http.createServer();
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const calls = { asaas: [], zapi: [], resend: [] };
const mockPayments = new Map();
let paymentSeq = 0;

const asaas = await startMock(async (req) => {
  const url = new URL(req.url, 'http://x');
  const body = req.method === 'POST' ? await readBody(req) : null;

  // Atalho do teste para simular o banco confirmando o pagamento (sem webhook).
  if (req.method === 'POST' && url.pathname === '/__mark-paid') {
    const payment = mockPayments.get(body.id);
    if (!payment) return { httpStatus: 404, body: { error: 'payment not found' } };
    Object.assign(payment, { status: 'RECEIVED', paymentDate: body.paymentDate || '2026-12-27' });
    return { ok: true };
  }

  calls.asaas.push({ method: req.method, path: url.pathname, body, token: req.headers.access_token });
  assert.equal(req.headers.access_token, 'test_asaas_key', 'Asaas deve receber access_token');

  if (req.method === 'GET' && url.pathname === '/api/v3/customers') {
    return { data: [] };
  }
  if (req.method === 'POST' && url.pathname === '/api/v3/customers') {
    return { id: 'cus_test_123', name: body.name, email: body.email };
  }
  if (req.method === 'POST' && url.pathname === '/api/v3/payments') {
    paymentSeq += 1;
    const id = paymentSeq === 1 ? 'pay_test_456' : `pay_test_${paymentSeq}00`;
    const payment = {
      id,
      status: 'PENDING',
      value: body.value,
      invoiceUrl: 'https://sandbox.asaas.com/i/teste',
      bankSlipUrl: 'https://sandbox.asaas.com/b/teste',
      nossoNumero: '123456',
      paymentDate: null
    };
    mockPayments.set(id, payment);
    return payment;
  }
  const pixMatch = url.pathname.match(/^\/api\/v3\/payments\/([^/]+)\/pixQrCode$/);
  if (req.method === 'GET' && pixMatch) {
    return {
      encodedImage: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      payload: '00020126580014BR.GOV.BCB.PIX0136cliente@teste.com5204000053039865406118.805802BR5913DAGGO QUIMICA6009SAO PAULO62070503***6304MOCK',
      expirationDate: '2026-12-28 23:59:59'
    };
  }
  const fieldMatch = url.pathname.match(/^\/api\/v3\/payments\/([^/]+)\/identificationField$/);
  if (req.method === 'GET' && fieldMatch) {
    return {
      identificationField: '34191.79001 01043.510047 91020.150008 9 99990000035700',
      nossoNumero: '123456',
      barCode: '34199999900000357001790010104351004910201500089'
    };
  }
  const paymentMatch = url.pathname.match(/^\/api\/v3\/payments\/([^/]+)$/);
  if (req.method === 'GET' && paymentMatch) {
    const payment = mockPayments.get(paymentMatch[1]);
    if (payment) return payment;
    return { httpStatus: 404, body: { errors: [{ description: 'Cobrança não encontrada' }] } };
  }
  return { httpStatus: 404, body: { errors: [{ description: `Rota mock Asaas não implementada: ${req.method} ${url.pathname}` }] } };
});

const zapi = await startMock(async (req) => {
  const url = new URL(req.url, 'http://x');
  const body = await readBody(req);
  calls.zapi.push({ path: url.pathname, auth: req.headers.authorization, body });
  if (req.headers.authorization !== 'Bearer test_zapi_secret') {
    return { httpStatus: 401, body: { error: 'Authorization invalid' } };
  }
  if (req.method === 'POST' && url.pathname === '/v1/channels/CH_TEST/messages') {
    return { messageId: `msg_${calls.zapi.length}` };
  }
  return { httpStatus: 404, body: { error: 'not found' } };
});

const resend = await startMock(async (req) => {
  const url = new URL(req.url, 'http://x');
  const body = await readBody(req);
  calls.resend.push({ path: url.pathname, auth: req.headers.authorization, body });
  if (req.method === 'POST' && url.pathname === '/emails') return { id: 'email_test_1' };
  return { httpStatus: 404, body: { error: 'not found' } };
});

const backendPort = await freePort();
const backend = spawn(process.execPath, ['server.mjs'], {
  cwd: here,
  env: {
    ...process.env,
    PORT: String(backendPort),
    ASAAS_BASE_URL: `http://127.0.0.1:${asaas.port}/api/v3`,
    ASAAS_ENV: 'sandbox',
    ASAAS_API_KEY: 'test_asaas_key',
    ASAAS_WEBHOOK_TOKEN: 'webhook-secret',
    ZAPI_BASE_URL: `http://127.0.0.1:${zapi.port}`,
    ZAPI_CHANNEL_ID: 'CH_TEST',
    ZAPI_SECRET_KEY: 'test_zapi_secret',
    SELLER_WHATSAPP: '5535998612388',
    RESEND_API_KEY: 're_test_key',
    RESEND_BASE_URL: `http://127.0.0.1:${resend.port}`,
    EMAIL_FROM: 'Daggo Química <financeiro@daggoquimica.com.br>',
    ORDERS_FILE: ordersFile,
    VIDEOS_FILE: videosFile,
    PHOTOS_FILE: photosFile,
    CUSTOMERS_FILE: customersFile,
    VIDEOS_ADMIN_TOKEN: 'videos-admin-secret'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});

let backendLog = '';
backend.stdout.on('data', (chunk) => { backendLog += chunk; });
backend.stderr.on('data', (chunk) => { backendLog += chunk; });

const base = `http://127.0.0.1:${backendPort}`;
const api = async (method, route, body, headers = {}) => {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
};

const waitForBackend = async () => {
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch { /* ainda subindo */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Backend não subiu. Log:\n${backendLog}`);
};

const cleanup = async () => {
  backend.kill();
  await Promise.all([
    new Promise((resolve) => asaas.server.close(resolve)),
    new Promise((resolve) => zapi.server.close(resolve)),
    new Promise((resolve) => resend.server.close(resolve))
  ]);
  await fs.rm(ordersFile, { force: true });
  await fs.rm(videosFile, { force: true });
  await fs.rm(photosFile, { force: true });
  await fs.rm(customersFile, { force: true });
};

let passed = 0;
const step = (name) => { passed += 1; console.log(`OK ${passed}. ${name}`); };

try {
  await waitForBackend();

  // 1. Health
  const health = await api('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.asaasConfigurado, true);
  assert.equal(health.data.zapiConfigurado, true);
  assert.equal(health.data.webhookConfigurado, true);
  assert.equal(health.data.asaasAmbiente, 'sandbox');
  assert.equal(health.data.armazenamento, 'arquivo');
  assert.equal(health.data.vendedorWhatsApp, '5535998612388');
  assert.equal(health.data.videosAdminConfigurado, true);
  step('health OK');

  // 2. Validações
  const clienteBase = {
    nome: 'Cliente Teste',
    email: 'cliente@teste.com',
    telefone: '(35) 99995-1177',
    endereco: 'Rua de Teste, 100',
    cidade: 'São Paulo / SP',
    cpfCnpj: '123.456.789-09'
  };
  const semCpf = await api('POST', '/api/checkout', { cliente: { ...clienteBase, cpfCnpj: '123' }, items: { 'DG-202': 12 } });
  assert.equal(semCpf.status, 400);
  assert.match(semCpf.data.error, /CPF ou CNPJ/);
  const caixaAberta = await api('POST', '/api/checkout', { cliente: clienteBase, items: { 'DG-202': 10 } });
  assert.equal(caixaAberta.status, 400);
  assert.match(caixaAberta.data.error, /caixa fechada/);
  const vazio = await api('POST', '/api/checkout', { cliente: clienteBase, items: {} });
  assert.equal(vazio.status, 400);
  assert.equal(vazio.data.error, 'Seu carrinho está vazio.');
  const pagamentoInvalido = await api('POST', '/api/checkout', { cliente: clienteBase, items: { 'DG-202': 12 }, pagamento: 'CARTAO' });
  assert.equal(pagamentoInvalido.status, 400);
  assert.match(pagamentoInvalido.data.error, /Forma de pagamento inválida/);
  assert.equal(calls.asaas.length, 0, 'nenhuma chamada ao Asaas em pedido inválido');
  step('validações de checkout (CPF, caixa fechada, carrinho vazio, forma de pagamento)');

  // 3. Checkout válido
  const checkout = await api('POST', '/api/checkout', {
    cliente: clienteBase,
    items: { 'DG-202': 24, 'DG-203': 6 }
  });
  assert.equal(checkout.status, 201, JSON.stringify(checkout.data));
  const order = checkout.data.order;
  assert.match(order.id, /^DG-\d+$/);
  assert.equal(order.status, 'aguardando');
  assert.equal(order.origem, 'asaas');
  assert.equal(order.total, 357);
  assert.deepEqual(order.items, { 'DG-202': 24, 'DG-203': 6 });
  assert.equal(order.cliente.cpfCnpj, '123.***.***-09');
  assert.equal(order.boleto.linha, '34191.79001 01043.510047 91020.150008 9 99990000035700');
  assert.equal(order.boleto.bankSlipUrl, 'https://sandbox.asaas.com/b/teste');
  assert.equal(order.boleto.invoiceUrl, 'https://sandbox.asaas.com/i/teste');
  assert.equal(order.boleto.paymentId, 'pay_test_456');
  assert.ok(new Date(order.boleto.vencimento).getTime() > Date.now() + 2 * 24 * 3600 * 1000);
  const customerCall = calls.asaas.find((c) => c.path === '/api/v3/customers' && c.method === 'POST');
  assert.equal(customerCall.body.cpfCnpj, '12345678909');
  assert.equal(customerCall.body.mobilePhone, '35999951177');
  const paymentCall = calls.asaas.find((c) => c.path === '/api/v3/payments');
  assert.equal(paymentCall.body.billingType, 'BOLETO');
  assert.equal(paymentCall.body.value, 357);
  assert.equal(paymentCall.body.externalReference, order.id);
  assert.match(paymentCall.body.dueDate, /^\d{4}-\d{2}-\d{2}$/);
  step('checkout cria cliente + boleto no Asaas e devolve pedido aguardando');

  // 4. Consulta do pedido (polling do site)
  const pending = await api('GET', `/api/orders/${order.id}?email=cliente@teste.com`);
  assert.equal(pending.status, 200);
  assert.equal(pending.data.order.status, 'aguardando');
  assert.equal(pending.data.order.cliente.cpfCnpj, '123.***.***-09');
  const wrongEmail = await api('GET', `/api/orders/${order.id}?email=outro@teste.com`);
  assert.equal(wrongEmail.status, 404);
  const missing = await api('GET', '/api/orders/DG-000?email=cliente@teste.com');
  assert.equal(missing.status, 404);
  step('GET /api/orders/:id (usado para aguardar o pagamento)');

  // 5. Webhook sem token / token errado
  const semToken = await api('POST', '/api/webhook/asaas', { event: 'PAYMENT_RECEIVED', payment: { id: 'pay_test_456', externalReference: order.id } });
  assert.equal(semToken.status, 401);
  const tokenErrado = await api('POST', '/api/webhook/asaas', { event: 'PAYMENT_RECEIVED', payment: { id: 'pay_test_456', externalReference: order.id } }, { 'asaas-access-token': 'errado' });
  assert.equal(tokenErrado.status, 401);
  step('webhook rejeita token ausente/errado');

  // 6. Webhook de pagamento confirmado
  const webhook = await api('POST', '/api/webhook/asaas', {
    event: 'PAYMENT_RECEIVED',
    payment: { id: 'pay_test_456', externalReference: order.id, value: 357, paymentDate: '2026-12-26' }
  }, { 'asaas-access-token': 'webhook-secret' });
  assert.equal(webhook.status, 200, JSON.stringify(webhook.data));
  assert.equal(webhook.data.status, 'pago');
  assert.equal(webhook.data.whatsappVendedor, true);
  assert.equal(webhook.data.whatsappCliente, true);
  assert.equal(webhook.data.email, true);
  assert.equal(calls.zapi.length, 2, 'deve enviar 2 mensagens no WhatsApp');
  const sellerMsg = calls.zapi[0];
  assert.equal(sellerMsg.body.recipient.identifier, '5535998612388');
  const sellerText = sellerMsg.body.content.body.message;
  assert.match(sellerText, /Pagamento confirmado — Daggo Química/);
  assert.match(sellerText, new RegExp(`Pedido: ${order.id}`));
  assert.match(sellerText, /Nome: Cliente Teste/);
  assert.match(sellerText, /Telefone\/WhatsApp: \(35\) 99995-1177/);
  assert.match(sellerText, /Endereço: Rua de Teste, 100/);
  assert.match(sellerText, /Cidade\/UF: São Paulo \/ SP/);
  assert.match(sellerText, /2 caixas \(24 un\.\) — Detergente Neutro \(DG-202\) — R\$\s237,60/);
  assert.match(sellerText, /1 caixa \(6 un\.\) — Limpador de Inox \(DG-203\) — R\$\s119,40/);
  assert.match(sellerText, /Total pago: R\$\s357,00/);
  const clientMsg = calls.zapi[1];
  assert.equal(clientMsg.body.recipient.identifier, '5535999951177');
  const clientText = clientMsg.body.content.body.message;
  assert.match(clientText, /Olá, Cliente!/);
  assert.match(clientText, /Muito obrigado pela sua compra/);
  assert.match(clientText, /R\$\s357,00/);
  assert.match(clientText, /Detergente Neutro/);
  assert.equal(calls.resend.length, 1);
  assert.deepEqual(calls.resend[0].body.to, ['cliente@teste.com']);
  assert.match(calls.resend[0].body.subject, new RegExp(order.id));
  assert.match(calls.resend[0].body.text, /Confirmamos o recebimento/);
  step('webhook marca PAGO e envia WhatsApp do vendedor + WhatsApp de agradecimento do cliente + e-mail');

  // 7. Polling do site vê o pedido pago
  const paid = await api('GET', `/api/orders/${order.id}?email=cliente@teste.com`);
  assert.equal(paid.status, 200);
  assert.equal(paid.data.order.status, 'pago');
  assert.ok(paid.data.order.pagoEm);
  assert.equal(paid.data.order.whatsappVendedor.sent, true);
  assert.equal(paid.data.order.whatsappCliente.sent, true);
  assert.equal(paid.data.order.whatsappVendedor.messageId, 'msg_1');
  assert.equal(paid.data.order.whatsappCliente.messageId, 'msg_2');
  step('site consultando o pedido vê status pago + comprovantes de envio');

  // 8. Webhook duplicado (Asaas reenvia) não manda mensagem repetida
  const duplicate = await api('POST', '/api/webhook/asaas', {
    event: 'PAYMENT_RECEIVED',
    payment: { id: 'pay_test_456', externalReference: order.id, value: 357, paymentDate: '2026-12-26' }
  }, { 'asaas-access-token': 'webhook-secret' });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.data.duplicate, true);
  assert.equal(calls.zapi.length, 2, 'webhook duplicado não deve reenviar WhatsApp');
  assert.equal(calls.resend.length, 1, 'webhook duplicado não deve reenviar e-mail');
  step('webhook duplicado é idempotente (não repete mensagens)');

  // 9. Evento não-pago é ignorado
  const ignored = await api('POST', '/api/webhook/asaas', { event: 'PAYMENT_CREATED', payment: { id: 'pay_test_456', externalReference: order.id } }, { 'asaas-access-token': 'webhook-secret' });
  assert.equal(ignored.status, 200);
  assert.equal(ignored.data.ignored, 'PAYMENT_CREATED');
  step('outros eventos do Asaas são ignorados');

  // 10. Segundo pedido: confirmação SEM webhook (consulta direta no Asaas durante o polling)
  const checkout2 = await api('POST', '/api/checkout', { cliente: clienteBase, items: { 'DG-202': 12 } });
  assert.equal(checkout2.status, 201, JSON.stringify(checkout2.data));
  const order2 = checkout2.data.order;
  assert.equal(order2.total, 118.8);
  const stillPending = await api('GET', `/api/orders/${order2.id}?email=cliente@teste.com`);
  assert.equal(stillPending.status, 200);
  assert.equal(stillPending.data.order.status, 'aguardando');
  const zapiBefore = calls.zapi.length;
  const markPaid = await fetch(`http://127.0.0.1:${asaas.port}/__mark-paid`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: order2.boleto.paymentId, paymentDate: '2026-12-27' })
  });
  assert.equal(markPaid.status, 200);
  const synced = await api('GET', `/api/orders/${order2.id}?email=cliente@teste.com`);
  assert.equal(synced.status, 200);
  assert.equal(synced.data.order.status, 'pago');
  assert.equal(synced.data.order.pagoValor, 118.8);
  assert.match(synced.data.order.pagoEm, /^2026-12-27T15:00:00/);
  assert.equal(synced.data.order.asaasEvento, 'ASAAS_RECEIVED');
  assert.equal(synced.data.order.whatsappVendedor.sent, true);
  assert.equal(synced.data.order.whatsappCliente.sent, true);
  assert.equal(calls.zapi.length, zapiBefore + 2, 'consulta que confirma deve avisar vendedor + cliente');
  assert.equal(calls.zapi.at(-1).body.recipient.identifier, '5535999951177');
  // Consultar de novo não repete mensagens
  const syncedAgain = await api('GET', `/api/orders/${order2.id}?email=cliente@teste.com`);
  assert.equal(syncedAgain.data.order.status, 'pago');
  assert.equal(calls.zapi.length, zapiBefore + 2, 'nova consulta não reenvia WhatsApp');
  step('pedido é confirmado direto no Asaas durante o polling (mesmo sem webhook) e não repete avisos');

  // 11. Checkout com PIX: gera QR Code/copia e cola e confirma pelo polling
  const checkoutPix = await api('POST', '/api/checkout', {
    cliente: clienteBase,
    items: { 'DG-202': 12 },
    pagamento: 'PIX'
  });
  assert.equal(checkoutPix.status, 201, JSON.stringify(checkoutPix.data));
  const pixOrder = checkoutPix.data.order;
  assert.equal(pixOrder.pagamento, 'PIX');
  assert.equal(pixOrder.status, 'aguardando');
  assert.ok(pixOrder.pix?.payload, 'pedido PIX deve trazer o código copia e cola');
  assert.ok(pixOrder.pix?.encodedImage, 'pedido PIX deve trazer o QR Code em base64');
  const pixPaymentCall = calls.asaas.filter((c) => c.method === 'POST' && c.path === '/api/v3/payments').at(-1);
  assert.equal(pixPaymentCall.body.billingType, 'PIX');
  assert.ok(calls.asaas.some((c) => c.method === 'GET' && c.path === `/api/v3/payments/${pixOrder.boleto.paymentId}/pixQrCode`), 'deve buscar o QR Code PIX no Asaas');
  assert.ok(!calls.asaas.some((c) => c.method === 'GET' && c.path === `/api/v3/payments/${pixOrder.boleto.paymentId}/identificationField`), 'PIX não deve buscar linha digitável de boleto');
  const pixPending = await api('GET', `/api/orders/${pixOrder.id}?email=cliente@teste.com`);
  assert.equal(pixPending.status, 200);
  assert.equal(pixPending.data.order.status, 'aguardando');
  assert.equal(pixPending.data.order.pagamento, 'PIX');
  assert.equal(pixPending.data.order.pix.payload, pixOrder.pix.payload);
  const zapiBeforePix = calls.zapi.length;
  const markPixPaid = await fetch(`http://127.0.0.1:${asaas.port}/__mark-paid`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: pixOrder.boleto.paymentId, paymentDate: '2026-12-27' })
  });
  assert.equal(markPixPaid.status, 200);
  const pixPaid = await api('GET', `/api/orders/${pixOrder.id}?email=cliente@teste.com`);
  assert.equal(pixPaid.status, 200);
  assert.equal(pixPaid.data.order.status, 'pago');
  assert.equal(calls.zapi.length, zapiBeforePix + 2, 'PIX pago deve avisar vendedor + cliente');
  assert.match(calls.zapi.at(-2).body.content.body.message, /Pagamento: PIX confirmado/);
  step('checkout PIX gera QR Code/copia e cola e confirma o pagamento pelo polling');

  // 12. Vídeos: lista vazia, senha obrigatória, validação de links/título/descrição e salvar/listar
  const videosEmpty = await api('GET', '/api/videos');
  assert.equal(videosEmpty.status, 200);
  assert.deepEqual(videosEmpty.data.videos, []);
  const videoSemSenha = await api('POST', '/api/videos', { videos: ['https://youtu.be/dQw4w9WgXcQ'] });
  assert.equal(videoSemSenha.status, 401);
  const videoSenhaErrada = await api('POST', '/api/videos', { videos: ['https://youtu.be/dQw4w9WgXcQ'] }, { 'x-admin-token': 'errada' });
  assert.equal(videoSenhaErrada.status, 401);
  const adminVideos = { 'x-admin-token': 'videos-admin-secret' };
  for (const invalid of ['javascript:alert(1)', 'https://exemplo.com/pagina', 'https://youtu.be/curto']) {
    const videoInvalido = await api('POST', '/api/videos', { videos: [invalid] }, adminVideos);
    assert.equal(videoInvalido.status, 400, `${invalid} deveria ser rejeitado`);
  }
  const videoTituloLongo = await api('POST', '/api/videos', {
    videos: [{ url: 'https://youtu.be/dQw4w9WgXcQ', titulo: 'x'.repeat(121) }]
  }, adminVideos);
  assert.equal(videoTituloLongo.status, 400);
  assert.match(videoTituloLongo.data.error, /Título/);
  const videoDescricaoLonga = await api('POST', '/api/videos', {
    videos: [{ url: 'https://youtu.be/dQw4w9WgXcQ', descricao: 'x'.repeat(301) }]
  }, adminVideos);
  assert.equal(videoDescricaoLonga.status, 400);
  assert.match(videoDescricaoLonga.data.error, /Descrição/);
  const videoLista = [
    { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', titulo: 'Propaganda institucional', descricao: 'Propaganda institucional da Daggo Química' },
    'https://youtu.be/abcDEF12345',
    { url: 'https://www.youtube.com/shorts/ZXCVBNM1234', titulo: 'Multiuso Citrus em ação', descricao: 'Demonstração do Multiuso Citrus' },
    { url: 'https://exemplo.com/video.mp4', descricao: 'Vídeo direto' }
  ];
  const videosEsperadosBase = [
    { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', titulo: 'Propaganda institucional', descricao: 'Propaganda institucional da Daggo Química' },
    { url: 'https://youtu.be/abcDEF12345', titulo: '', descricao: '' },
    { url: 'https://www.youtube.com/shorts/ZXCVBNM1234', titulo: 'Multiuso Citrus em ação', descricao: 'Demonstração do Multiuso Citrus' },
    { url: 'https://exemplo.com/video.mp4', titulo: '', descricao: 'Vídeo direto' }
  ];
  const videosSalvos = await api('POST', '/api/videos', { videos: [...videoLista, videoLista[0], 'https://youtu.be/abcDEF12345'] }, adminVideos);
  assert.equal(videosSalvos.status, 200, JSON.stringify(videosSalvos.data));
  assert.equal(videosSalvos.data.videos.length, 4);
  videosSalvos.data.videos.forEach((video, index) => {
    assert.equal(video.url, videosEsperadosBase[index].url);
    assert.equal(video.titulo, videosEsperadosBase[index].titulo, 'deve salvar título (vazio quando não informado)');
    assert.equal(video.descricao, videosEsperadosBase[index].descricao, 'deve salvar descrição e aceitar formato antigo');
    assert.match(video.criadoEm, /^\d{4}-\d{2}-\d{2}T/, 'vídeo deve ganhar data de criação');
  });
  const videosLidos = await api('GET', '/api/videos');
  assert.equal(videosLidos.status, 200);
  assert.deepEqual(videosLidos.data.videos, videosSalvos.data.videos);
  // Reenviar mantendo os mesmos links preserva a data original
  const videosReenviados = await api('POST', '/api/videos', {
    videos: [
      { url: 'https://youtu.be/abcDEF12345', titulo: 'Título novo', descricao: 'Descrição nova' },
      { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }
    ]
  }, adminVideos);
  assert.equal(videosReenviados.status, 200, JSON.stringify(videosReenviados.data));
  const dataPorUrl = new Map(videosSalvos.data.videos.map((video) => [video.url, video.criadoEm]));
  videosReenviados.data.videos.forEach((video) => {
    assert.equal(video.criadoEm, dataPorUrl.get(video.url), 'data de criação deve ser preservada ao editar');
  });
  const videosFinais = await api('POST', '/api/videos', { videos: videosEsperadosBase }, adminVideos);
  assert.equal(videosFinais.status, 200);
  assert.equal(videosFinais.data.videos.length, 4);
  step('vídeos: exige senha, valida link/título/descrição, salva data e edita sem duplicar');

  // 13. Fotos da galeria: leitura pública, senha para salvar, validação e limite
  const adminToken = { 'x-admin-token': 'videos-admin-secret' };
  const photosEmpty = await api('GET', '/api/photos');
  assert.equal(photosEmpty.status, 200);
  assert.deepEqual(photosEmpty.data.photos, []);
  assert.equal((await api('POST', '/api/photos', { photos: [{ url: 'https://exemplo.com/foto.jpg' }] })).status, 401);
  assert.equal((await api('POST', '/api/photos', { photos: [{ url: 'https://exemplo.com/foto.jpg' }] }, { 'x-admin-token': 'errada' })).status, 401);
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const longPhotoUrl = `https://exemplo.com/${'a'.repeat(800_000)}`;
  for (const invalid of ['javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', longPhotoUrl]) {
    const photoInvalida = await api('POST', '/api/photos', { photos: [{ url: invalid }] }, adminToken);
    assert.equal(photoInvalida.status, 400, `${invalid.slice(0, 40)} deveria ser rejeitada`);
  }
  const tituloFotoLongo = await api('POST', '/api/photos', { photos: [{ url: tinyPng, titulo: 'x'.repeat(121) }] }, adminToken);
  assert.equal(tituloFotoLongo.status, 400);
  assert.match(tituloFotoLongo.data.error, /Título/);
  const descricaoFotoLonga = await api('POST', '/api/photos', { photos: [{ url: tinyPng, descricao: 'x'.repeat(301) }] }, adminToken);
  assert.equal(descricaoFotoLonga.status, 400);
  assert.match(descricaoFotoLonga.data.error, /Descrição/);
  const fotosDemais = await api('POST', '/api/photos', {
    photos: Array.from({ length: 13 }, (_, index) => ({ url: `https://exemplo.com/foto-${index}.jpg` }))
  }, adminToken);
  assert.equal(fotosDemais.status, 400);
  assert.match(fotosDemais.data.error, /Limite de 12 fotos/);
  const discordPhotoUrl = 'https://cdn.discordapp.com/attachments/123456789012345678/987654321098765432/equipe.png?ex=67a00000&is=679eae80&hm=abc123def456';
  const discordPhotoUrl2 = 'https://media.discordapp.net/attachments/123456789012345678/987654321098765432/equipe2.png?ex=67a00000&is=679eae80&hm=def456abc123';
  const photosToSave = [
    { id: 'fachada', url: tinyPng, titulo: 'Fachada da Daggo Química', descricao: 'Fachada da Daggo Química' },
    { url: discordPhotoUrl, grupo: 'album-equipe', legenda: 'Equipe em ação' },
    { url: discordPhotoUrl2, grupo: 'album-equipe', titulo: 'Equipe em ação', descricao: 'Equipe em ação' },
    { url: tinyPng, titulo: 'Duplicada', descricao: 'Duplicada deve ser ignorada' }
  ];
  const photosSaved = await api('POST', '/api/photos', { photos: photosToSave }, adminToken);
  assert.equal(photosSaved.status, 200, JSON.stringify(photosSaved.data));
  assert.equal(photosSaved.data.photos.length, 3);
  const fotoFachada = photosSaved.data.photos[0];
  assert.equal(fotoFachada.id, 'fachada');
  assert.equal(fotoFachada.url, tinyPng);
  assert.equal(fotoFachada.titulo, 'Fachada da Daggo Química');
  assert.equal(fotoFachada.descricao, 'Fachada da Daggo Química');
  assert.equal(fotoFachada.grupo, '');
  assert.match(fotoFachada.criadoEm, /^\d{4}-\d{2}-\d{2}T/, 'foto deve ganhar data de criação');
  const fotoEquipe = photosSaved.data.photos[1];
  assert.ok(fotoEquipe.id, 'foto sem id deve ganhar um id');
  assert.equal(fotoEquipe.url, discordPhotoUrl, 'link direto do Discord deve ser aceito');
  assert.equal(fotoEquipe.titulo, '');
  assert.equal(fotoEquipe.descricao, 'Equipe em ação', 'legenda antiga deve virar descrição');
  assert.equal(fotoEquipe.grupo, 'album-equipe', 'grupo da publicação deve ser preservado');
  assert.match(fotoEquipe.criadoEm, /^\d{4}-\d{2}-\d{2}T/, 'foto deve ganhar data de criação');
  const fotoEquipe2 = photosSaved.data.photos[2];
  assert.equal(fotoEquipe2.url, discordPhotoUrl2, 'segundo link do mesmo álbum deve ser aceito');
  assert.equal(fotoEquipe2.titulo, 'Equipe em ação');
  assert.equal(fotoEquipe2.descricao, 'Equipe em ação');
  assert.equal(fotoEquipe2.grupo, 'album-equipe', 'fotos da mesma descrição compartilham o grupo');
  const photosRead = await api('GET', '/api/photos');
  assert.equal(photosRead.status, 200);
  assert.deepEqual(photosRead.data.photos, photosSaved.data.photos);
  step('fotos: leitura pública, senha para salvar, título/descrição validados, legenda antiga aceita, grupo da mesma descrição preservado, limite de 12 e deduplicação');

  // 14. Painel admin: cadastro sincronizado, compradores viram clientes e lista protegida com dados completos
  const clienteAdminSemSenha = await api('GET', '/api/customers');
  assert.equal(clienteAdminSemSenha.status, 401);
  const clienteAdminSenhaErrada = await api('GET', '/api/customers', undefined, { 'x-admin-token': 'errada' });
  assert.equal(clienteAdminSenhaErrada.status, 401);
  // Quem comprou já foi salvo automaticamente como cliente (upsert do checkout) e pode completar o cadastro no site
  const compradorCompletaCadastro = await api('POST', '/api/customers', { cliente: clienteBase });
  assert.equal(compradorCompletaCadastro.status, 201, JSON.stringify(compradorCompletaCadastro.data));
  assert.equal(compradorCompletaCadastro.data.customer.origem, 'cadastro+pedido', 'cadastro deve completar o cliente criado pelo pedido');
  assert.equal(Object.hasOwn(compradorCompletaCadastro.data.customer, 'senha'), false, 'backend nunca deve guardar senha');
  assert.equal((await api('POST', '/api/customers', { cliente: clienteBase })).status, 409, 'cadastro já existente não pode duplicar');
  const cadastroInvalido = await api('POST', '/api/customers', { nome: 'Maria', email: 'invalido', cpfCnpj: '123' });
  assert.equal(cadastroInvalido.status, 400);
  const clienteMaria = {
    nome: 'Maria da Silva',
    email: 'maria@teste.com',
    telefone: '(35) 98888-7777',
    cpfCnpj: '987.654.321-00',
    endereco: 'Rua das Flores, 55',
    cidade: 'Pouso Alegre / MG'
  };
  const cadastroMaria = await api('POST', '/api/customers', clienteMaria);
  assert.equal(cadastroMaria.status, 201, JSON.stringify(cadastroMaria.data));
  assert.equal(cadastroMaria.data.customer.nome, 'Maria da Silva');
  assert.equal(cadastroMaria.data.customer.cpfCnpj, '98765432100');
  assert.equal((await api('POST', '/api/customers', clienteMaria)).status, 409);
  const clientesAdmin = await api('GET', '/api/customers', undefined, adminToken);
  assert.equal(clientesAdmin.status, 200, JSON.stringify(clientesAdmin.data));
  assert.equal(clientesAdmin.data.customers.length, 2);
  const comprador = clientesAdmin.data.customers.find((customer) => customer.email === 'cliente@teste.com');
  assert.ok(comprador, 'comprador deve aparecer na lista de clientes');
  assert.equal(comprador.cpfCnpj, '12345678909', 'admin deve ver o CPF/CNPJ completo');
  assert.equal(comprador.telefone, '(35) 99995-1177');
  assert.equal(comprador.endereco, 'Rua de Teste, 100');
  assert.equal(comprador.totalPedidos, 3);
  assert.equal(comprador.pedidosPagos, 3);
  assert.equal(comprador.totalPago, 594.6);
  assert.ok(comprador.pedidos.some((item) => item.pagamento === 'PIX'));
  assert.ok(comprador.pedidos.some((item) => item.pagamento === 'BOLETO'));
  const pedidoDetalhado = comprador.pedidos.find((item) => item.total === 357);
  assert.ok(pedidoDetalhado, 'pedido detalhado deve estar no histórico do cliente');
  const itemDetalhado = pedidoDetalhado.itens.find((item) => item.codigo === 'DG-202');
  assert.equal(itemDetalhado.nome, 'Detergente Neutro');
  assert.equal(itemDetalhado.caixas, 2);
  assert.equal(itemDetalhado.unidades, 24);
  const maria = clientesAdmin.data.customers.find((customer) => customer.email === 'maria@teste.com');
  assert.ok(maria, 'cliente cadastrado deve aparecer na lista');
  assert.equal(maria.origem, 'cadastro');
  assert.equal(maria.totalPedidos, 0);
  assert.equal(maria.totalPago, 0);
  assert.deepEqual(clientesAdmin.data.summary, {
    totalClientes: 2,
    clientesComPedidos: 1,
    totalPedidos: 3,
    pedidosPagos: 3,
    pedidosAguardando: 0,
    totalPago: 594.6
  });
  step('painel admin: compradores e cadastros na lista de clientes, dados completos/pedidos e acesso só com senha');

  console.log(`\nTodos os ${passed} testes passaram.`);
} catch (error) {
  console.error('\nFALHOU:', error.message);
  console.error('--- chamadas Asaas ---\n' + JSON.stringify(calls.asaas.map((c) => ({ method: c.method, path: c.path })), null, 2));
  console.error('--- log do backend ---\n' + backendLog);
  process.exitCode = 1;
} finally {
  await cleanup();
}
