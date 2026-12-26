// Teste real (sandbox do Asaas): cria pedido no backend local usando a chave do .env.
// Uso: node backend/test-sandbox-checkout.mjs [urlBackend]
const base = (process.argv[2] || 'http://127.0.0.1:4020').replace(/\/+$/, '');

const health = await fetch(`${base}/api/health`).then((r) => r.json());
console.log('health:', JSON.stringify(health));

const payload = {
  cliente: {
    nome: 'Cliente Teste',
    email: 'cliente@teste.com',
    telefone: '(35) 99995-1177',
    endereco: 'Rua de Teste, 100',
    cidade: 'São Paulo / SP',
    cpfCnpj: '123.456.789-09'
  },
  items: { 'DG-202': 12 }
};

const response = await fetch(`${base}/api/checkout`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload)
});
const data = await response.json();
console.log('status:', response.status);
if (!response.ok) {
  console.log('erro:', JSON.stringify(data));
  process.exit(1);
}
const order = data.order;
console.log(JSON.stringify({
  id: order.id,
  status: order.status,
  total: order.total,
  boleto: order.boleto
}, null, 2));
