// Armazenamento dos pedidos do backend.
// - Se UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN existirem, usa o Upstash Redis (recomendado em produção/serverless).
// - Senão, grava num arquivo JSON local (ORDERS_FILE), bom para testes e para servidor com disco persistente.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Em desenvolvimento, os dados ficam em backend/data. No programa instalado,
// o Electron passa DAGGO_DATA_DIR apontando para a pasta de dados do usuário,
// fora da pasta de instalação, para atualização não apagar cadastros.
const DATA_DIR = process.env.DAGGO_DATA_DIR
  ? path.resolve(process.env.DAGGO_DATA_DIR)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'data');

const FILE = process.env.ORDERS_FILE || path.join(DATA_DIR, 'orders.json');
const VIDEOS_FILE = process.env.VIDEOS_FILE || path.join(DATA_DIR, 'videos.json');
const PHOTOS_FILE = process.env.PHOTOS_FILE || path.join(DATA_DIR, 'photos.json');
const CUSTOMERS_FILE = process.env.CUSTOMERS_FILE || path.join(DATA_DIR, 'customers.json');
const UPSTASH_URL = (process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || '';
const REDIS_KEY = process.env.ORDERS_REDIS_KEY || 'daggo:orders';
const VIDEOS_REDIS_KEY = process.env.VIDEOS_REDIS_KEY || 'daggo:videos';
const PHOTOS_REDIS_KEY = process.env.PHOTOS_REDIS_KEY || 'daggo:photos';
const CUSTOMERS_REDIS_KEY = process.env.CUSTOMERS_REDIS_KEY || 'daggo:customers';
const useRedis = Boolean(UPSTASH_URL && UPSTASH_TOKEN);

// ---------- Gravação segura (atômica, com backup) ----------
// Grava num arquivo temporário, força o disco e troca de uma vez; guarda a
// versão anterior válida em .bak para recuperação em caso de queda de energia.
const writeJsonAtomic = async (file, data) => {
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true });
  const json = JSON.stringify(data, null, 2);
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  const bak = `${file}.bak`;
  let handle = null;
  try {
    handle = await fs.open(tmp, 'w');
    await handle.writeFile(json, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    try {
      const current = await fs.readFile(file, 'utf8');
      JSON.parse(current);
      await fs.writeFile(bak, current, 'utf8');
    } catch { /* arquivo novo ou inválido: preserva o .bak anterior se houver */ }
    await fs.rename(tmp, file);
  } catch (err) {
    if (handle) { try { await handle.close(); } catch {} }
    try { await fs.unlink(tmp); } catch {}
    throw err;
  }
};

// Lê um JSON de dados. Retorna undefined somente quando o arquivo não existe.
// Se existe mas está corrompido, tenta recuperar o .bak e, sem backup válido,
// lança erro: devolver vazio faria o próximo salvamento apagar os dados bons.
const readJsonSafe = async (file) => {
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return undefined;
    throw err;
  }
  try {
    return JSON.parse(raw);
  } catch (parseErr) {
    try {
      const bakRaw = await fs.readFile(`${file}.bak`, 'utf8');
      const recovered = JSON.parse(bakRaw);
      console.error(`[store] ${path.basename(file)} inválido; recuperado do backup ${path.basename(file)}.bak`);
      return recovered;
    } catch {
      const err = new Error(`Arquivo de dados inválido: ${file}. Restaure o .bak ou corrija o JSON antes de continuar.`);
      err.code = 'DAGGO_DATA_INVALID';
      err.cause = parseErr;
      throw err;
    }
  }
};

const ensureArray = (data, file) => {
  if (Array.isArray(data)) return data;
  const err = new Error(`Arquivo de dados inválido (esperado lista): ${file}`);
  err.code = 'DAGGO_DATA_INVALID';
  throw err;
};

export const dataDirInfo = () => ({
  dir: DATA_DIR,
  redis: useRedis,
  files: {
    orders: FILE,
    videos: VIDEOS_FILE,
    photos: PHOTOS_FILE,
    customers: CUSTOMERS_FILE,
    sales: SALES_FILE,
    products: PRODUCTS_FILE,
    finance: FIN_FILE,
    erp: ERP_FILE
  }
});

const redis = async (command) => {
  const response = await fetch(UPSTASH_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${UPSTASH_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(command)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error) {
    throw new Error(`Upstash Redis: ${data?.error || response.status}`);
  }
  return data?.result;
};

const loadAll = async () => {
  if (useRedis) {
    const raw = await redis(['GET', REDIS_KEY]);
    return raw ? JSON.parse(raw) : [];
  }
  const data = await readJsonSafe(FILE);
  if (data === undefined) return [];
  return ensureArray(data, FILE);
};

const saveAll = async (orders) => {
  if (useRedis) {
    await redis(['SET', REDIS_KEY, JSON.stringify(orders)]);
    return;
  }
  await writeJsonAtomic(FILE, orders);
};

export const storeInfo = () => ({ type: useRedis ? 'upstash' : 'arquivo', file: useRedis ? null : FILE });

export const addOrder = async (order) => {
  const orders = await loadAll();
  orders.unshift(order);
  await saveAll(orders);
  return order;
};

export const getOrder = async (id) => {
  const orders = await loadAll();
  return orders.find((order) => order.id === id) || null;
};

export const getOrders = async () => loadAll();

export const findOrderByPaymentId = async (paymentId) => {
  if (!paymentId) return null;
  const orders = await loadAll();
  return orders.find((order) => order.boleto?.paymentId === paymentId) || null;
};

export const updateOrder = async (id, patch) => {
  const orders = await loadAll();
  const index = orders.findIndex((order) => order.id === id);
  if (index === -1) return null;
  orders[index] = { ...orders[index], ...patch };
  await saveAll(orders);
  return orders[index];
};

const normalizeVideoList = (data) => {
  if (!Array.isArray(data)) return [];
  return data
    .map((item) => {
      if (typeof item === 'string') {
        const url = item.trim();
        return url ? { url, titulo: '', descricao: '', criadoEm: '' } : null;
      }
      if (!item || typeof item !== 'object') return null;
      const url = String(item.url || '').trim();
      if (!url) return null;
      return {
        url,
        titulo: String(item.titulo ?? item.title ?? '').trim(),
        descricao: String(item.descricao ?? item.description ?? '').trim(),
        criadoEm: typeof item.criadoEm === 'string' ? item.criadoEm.trim() : ''
      };
    })
    .filter(Boolean);
};

const loadVideosFile = async () => {
  const data = await readJsonSafe(VIDEOS_FILE);
  if (data === undefined) return [];
  return normalizeVideoList(ensureArray(data, VIDEOS_FILE));
};

export const getVideos = async () => {
  if (useRedis) {
    const raw = await redis(['GET', VIDEOS_REDIS_KEY]);
    if (!raw) return [];
    try {
      return normalizeVideoList(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  return loadVideosFile();
};

export const saveVideos = async (videos) => {
  const safeVideos = normalizeVideoList(videos);
  if (useRedis) {
    await redis(['SET', VIDEOS_REDIS_KEY, JSON.stringify(safeVideos)]);
    return safeVideos;
  }
  await writeJsonAtomic(VIDEOS_FILE, safeVideos);
  return safeVideos;
};

const normalizePhotoList = (data) => {
  if (!Array.isArray(data)) return [];
  return data
    .map((item, index) => {
      const source = typeof item === 'string' ? { url: item } : item;
      if (!source || typeof source !== 'object') return null;
      const url = String(source.url ?? source.src ?? '').trim();
      if (!url) return null;
      const id = String(source.id || '').trim() || `foto-${index + 1}`;
      const rawGrupo = String(source.grupo ?? source.group ?? '').trim();
      const grupo = /^[A-Za-z0-9_-]{1,64}$/.test(rawGrupo) ? rawGrupo : '';
      return {
        id,
        url,
        titulo: String(source.titulo ?? source.title ?? '').trim(),
        descricao: String(source.descricao ?? source.legenda ?? source.caption ?? '').trim(),
        grupo,
        criadoEm: typeof source.criadoEm === 'string' ? source.criadoEm.trim() : ''
      };
    })
    .filter(Boolean);
};

const loadPhotosFile = async () => {
  const data = await readJsonSafe(PHOTOS_FILE);
  if (data === undefined) return [];
  return normalizePhotoList(ensureArray(data, PHOTOS_FILE));
};

export const getPhotos = async () => {
  if (useRedis) {
    const raw = await redis(['GET', PHOTOS_REDIS_KEY]);
    if (!raw) return [];
    try {
      return normalizePhotoList(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  return loadPhotosFile();
};

export const savePhotos = async (photos) => {
  const safePhotos = normalizePhotoList(photos);
  if (useRedis) {
    await redis(['SET', PHOTOS_REDIS_KEY, JSON.stringify(safePhotos)]);
    return safePhotos;
  }
  await writeJsonAtomic(PHOTOS_FILE, safePhotos);
  return safePhotos;
};

const normalizeCustomerList = (data) => {
  if (!Array.isArray(data)) return [];
  return data
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const nome = String(item.nome || '').trim();
      const email = String(item.email || '').trim().toLowerCase();
      const telefone = String(item.telefone || '').trim();
      if (!nome && !email && !telefone) return null;
      const limitRaw = Number(item.limiteCredito ?? item.limite ?? 0);
      const tolRaw = Number(item.toleranciaDias ?? 0);
      // Preserva os campos extras do cadastro (código, tipo, endereços, telefones, anotações etc.)
      // para que não sejam descartados ao salvar/ler o arquivo.
      return {
        ...item,
        nome,
        email,
        telefone,
        cpfCnpj: String(item.cpfCnpj || '').replace(/\D/g, ''),
        endereco: String(item.endereco || '').trim(),
        cidade: String(item.cidade || '').trim(),
        observacao: String(item.observacao ?? item['observação'] ?? '').trim().slice(0, 500),
        classificacao: String(item.classificacao || '').trim().slice(0, 80),
        limiteCredito: Number.isFinite(limitRaw) ? Math.max(0, Math.round(limitRaw * 100) / 100) : 0,
        toleranciaDias: Number.isFinite(tolRaw) ? Math.max(0, Math.round(tolRaw)) : 0,
        bloqueado: item.bloqueado === true,
        origem: String(item.origem || 'cadastro').trim() || 'cadastro',
        criadoEm: item.criadoEm || new Date().toISOString(),
        atualizadoEm: item.atualizadoEm || item.criadoEm || new Date().toISOString()
      };
    })
    .filter(Boolean);
};

const loadCustomersFile = async () => {
  const data = await readJsonSafe(CUSTOMERS_FILE);
  if (data === undefined) return [];
  return normalizeCustomerList(ensureArray(data, CUSTOMERS_FILE));
};

export const getCustomers = async () => {
  if (useRedis) {
    const raw = await redis(['GET', CUSTOMERS_REDIS_KEY]);
    if (!raw) return [];
    try {
      return normalizeCustomerList(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  return loadCustomersFile();
};

export const saveCustomers = async (customers) => {
  const safeCustomers = normalizeCustomerList(customers);
  if (useRedis) {
    await redis(['SET', CUSTOMERS_REDIS_KEY, JSON.stringify(safeCustomers)]);
    return safeCustomers;
  }
  await writeJsonAtomic(CUSTOMERS_FILE, safeCustomers);
  return safeCustomers;
};

// ---------- Vendas (PDV) ----------
const SALES_FILE = process.env.SALES_FILE || path.join(DATA_DIR, 'sales.json');
const SALES_REDIS_KEY = process.env.SALES_REDIS_KEY || 'daggo:sales';

const normalizeSaleList = (data) => {
  if (!Array.isArray(data)) return [];
  return data
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const id = String(item.id || '').trim();
      if (!id) return null;
      const itens = Array.isArray(item.itens) ? item.itens.map((it) => ({
        code: String(it?.code || '').trim(),
        nome: String(it?.nome || '').trim(),
        qtd: Number(it?.qtd) || 0,
        precoUnit: Number(it?.precoUnit) || 0,
        subtotal: Number(it?.subtotal) || 0
      })).filter((it) => it.nome && it.qtd > 0) : [];
      const base = {
        id,
        criadoEm: typeof item.criadoEm === 'string' ? item.criadoEm : new Date().toISOString(),
        itens,
        subtotal: Number(item.subtotal) || 0,
        desconto: Number(item.desconto) || 0,
        total: Number(item.total) || 0,
        pagamento: String(item.pagamento || 'dinheiro').trim() || 'dinheiro',
        valorRecebido: Number(item.valorRecebido) || 0,
        troco: Number(item.troco) || 0,
        cliente: {
          nome: String(item.cliente?.nome || '').trim(),
          telefone: String(item.cliente?.telefone || '').trim()
        },
        vendedor: String(item.vendedor || item.seller || '').trim(),
        vendedorId: String(item.vendedorId || '').trim(),
        localId: String(item.localId || '').trim(),
        stockAppliedAt: typeof item.stockAppliedAt === 'string' ? item.stockAppliedAt : '',
        observacao: String(item.observacao || '').trim(),
        origem: String(item.origem || 'pdv').trim() || 'pdv',
        status: String(item.status || 'concluida').trim() || 'concluida'
      };
      const fulfillmentStatus = String(item.fulfillmentStatus || '').trim();
      if (fulfillmentStatus) base.fulfillmentStatus = fulfillmentStatus;
      if (item.charge && typeof item.charge === 'object') base.charge = item.charge;
      const chargeError = String(item.chargeError || '').trim();
      if (chargeError) base.chargeError = chargeError;
      if (typeof item.paidAt === 'string' && item.paidAt) base.paidAt = item.paidAt;
      if (typeof item.paymentConfirmedAt === 'string' && item.paymentConfirmedAt) base.paymentConfirmedAt = item.paymentConfirmedAt;
      if (item.paymentConfirmedValue != null && item.paymentConfirmedValue !== '') {
        base.paymentConfirmedValue = typeof item.paymentConfirmedValue === 'boolean'
          ? item.paymentConfirmedValue
          : (Number(item.paymentConfirmedValue) || 0);
      }
      const paymentEvent = String(item.paymentEvent || '').trim();
      if (paymentEvent) base.paymentEvent = paymentEvent;
      const deliveryId = String(item.deliveryId || '').trim();
      if (deliveryId) base.deliveryId = deliveryId;
      if (item.whatsappCharge && typeof item.whatsappCharge === 'object') base.whatsappCharge = item.whatsappCharge;
      if (item.whatsappOrder && typeof item.whatsappOrder === 'object') base.whatsappOrder = item.whatsappOrder;
      const pagamentos = Array.isArray(item.pagamentos) ? item.pagamentos.map((p) => ({
        metodo: String(p?.metodo || p?.pagamento || 'outro').trim() || 'outro',
        valor: Number(p?.valor) || 0,
        parcelas: Math.max(1, Math.round(Number(p?.parcelas) || 1)),
        bandeira: String(p?.bandeira || '').trim(),
        autorizacao: String(p?.autorizacao || '').trim(),
        valorRecebido: Number(p?.valorRecebido) || 0,
        troco: Number(p?.troco) || 0
      })).filter((p) => p.valor > 0) : [];
      if (pagamentos.length) base.pagamentos = pagamentos;
      const frete = Math.round((Number(item.frete) || 0) * 100) / 100;
      if (frete > 0) base.frete = frete;
      const tabelaPreco = String(item.tabelaPreco || '').trim();
      if (tabelaPreco) base.tabelaPreco = tabelaPreco;
      const caixa = String(item.caixa || '').trim();
      if (caixa) base.caixa = caixa;
      return base;
    })
    .filter(Boolean);
};

const loadSalesFile = async () => {
  const data = await readJsonSafe(SALES_FILE);
  if (data === undefined) return [];
  return normalizeSaleList(ensureArray(data, SALES_FILE));
};

export const getSales = async () => {
  if (useRedis) {
    const raw = await redis(['GET', SALES_REDIS_KEY]);
    if (!raw) return [];
    try { return normalizeSaleList(JSON.parse(raw)); } catch { return []; }
  }
  return loadSalesFile();
};

export const saveSales = async (sales) => {
  const safe = normalizeSaleList(sales);
  if (useRedis) {
    await redis(['SET', SALES_REDIS_KEY, JSON.stringify(safe)]);
    return safe;
  }
  await writeJsonAtomic(SALES_FILE, safe);
  return safe;
};

let salesMutationQueue = Promise.resolve();
const queueSalesMutation = (task) => {
  const run = salesMutationQueue.then(task);
  salesMutationQueue = run.catch(() => {});
  return run;
};

// Idempotência do PDV: o localId é gerado no celular antes da primeira tentativa.
// Se a resposta se perder e a venda for reenviada, devolve a venda já gravada.
export const addSale = (sale) => queueSalesMutation(async () => {
  const sales = await getSales();
  const localId = String(sale?.localId || '').trim();
  if (localId) {
    const existing = sales.find((item) => String(item.localId || '').trim() === localId);
    if (existing) return { sale: existing, duplicate: true };
  }
  sales.unshift(sale);
  const saved = await saveSales(sales);
  return { sale: saved.find((item) => item.id === sale.id) || sale, duplicate: false };
});

export const updateSale = (id, patch) => queueSalesMutation(async () => {
  const sales = await getSales();
  const index = sales.findIndex((sale) => sale.id === id);
  if (index === -1) return null;
  sales[index] = { ...sales[index], ...patch };
  const saved = await saveSales(sales);
  return saved.find((sale) => sale.id === id) || sales[index];
});

export const getSale = async (id) => {
  const sales = await getSales();
  return sales.find((sale) => sale.id === id) || null;
};

export const salesStoreInfo = () => ({ type: useRedis ? 'upstash' : 'arquivo', file: useRedis ? null : SALES_FILE });

// ---------- Produtos (catálogo PDV gerenciável) ----------
const PRODUCTS_FILE = process.env.PRODUCTS_FILE || path.join(DATA_DIR, 'products.json');
const PRODUCTS_REDIS_KEY = process.env.PRODUCTS_REDIS_KEY || 'daggo:products';

const normalizeProductList = (data) => {
  if (!Array.isArray(data)) return [];
  return data
    .map((item, index) => {
      if (!item || typeof item !== 'object') return null;
      const name = String(item.name || item.nome || '').trim();
      if (!name) return null;
      const code = String(item.code || item.codigo || '').trim() || `DG-${String(index + 1).padStart(3, '0')}`;
      const price = Number(item.price ?? item.preco);
      const image = String(item.image || item.imagem || item.photo || item.foto || '').trim();
      const out = {
        code,
        name,
        price: Number.isFinite(price) && price >= 0 ? Math.round(price * 100) / 100 : 0,
        active: item.active !== false
      };
      if (image) out.image = image;
      return out;
    })
    .filter(Boolean);
};

const loadProductsFile = async () => {
  const data = await readJsonSafe(PRODUCTS_FILE);
  if (data === undefined) return null;
  return normalizeProductList(ensureArray(data, PRODUCTS_FILE));
};

export const getProducts = async (seed = []) => {
  if (useRedis) {
    const raw = await redis(['GET', PRODUCTS_REDIS_KEY]);
    if (raw) {
      try { return normalizeProductList(JSON.parse(raw)); } catch { /* fall through */ }
    }
    const seeded = normalizeProductList(seed);
    if (seeded.length) await redis(['SET', PRODUCTS_REDIS_KEY, JSON.stringify(seeded)]);
    return seeded;
  }
  const existing = await loadProductsFile();
  if (existing && existing.length) return existing;
  const seeded = normalizeProductList(seed);
  if (seeded.length) await saveProducts(seeded);
  return seeded;
};

export const saveProducts = async (products) => {
  const safe = normalizeProductList(products);
  if (useRedis) {
    await redis(['SET', PRODUCTS_REDIS_KEY, JSON.stringify(safe)]);
    return safe;
  }
  await writeJsonAtomic(PRODUCTS_FILE, safe);
  return safe;
};

// ---------- Finanças (gestão/servidor) ----------
const FIN_FILE = process.env.FINANCE_FILE || path.join(DATA_DIR, 'finance.json');
const FIN_REDIS_KEY = process.env.FINANCE_REDIS_KEY || 'daggo:finance';

const defaultFinance = () => ({
  accounts: [
    { id: 'caixa', name: 'Caixa', type: 'carteira', openingBalance: 0, color: '#1f7a4d', active: true }
  ],
  creditCards: [],
  categories: [
    { id: 'vendas', name: 'Vendas', type: 'receita', color: '#2a8f5d', icon: '💰', subcategories: [], active: true },
    { id: 'outras-receitas', name: 'Outras receitas', type: 'receita', color: '#4f9f7a', icon: '📈', subcategories: [], active: true },
    { id: 'fornecedores', name: 'Fornecedores', type: 'despesa', color: '#c86a4b', icon: '📦', subcategories: [], active: true },
    { id: 'operacional', name: 'Operacional', type: 'despesa', color: '#d39a3a', icon: '🛠️', subcategories: [], active: true },
    { id: 'marketing', name: 'Marketing', type: 'despesa', color: '#5b7fd6', icon: '📣', subcategories: [], active: true },
    { id: 'impostos', name: 'Impostos', type: 'despesa', color: '#8a6ad6', icon: '🧾', subcategories: [], active: true }
  ],
  transactions: [],
  goals: [],
  budgets: [],
  notes: [],
  settings: { theme: 'light', healthThreshold: 20, monthStart: 1 }
});

const normalizeFinance = (data) => {
  const d = data && typeof data === 'object' ? data : {};
  const base = defaultFinance();
  const asArr = (v) => Array.isArray(v) ? v : [];
  const id = (v, fb) => String(v || fb || '').trim() || fb;
  const money = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };
  const str = (v, max = 500) => String(v || '').trim().slice(0, max);
  const dateStr = (v, fb='') => { const s = str(v, 10); return /^d{4}-d{2}-d{2}$/.test(s) ? s : fb; };

  const accounts = asArr(d.accounts).map((a, i) => ({
    id: id(a?.id, `conta-${i+1}`),
    name: str(a?.name || a?.nome, 80) || `Conta ${i+1}`,
    type: str(a?.type || a?.tipo, 30) || 'carteira',
    openingBalance: money(a?.openingBalance ?? a?.saldoInicial),
    color: str(a?.color, 20) || '#1f7a4d',
    active: a?.active !== false
  })).filter(a => a.name);

  const creditCards = asArr(d.creditCards).map((c, i) => ({
    id: id(c?.id, `card-${i+1}`),
    name: str(c?.name || c?.nome, 80) || `Cartão ${i+1}`,
    limit: Math.abs(money(c?.limit ?? c?.limite)),
    closingDay: Math.min(31, Math.max(1, Number(c?.closingDay ?? c?.fechamento) || 1)),
    dueDay: Math.min(31, Math.max(1, Number(c?.dueDay ?? c?.vencimento) || 10)),
    color: str(c?.color, 20) || '#5b7fd6',
    active: c?.active !== false
  })).filter(c => c.name);

  const categories = asArr(d.categories).map((c, i) => ({
    id: id(c?.id, `cat-${i+1}`),
    name: str(c?.name || c?.nome, 80) || `Categoria ${i+1}`,
    type: (str(c?.type || c?.tipo, 20) === 'receita') ? 'receita' : 'despesa',
    color: str(c?.color, 20) || '#6b8f7d',
    icon: str(c?.icon, 8) || '',
    subcategories: asArr(c?.subcategories).map((s, si) => ({ id: id(s?.id, `sub-${i+1}-${si+1}`), name: str(s?.name || s, 80) })).filter(s=>s.name),
    active: c?.active !== false
  })).filter(c => c.name);

  const transactions = asArr(d.transactions).map((t, i) => ({
    id: id(t?.id, `tx-${i+1}`),
    type: ['receita','despesa','transferencia'].includes(t?.type) ? t.type : 'despesa',
    date: dateStr(t?.date || t?.data, new Date().toISOString().slice(0,10)),
    dueDate: dateStr(t?.dueDate || t?.vencimento, ''),
    description: str(t?.description || t?.descricao, 200),
    amount: Math.abs(money(t?.amount ?? t?.valor)),
    accountId: str(t?.accountId || t?.contaId, 80),
    toAccountId: str(t?.toAccountId || t?.contaDestinoId, 80),
    cardId: str(t?.cardId || t?.cartaoId, 80),
    categoryId: str(t?.categoryId || t?.categoriaId, 80),
    subcategoryId: str(t?.subcategoryId || t?.subcategoriaId, 80),
    tags: asArr(t?.tags).map(x => str(x, 40)).filter(Boolean).slice(0, 20),
    note: str(t?.note || t?.observacao, 1000),
    attachment: str(t?.attachment || t?.anexo, 500000),
    recurrence: str(t?.recurrence || t?.recorrencia, 20) || 'unica',
    installments: Math.max(1, Number(t?.installments || t?.parcelas) || 1),
    installmentNumber: Math.max(1, Number(t?.installmentNumber || t?.parcelaAtual) || 1),
    status: ['efetivada','pendente'].includes(t?.status) ? t.status : 'efetivada',
    createdAt: str(t?.createdAt, 40) || new Date().toISOString()
  })).filter(t => t.amount >= 0);

  const goals = asArr(d.goals).map((g, i) => ({
    id: id(g?.id, `goal-${i+1}`),
    name: str(g?.name || g?.nome, 120) || `Objetivo ${i+1}`,
    target: Math.abs(money(g?.target ?? g?.meta)),
    current: Math.abs(money(g?.current ?? g?.atual)),
    deadline: dateStr(g?.deadline || g?.prazo, ''),
    note: str(g?.note || g?.observacao, 300),
    active: g?.active !== false
  }));

  const budgets = asArr(d.budgets).map((b, i) => ({
    id: id(b?.id, `bud-${i+1}`),
    name: str(b?.name || b?.nome, 120) || `Orçamento ${i+1}`,
    categoryId: str(b?.categoryId || b?.categoriaId, 80),
    limit: Math.abs(money(b?.limit ?? b?.limite)),
    period: str(b?.period || b?.periodo, 20) || 'mensal',
    alertPct: Math.min(100, Math.max(1, Number(b?.alertPct) || 80)),
    active: b?.active !== false
  }));

  const notes = asArr(d.notes).map((n, i) => ({
    id: id(n?.id, `note-${i+1}`),
    title: str(n?.title || n?.titulo, 120) || 'Nota',
    content: str(n?.content || n?.conteudo, 4000),
    pinned: !!n?.pinned,
    createdAt: str(n?.createdAt, 40) || new Date().toISOString(),
    updatedAt: str(n?.updatedAt, 40) || new Date().toISOString()
  }));

  const settings = {
    theme: str(d?.settings?.theme, 20) || 'light',
    healthThreshold: Math.max(0, Number(d?.settings?.healthThreshold) || 20),
    monthStart: Math.min(28, Math.max(1, Number(d?.settings?.monthStart) || 1))
  };

  return {
    accounts: accounts.length ? accounts : base.accounts,
    creditCards,
    categories: categories.length ? categories : base.categories,
    transactions,
    goals,
    budgets,
    notes,
    settings
  };
};

const loadFinanceFile = async () => {
  const data = await readJsonSafe(FIN_FILE);
  if (data === undefined) return null;
  return normalizeFinance(data);
};

export const getFinance = async () => {
  if (useRedis) {
    const raw = await redis(['GET', FIN_REDIS_KEY]);
    if (!raw) {
      const seeded = defaultFinance();
      await redis(['SET', FIN_REDIS_KEY, JSON.stringify(seeded)]);
      return seeded;
    }
    try { return normalizeFinance(JSON.parse(raw)); } catch { return defaultFinance(); }
  }
  const data = await loadFinanceFile();
  if (data) return data;
  const seeded = defaultFinance();
  await saveFinance(seeded);
  return seeded;
};

export const saveFinance = async (data) => {
  const safe = normalizeFinance(data);
  if (useRedis) {
    await redis(['SET', FIN_REDIS_KEY, JSON.stringify(safe)]);
    return safe;
  }
  await writeJsonAtomic(FIN_FILE, safe);
  return safe;
};


// ---------- ERP (cadastros e operações) ----------
const ERP_FILE = process.env.ERP_FILE || path.join(DATA_DIR, 'erp.json');
const ERP_REDIS_KEY = process.env.ERP_REDIS_KEY || 'daggo:erp';

const defaultErp = () => ({
  suppliers: [],
  sellers: [],
  drivers: [],
  users: [{ id:'admin', name:'Administrador', role:'admin', active:true, pin:'', permissions:['*'], shifts:[] }],
  brands: [],
  groups: [],
  products: [],
  priceTables: [],
  stockMoves: [],
  preSales: [],
  returns: [],
  receivables: [],
  payables: [],
  cashClosings: [],
  cardReconciliations: [],
  serviceOrders: [],
  // ---------- Cadastros e módulos inspirados no Velo Sistema ----------
  customerClasses: [
    { id:'cc-1', name:'Varejo', toleranceDays:0, blockOverdue:true, discountPct:0, active:true },
    { id:'cc-2', name:'Atacado', toleranceDays:15, blockOverdue:true, discountPct:5, active:true },
    { id:'cc-3', name:'VIP', toleranceDays:30, blockOverdue:false, discountPct:10, active:true }
  ],
  accessGroups: [
    { id:'ag-1', name:'Administrador', description:'Acesso total ao sistema', permissions:['*'], active:true },
    { id:'ag-2', name:'Caixa', description:'PDV e vendas', permissions:['pdv','vendas'], active:true },
    { id:'ag-3', name:'Contador', description:'Relatórios e arquivos fiscais', permissions:['relatorios','fiscal'], active:true }
  ],
  shifts: [
    { id:'sh-1', name:'Turno livre', start:'00:00', end:'23:59', days:'Todos', userId:'admin', active:true }
  ],
  productUnits: [
    { id:'un-1', name:'Unidade', abbr:'UN', decimals:0, active:true },
    { id:'un-2', name:'Caixa', abbr:'CX', decimals:0, active:true },
    { id:'un-3', name:'Fardo', abbr:'FD', decimals:0, active:true },
    { id:'un-4', name:'Pacote', abbr:'PC', decimals:0, active:true },
    { id:'un-5', name:'Litro', abbr:'L', decimals:3, active:true },
    { id:'un-6', name:'Quilo', abbr:'KG', decimals:3, active:true },
    { id:'un-7', name:'Frasco', abbr:'FR', decimals:0, active:true },
    { id:'un-8', name:'Galão', abbr:'GL', decimals:0, active:true }
  ],
  taxGroups: [
    { id:'tg-1', name:'Padrão', scheme:'Simples Nacional/MEI', active:true }
  ],
  aliquots: [],
  productGrades: [],
  stockLocations: [
    { id:'loc-1', name:'Principal', company:'Daggo Química', active:true }
  ],
  stockEntries: [],
  manifestos: [],
  productions: [],
  productionInputs: [],
  productionFormulas: [],
  stockBalances: [],
  multiStocks: [],
  fiscalDocs: [],
  invoiceSeries: [],
  marketplaces: [],
  paymentMethods: [
    { id:'pm-1', name:'Dinheiro', type:'dinheiro', feePct:0, active:true },
    { id:'pm-2', name:'Pix', type:'pix', feePct:0, active:true },
    { id:'pm-3', name:'Cartão de crédito', type:'cartao_credito', feePct:3.5, active:true },
    { id:'pm-4', name:'Cartão de débito', type:'cartao_debito', feePct:1.5, active:true },
    { id:'pm-5', name:'Crediário', type:'crediario', feePct:0, active:true },
    { id:'pm-6', name:'Boleto bancário', type:'boleto', feePct:0, active:true },
    { id:'pm-7', name:'Vale presente', type:'vale', feePct:0, active:true },
    { id:'pm-8', name:'Transferência', type:'transferencia', feePct:0, active:true }
  ],
  paymentTerms: [
    { id:'pt-1', name:'À vista', days:0, installments:1, active:true },
    { id:'pt-2', name:'30 dias', days:30, installments:1, active:true },
    { id:'pt-3', name:'30/60 dias', days:60, installments:2, active:true }
  ],
  cardOperators: [],
  commissionGroups: [],
  bankAccounts: [
    { id:'ba-1', name:'Caixinha', bank:'Caixa', type:'Caixa', agency:'', account:'', balance:0, active:true }
  ],
  financeCategories: [
    { id:'fc-1', name:'Receitas de Vendas', type:'receita', parent:'Receitas', active:true },
    { id:'fc-2', name:'Receitas de Serviços', type:'receita', parent:'Receitas', active:true },
    { id:'fc-3', name:'Despesas Operacionais', type:'despesa', parent:'Despesas', active:true },
    { id:'fc-4', name:'Fornecedores', type:'despesa', parent:'Despesas', active:true },
    { id:'fc-5', name:'Impostos e Taxas', type:'despesa', parent:'Despesas', active:true },
    { id:'fc-6', name:'Marketing', type:'despesa', parent:'Despesas', active:true }
  ],
  costCenters: [
    { id:'cs-1', name:'Principal', active:true }
  ],
  cashMovements: [],
  boletos: [],
  inutilizations: [],
  savedReports: [],
  remittances: [],
  boletoConciliations: [],
  deliveryRates: [],
  deliveries: [],
  driverActionLog: [],
  catalogOrders: [],
  loyaltyRules: [],
  rewards: [],
  redemptions: [],
  loyaltyEvents: [],
  companies: [
    { id:'emp-1', name:'Daggo Química', cnpj:'', city:'Governador Valadares', state:'MG', active:true }
  ],
  veloInvoices: [],
  xmlEmails: [],
  osStatuses: [
    { id:'ost-1', name:'Aberta', color:'amber', active:true },
    { id:'ost-2', name:'Em andamento', color:'blue', active:true },
    { id:'ost-3', name:'Concluída', color:'green', active:true },
    { id:'ost-4', name:'Cancelada', color:'red', active:true }
  ],
  services: [],
  asaasAccounts: [],
  asaasTickets: [],
  nuvemshopOrders: [],
  nuvemshopStock: [],
  nuvemshopCategories: [],
  customFields: [],
  fiscalFiles: [],
  importLogs: [],
  catalogConfig: { enabled:true, title:'Catálogo Daggo', description:'', whatsapp:'', showPrice:true, delivery:true, pickup:true, note:'' },
  loyaltyConfig: { enabled:false, pointsPerReal:0, cashbackPct:0, expiryDays:0, minRedeem:0 },
  generalConfig: { companyName:'Daggo Química', cnpj:'', regime:'Simples Nacional', timezone:'America/Sao_Paulo', currency:'BRL', lowStockAlert:true, factoryAddress:'Rua M, 95, Elvamar, Governador Valadares - MG, CEP 35044-580', deliveryAccessCode:'', note:'' },
  digitalCert: { fileName:'', validUntil:'', configured:false, note:'' },
  accountantConfig: { name:'', email:'', phone:'', sendXml:true, note:'' },
  efiConfig: { enabled:false, clientId:'', clientSecret:'', pixKey:'', sandbox:true },
  asaasConfig: { enabled:false, apiKey:'', walletId:'', sandbox:true },
  nuvemshopConfig: { enabled:false, storeId:'', token:'', note:'' },
  labelConfig: { template:'32x22', showPrice:true, showCode:true, copies:1, note:'' },
  scaleConfig: { model:'Filizola', separator:';', note:'' },
  loyalty: { enabled:false, pointsPerReal:0, customers:[] },
  settings: { storeName:'Daggo Química', blockOverdueDebt:true, overdueToleranceDays:0 }
});

const asArr = (v) => Array.isArray(v) ? v : [];
const erpStr = (v, max=300) => String(v ?? '').trim().slice(0,max);
const erpNum = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n*100)/100 : 0; };
const erpAddress = (x) => ({
  cep: erpStr(x?.cep, 20),
  address: erpStr(x?.address || x?.endereco, 200),
  number: erpStr(x?.number || x?.numero, 20),
  complement: erpStr(x?.complement || x?.complemento, 100),
  neighborhood: erpStr(x?.neighborhood || x?.bairro, 100),
  city: erpStr(x?.city || x?.cidade, 100),
  state: erpStr(x?.state || x?.uf, 10)
});

const GENERIC_ERP_ARRAYS = [
  'customerClasses','accessGroups','shifts','productUnits','taxGroups','aliquots','productGrades',
  'stockLocations','stockEntries','manifestos','productions','productionInputs','productionFormulas','stockBalances','multiStocks','fiscalDocs','invoiceSeries',
  'marketplaces','paymentMethods','paymentTerms','cardOperators','commissionGroups','bankAccounts',
  'financeCategories','costCenters','cashMovements','boletos','inutilizations','savedReports','remittances','boletoConciliations',
  'deliveryRates','deliveries','driverActionLog','catalogOrders','loyaltyRules','rewards','redemptions','loyaltyEvents','companies','veloInvoices',
  'xmlEmails','osStatuses','services','asaasAccounts','asaasTickets','nuvemshopOrders','nuvemshopStock',
  'nuvemshopCategories','customFields','fiscalFiles','importLogs'
];

const genericErpList = (arr, prefix) => asArr(arr)
  .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
  .slice(0, 5000)
  .map((item, i) => ({ ...item, id: erpStr(item.id, 80) || `${prefix}-${i + 1}` }));

const mergeErpObject = (raw, def) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return JSON.parse(JSON.stringify(def));
  const out = JSON.parse(JSON.stringify(def));
  for (const k of Object.keys(def)) {
    if (raw[k] === undefined) continue;
    const dv = def[k];
    if (typeof dv === 'number') out[k] = erpNum(raw[k]);
    else if (typeof dv === 'boolean') out[k] = !!raw[k];
    else if (Array.isArray(dv)) out[k] = asArr(raw[k]);
    else if (typeof dv === 'string') out[k] = erpStr(raw[k], 2000);
    else out[k] = raw[k];
  }
  for (const k of Object.keys(raw)) if (!(k in out)) out[k] = raw[k];
  return out;
};

const normalizeErp = (data) => {
  const d = data && typeof data === 'object' ? data : {};
  const clean = (arr, map) => asArr(arr).map((item,i)=>map(item,i)).filter(Boolean);
  const def = defaultErp();
  const result = {
    suppliers: clean(d.suppliers, (s,i)=>({ id:erpStr(s?.id,80)||('sup-'+(i+1)), name:erpStr(s?.name||s?.nome,120), phone:erpStr(s?.telefone,40), email:erpStr(s?.email,120), doc:erpStr(s?.doc||s?.cpfCnpj,30), city:erpStr(s?.cidade,80), obs:erpStr(s?.obs||s?.observacao,500), active:s?.active!==false })).filter(x=>x.name),
    sellers: clean(d.sellers, (s,i)=>({
      id:erpStr(s?.id,80)||('sel-'+(i+1)), name:erpStr(s?.name||s?.nome,120),
      cpf:erpStr(s?.cpf,30), rg:erpStr(s?.rg,30), birthDate:erpStr(s?.birthDate||s?.nascimento,10),
      phone:erpStr(s?.phone||s?.telefone,40), email:erpStr(s?.email,120),
      ...erpAddress(s),
      role:erpStr(s?.role||s?.cargo,80), hireDate:erpStr(s?.hireDate||s?.admissao,10),
      commissionPct:Math.max(0,erpNum(s?.commissionPct||s?.comissao)), monthlyGoal:Math.max(0,erpNum(s?.monthlyGoal||s?.metaMensal)),
      commissionGroup:erpStr(s?.commissionGroup||s?.grupoComissao,80), shift:erpStr(s?.shift||s?.turno,80),
      bank:erpStr(s?.bank||s?.banco,80), agency:erpStr(s?.agency||s?.agencia,30), account:erpStr(s?.account||s?.conta,40),
      pixKey:erpStr(s?.pixKey||s?.chavePix,120), obs:erpStr(s?.obs||s?.observacao,1000),
      accessCode:erpStr(s?.accessCode||s?.codigoAcesso,60), active:s?.active!==false
    })).filter(x=>x.name),
    drivers: clean(d.drivers, (r,i)=>({
      id:erpStr(r?.id,80)||('drv-'+(i+1)), name:erpStr(r?.name||r?.nome,120),
      cpf:erpStr(r?.cpf,30), rg:erpStr(r?.rg,30), birthDate:erpStr(r?.birthDate||r?.nascimento,10),
      phone:erpStr(r?.phone||r?.telefone,40), email:erpStr(r?.email,120),
      ...erpAddress(r),
      cnh:erpStr(r?.cnh,30), cnhCategory:erpStr(r?.cnhCategory||r?.categoriaCnh,10), cnhExpiry:erpStr(r?.cnhExpiry||r?.validadeCnh,10),
      vehicle:erpStr(r?.vehicle||r?.veiculo,80), vehicleModel:erpStr(r?.vehicleModel||r?.modeloVeiculo,100),
      plate:erpStr(r?.plate||r?.placa,20), shift:erpStr(r?.shift||r?.turno,80), hireDate:erpStr(r?.hireDate||r?.admissao,10),
      obs:erpStr(r?.obs||r?.observacao,1000),
      accessCode:erpStr(r?.accessCode||r?.codigoAcesso,60), active:r?.active!==false
    })).filter(x=>x.name),
    users: clean(d.users, (u,i)=>({ id:erpStr(u?.id,80)||('usr-'+(i+1)), name:erpStr(u?.name||u?.nome,120), role:erpStr(u?.role||'usuario',30)||'usuario', pin:erpStr(u?.pin,20), permissions:asArr(u?.permissions).map(p=>erpStr(p,60)).filter(Boolean), shifts:asArr(u?.shifts), active:u?.active!==false, production:u?.production===true||u?.producao===true, accessCode:erpStr(u?.accessCode||u?.codigoAcesso,60) })).filter(x=>x.name),
    brands: clean(d.brands, (b,i)=>({ id:erpStr(b?.id,80)||('brand-'+(i+1)), name:erpStr(b?.name||b?.nome,120), active:b?.active!==false })).filter(x=>x.name),
    groups: clean(d.groups, (g,i)=>({ id:erpStr(g?.id,80)||('group-'+(i+1)), name:erpStr(g?.name||g?.nome,120), active:g?.active!==false })).filter(x=>x.name),
    products: clean(d.products, (p,i)=>({ id:erpStr(p?.id,80)||('prd-'+(i+1)), code:erpStr(p?.code||p?.codigo,40), name:erpStr(p?.name||p?.nome,160), type:erpStr(p?.type||'simples',20), brandId:erpStr(p?.brandId,80), groupId:erpStr(p?.groupId,80), unitId:erpStr(p?.unitId,80), gradeId:erpStr(p?.gradeId,80), cost:erpNum(p?.cost||p?.custo), price:erpNum(p?.price||p?.preco), promoPrice:erpNum(p?.promoPrice||p?.precoPromocional), wholesalePrice:erpNum(p?.wholesalePrice||p?.precoAtacado), wholesaleMinQty:Math.max(0,erpNum(p?.wholesaleMinQty||p?.qtdAtacado)), stock:erpNum(p?.stock||p?.estoque), minStock:erpNum(p?.minStock||p?.estoqueMinimo), image:erpStr(p?.image||p?.imagem||p?.photo||p?.foto,500), active:p?.active!==false, productionStock:p?.productionStock===true })).filter(x=>x.name),
    priceTables: clean(d.priceTables, (t,i)=>({ id:erpStr(t?.id,80)||('pt-'+(i+1)), name:erpStr(t?.name||t?.nome,120), calcType:erpStr(t?.calcType,40)||'percentual', percent:erpNum(t?.percent), items:asArr(t?.items), active:t?.active!==false })).filter(x=>x.name),
    stockMoves: clean(d.stockMoves, (m,i)=>({ id:erpStr(m?.id,80)||('mov-'+(i+1)), date:erpStr(m?.date||m?.data,10), type:erpStr(m?.type||m?.tipo,20), productCode:erpStr(m?.productCode||m?.codigo,40), productName:erpStr(m?.productName||m?.produto,160), qty:erpNum(m?.qty||m?.quantidade), fromLocation:erpStr(m?.fromLocation,80), toLocation:erpStr(m?.toLocation,80), note:erpStr(m?.note||m?.observacao,500), user:erpStr(m?.user||'',80) })),
    preSales: clean(d.preSales, (p,i)=>({ id:erpStr(p?.id,80)||('pv-'+(i+1)), date:erpStr(p?.date||p?.data,10), customer:erpStr(p?.customer||p?.cliente,120), phone:erpStr(p?.phone||p?.telefone,40), seller:erpStr(p?.seller||p?.vendedor,120), status:erpStr(p?.status||'orcamento',30), total:erpNum(p?.total), items:asArr(p?.items), note:erpStr(p?.note||p?.observacao,500), method:erpStr(p?.method||p?.formaPagamento||'',40), saleId:erpStr(p?.saleId||'',80), origin:erpStr(p?.origin||p?.origem||'',30), payment:(p?.payment && typeof p.payment==='object')?p.payment:(typeof p?.payment==='string'?p.payment:''), charge:(p?.charge && typeof p.charge==='object')?p.charge:null, createdAt:erpStr(p?.createdAt||'',40), paidAt:erpStr(p?.paidAt||'',40), paymentConfirmedAt:erpStr(p?.paymentConfirmedAt||'',40) })),
    returns: clean(d.returns, (r,i)=>({ id:erpStr(r?.id,80)||('ret-'+(i+1)), date:erpStr(r?.date||r?.data,10), saleId:erpStr(r?.saleId||r?.vendaId,80), customer:erpStr(r?.customer||r?.cliente,120), total:erpNum(r?.total), reason:erpStr(r?.reason||r?.motivo,500), items:asArr(r?.items) })),
    receivables: clean(d.receivables, (r,i)=>({ id:erpStr(r?.id,80)||('rec-'+(i+1)), dueDate:erpStr(r?.dueDate||r?.vencimento,10), customer:erpStr(r?.customer||r?.cliente,120), description:erpStr(r?.description||r?.descricao,200), amount:erpNum(r?.amount||r?.valor), status:erpStr(r?.status||'pendente',20), paidAt:erpStr(r?.paidAt||'',10), method:erpStr(r?.method,40) })),
    payables: clean(d.payables, (p,i)=>({ id:erpStr(p?.id,80)||('pay-'+(i+1)), dueDate:erpStr(p?.dueDate||p?.vencimento,10), supplier:erpStr(p?.supplier||p?.fornecedor,120), description:erpStr(p?.description||p?.descricao,200), amount:erpNum(p?.amount||p?.valor), status:erpStr(p?.status||'pendente',20), paidAt:erpStr(p?.paidAt||'',10) })),
    cashClosings: clean(d.cashClosings, (c2,i)=>({ id:erpStr(c2?.id,80)||('cx-'+(i+1)), date:erpStr(c2?.date||c2?.data,10), user:erpStr(c2?.user||'',80), opening:erpNum(c2?.opening), sales:erpNum(c2?.sales), cashIn:erpNum(c2?.cashIn), cashOut:erpNum(c2?.cashOut), closing:erpNum(c2?.closing), status:erpStr(c2?.status,30), note:erpStr(c2?.note||'',500) })),
    cardReconciliations: clean(d.cardReconciliations, (c2,i)=>({ id:erpStr(c2?.id,80)||('cardrec-'+(i+1)), date:erpStr(c2?.date||c2?.data,10), card:erpStr(c2?.card||'',80), gross:erpNum(c2?.gross), fees:erpNum(c2?.fees), net:erpNum(c2?.net), status:erpStr(c2?.status||'pendente',20) })),
    serviceOrders: clean(d.serviceOrders, (o,i)=>({ id:erpStr(o?.id,80)||('os-'+(i+1)), date:erpStr(o?.date||o?.data,10), customer:erpStr(o?.customer||o?.cliente,120), description:erpStr(o?.description||o?.descricao,500), status:erpStr(o?.status||'aberta',20), total:erpNum(o?.total), technician:erpStr(o?.technician,120) })),
    loyalty: { enabled: !!d?.loyalty?.enabled, pointsPerReal: erpNum(d?.loyalty?.pointsPerReal), customers: asArr(d?.loyalty?.customers) },
    settings: { storeName: erpStr(d?.settings?.storeName,120) || 'Daggo Química', blockOverdueDebt: !!d?.settings?.blockOverdueDebt, overdueToleranceDays: Math.max(0, Number(d?.settings?.overdueToleranceDays)||0) }
  };
  for (const key of GENERIC_ERP_ARRAYS) result[key] = genericErpList(d[key], key);
  for (const key of ['catalogConfig','loyaltyConfig','generalConfig','digitalCert','accountantConfig','efiConfig','asaasConfig','nuvemshopConfig','labelConfig','scaleConfig']) {
    result[key] = mergeErpObject(d[key], def[key]);
  }
  return result;
};

const loadErpFile = async () => {
  const data = await readJsonSafe(ERP_FILE);
  if (data === undefined) return null;
  return normalizeErp(data);
};

export const getErp = async () => {
  if (useRedis) {
    const raw = await redis(['GET', ERP_REDIS_KEY]);
    if (!raw) { const seeded = defaultErp(); await redis(['SET', ERP_REDIS_KEY, JSON.stringify(seeded)]); return seeded; }
    try { return normalizeErp(JSON.parse(raw)); } catch { return defaultErp(); }
  }
  const data = await loadErpFile();
  if (data) return data;
  const seeded = defaultErp();
  await saveErp(seeded);
  return seeded;
};

export const saveErp = async (data) => {
  const safe = normalizeErp(data);
  if (useRedis) { await redis(['SET', ERP_REDIS_KEY, JSON.stringify(safe)]); return safe; }
  await writeJsonAtomic(ERP_FILE, safe);
  return safe;
};
