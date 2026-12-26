// Testa o servidor: saúde, páginas do site, proteção de arquivos internos e validações da API.
// Uso: node backend/test-server.mjs [urlBackend]
import assert from 'node:assert/strict';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/+$/, '');
let passed = 0;
const step = (name) => { passed += 1; console.log(`OK ${passed}. ${name}`); };

const get = async (path, options) => {
  const response = await fetch(`${base}${path}`, options);
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* html/binário */ }
  return { status: response.status, type: response.headers.get('content-type') || '', text, data };
};

// 1. Health + serviços configurados
const health = await get('/api/health');
assert.equal(health.status, 200);
assert.equal(health.data.ok, true);
assert.equal(health.data.asaasConfigurado, true);
assert.equal(health.data.webhookConfigurado, true);
assert.equal(health.data.zapiConfigurado, true);
assert.equal(health.data.vendedorWhatsApp, '5535998612388');
assert.equal(health.data.asaasAmbiente, 'sandbox');
assert.equal(health.data.videosAdminConfigurado, true);
step('health: backend no ar, Asaas sandbox + Z-API + webhook + vídeos configurados');

// 2. Páginas e assets públicos
for (const [path, typePart, contentPart] of [
  ['/', 'text/html', 'Daggo Química'],
  ['/index.html', 'text/html', 'Daggo Química'],
  ['/clientes.html', 'text/html', 'Área do cliente'],
  ['/contato.html', 'text/html', 'Contato'],
  ['/cadastro.html', 'text/html', ''],
  ['/midias.html', 'text/html', 'Campanhas'],
  ['/admin.html', 'text/html', 'Painel administrativo'],
  ['/styles.css', 'text/css', ''],
  ['/script.js', 'javascript', 'API_BASE_URL'],
  ['/admin.css', 'text/css', 'admin-tabs'],
  ['/admin.js', 'javascript', 'x-admin-token'],
  ['/manifest.webmanifest', 'manifest', ''],
  ['/icon.svg', 'image/svg+xml', '']
]) {
  const response = await get(path);
  assert.equal(response.status, 200, `${path} deveria responder 200`);
  assert.ok(response.type.includes(typePart), `${path} content-type inesperado: ${response.type}`);
  assert.ok(response.text.includes(contentPart), `${path} sem o conteúdo esperado`);
}
step('site estático servido pelo backend (páginas, CSS, JS, ícone e manifest)');

// 3. Arquivos internos/segredos NÃO podem ser baixados
for (const secretPath of ['/.env', '/.env.example', '/backend/server.mjs', '/backend/.env', '/package.json', '/.git/config', '/render.yaml', '/tools/test-whatsapp.mjs', '/%2e%2e/.env', '/..%2f.env', '/backend/../.env']) {
  const response = await get(secretPath);
  assert.ok([403, 404].includes(response.status), `${secretPath} não deveria ser público (status ${response.status})`);
  assert.ok(!response.text.includes('ASAAS_API_KEY'), `${secretPath} vazou variáveis do .env`);
  assert.ok(!response.text.includes('ZAPI_SECRET_KEY'), `${secretPath} vazou variáveis do .env`);
}
step('arquivos internos e segredos bloqueados (/.env, backend, git, tools, etc.)');

// 4. Rota de API inexistente continua 404 em JSON
const unknown = await get('/api/nao-existe');
assert.equal(unknown.status, 404);
assert.equal(unknown.data.error, 'Rota não encontrada.');
const unknownOrder = await get('/api/orders/DG-00000000?email=cliente@teste.com');
assert.equal(unknownOrder.status, 404);
assert.equal(unknownOrder.data.error, 'Pedido não encontrado.');
step('rotas inexistentes respondem 404 em JSON');

// 5. Validações de checkout (sem criar cobrança nenhuma)
const checkout = (body) => get('/api/checkout', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});
const cliente = {
  nome: 'Cliente Teste',
  email: 'cliente@teste.com',
  telefone: '(35) 99995-1177',
  endereco: 'Rua de Teste, 100',
  cidade: 'São Paulo / SP',
  cpfCnpj: '123.456.789-09'
};
const semNome = await checkout({ cliente: { ...cliente, nome: '' }, items: { 'DG-202': 12 } });
assert.equal(semNome.status, 400);
assert.match(semNome.data.error, /nome completo/);
const emailRuim = await checkout({ cliente: { ...cliente, email: 'invalido' }, items: { 'DG-202': 12 } });
assert.equal(emailRuim.status, 400);
assert.match(emailRuim.data.error, /e-mail válido/);
const semEndereco = await checkout({ cliente: { ...cliente, endereco: '' }, items: { 'DG-202': 12 } });
assert.equal(semEndereco.status, 400);
assert.match(semEndereco.data.error, /endereço/);
const cpfInvalido = await checkout({ cliente: { ...cliente, cpfCnpj: '123' }, items: { 'DG-202': 12 } });
assert.equal(cpfInvalido.status, 400);
assert.match(cpfInvalido.data.error, /CPF ou CNPJ/);
const produtoInvalido = await checkout({ cliente, items: { 'DG-999': 12 } });
assert.equal(produtoInvalido.status, 400);
assert.match(produtoInvalido.data.error, /Produto inválido/);
const caixaAberta = await checkout({ cliente, items: { 'DG-202': 10 } });
assert.equal(caixaAberta.status, 400);
assert.match(caixaAberta.data.error, /caixa fechada/);
const vazio = await checkout({ cliente, items: {} });
assert.equal(vazio.status, 400);
assert.match(vazio.data.error, /carrinho está vazio/);
step('validações do checkout (nome, e-mail, endereço, CPF/CNPJ, produto, caixa fechada, carrinho vazio)');

// 6. Webhook rejeita token ausente/errado
const webhook = (headers) => get('/api/webhook/asaas', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ event: 'PAYMENT_RECEIVED', payment: { id: 'pay_x', externalReference: 'DG-000' } })
});
assert.equal((await webhook({})).status, 401);
assert.equal((await webhook({ 'asaas-access-token': 'token-errado' })).status, 401);
step('webhook do Asaas rejeita token ausente ou errado');

// 7. CORS liberado para o site em outro domínio (preflight)
const preflight = await fetch(`${base}/api/checkout`, {
  method: 'OPTIONS',
  headers: { Origin: 'https://exemplo.com', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type, x-admin-token' }
});
assert.equal(preflight.status, 204);
assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
const allowHeaders = (preflight.headers.get('access-control-allow-headers') || '').toLowerCase();
assert.ok(allowHeaders.includes('content-type') && allowHeaders.includes('x-admin-token'), 'CORS deve permitir Content-Type e x-admin-token');
step('CORS/OPTIONS liberado para o site publicado em outro domínio');

// 8. Vídeos: leitura liberada, gravação protegida por senha e links validados
const videosList = await get('/api/videos');
assert.equal(videosList.status, 200);
assert.ok(Array.isArray(videosList.data.videos), '/api/videos deve devolver uma lista');
for (const video of videosList.data.videos) {
  assert.equal(typeof video.url, 'string');
  assert.equal(typeof video.titulo, 'string', 'vídeo deve expor título (mesmo vazio)');
  assert.equal(typeof video.descricao, 'string');
}
const saveVideo = (body, headers = {}) => get('/api/videos', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body)
});
assert.equal((await saveVideo({ videos: ['https://youtu.be/dQw4w9WgXcQ'] })).status, 401);
assert.equal((await saveVideo({ videos: ['https://youtu.be/dQw4w9WgXcQ'] }, { 'x-admin-token': 'senha-errada' })).status, 401);
assert.equal((await saveVideo({ videos: ['https://exemplo.com/pagina'] }, { 'x-admin-token': 'senha-errada' })).status, 401);
step('vídeos: leitura liberada e gravação protegida por senha de administrador');

// 9. Fotos e clientes: leitura pública de fotos, cadastro validado e lista admin protegida por senha
const photosList = await get('/api/photos');
assert.equal(photosList.status, 200);
assert.ok(Array.isArray(photosList.data.photos), '/api/photos deve devolver uma lista');
for (const photo of photosList.data.photos) {
  assert.equal(typeof photo.url, 'string');
  assert.equal(typeof photo.titulo, 'string', 'foto deve expor título (mesmo vazio)');
  assert.equal(typeof photo.descricao, 'string', 'foto deve expor descrição (mesmo vazia)');
  assert.equal(typeof photo.grupo, 'string', 'foto deve expor grupo (mesmo vazio)');
}
const photoSave = (headers = {}) => get('/api/photos', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ photos: [{ url: 'https://exemplo.com/foto.jpg' }] })
});
assert.equal((await photoSave()).status, 401);
assert.equal((await photoSave({ 'x-admin-token': 'senha-errada' })).status, 401);
assert.equal((await get('/api/customers')).status, 401);
assert.equal((await get('/api/customers', { headers: { 'x-admin-token': 'senha-errada' } })).status, 401);
const invalidCustomer = await get('/api/customers', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ nome: 'Cliente Teste', email: 'invalido', cpfCnpj: '123' })
});
assert.equal(invalidCustomer.status, 400);
assert.match(invalidCustomer.data.error, /e-mail válido/);
step('fotos e clientes: leitura pública de fotos, cadastro validado e lista de clientes protegida por senha');

console.log(`\nTodos os ${passed} testes do servidor passaram.`);
