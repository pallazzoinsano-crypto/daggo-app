// Mensagem de aviso de pagamento enviada ao WhatsApp do vendedor.
// Mesmo formato usado no site (buildWhatsAppMessage em script.js).
import { PRODUCTS } from './catalog.mjs';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const formatPrice = (value) => brl.format(Number(value) || 0);

export const formatDateTimeBR = (value) => new Date(value).toLocaleString('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo'
});

export const formatDateBR = (value) => new Date(value).toLocaleDateString('pt-BR', {
  timeZone: 'America/Sao_Paulo'
});

export const orderItemsText = (order) => Object.entries(order.items)
  .map(([code, qty]) => {
    const product = PRODUCTS[code];
    const name = product?.name ?? code;
    const units = product?.unitsPerBox ?? 1;
    const boxes = qty / units;
    if (Number.isInteger(boxes)) {
      return `${boxes} ${boxes > 1 ? 'caixas' : 'caixa'} (${qty} un.) de ${name}`;
    }
    return `${qty} un. de ${name}`;
  })
  .join(', ');

export const buildWhatsAppMessage = (order) => {
  const cliente = order.cliente || {};
  const linhas = [
    '*Pagamento confirmado — Daggo Química*',
    `Pedido: ${order.id}`,
    `Pago em: ${formatDateTimeBR(order.pagoEm || Date.now())}`,
    '',
    '*Dados do cliente*',
    `Nome: ${cliente.nome || 'Não informado'}`,
    `E-mail: ${cliente.email || order.email || 'Não informado'}`,
    `Telefone/WhatsApp: ${cliente.telefone || 'Não informado'}`,
    `Endereço: ${cliente.endereco || 'Não informado'}`,
    `Cidade/UF: ${cliente.cidade || 'Não informado'}`,
    '',
    '*Itens comprados*'
  ];
  Object.entries(order.items).forEach(([code, qty]) => {
    const product = PRODUCTS[code];
    const name = product?.name ?? code;
    const units = product?.unitsPerBox ?? 1;
    const boxes = qty / units;
    const qtyText = Number.isInteger(boxes)
      ? `${boxes} ${boxes > 1 ? 'caixas' : 'caixa'} (${qty} un.)`
      : `${qty} un.`;
    const valueCents = (product?.priceCents ?? 0) * qty;
    linhas.push(`• ${qtyText} — ${name} (${code}) — ${formatPrice(valueCents / 100)}`);
  });
  linhas.push('', `*Total pago: ${formatPrice(order.total)}*`, `Pagamento: ${order.pagamento === 'PIX' ? 'PIX' : 'boleto'} confirmado`);
  return linhas.join('\n');
};

export const buildCustomerThankYouMessage = (order) => {
  const nome = order.cliente?.nome || 'cliente';
  const primeiroNome = nome.split(' ')[0];
  const linhas = [
    '*Pagamento confirmado — Daggo Química* ✅',
    `Olá, ${primeiroNome}! Muito obrigado pela sua compra. 💚`,
    '',
    `Recebemos o pagamento do pedido ${order.id} no valor de ${formatPrice(order.total)} em ${formatDateTimeBR(order.pagoEm || Date.now())}.`,
    '',
    `Itens: ${orderItemsText(order)}.`,
    '',
    'Seu pedido já está em separação. Qualquer dúvida, fale com a gente: (11) 4002-8922 ou (35) 99861-2388.',
    'Daggo Química · Limpeza que cuida.'
  ];
  return linhas.join('\n');
};

export const buildEmailText = (order) => {
  const nome = order.cliente?.nome || 'cliente';
  const primeiroNome = nome.split(' ')[0];
  return [
    `Olá, ${primeiroNome}!`,
    '',
    `Confirmamos o recebimento do pagamento do pedido ${order.id} no valor de ${formatPrice(order.total)}, realizado em ${formatDateTimeBR(order.pagoEm || Date.now())}.`,
    '',
    `Itens: ${orderItemsText(order)}.`,
    '',
    'Obrigado por comprar com a Daggo Química. Qualquer dúvida, responda este e-mail ou fale com a gente em contato@daggoquimica.com.br.',
    '',
    'Daggo Química · Rua M, 95 · Elvamar · Governador Valadares/MG · CEP 35044-580 · (11) 4002-8922'
  ].join('\n');
};
