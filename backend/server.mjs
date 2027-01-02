// Backend da Daggo Química: gera boleto real no Asaas, recebe o webhook de pagamento
// e avisa o vendedor e o cliente pelo WhatsApp (Z-API Omni). Sem dependências externas.
import http from 'node:http';
import https from 'node:https';
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCTS } from './catalog.mjs';
import { PDV_CATALOG } from './pdv-catalog.mjs';
import {
  addOrder,
  getOrder,
  getOrders,
  findOrderByPaymentId,
  updateOrder,
  storeInfo,
  getVideos,
  saveVideos,
  getPhotos,
  savePhotos,
  getCustomers,
  saveCustomers,
  getSales,
  saveSales,
  addSale,
  updateSale,
  getSale,
  salesStoreInfo,
  getProducts,
  saveProducts,
  getFinance,
  saveFinance,
  getErp,
  saveErp,
  dataDirInfo
} from './store.mjs';
import { findOrCreateCustomer, createPayment, createBoletoPayment, getIdentificationField, getPixQrCode, getPayment, AsaasError } from './asaas.mjs';
import { buildWhatsAppMessage, buildCustomerThankYouMessage, buildEmailText } from './message.mjs';

// Carrega as variáveis do arquivo .env na raiz do projeto (Node 20.12+), sem sobrescrever
// variáveis já definidas no ambiente. Assim o servidor sobe com o token admin e integrações.
try {
  const envPath = process.env.DAGGO_ENV_FILE
    ? path.resolve(process.env.DAGGO_ENV_FILE)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
  if (typeof process.loadEnvFile === 'function') process.loadEnvFile(envPath);
} catch { /* .env ausente: o servidor abre sem integrações configuradas */ }

const PORT = Number(process.env.PORT) || 3109;
let ASAAS_ENV = '';
let ASAAS_API_KEY = '';
let ASAAS_BASE_URL = '';
let ZAPI_BASE_URL = '';
let ZAPI_CHANNEL_ID = '';
let ZAPI_SECRET_KEY = '';
let SELLER_WHATSAPP = '';
let ASAAS_WEBHOOK_TOKEN = '';
let VIDEOS_ADMIN_TOKEN = '';
let RESEND_API_KEY = '';
let RESEND_BASE_URL = '';
let EMAIL_FROM = '';
let CASH_REPORT_EMAIL = '';
let CREDIT_BUREAU_ENDPOINT = '';
let CREDIT_BUREAU_TOKEN = '';
let CREDIT_BUREAU_PROVIDER = '';
let AI_API_KEY = '';
let AI_MODEL = '';
let AI_BASE_URL = '';

function refreshRuntimeConfigFromEnv() {
  ASAAS_BASE_URL = (process.env.ASAAS_BASE_URL || 'https://api-sandbox.asaas.com/v3').replace(/\/+$/, '');
  ASAAS_ENV = process.env.ASAAS_ENV || (ASAAS_BASE_URL.includes('sandbox') ? 'sandbox' : 'producao');
  ASAAS_API_KEY = String(process.env.ASAAS_API_KEY || process.env.ASAAS_TOKEN || '').trim();
  ZAPI_BASE_URL = (process.env.ZAPI_BASE_URL || 'https://api.omni.z-api.io').replace(/\/+$/, '');
  ZAPI_CHANNEL_ID = String(process.env.ZAPI_CHANNEL_ID || '').trim();
  ZAPI_SECRET_KEY = String(process.env.ZAPI_SECRET_KEY || '').trim();
  SELLER_WHATSAPP = String(process.env.SELLER_WHATSAPP || '5535998612388').trim();
  ASAAS_WEBHOOK_TOKEN = String(process.env.ASAAS_WEBHOOK_TOKEN || '').trim();
  VIDEOS_ADMIN_TOKEN = String(process.env.VIDEOS_ADMIN_TOKEN || '').trim();
  if (!VIDEOS_ADMIN_TOKEN) {
    console.error('AVISO: VIDEOS_ADMIN_TOKEN não configurado no .env. O verifyAdmin irá falhar por segurança.');
  }
  RESEND_API_KEY = String(process.env.RESEND_API_KEY || '').trim();
  RESEND_BASE_URL = (process.env.RESEND_BASE_URL || 'https://api.resend.com').replace(/\/+$/, '');
  EMAIL_FROM = String(process.env.EMAIL_FROM || 'Daggo Qu?mica <onboarding@resend.dev>').trim();
  CASH_REPORT_EMAIL = String(process.env.CASH_REPORT_EMAIL || 'dyego.th@outlook.com').trim();
  CREDIT_BUREAU_ENDPOINT = String(process.env.CREDIT_BUREAU_ENDPOINT || '').trim();
  CREDIT_BUREAU_TOKEN = String(process.env.CREDIT_BUREAU_TOKEN || '').trim();
  CREDIT_BUREAU_PROVIDER = String(process.env.CREDIT_BUREAU_PROVIDER || '').trim();
  AI_API_KEY = String(process.env.AI_API_KEY || '').trim();
  AI_MODEL = String(process.env.AI_MODEL || 'claude-3-5-haiku-latest').trim();
  AI_BASE_URL = String(process.env.AI_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, '');
}
refreshRuntimeConfigFromEnv();
const PAID_EVENTS = new Set(['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED']);
const PAID_STATUSES = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']);
const processingOrders = new Set();
const MAX_PHOTOS = 12;
const MAX_PHOTO_URL_LENGTH = 800_000;
const MAX_PHOTO_TITLE_LENGTH = 120;
const MAX_PHOTO_DESCRIPTION_LENGTH = 300;
const PHOTO_GROUP_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_PHOTOS_BODY_BYTES = 12 * 1024 * 1024;
const MAX_VIDEO_TITLE_LENGTH = 120;
const MAX_VIDEO_DESCRIPTION_LENGTH = 300;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const json = (res, status, body) => {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-admin-token, x-driver-token, x-seller-token, x-producao-token',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(body));
};

const readJson = (req, maxBytes = 200_000) => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  let tooLarge = false;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > maxBytes) {
      tooLarge = true;
      chunks.length = 0;
      return;
    }
    if (!tooLarge) chunks.push(chunk);
  });
  req.on('end', () => {
    if (tooLarge) {
      reject(new HttpError(413, 'Requisição muito grande.'));
      return;
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    if (!raw) return resolve({});
    try {
      resolve(JSON.parse(raw));
    } catch {
      reject(new HttpError(400, 'JSON inválido.'));
    }
  });
  req.on('error', (error) => reject(error));
});

const digitsOnly = (value) => String(value || '').replace(/\D/g, '');

const toSaoPauloDate = (date) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(date);

const toIsoOr = (value, fallback) => {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed.toISOString();
};

const withCountryCode = (phone) => {
  const digits = digitsOnly(phone);
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
};

const sanitizeOrder = (order) => {
  if (!order) return order;
  const { cliente = {}, ...rest } = order;
  const { cpfCnpj, ...clienteSafe } = cliente;
  return { ...rest, cliente: { ...clienteSafe, cpfCnpj: cpfCnpj ? `${cpfCnpj.slice(0, 3)}.***.***-${cpfCnpj.slice(-2)}` : '' } };
};

// ---------- Integrações de saída ----------
const sendWhatsApp = async (to, message) => {
  if (!ZAPI_CHANNEL_ID || !ZAPI_SECRET_KEY) {
    throw new Error('Z-API não configurado (ZAPI_CHANNEL_ID / ZAPI_SECRET_KEY).');
  }
  const identifier = withCountryCode(to);
  if (identifier.length < 12) throw new Error('Número de WhatsApp inválido.');
  let response;
  try {
    response = await fetch(`${ZAPI_BASE_URL}/v1/channels/${ZAPI_CHANNEL_ID}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ZAPI_SECRET_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        recipient: { identifier },
        content: { type: 'TEXT', body: { message } }
      })
    });
  } catch (error) {
    throw new Error(`Falha de rede ao chamar o Z-API: ${error.message}`);
  }
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* resposta não-JSON */ }
  if (!response.ok) {
    throw new Error(`Z-API ${response.status}: ${data?.message || data?.error || text.slice(0, 200)}`);
  }
  return { messageId: data?.messageId || data?.id || null };
};

const sendConfirmationEmail = async (order) => {
  if (!RESEND_API_KEY) return { sent: false, motivo: 'RESEND_API_KEY não configurada' };
  try {
    const response = await fetch(`${RESEND_BASE_URL}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [order.email],
        subject: `Pagamento confirmado — Pedido ${order.id}`,
        text: buildEmailText(order)
      })
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) return { sent: false, motivo: data?.message || `Resend ${response.status}` };
    return { sent: true, id: data?.id || null };
  } catch (error) {
    return { sent: false, motivo: error.message };
  }
};

// ---------- Vídeos (propaganda e demonstrações) ----------
const safeEqual = (left, right) => {
  const a = Buffer.from(String(left || ''), 'utf8');
  const b = Buffer.from(String(right || ''), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
};

const verifyAdmin = (req) => {
  if (!VIDEOS_ADMIN_TOKEN) throw new HttpError(503, 'Acesso administrativo não configurado.');
  if (!safeEqual(req.headers['x-admin-token'], VIDEOS_ADMIN_TOKEN)) {
    throw new HttpError(401, 'Senha de administrador inválida.');
  }
};

// ---------- Rotas de entrega (endereço -> coordenadas -> traçado) ----------
const ROUTE_CACHE_LIMIT = 100;
const routeCache = new Map();
const geocodeCache = new Map();
let geocodeQueue = Promise.resolve();
let lastGeocodeAt = 0;

const fetchComTimeout = async (url, options = {}, timeoutMs = 15000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const normalizePlaceKey = (value) => String(value || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const withBrasil = (value) => {
  const s = String(value || '')
    .trim()
    .replace(/[,\s]+$/g, '')
    .replace(/\s+-\s+([A-Z]{2})(?=,|$)/g, ', $1');
  if (!s) return '';
  return /brasil/i.test(s) || /(^|,\s*)br$/i.test(s) ? s : `${s}, Brasil`;
};

// Busca tolerante a erros de digitação (ex.: "Neomesia Sousa" -> "Neomezia Souza").
// Usado somente quando o Nominatim não encontra o endereço.
const photonGeocode = async (query, cityHint = '') => {
  const hint = normalizePlaceKey(String(cityHint || '').replace(/\s*[-/,]\s*[A-Za-z]{2}\s*$/, ''));
  try {
    const url = `https://photon.komoot.io/api/?limit=5&q=${encodeURIComponent(query)}`;
    const res = await fetchComTimeout(url, {
      headers: {
        'User-Agent': 'DaggoERP/1.0 (roteiro de entregas; contato@dagogoquimica.com.br)',
        'Accept': 'application/json'
      }
    }, 15000);
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const features = Array.isArray(data?.features) ? data.features : [];
    const blockedKeys = new Set(['natural', 'waterway', 'railway', 'aeroway', 'landuse', 'boundary']);
    const allowedTypes = new Set(['house', 'street', 'locality', 'district', 'city', 'town', 'village']);
    let best = null;
    for (const f of features) {
      const p = f?.properties || {};
      const coords = Array.isArray(f?.geometry?.coordinates) ? f.geometry.coordinates : [];
      const lon = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (blockedKeys.has(String(p.osm_key || '').toLowerCase())) continue;
      const type = String(p.type || '').toLowerCase();
      if (!allowedTypes.has(type)) continue;
      const cityKey = normalizePlaceKey(p.city || '');
      const districtKey = normalizePlaceKey(p.district || '');
      if (hint) {
        const cityMatch = cityKey && (cityKey === hint || cityKey.includes(hint) || hint.includes(cityKey));
        const districtMatch = districtKey && (districtKey === hint || districtKey.includes(hint) || hint.includes(districtKey));
        if (!cityMatch && !districtMatch) continue;
      }
      let score = 0;
      if (type === 'house') score += 50;
      else if (type === 'street') score += 40;
      else if (type === 'locality' || type === 'district') score += 15;
      else score += 5;
      if (hint && (cityKey === hint || districtKey === hint)) score += 20;
      const parts = [p.name || p.street, p.housenumber, p.district, p.city, p.state, p.postcode, p.country]
        .map((v) => String(v || '').trim())
        .filter(Boolean);
      const label = [...new Set(parts)].join(', ') || query;
      if (!best || score > best.score) best = { score, place: { lat, lon, label } };
    }
    return best ? best.place : null;
  } catch {
    return null;
  }
};

const geocodePlace = (query, options = {}) => {
  const cityHint = String(options?.cityHint || '').trim();
  const key = cityHint
    ? `${normalizePlaceKey(query)}|${normalizePlaceKey(cityHint)}`
    : normalizePlaceKey(query);
  if (geocodeCache.has(key)) return Promise.resolve(geocodeCache.get(key));
  const run = geocodeQueue.then(async () => {
    if (geocodeCache.has(key)) return geocodeCache.get(key);
    const wait = Math.max(0, 1100 - (Date.now() - lastGeocodeAt));
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    lastGeocodeAt = Date.now();
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=br&q=${encodeURIComponent(query)}`;
    let res;
    try {
      res = await fetchComTimeout(url, {
        headers: {
          'User-Agent': 'DaggoERP/1.0 (roteiro de entregas; contato@dagogoquimica.com.br)',
          'Accept-Language': 'pt-BR,pt;q=0.9',
          'Accept': 'application/json'
        }
      }, 15000);
    } catch {
      throw new HttpError(502, 'Não foi possível consultar o serviço de mapas. Verifique a internet do servidor e tente novamente.');
    }
    if (!res.ok) throw new HttpError(502, `Serviço de endereços indisponível (HTTP ${res.status}). Tente novamente em instantes.`);
    const data = await res.json().catch(() => []);
    const hit = Array.isArray(data)
      ? data.find((x) => Number.isFinite(Number(x?.lat)) && Number.isFinite(Number(x?.lon)))
      : null;
    let place = hit
      ? { lat: Number(hit.lat), lon: Number(hit.lon), label: String(hit.display_name || query) }
      : null;
    if (!place) place = await photonGeocode(query, cityHint);
    geocodeCache.set(key, place);
    if (geocodeCache.size > ROUTE_CACHE_LIMIT) geocodeCache.delete(geocodeCache.keys().next().value);
    return place;
  });
  geocodeQueue = run.catch(() => {});
  return run;
};

const reverseGeocodeCache = new Map();
const BR_STATE_BY_NAME = {
  'acre': 'AC', 'alagoas': 'AL', 'amapa': 'AP', 'amazonas': 'AM', 'bahia': 'BA', 'ceara': 'CE',
  'distrito federal': 'DF', 'espirito santo': 'ES', 'goias': 'GO', 'maranhao': 'MA',
  'mato grosso': 'MT', 'mato grosso do sul': 'MS', 'minas gerais': 'MG', 'para': 'PA',
  'paraiba': 'PB', 'parana': 'PR', 'pernambuco': 'PE', 'piaui': 'PI', 'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN', 'rio grande do sul': 'RS', 'rondonia': 'RO', 'roraima': 'RR',
  'santa catarina': 'SC', 'sao paulo': 'SP', 'sergipe': 'SE', 'tocantins': 'TO'
};
const formatCepValue = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length === 8 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : String(value || '').trim();
};
const normalizeBrState = (raw) => {
  const s = String(raw || '').trim();
  if (!s) return '';
  const iso = s.match(/^BR-([A-Za-z]{2})$/);
  if (iso) return iso[1].toUpperCase();
  if (s.length === 2) return s.toUpperCase();
  const name = normalizePlaceKey(s);
  return BR_STATE_BY_NAME[name] || '';
};
const geoDistanceMeters = (lat1, lon1, lat2, lon2) => {
  const toRad = (d) => (Number(d) * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(Number(lat2) - Number(lat1));
  const dLon = toRad(Number(lon2) - Number(lon1));
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
};
const fetchJsonSafe = async (url, options = {}, timeoutMs = 15000) => {
  try {
    const res = await fetchComTimeout(url, options, timeoutMs);
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
};
const pickConsensus = (items, fallback = '') => {
  const groups = new Map();
  for (const item of items) {
    const value = String(item?.value || '').trim();
    if (!value) continue;
    const k = normalizePlaceKey(value);
    if (!k) continue;
    const cur = groups.get(k) || { value, score: 0 };
    cur.score += Number(item?.weight) || 0;
    groups.set(k, cur);
  }
  let best = null;
  for (const g of groups.values()) if (!best || g.score > best.score) best = g;
  return best ? best.value : fallback;
};
const reverseGeocodeLocation = (lat, lon) => {
  const key = `${Number(lat).toFixed(5)},${Number(lon).toFixed(5)}`;
  if (reverseGeocodeCache.has(key)) return Promise.resolve(reverseGeocodeCache.get(key));
  const run = geocodeQueue.then(async () => {
    if (reverseGeocodeCache.has(key)) return reverseGeocodeCache.get(key);
    const wait = Math.max(0, 1100 - (Date.now() - lastGeocodeAt));
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    lastGeocodeAt = Date.now();
    const ua = 'DaggoERP/1.0 (cadastro de clientes; contato@dagogoquimica.com.br)';
    const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&addressdetails=1&zoom=18&accept-language=pt-BR`;
    const phoUrl = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&limit=5`;
    const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=pt`;
    const [nomData, phoData, bdcData] = await Promise.all([
      fetchJsonSafe(nomUrl, { headers: { 'User-Agent': ua, 'Accept-Language': 'pt-BR,pt;q=0.9', 'Accept': 'application/json' } }, 15000),
      fetchJsonSafe(phoUrl, { headers: { 'User-Agent': ua, 'Accept': 'application/json' } }, 15000),
      fetchJsonSafe(bdcUrl, { headers: { 'Accept': 'application/json' } }, 10000)
    ]);
    if (!nomData && !phoData && !bdcData) {
      throw new HttpError(502, 'Não foi possível consultar o serviço de endereços. Verifique a internet e tente novamente.');
    }

    // Nominatim: só aceita se o ponto retornado estiver perto das coordenadas do aparelho.
    const nAddr = nomData?.address || {};
    const nomLat = Number(nomData?.lat);
    const nomLon = Number(nomData?.lon);
    const nomDist = Number.isFinite(nomLat) && Number.isFinite(nomLon) ? geoDistanceMeters(lat, lon, nomLat, nomLon) : 0;
    const nomOk = nomDist <= 3000;
    const nomCity = String(nAddr.city || nAddr.town || nAddr.village || nAddr.municipality || nAddr.county || '').trim();
    const nomStreet = nomOk ? String(nAddr.road || nAddr.pedestrian || nAddr.footway || nAddr.path || nAddr.cycleway || nAddr.service || '').trim() : '';
    const nomHood = nomOk ? String(nAddr.suburb || nAddr.neighbourhood || nAddr.city_district || nAddr.borough || nAddr.quarter || nAddr.district || nAddr.hamlet || '').trim() : '';
    const nomNumber = nomOk ? String(nAddr.house_number || '').trim() : '';
    const nomCep = nomOk ? formatCepValue(nAddr.postcode || '') : '';
    const nomState = normalizeBrState(nAddr['ISO3166-2-lvl4'] || nAddr.state_code || nAddr.state);

    // Photon: escolhe a feição mais próxima das coordenadas do aparelho.
    const phFeatures = Array.isArray(phoData?.features) ? phoData.features : [];
    let phProps = null;
    let phDist = Infinity;
    for (const f of phFeatures) {
      const c = Array.isArray(f?.geometry?.coordinates) ? f.geometry.coordinates : [];
      const fLon = Number(c[0]);
      const fLat = Number(c[1]);
      const dist = Number.isFinite(fLat) && Number.isFinite(fLon) ? geoDistanceMeters(lat, lon, fLat, fLon) : Infinity;
      if (dist > 3000) continue;
      if (!phProps || dist < phDist) {
        phProps = f?.properties || {};
        phDist = dist;
      }
    }
    const phOk = !!phProps;
    const phCity = phOk ? String(phProps.city || phProps.town || phProps.village || phProps.municipality || '').trim() : '';
    const phType = String(phProps?.type || '').toLowerCase();
    const phName = phOk
      ? String(phProps.street || ((phType === 'street' || phType === 'house' || phProps.osm_key === 'highway') ? (phProps.name || '') : '')).trim()
      : '';
    const phNumber = phOk ? String(phProps.housenumber || '').trim() : '';
    const phCep = phOk ? formatCepValue(phProps.postcode || '') : '';
    const phState = phOk ? normalizeBrState(phProps.state) : '';

    // BigDataCloud: usado apenas para confirmar cidade/estado.
    const bdcCity = String(bdcData?.city || bdcData?.locality || '').trim();
    const bdcState = normalizeBrState(bdcData?.principalSubdivisionCode || bdcData?.principalSubdivision || '');
    let bdcCep = formatCepValue(bdcData?.postcode || '');
    if (bdcCep.replace(/\D/g, '').length !== 8) bdcCep = '';

    const cidade = pickConsensus([
      { value: nomCity, weight: nomCity ? (nomOk ? 3 : 1) : 0 },
      { value: phCity, weight: phCity ? 2 : 0 },
      { value: bdcCity, weight: bdcCity ? 1 : 0 }
    ], nomCity || phCity || bdcCity);
    let estado = pickConsensus([
      { value: nomState, weight: nomState ? 3 : 0 },
      { value: phState, weight: phState ? 2 : 0 },
      { value: bdcState, weight: bdcState ? 1 : 0 }
    ], nomState || phState || bdcState);
    const cityKey = normalizePlaceKey(cidade);
    const sameCity = (value) => !value || !cityKey || normalizePlaceKey(value) === cityKey;
    const hoodValid = (value) => {
      const t = String(value || '').trim();
      if (!t) return false;
      const k = normalizePlaceKey(t);
      if (!k || k === 'brasil') return false;
      if (cityKey && k === cityKey) return false;
      if (estado && k === normalizePlaceKey(estado)) return false;
      return true;
    };

    let endereco = '';
    if (nomStreet && sameCity(nomCity)) endereco = nomStreet;
    if (!endereco && phName && sameCity(phCity)) endereco = phName;
    if (!endereco && !cidade) endereco = nomStreet || phName || '';
    const numero = nomNumber || phNumber || '';

    let bairro = '';
    if (nomOk && sameCity(nomCity) && hoodValid(nomHood)) bairro = nomHood;
    if (!bairro && phOk && sameCity(phCity)) {
      for (const cand of [phProps.neighbourhood, phProps.locality, phProps.district, phProps.suburb]) {
        if (hoodValid(cand)) { bairro = String(cand).trim(); break; }
      }
    }

    let cep = '';
    if (nomCep && sameCity(nomCity)) cep = nomCep;
    if (!cep && phCep && sameCity(phCity)) cep = phCep;
    if (!cep && bdcCep && (!bdcCity || sameCity(bdcCity))) cep = bdcCep;

    // Valida o CEP no ViaCEP: descarta CEP que pertença a outra cidade.
    let cepData = null;
    let cepDigits = cep.replace(/\D/g, '');
    if (cepDigits.length === 8) {
      const v = await fetchJsonSafe(`https://viacep.com.br/ws/${cepDigits}/json/`, { headers: { 'Accept': 'application/json' } }, 10000);
      if (v && !v.erro) {
        const vCity = String(v.localidade || '').trim();
        const vUf = normalizeBrState(v.uf);
        if (cidade && vCity && !sameCity(vCity)) {
          cep = '';
        } else {
          cepData = v;
          cep = formatCepValue(v.cep || cepDigits);
          if (!estado && vUf) estado = vUf;
        }
      }
    }
    if (!cidade && cepData?.localidade) {
      // mantém a cidade vazia apenas se nenhuma fonte soube informar
    }

    // Sem CEP confiável: procura pelo endereço (rua + cidade + UF) no ViaCEP.
    if (!cepData && endereco && cidade && estado.length === 2) {
      const listUrl = `https://viacep.com.br/ws/${encodeURIComponent(estado)}/${encodeURIComponent(cidade)}/${encodeURIComponent(endereco)}/json/`;
      const list = await fetchJsonSafe(listUrl, { headers: { 'Accept': 'application/json' } }, 12000);
      if (Array.isArray(list) && list.length) {
        const streetKey = normalizePlaceKey(endereco);
        const exact = list.find((x) => normalizePlaceKey(x?.logradouro || '') === streetKey)
          || list.find((x) => {
            const k = normalizePlaceKey(x?.logradouro || '');
            return k && (streetKey.includes(k) || k.includes(streetKey));
          });
        const hit = exact || (list.length === 1 ? list[0] : null);
        if (hit && !hit.erro && hit.cep) {
          cep = formatCepValue(hit.cep);
          cepData = hit;
        }
      }
    }

    if (cepData) {
      if (!bairro && cepData.bairro) bairro = String(cepData.bairro).trim();
      if (!endereco && cepData.logradouro) endereco = String(cepData.logradouro).trim();
    }

    const result = {
      ok: true,
      lat: Number(lat),
      lon: Number(lon),
      cep,
      endereco,
      numero,
      bairro: bairro || '',
      cidade: cidade || String(cepData?.localidade || '').trim(),
      estado: estado || normalizeBrState(cepData?.uf),
      label: [endereco, numero, bairro, cidade || String(cepData?.localidade || '').trim(), estado || normalizeBrState(cepData?.uf), cep]
        .filter(Boolean).join(', ')
    };
    reverseGeocodeCache.set(key, result);
    if (reverseGeocodeCache.size > ROUTE_CACHE_LIMIT) reverseGeocodeCache.delete(reverseGeocodeCache.keys().next().value);
    return result;
  });
  geocodeQueue = run.catch(() => {});
  return run;
};

const stripCepFromQuery = (text) => String(text || '')
  .replace(/[,\s]*\bCEP\s*\d{5}-?\d{3}\b/gi, ' ')
  .replace(/[,\s]*\b\d{5}-?\d{3}\b(?=\s*(?:,|$))/gi, ' ')
  .replace(/\s*,\s*/g, ', ')
  .replace(/(?:,\s*){2,}/g, ', ')
  .replace(/^[,\s]+|[,\s]+$/g, '')
  .trim();

const destinationQueryVariants = (destination, cityHint) => {
  const variants = [];
  const push = (value) => {
    const text = String(value || '')
      .replace(/\s*,\s*/g, ', ')
      .replace(/(?:,\s*){2,}/g, ', ')
      .replace(/^[,\s]+|[,\s]+$/g, '')
      .trim();
    if (!text) return;
    const key = normalizePlaceKey(text);
    if (!variants.some((v) => normalizePlaceKey(v) === key)) variants.push(text);
  };
  const full = String(destination || '').trim();
  push(full);
  const noCep = stripCepFromQuery(full);
  push(noCep);
  const hint = String(cityHint || '').trim();
  if (hint) {
    const segments = noCep.split(',').map((s) => s.trim()).filter(Boolean);
    const street = segments[0] || '';
    const second = segments[1] || '';
    const hasNumber = /^\d+[A-Za-z]?$/.test(second) || /^s\/?n$/i.test(second) || /^\d+\s/.test(second);
    if (street && hasNumber) push(`${street}, ${second}, ${hint}`);
    if (street) push(`${street}, ${hint}`);
  }
  return variants;
};

const resolveDestinationPlace = async (destination, cityHint) => {
  // Tenta primeiro o endereço completo (com número, bairro e CEP); se o buscador não
  // reconhecer o formato completo, simplifica a consulta mantendo rua + número + cidade.
  for (const variant of destinationQueryVariants(destination, cityHint)) {
    const place = await geocodePlace(withBrasil(variant), { cityHint });
    if (place) return { place, approximate: false };
  }
  if (!cityHint) return null;
  const cityPlace = await geocodePlace(withBrasil(cityHint), { cityHint });
  return cityPlace ? { place: cityPlace, approximate: true } : null;
};

const resolveDeliveryRoute = async (origin, destination, cityHint) => {
  const cacheKey = [origin, destination, cityHint].map(normalizePlaceKey).join('|');
  const cached = routeCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 30 * 60 * 1000) return cached.data;

  const originPlace = await geocodePlace(withBrasil(origin));
  if (!originPlace) {
    throw new HttpError(404, 'Endereço da fábrica não encontrado no mapa. Revise o endereço em Configurações → Configurações gerais.');
  }

  const destResolved = await resolveDestinationPlace(destination, cityHint);
  if (!destResolved) {
    throw new HttpError(404, 'Endereço de entrega não encontrado no mapa. Informe rua, número, bairro e cidade no cadastro da entrega.');
  }
  const destPlace = destResolved.place;
  const approximate = destResolved.approximate;

  const coords = `${originPlace.lon},${originPlace.lat};${destPlace.lon},${destPlace.lat}`;
  const routeUrl = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false&alternatives=false`;
  let routeRes;
  try {
    routeRes = await fetchComTimeout(routeUrl, {
      headers: { 'User-Agent': 'DaggoERP/1.0 (roteiro de entregas)', 'Accept': 'application/json' }
    }, 20000);
  } catch {
    throw new HttpError(502, 'Não foi possível calcular a rota agora. Verifique a internet do servidor e tente novamente.');
  }
  if (!routeRes.ok) throw new HttpError(502, `Serviço de rotas indisponível (HTTP ${routeRes.status}). Tente novamente em instantes.`);
  const routeData = await routeRes.json().catch(() => null);
  const route = routeData?.code === 'Ok' ? routeData.routes?.[0] : null;
  if (!route?.geometry?.coordinates?.length) {
    throw new HttpError(422, 'Não foi possível traçar uma rota de carro entre a fábrica e o endereço de entrega.');
  }

  const data = {
    ok: true,
    provider: 'OpenStreetMap / OSRM',
    origin: { query: origin, ...originPlace },
    destination: { query: destination, ...destPlace, approximate },
    geometry: route.geometry,
    distance: Number(route.distance) || 0,
    duration: Number(route.duration) || 0
  };
  routeCache.set(cacheKey, { at: Date.now(), data });
  if (routeCache.size > ROUTE_CACHE_LIMIT) routeCache.delete(routeCache.keys().next().value);
  return data;
};

// ---------- App do entregador (Daggo Entregas) ----------
const normalizeDriverStatus = (value) => {
  const text = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (/(finaliz|entregue|conclu)/.test(text)) return 'finalizada';
  if (/(rota|saiu|transito)/.test(text)) return 'em_rota';
  return 'preparando';
};

const onlyDigits = (value) => String(value ?? '').replace(/\D/g, '');
const firstFilled = (...values) => {
  for (const value of values) {
    const s = String(value ?? '').trim();
    if (s) return s;
  }
  return '';
};
const formatCep = (value) => {
  const raw = String(value ?? '').trim();
  const digits = onlyDigits(raw);
  return digits.length === 8 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : raw;
};
const deliveryDestinationText = (d) => {
  const parts = [d?.address, d?.city]
    .map((x) => String(x || '').trim())
    .filter(Boolean);
  const cep = formatCep(firstFilled(d?.cep));
  const cepDigits = onlyDigits(cep);
  if (cep && cepDigits.length === 8 && !parts.some((p) => onlyDigits(p).includes(cepDigits))) {
    parts.push(`CEP ${cep}`);
  }
  return parts.join(', ');
};
const streetFromAddress = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return raw.split(',')[0].trim() || raw;
};
// Endereço enxuto para o link do Google Maps: o Google costuma não reconhecer
// número, complemento e bairro de ruas recém-cadastradas, mas localiza bem
// logradouro + cidade/UF + CEP.
const googleAddressText = (d) => {
  const street = firstFilled(d?.street) || streetFromAddress(d?.address);
  const city = String(d?.city || '').trim();
  let cep = formatCep(firstFilled(d?.cep));
  if (!cep) {
    const match = `${d?.address || ''} ${city}`.match(/\b\d{5}-?\d{3}\b/);
    if (match) cep = formatCep(match[0]);
  }
  if (!street) return deliveryDestinationText(d);
  const parts = [street, city].filter(Boolean);
  const cepDigits = onlyDigits(cep);
  if (cep && cepDigits.length === 8) parts.push(cep);
  return parts.join(', ');
};

const cityWithUf = (city, uf) => {
  const c = String(city || '').trim();
  const u = String(uf || '').trim().toUpperCase();
  if (!c) return u;
  if (!u) return c;
  const tail = c.split(/[\s,\-/]+/).filter(Boolean).pop() || '';
  return tail.toUpperCase() === u ? c : `${c} - ${u}`;
};

const deliveryNameKey = (v) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const addressKey = (v) => deliveryNameKey(v).replace(/[^a-z0-9]+/g, ' ').trim();
const customerAddressParts = (c) => {
  const list = Array.isArray(c?.enderecos) ? c.enderecos : [];
  const nested = list.find((e) => e && (e.endereco || e.logradouro || e.cep || e.numero || e.bairro || e.cidade)) || list[0] || {};
  return {
    street: firstFilled(c?.endereco, c?.logradouro, nested.endereco, nested.logradouro, c?.address),
    number: firstFilled(c?.numero, c?.nmero, nested.numero, nested.nmero),
    complement: firstFilled(c?.complemento, nested.complemento),
    neighborhood: firstFilled(c?.bairro, nested.bairro),
    city: firstFilled(c?.cidade, c?.city, nested.cidade, nested.city),
    state: firstFilled(c?.estado, c?.uf, nested.estado, nested.uf),
    cep: formatCep(firstFilled(c?.cep, nested.cep))
  };
};
const customerStreetText = (partsOrCustomer) => {
  const p = partsOrCustomer && Object.prototype.hasOwnProperty.call(partsOrCustomer, 'street')
    ? partsOrCustomer
    : customerAddressParts(partsOrCustomer);
  const line = [p.street, p.number].map((x) => String(x || '').trim()).filter(Boolean).join(', ');
  return [line, p.complement, p.neighborhood].map((x) => String(x || '').trim()).filter(Boolean).join(', ');
};
const customerAddressText = (c) => customerStreetText(customerAddressParts(c));
const findDeliveryCustomer = (delivery, customers) => {
  const list = Array.isArray(customers) ? customers : [];
  const phone = digitsOnly(delivery?.phone || '');
  const name = deliveryNameKey(delivery?.customer || delivery?.customerName || '');
  if (phone) {
    const byPhone = list.find((c) => digitsOnly(c?.telefone || c?.phone || '') === phone);
    if (byPhone) return byPhone;
  }
  if (name) {
    const byName = list.find((c) => deliveryNameKey(c?.nome || c?.name || '') === name);
    if (byName) return byName;
  }
  return null;
};
const enrichDelivery = (delivery, customers) => {
  const d = delivery && typeof delivery === 'object' ? { ...delivery } : {};
  const found = findDeliveryCustomer(d, customers);
  const name = String(d.customer || d.customerName || found?.nome || found?.name || 'Cliente').trim() || 'Cliente';
  const custParts = found ? customerAddressParts(found) : null;
  const custStreet = custParts ? customerStreetText(custParts) : '';
  const ownAddress = String(d.address || '').trim();
  let address = ownAddress;
  let usedCustomerAddress = false;
  if (custStreet) {
    const ownKey = addressKey(ownAddress);
    const custKey = addressKey(custStreet);
    if (!ownKey || !custKey || ownKey === custKey || custKey.includes(ownKey) || (custParts.number && ownKey.includes(custKey))) {
      address = custStreet;
      usedCustomerAddress = true;
    }
  }
  if (!address && custStreet) address = custStreet;
  const baseCity = firstFilled(d.city, found?.cidade, found?.city, custParts?.city);
  const uf = firstFilled(found?.estado, found?.uf, custParts?.state);
  const city = cityWithUf(baseCity, uf);
  const phone = String(d.phone || '').trim() || String(found?.telefone || found?.phone || '').trim();
  d.customer = name;
  d.customerName = name;
  if (address) d.address = address;
  if (city) d.city = city;
  if (phone) d.phone = phone;
  if (usedCustomerAddress && custParts) {
    if (custParts.neighborhood) d.neighborhood = custParts.neighborhood;
    if (custParts.number) d.number = custParts.number;
    if (custParts.complement) d.complement = custParts.complement;
    if (custParts.cep) d.cep = custParts.cep;
  } else {
    const ownCep = formatCep(firstFilled(d.cep));
    if (ownCep) d.cep = ownCep;
  }
  const street = usedCustomerAddress && custParts
    ? custParts.street
    : streetFromAddress(address);
  if (street) d.street = street;
  return d;
};
const enrichDeliveries = (deliveries, customers) => (Array.isArray(deliveries) ? deliveries : [])
  .filter((d) => d && typeof d === 'object' && d.id)
  .map((d) => enrichDelivery(d, customers));

const driverIdentity = (d) => ({ id: String(d?.id || ''), name: String(d?.name || '').trim() });

const findRegisteredDriver = (code, erp) => {
  const clean = String(code || '').trim();
  if (!clean) return null;
  let found = null;
  for (const d of (Array.isArray(erp?.drivers) ? erp.drivers : [])) {
    const expected = String(d?.accessCode || '').trim();
    if (!expected) continue;
    const ok = safeEqual(clean, expected);
    if (ok && d?.active !== false && !found) found = d;
  }
  return found;
};

const getSharedDriverCode = (erp) => {
  const fromErp = String(erp?.generalConfig?.deliveryAccessCode || '').trim();
  if (fromErp) return fromErp;
  return String(process.env.DELIVERY_DRIVER_TOKEN || '').trim();
};

const hasRegisteredDriverCodes = (erp) => (Array.isArray(erp?.drivers) ? erp.drivers : [])
  .some((d) => d && d.active !== false && String(d.accessCode || '').trim());

// Retorna o entregador identificado (cadastro individual) ou null quando entra com código geral.
const verifyDriver = async (req) => {
  const code = String(req.headers['x-driver-token'] || '').trim();
  const erp = await getErp();
  const registered = findRegisteredDriver(code, erp);
  if (registered) return driverIdentity(registered);
  const shared = getSharedDriverCode(erp);
  if (shared && safeEqual(code, shared)) return null;
  const adminToken = String(VIDEOS_ADMIN_TOKEN || '').trim();
  if (!shared && !hasRegisteredDriverCodes(erp) && adminToken && safeEqual(code, adminToken)) return null;
  if (!shared && !hasRegisteredDriverCodes(erp) && !adminToken) {
    throw new HttpError(503, 'Acesso do entregador não configurado. Cadastre um entregador em Pessoas → Equipe → Entregador ou defina o código em Configurações gerais do ERP.');
  }
  throw new HttpError(401, 'Código do entregador inválido ou entregador inativo.');
};

const findRegisteredSeller = (code, erp) => {
  const clean = String(code || '').trim();
  if (!clean) return null;
  let found = null;
  for (const s of (Array.isArray(erp?.sellers) ? erp.sellers : [])) {
    const expected = String(s?.accessCode || '').trim();
    if (!expected) continue;
    const ok = safeEqual(clean, expected);
    if (ok && s?.active !== false && !found) found = s;
  }
  return found;
};

const verifySeller = async (req) => {
  const code = String(req.headers['x-seller-token'] || '').trim();
  if (!code) throw new HttpError(401, 'Informe o código de acesso do vendedor.');
  const erp = await getErp();
  const seller = findRegisteredSeller(code, erp);
  if (!seller) throw new HttpError(401, 'Código de vendedor inválido ou vendedor inativo.');
  return { id: String(seller.id || ''), name: String(seller.name || '').trim() };
};

// Usuário do ERP marcado como Produção (com código de acesso) libera o app Daggo Produção.
const findProductionUser = (code, erp) => {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return null;
  let found = null;
  for (const u of (Array.isArray(erp?.users) ? erp.users : [])) {
    if (u?.production !== true) continue;
    const expected = String(u?.accessCode || '').trim().toUpperCase();
    if (!expected) continue;
    const ok = safeEqual(clean, expected);
    if (ok && u?.active !== false && !found) found = u;
  }
  return found;
};

const userIdentity = (u) => ({ id: String(u?.id || ''), name: String(u?.name || '').trim() });

const verifyProduction = async (req) => {
  const code = String(req.headers['x-producao-token'] || '').trim();
  if (!code) throw new HttpError(401, 'Informe o código de acesso do app Produção.');
  const erp = await getErp();
  const user = findProductionUser(code, erp);
  if (!user) throw new HttpError(401, 'Código de Produção inválido ou usuário inativo.');
  return userIdentity(user);
};

// App Produção aceita o código de um usuário marcado como Produção no ERP (ou token admin).
const authorizeProduction = async (req) => {
  if (req.headers['x-producao-token']) {
    const user = await verifyProduction(req);
    return { role: 'production', user };
  }
  verifyAdmin(req);
  return { role: 'admin', user: null };
};

// PDV aceita token de administração (acesso total) ou código de vendedor cadastrado no ERP.
const authorizePdv = async (req) => {
  if (req.headers['x-seller-token'] && !req.headers['x-admin-token']) {
    return { role: 'seller', seller: await verifySeller(req) };
  }
  verifyAdmin(req);
  return { role: 'admin', seller: null };
};

const sellerPdvErp = (erp, seller) => {
  const activeList = (list) => (Array.isArray(list) ? list : []).filter((x) => x && x.active !== false);
  return {
    settings: { storeName: String(erp?.settings?.storeName || erp?.generalConfig?.companyName || 'Daggo Química') },
    groups: activeList(erp.groups),
    // Tabelas por margem dependem do custo do ERP; não expomos custo ao vendedor.
    priceTables: activeList(erp.priceTables).filter((t) => String(t.calcType || '') !== 'margem'),
    sellers: [seller],
    products: activeList(erp.products).map((p) => ({ ...p, cost: 0 })),
    brands: activeList(erp.brands),
    productUnits: activeList(erp.productUnits)
  };
};

// ---------- Daggo IA (assistente local + IA externa opcional) ----------
// As variáveis AI_API_KEY / AI_MODEL / AI_BASE_URL são carregadas em refreshRuntimeConfigFromEnv().
const moneyBR = (value) => Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const authorizeAssistant = async (req) => {
  if (req.headers['x-admin-token']) {
    verifyAdmin(req);
    return { role: 'admin', name: 'Administrador' };
  }
  if (req.headers['x-seller-token']) {
    const seller = await verifySeller(req);
    return { role: 'seller', name: seller.name, seller };
  }
  if (req.headers['x-driver-token']) {
    const driver = await verifyDriver(req);
    return { role: 'driver', name: driver?.name || 'Entregador', driver };
  }
  throw new HttpError(401, 'Entre no app para usar a Daggo IA.');
};

const assistantSnapshot = async (auth) => {
  const [erp, sales] = await Promise.all([getErp(), getSales()]);
  const today = toSaoPauloDate(new Date());
  const yesterday = toSaoPauloDate(new Date(Date.now() - 86400000));
  const month = today.slice(0, 7);
  const allSales = Array.isArray(sales) ? sales : [];
  const dayList = allSales.filter((s) => toSaoPauloDate(new Date(s.criadoEm)) === today);
  const yesterdayList = allSales.filter((s) => toSaoPauloDate(new Date(s.criadoEm)) === yesterday);
  const monthList = allSales.filter((s) => toSaoPauloDate(new Date(s.criadoEm)).startsWith(month));
  const sum = (list) => Math.round(list.reduce((a, s) => a + (Number(s.total) || 0), 0) * 100) / 100;
  const company = String(erp?.settings?.storeName || erp?.generalConfig?.companyName || 'Daggo Química').trim();
  const deliveries = (Array.isArray(erp.deliveries) ? erp.deliveries : []).filter((d) => d && d.id);
  const deliveryCounts = {
    preparando: deliveries.filter((d) => normalizeDriverStatus(d.status) === 'preparando').length,
    em_rota: deliveries.filter((d) => normalizeDriverStatus(d.status) === 'em_rota').length,
    finalizada: deliveries.filter((d) => normalizeDriverStatus(d.status) === 'finalizada').length
  };
  const mineSales = auth.role === 'seller'
    ? dayList.filter((s) => (auth.seller.id && String(s?.vendedorId || '') === auth.seller.id)
      || String(s?.vendedor || '').trim().toLowerCase() === auth.name.toLowerCase())
    : [];
  const base = {
    empresa: company,
    perfil: auth.role,
    nome: auth.name,
    data: today,
    entregas: deliveryCounts
  };
  if (auth.role === 'driver') {
    return {
      ...base,
      origem: String(erp?.generalConfig?.factoryAddress || '').trim(),
      entregas: {
        ...deliveryCounts,
        total: deliveries.length,
        lista: deliveries.slice(0, 8).map((d) => ({
          cliente: String(d.customerName || d.cliente || ''),
          endereco: deliveryDestinationText(d),
          status: normalizeDriverStatus(d.status)
        }))
      }
    };
  }
  if (auth.role === 'seller') {
    const catalog = await getProducts(PDV_CATALOG);
    return {
      ...base,
      minhasVendasHoje: { quantidade: mineSales.length, total: sum(mineSales) },
      catalogo: { produtosAtivos: (Array.isArray(catalog) ? catalog : []).filter((p) => p.active !== false).length },
      grupos: (Array.isArray(erp.groups) ? erp.groups : []).filter((g) => g.active !== false).map((g) => g.name).slice(0, 12)
    };
  }
  const products = Array.isArray(erp.products) ? erp.products : [];
  const activeProducts = products.filter((p) => p.active !== false);
  const lowStock = activeProducts.filter((p) => (Number(p.stock) || 0) <= (Number(p.minStock) || 0));
  const outOfStock = activeProducts.filter((p) => (Number(p.stock) || 0) <= 0);
  const receivables = (Array.isArray(erp.receivables) ? erp.receivables : []).filter((r) => r.status !== 'pago');
  const overdue = receivables.filter((r) => String(r.dueDate || '') < today);
  const payables = (Array.isArray(erp.payables) ? erp.payables : []).filter((r) => r.status !== 'pago');
  const payablesOverdue = payables.filter((r) => String(r.dueDate || '') < today);
  const docs = Array.isArray(erp.fiscalDocs) ? erp.fiscalDocs : [];
  const suppliers = Array.isArray(erp.suppliers) ? erp.suppliers : [];
  const purchases = Array.isArray(erp.purchases) ? erp.purchases : [];
  const budgets = Array.isArray(erp.budgets) ? erp.budgets : [];
  const users = Array.isArray(erp.users) ? erp.users : [];
  const topProducts = new Map();
  for (const s of monthList) {
    for (const it of (Array.isArray(s.itens) ? s.itens : [])) {
      const key = String(it.nome || it.code || 'Item');
      topProducts.set(key, (topProducts.get(key) || 0) + (Number(it.qtd) || 0));
    }
  }
  const customers = await getCustomers();
  const catalog = await getProducts(PDV_CATALOG);
  const recentSales = [...allSales].sort((a,b)=>String(b.criadoEm||'').localeCompare(String(a.criadoEm||''))).slice(0,5).map((s)=>({
    cliente: String(s.cliente?.nome || s.customer || 'Venda balcão'),
    total: Number(s.total) || 0,
    pagamento: String(s.pagamento || ''),
    data: toSaoPauloDate(new Date(s.criadoEm))
  }));
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  // Margem/lucro estimado do mês usando o custo cadastrado dos produtos do ERP.
  const costByCode = new Map();
  const costByName = new Map();
  for (const p of products) {
    const c = Number(p.cost) || 0;
    if (String(p.code || '').trim()) costByCode.set(String(p.code).trim().toLowerCase(), c);
    if (String(p.name || '').trim()) costByName.set(normalizePlaceKey(p.name), c);
  }
  let monthRevenue = 0;
  let monthCost = 0;
  for (const s of monthList) {
    for (const it of (Array.isArray(s.itens) ? s.itens : [])) {
      const qtd = Number(it.qtd) || 0;
      const unit = Number(it.precoUnit) || 0;
      const code = String(it.code || '').trim().toLowerCase();
      const cost = costByCode.has(code) ? costByCode.get(code) : (costByName.get(normalizePlaceKey(it.nome || '')) || 0);
      monthRevenue += unit * qtd;
      monthCost += cost * qtd;
    }
  }
  const lucroMes = round2(monthRevenue - monthCost);
  const margemPct = monthRevenue > 0 ? round2(((monthRevenue - monthCost) / monthRevenue) * 100) : 0;
  // Movimentos de caixa (sangria/suprimento) e fechamentos.
  const cashMoves = Array.isArray(erp.cashMovements) ? erp.cashMovements : [];
  const cashToday = cashMoves.filter((m) => String(m?.date || '') === today);
  const moveAmount = (list) => round2(list.reduce((a, m) => a + (Number(m?.amount) || 0), 0));
  const isSup = (m) => normalizePlaceKey(m?.category || m?.category || '') === 'suprimento' || normalizePlaceKey(m?.type || '') === 'entrada';
  const cashInToday = moveAmount(cashToday.filter(isSup));
  const cashOutToday = moveAmount(cashToday.filter((m) => !isSup(m)));
  const closings = Array.isArray(erp.cashClosings) ? erp.cashClosings : [];
  const todayClosings = closings.filter((c) => String(c?.date || '') === today);
  const lastClosing = [...closings].sort((a, b) => String(b?.date || '').localeCompare(String(a?.date || '')) || String(b?.id || '').localeCompare(String(a?.id || '')))[0] || null;
  // Clientes sem compras nos últimos 60 dias.
  const lastSaleByCustomer = new Map();
  for (const s of allSales) {
    const key = normalizePlaceKey(s?.cliente?.nome || s?.customer || '');
    if (!key || !s?.criadoEm) continue;
    const d = toSaoPauloDate(new Date(s.criadoEm));
    const prev = lastSaleByCustomer.get(key);
    if (!prev || d > prev) lastSaleByCustomer.set(key, d);
  }
  const cutoff = toSaoPauloDate(new Date(Date.now() - 60 * 86400000));
  const customerList = Array.isArray(customers) ? customers : [];
  const inactiveCustomers = customerList.filter((c) => {
    if (!c || c.situacao === 'Inativo') return false;
    const key = normalizePlaceKey(c.nome || c.name || '');
    if (!key) return false;
    const last = lastSaleByCustomer.get(key);
    return !last || last < cutoff;
  });
  const catalogOrders = Array.isArray(erp.catalogOrders) ? erp.catalogOrders : [];
  return {
    ...base,
    vendasHoje: { quantidade: dayList.length, total: sum(dayList) },
    vendasOntem: { quantidade: yesterdayList.length, total: sum(yesterdayList) },
    vendasMes: { quantidade: monthList.length, total: sum(monthList) },
    ticketMedioMes: monthList.length ? Math.round((sum(monthList) / monthList.length) * 100) / 100 : 0,
    ultimasVendas: recentSales,
    topProdutosMes: [...topProducts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([nome, qtd]) => ({ nome, qtd })),
    estoqueBaixo: lowStock.slice(0, 8).map((p) => ({ nome: p.name, estoque: Number(p.stock) || 0, minimo: Number(p.minStock) || 0 })),
    semEstoque: outOfStock.slice(0, 8).map((p) => p.name),
    contasAReceber: { abertas: receivables.length, vencidas: overdue.length, totalAberto: sum(receivables), totalVencido: sum(overdue) },
    contasAPagar: { abertas: payables.length, vencidas: payablesOverdue.length, totalAberto: sum(payables), totalVencido: sum(payablesOverdue) },
    documentosFiscais: { total: docs.length, pendentes: docs.filter((d) => d.status === 'pendente').length },
    cadastros: {
      clientes: (Array.isArray(customers) ? customers : []).length,
      produtosCatalogo: (Array.isArray(catalog) ? catalog : []).filter((p)=>p.active!==false).length,
      produtosErp: products.length,
      produtosAtivos: activeProducts.length,
      fornecedores: suppliers.length,
      entregadores: (Array.isArray(erp.drivers) ? erp.drivers : []).length,
      vendedores: (Array.isArray(erp.sellers) ? erp.sellers : []).length,
      usuarios: users.length
    },
    compras: { total: purchases.length },
    orcamentos: { total: budgets.length },
    origemFabrica: String(erp?.generalConfig?.factoryAddress || '').trim(),
    iaExternaConfigurada: Boolean(AI_API_KEY),
    caixa: {
      suprimentosHoje: cashInToday,
      sangriasHoje: cashOutToday,
      fechamentosHoje: todayClosings.length,
      ultimoFechamento: lastClosing ? {
        date: String(lastClosing.date || ''),
        expected: Number(lastClosing.expected) || 0,
        counted: Number(lastClosing.counted) || 0,
        difference: Number(lastClosing.difference ?? ((Number(lastClosing.counted) || 0) - (Number(lastClosing.expected) || 0))) || 0
      } : null,
      movimentosMes: cashMoves.filter((m) => String(m?.date || '').slice(0, 7) === today.slice(0, 7)).length
    },
    margem: {
      receitaMes: round2(monthRevenue),
      custoMes: round2(monthCost),
      lucroMes,
      margemPct
    },
    clientesInativos: {
      quantidade: inactiveCustomers.length,
      nomes: inactiveCustomers.slice(0, 8).map((c) => String(c.nome || c.name || '').trim()).filter(Boolean)
    },
    catalogOrders: {
      total: catalogOrders.length,
      novos: catalogOrders.filter((o) => String(o?.status || '') === 'novo').length
    }
  };
};

const localAssistantReply = (rawMessage, snap, auth) => {
  const msg = normalizePlaceKey(rawMessage);
  const has = (...words) => words.some((w) => msg.includes(w));
  const suggestionsAdmin = ['Vendas de hoje', 'Vendas do mês', 'Estoque baixo', 'Entregas em rota', 'Contas a receber vencidas', 'Contas a pagar', 'Produtos mais vendidos', 'Resumo do dia', 'Fechamento de caixa', 'Clientes inativos', 'Margem de lucro', 'Suporte'];
  const suggestionsSeller = ['Minhas vendas de hoje', 'Quantos produtos tem no catálogo?', 'Como faço uma venda?'];
  const suggestionsDriver = ['Quantas entregas tenho?', 'Onde fica a fábrica?', 'Como finalizo uma entrega?'];
  const suggestions = auth.role === 'driver' ? suggestionsDriver : (auth.role === 'seller' ? suggestionsSeller : suggestionsAdmin);
  const reply = (text, extra = {}) => ({ ok: true, source: 'local', text, suggestions, ...extra });

  if (has('ola', 'oi', 'bom dia', 'boa tarde', 'boa noite', 'menu', 'ajuda', 'o que voce faz', 'o que voce pode', 'funcionalidade')) {
    return reply(`Olá${auth.name && auth.name !== 'Administrador' ? ', ' + auth.name : ''}! Sou a Daggo IA, sua assistente do ERP.\n\nPosso responder sobre: vendas (hoje/mês/ontem), estoque (baixo/sem estoque/produtos), clientes (inclusive inativos), entregas, contas a receber e a pagar, fechamento de caixa (sangria/suprimento), margem de lucro, fornecedores, compras, vendedores/entregadores/usuários, documentos fiscais, suporte e configurações. Também posso abrir a tela certa para você.`);
  }

  if (auth.role === 'driver') {
    if (has('entrega', 'rota', 'parada', 'quantas', 'status', 'preparando', 'finalizada')) {
      const e = snap.entregas;
      return reply(`Você tem ${e.total} entrega(s) no ERP: ${e.preparando} preparando, ${e.em_rota} em rota e ${e.finalizada} finalizada(s).`, {
        blocks: [
          { label: 'Preparando', value: String(e.preparando) },
          { label: 'Em rota', value: String(e.em_rota) },
          { label: 'Finalizadas', value: String(e.finalizada) }
        ],
        actions: [{ label: 'Ver minhas entregas', nav: 'list' }]
      });
    }
    if (has('fabrica', 'origem', 'endereco', 'onde')) {
      return reply(snap.origem ? `A origem das rotas é ${snap.origem}. Confira sempre o endereço completo antes de sair.` : 'O endereço da fábrica ainda não foi configurado no ERP em Configurações gerais.', {
        actions: [{ label: 'Abrir rota', nav: 'route' }]
      });
    }
    if (has('finalizar', 'iniciar', 'como', 'reabrir')) {
      return reply('Abra a entrega em Entregas → Detalhes e toque em Iniciar rota ou Finalizar entrega. Para corrigir uma entrega finalizada, use Reabrir entrega. O status é gravado no ERP na hora.', {
        actions: [{ label: 'Ir para Entregas', nav: 'list' }]
      });
    }
    return reply('No app do entregador posso informar quantas entregas existem, o endereço da fábrica e como iniciar ou finalizar cada entrega.');
  }

  if (auth.role === 'seller') {
    if (has('minha venda', 'vendas de hoje', 'vendi', 'faturamento', 'total')) {
      const v = snap.minhasVendasHoje;
      return reply(`Hoje você registrou ${v.quantidade} venda(s), totalizando ${moneyBR(v.total)}.`, {
        blocks: [{ label: 'Suas vendas hoje', value: moneyBR(v.total), sub: `${v.quantidade} venda(s)` }],
        actions: [{ label: 'Ver vendas do dia', nav: 'sales' }]
      });
    }
    if (has('produto', 'catalogo', 'quantos')) {
      return reply(`O catálogo do PDV tem ${snap.catalogo.produtosAtivos} produto(s) ativo(s). Para buscar, use a barra de pesquisa ou leia o código de barras.`);
    }
    if (has('como', 'vender', 'venda', 'pagamento', 'cliente', 'desconto')) {
      return reply('Toque em um produto para adicionar ao pedido, abra o carrinho para informar cliente/desconto/frete e toque em Cobrar. Escolha a forma de pagamento e confirme. Sem internet, a venda fica salva e sincroniza sozinha quando a conexão volta.', {
        actions: [{ label: 'Voltar ao catálogo', nav: 'home' }]
      });
    }
    return reply('Sou a Daggo IA no PDV. Posso mostrar suas vendas do dia, o total de produtos no catálogo e orientar o passo a passo de uma venda.');
  }

  // Administrador (ERP)
  const v = snap.vendasHoje;
  const vm = snap.vendasMes;

  if (has('resumo', 'visao geral', 'como esta', 'como está', 'panorama', 'status do dia')) {
    return reply(`Resumo do dia (${snap.data}): ${v.quantidade} venda(s) hoje (${moneyBR(v.total)}). No mês: ${vm.quantidade} venda(s) (${moneyBR(vm.total)}). Entregas: ${snap.entregas.em_rota} em rota, ${snap.entregas.preparando} preparando. A receber vencido: ${moneyBR(snap.contasAReceber.totalVencido)}. Estoque baixo: ${snap.estoqueBaixo.length} produto(s).`, {
      blocks: [
        { label: 'Vendas hoje', value: moneyBR(v.total), sub: `${v.quantidade} venda(s)` },
        { label: 'Vendas no mês', value: moneyBR(vm.total), sub: `${vm.quantidade} venda(s)` },
        { label: 'A receber vencido', value: moneyBR(snap.contasAReceber.totalVencido), sub: `${snap.contasAReceber.vencidas} conta(s)` },
        { label: 'Em rota', value: String(snap.entregas.em_rota), sub: `${snap.entregas.preparando} preparando` }
      ],
      actions: [{ label: 'Abrir início', route: 'inicio' }, { label: 'Relatório de vendas', route: 'vendas-relacao' }]
    });
  }

  if (has('ontem')) {
    const vy = snap.vendasOntem || { quantidade: 0, total: 0 };
    return reply(`Ontem foram registradas ${vy.quantidade} venda(s), totalizando ${moneyBR(vy.total)}.`, {
      blocks: [{ label: 'Vendas ontem', value: moneyBR(vy.total), sub: `${vy.quantidade} venda(s)` }],
      actions: [{ label: 'Abrir relatório de vendas', route: 'vendas-relacao' }]
    });
  }

  if (has('venda', 'faturamento', 'hoje', 'mes', 'mês', 'ticket', 'faturado')) {
    return reply(`Hoje: ${v.quantidade} venda(s) totalizando ${moneyBR(v.total)}. Ontem: ${(snap.vendasOntem||{}).quantidade||0} venda(s) (${moneyBR((snap.vendasOntem||{}).total||0)}). No mês: ${vm.quantidade} venda(s) e ${moneyBR(vm.total)} (ticket médio ${moneyBR(snap.ticketMedioMes)}).`, {
      blocks: [
        { label: 'Vendas hoje', value: moneyBR(v.total), sub: `${v.quantidade} venda(s)` },
        { label: 'Vendas no mês', value: moneyBR(vm.total), sub: `${vm.quantidade} venda(s)` }
      ],
      actions: [{ label: 'Abrir relatório de vendas', route: 'vendas-relacao' }, { label: 'Abrir dashboard', route: 'inicio' }]
    });
  }

  if (has('estoque baixo', 'baixo estoque', 'minimo', 'mínimo', 'repor', 'reposicao', 'reposição')) {
    const low = snap.estoqueBaixo || [];
    const txt = low.length
      ? `Encontrei ${low.length} produto(s) com estoque baixo/zerado: ${low.slice(0, 6).map((p) => `${p.nome} (${p.estoque}/${p.minimo})`).join(', ')}${low.length > 6 ? '...' : ''}.`
      : 'Nenhum produto está abaixo do estoque mínimo no momento.';
    return reply(txt, {
      blocks: low.length ? low.slice(0, 4).map((p) => ({ label: p.nome, value: String(p.estoque), sub: `mínimo ${p.minimo}` })) : [],
      actions: [{ label: 'Abrir produtos', route: 'produtos' }, { label: 'Movimentações de estoque', route: 'estoque-movimentacoes' }]
    });
  }

  if (has('sem estoque', 'zerado', 'acabou')) {
    const out = snap.semEstoque || [];
    return reply(out.length ? `Produtos sem estoque (${out.length}): ${out.slice(0,8).join(', ')}${out.length>8?'...':''}.` : 'Nenhum produto ativo está zerado no estoque.', {
      actions: [{ label: 'Abrir produtos', route: 'produtos' }]
    });
  }

  if (has('produto', 'catalogo', 'catálogo', 'item')) {
    return reply(`Catálogo PDV: ${snap.cadastros.produtosCatalogo} produto(s) ativo(s). Cadastro ERP: ${snap.cadastros.produtosErp} produto(s) (${snap.cadastros.produtosAtivos} ativo(s)).`, {
      blocks: [
        { label: 'Ativos no PDV', value: String(snap.cadastros.produtosCatalogo) },
        { label: 'Produtos no ERP', value: String(snap.cadastros.produtosErp) }
      ],
      actions: [{ label: 'Abrir produtos', route: 'produtos' }, { label: 'Novo produto', route: 'produto-cadastro' }]
    });
  }

  if (has('entrega', 'rota', 'em rota', 'preparando')) {
    const e = snap.entregas;
    return reply(`Entregas: ${e.total ?? (e.preparando+e.em_rota+e.finalizada)} total — ${e.preparando} preparando, ${e.em_rota} em rota, ${e.finalizada} finalizada(s).`, {
      blocks: [
        { label: 'Preparando', value: String(e.preparando) },
        { label: 'Em rota', value: String(e.em_rota) },
        { label: 'Finalizadas', value: String(e.finalizada) }
      ],
      actions: [{ label: 'Ver entregas', route: 'vendas-entregas' }, { label: 'Cadastrar entregador', route: 'entregadores' }]
    });
  }

  if (has('entregador', 'motorista')) {
    return reply(`Existem ${snap.cadastros.entregadores} entregador(es) cadastrado(s). Cada entregador entra no app com o próprio código (Pessoas → Equipe → Entregador).`, {
      actions: [{ label: 'Abrir Entregadores', route: 'entregadores' }, { label: 'Ver entregas', route: 'vendas-entregas' }]
    });
  }

  if (has('vendedor', 'codigo vendedor', 'acesso vendedor')) {
    return reply(`Existem ${snap.cadastros.vendedores} vendedor(es) cadastrado(s). Para dar acesso ao PDV, cadastre em Pessoas → Equipe → Vendedor; o código é gerado automaticamente (ex.: VND00000001).`, {
      actions: [{ label: 'Abrir Vendedores', route: 'vendedores' }]
    });
  }

  if (has('usuario', 'usuário', 'usuarios', 'usuários', 'permissao', 'permissão')) {
    return reply(`Existem ${snap.cadastros.usuarios} usuário(s) cadastrado(s) no ERP.`, {
      actions: [{ label: 'Abrir Usuários', route: 'usuarios' }, { label: 'Novo usuário', route: 'usuario-cadastro' }]
    });
  }

  if (has('cliente', 'cadastro de cliente', 'clientes')) {
    return reply(`Há ${snap.cadastros.clientes} cliente(s) cadastrado(s).`, {
      actions: [{ label: 'Abrir Clientes', route: 'clientes' }, { label: 'Novo cliente', route: 'cliente-cadastro' }]
    });
  }

  if (has('fornecedor', 'fornecedores')) {
    return reply(`Há ${snap.cadastros.fornecedores} fornecedor(es) cadastrado(s).`, {
      actions: [{ label: 'Abrir Fornecedores', route: 'fornecedores' }]
    });
  }

  if (has('conta a pagar', 'contas a pagar', 'pagar', 'despesa', 'a pagar')) {
    const p = snap.contasAPagar || { abertas:0, vencidas:0, totalAberto:0, totalVencido:0 };
    return reply(`Contas a pagar em aberto: ${p.abertas}, sendo ${p.vencidas} vencida(s). Total em aberto: ${moneyBR(p.totalAberto)} (vencido: ${moneyBR(p.totalVencido)}).`, {
      blocks: [
        { label: 'A pagar (aberto)', value: moneyBR(p.totalAberto), sub: `${p.abertas} conta(s)` },
        { label: 'Vencidas', value: moneyBR(p.totalVencido), sub: `${p.vencidas} conta(s)` }
      ],
      actions: [{ label: 'Abrir Contas a pagar', route: 'fin-pagar' }]
    });
  }

  if (has('receber', 'vencid', 'conta a receber', 'a receber', 'inadimpl')) {
    const r = snap.contasAReceber;
    return reply(`Contas a receber em aberto: ${r.abertas}, sendo ${r.vencidas} vencida(s). Total em aberto: ${moneyBR(r.totalAberto||0)} (vencido: ${moneyBR(r.totalVencido)}).`, {
      blocks: [
        { label: 'A receber (aberto)', value: moneyBR(r.totalAberto||0), sub: `${r.abertas} conta(s)` },
        { label: 'Vencidas', value: moneyBR(r.totalVencido), sub: `${r.vencidas} conta(s)` }
      ],
      actions: [{ label: 'Abrir Contas a receber', route: 'fin-receber' }]
    });
  }

  if (has('fechamento', 'fechar caixa', 'sangria', 'suprimento', 'movimento de caixa')) {
    const c = snap.caixa || {};
    const uf = c.ultimoFechamento;
    const ufTxt = uf
      ? `Último fechamento (${uf.date}): esperado ${moneyBR(uf.expected)}, contado ${moneyBR(uf.counted)}, diferença ${moneyBR(uf.difference)}.`
      : 'Ainda não há fechamento de caixa registrado.';
    return reply(`Caixa de hoje (${snap.data}): suprimentos (entradas) ${moneyBR(c.suprimentosHoje || 0)}, sangrias (saídas) ${moneyBR(c.sangriasHoje || 0)}, fechamentos hoje: ${c.fechamentosHoje || 0}. ${ufTxt}`, {
      blocks: [
        { label: 'Suprimentos hoje', value: moneyBR(c.suprimentosHoje || 0) },
        { label: 'Sangrias hoje', value: moneyBR(c.sangriasHoje || 0) },
        { label: 'Fechamentos hoje', value: String(c.fechamentosHoje || 0) }
      ],
      actions: [{ label: 'Abrir fechamento de caixa', route: 'vendas-conferencia-caixa' }, { label: 'Abrir PDV', href: 'pdv.html' }]
    });
  }

  if (has('inativo', 'inativos', 'sem comprar', 'nao compra', 'não compra', 'sumido', 'parado')) {
    const ina = snap.clientesInativos || { quantidade: 0, nomes: [] };
    const lista = (ina.nomes || []).length ? ` Exemplos: ${ina.nomes.join(', ')}${ina.quantidade > ina.nomes.length ? '...' : ''}.` : '';
    return reply(`Há ${ina.quantidade} cliente(s) cadastrado(s) sem compras registradas nos últimos 60 dias.${lista}`, {
      blocks: [
        { label: 'Clientes inativos', value: String(ina.quantidade), sub: 'sem compras em 60 dias' },
        { label: 'Clientes cadastrados', value: String(snap.cadastros.clientes) }
      ],
      actions: [{ label: 'Abrir Clientes', route: 'clientes' }]
    });
  }

  if (has('margem', 'lucro', 'rentabilidade', 'custo')) {
    const m = snap.margem || { receitaMes: 0, custoMes: 0, lucroMes: 0, margemPct: 0 };
    return reply(`Margem estimada do mês: receita ${moneyBR(m.receitaMes)}, custo dos produtos vendidos ${moneyBR(m.custoMes)}, lucro bruto ${moneyBR(m.lucroMes)} (margem ${m.margemPct}%). O cálculo usa o campo "custo" cadastrado em cada produto do ERP.`, {
      blocks: [
        { label: 'Receita do mês', value: moneyBR(m.receitaMes) },
        { label: 'Lucro bruto', value: moneyBR(m.lucroMes), sub: `margem ${m.margemPct}%` },
        { label: 'Custo dos produtos', value: moneyBR(m.custoMes) }
      ],
      actions: [{ label: 'Abrir Início', route: 'inicio' }, { label: 'Abrir Produtos', route: 'produtos' }]
    });
  }

  if (has('suporte', 'ajuda tecnica', 'ajuda técnica', 'chamado', 'problema', 'nao funciona', 'não funciona', 'erro')) {
    return reply('Suporte Daggo: descreva o que aconteceu com o máximo de detalhes (tela, mensagem de erro e horário). Enquanto isso, verifique se o servidor local está rodando, se o token de administrador está configurado e tente recarregar a página (Ctrl+F5). Você também pode abrir o suporte pelo botão "Suporte" no topo do ERP ou no ícone da Daggo IA.', {
      blocks: [
        { label: 'Servidor', value: storeInfo().type === 'redis' ? 'Redis' : 'Arquivo local' },
        { label: 'Administrador', value: VIDEOS_ADMIN_TOKEN ? 'Configurado' : 'Token pendente' },
        { label: 'IA externa', value: snap.iaExternaConfigurada ? 'Configurada' : 'Modo local' }
      ],
      actions: [{ label: 'Configurações gerais', route: 'config-gerais' }, { label: 'Verificar sistema', route: 'inicio' }]
    });
  }

  if (has('catalogo digital', 'catálogo digital', 'loja online', 'pedidos do catalogo', 'pedido do catalogo')) {
    const co = snap.catalogOrders || { total: 0, novos: 0 };
    return reply(`Pedidos recebidos pelo catálogo digital: ${co.total} no total, ${co.novos} novo(s) aguardando preparo.`, {
      blocks: [
        { label: 'Pedidos do catálogo', value: String(co.total) },
        { label: 'Novos', value: String(co.novos) }
      ],
      actions: [{ label: 'Monitor de pedidos', route: 'catalogo-monitor' }, { label: 'Configurar catálogo', route: 'catalogo-config' }]
    });
  }

  if (has('financeiro', 'caixa', 'dinheiro', 'saldo', 'fluxo')) {
    const r = snap.contasAReceber; const p = snap.contasAPagar || {totalAberto:0,totalVencido:0,abertas:0};
    return reply(`Financeiro: a receber em aberto ${moneyBR(r.totalAberto||0)} (${r.abertas} conta(s), ${r.vencidas} vencida(s)); a pagar em aberto ${moneyBR(p.totalAberto||0)} (${p.abertas} conta(s)).`, {
      blocks: [
        { label: 'A receber', value: moneyBR(r.totalAberto||0) },
        { label: 'A pagar', value: moneyBR(p.totalAberto||0) }
      ],
      actions: [{ label: 'Contas a receber', route: 'fin-receber' }, { label: 'Contas a pagar', route: 'fin-pagar' }]
    });
  }

  if (has('nota', 'fiscal', 'nfc-e', 'nfce', 'documento', 'nfe')) {
    const d = snap.documentosFiscais;
    return reply(`Documentos fiscais registrados localmente: ${d.total}, pendentes: ${d.pendentes} (envio à SEFAZ depende de certificado/configuração).`, {
      actions: [{ label: 'Documentos fiscais', route: 'vendas-documentos-fiscais' }]
    });
  }

  if (has('compra', 'compras', 'pedido de compra')) {
    return reply(`Compras registradas: ${(snap.compras||{}).total || 0}.`, {
      actions: [{ label: 'Abrir compras/pedidos', route: 'estoque-entrada-notas' }]
    });
  }

  if (has('orcamento', 'orçamento', 'orcamentos')) {
    return reply(`Orçamentos registrados: ${(snap.orcamentos||{}).total || 0}.`, {
      actions: [{ label: 'Abrir orçamentos', route: 'vendas-orcamentos' }]
    });
  }

  if (has('servidor', 'config', 'status', 'offline', 'atualizacao', 'versao', 'versão', 'sistema')) {
    return reply(`Servidor ativo. Armazenamento: ${storeInfo().type === 'redis' ? 'Redis' : 'arquivo local no PC'}. Empresa: ${snap.empresa}. IA externa: ${snap.iaExternaConfigurada ? 'configurada' : 'não configurada (modo local)'}.`, {
      actions: [{ label: 'Configurações gerais', route: 'config-gerais' }]
    });
  }

  if (has('top', 'melhor', 'ranking', 'mais vendido', 'mais vendidos')) {
    const top = snap.topProdutosMes.length
      ? snap.topProdutosMes.map((p) => `${p.nome} (${p.qtd})`).join(', ')
      : 'sem vendas no mês ainda';
    return reply(`Produtos mais vendidos no mês: ${top}.`, {
      actions: [{ label: 'Relatório de vendas', route: 'vendas-relacao' }]
    });
  }

  if (has('ultima venda', 'última venda', 'ultimas vendas', 'últimas vendas', 'vendeu agora')) {
    const last = (snap.ultimasVendas || [])[0];
    if (!last) return reply('Ainda não há vendas registradas.');
    const lines = (snap.ultimasVendas||[]).map(v => `${v.data} - ${v.cliente}: ${moneyBR(v.total)} (${v.pagamento||'—'})`).join('\n');
    return reply(`Últimas vendas:\n${lines}`, { actions: [{ label: 'Ver vendas', route: 'vendas-relacao' }] });
  }

  return reply(`Posso te ajudar com o dia a dia do ERP. Pergunte por exemplo: "vendas de hoje", "vendas do mês", "estoque baixo", "contas a receber vencidas", "contas a pagar", "fechamento de caixa", "clientes inativos", "margem de lucro", "entregas em rota", "produtos mais vendidos", "pedidos do catálogo", "últimas vendas", "resumo do dia" ou "suporte".`);
};

// ---------- Daggo IA: chamada opcional a IA externa (API compatível com Anthropic) ----------
const callExternalAssistant = async (message, snap, auth, history) => {
  if (!AI_API_KEY) return null;
  const system = [
    'Você é a Daggo IA, assistente do ERP Daggo (gestão de vendas, estoque, financeiro, entregas e catálogo digital).',
    'Responda sempre em português do Brasil, de forma objetiva e curta (até 4 frases).',
    'Use apenas os números e fatos do contexto JSON abaixo; se o dado não existir, diga que não encontrou no sistema.',
    `Perfil do usuário: ${auth.role}${auth.name ? ' (' + auth.name + ')' : ''}.`,
    'Contexto do sistema (JSON):',
    JSON.stringify(snap)
  ].join('\n');
  const hist = Array.isArray(history) ? history.slice(-8).map((h) => ({
    role: h?.role === 'assistant' ? 'assistant' : 'user',
    content: String(h?.content || h?.text || '').slice(0, 2000)
  })).filter((h) => h.content) : [];
  const body = {
    model: AI_MODEL || 'claude-3-5-haiku-latest',
    max_tokens: 600,
    system,
    messages: [...hist, { role: 'user', content: String(message || '').slice(0, 2000) }]
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const base = String(AI_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, '');
    const res = await fetch(`${base}/v1/messages`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': AI_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(body)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = Array.isArray(data?.content)
      ? data.content.map((c) => (typeof c === 'string' ? c : String(c?.text || ''))).join('').trim()
      : String(data?.text || data?.completion || '').trim();
    if (!text) return null;
    return text;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const handleAssistantChat = async (req, body) => {
  const auth = await authorizeAssistant(req);
  const rawMessage = String(body?.message || '').trim();
  if (!rawMessage) throw new HttpError(400, 'Informe a mensagem.');
  if (rawMessage.length > 2000) throw new HttpError(400, 'Mensagem muito longa (máximo 2000 caracteres).');
  const snap = await assistantSnapshot(auth);
  const local = localAssistantReply(rawMessage, snap, auth);
  let payload = { ...local, source: 'local' };
  if (AI_API_KEY) {
    const external = await callExternalAssistant(rawMessage, snap, auth, body?.history);
    if (external) {
      payload = { ...local, source: 'ia', text: external, note: 'Respondido com IA externa usando os dados atuais do sistema.' };
    } else {
      payload = { ...local, note: 'IA externa indisponível no momento; respondido pela base local.' };
    }
  }
  return { ok: true, ...payload };
};

const driverSaleSummary = (sale) => {
  if (!sale) return null;
  const items = Array.isArray(sale.itens) ? sale.itens : (Array.isArray(sale.items) ? sale.items : []);
  return {
    id: String(sale.id || ''),
    criadoEm: String(sale.criadoEm || ''),
    total: Number(sale.total) || 0,
    subtotal: sale.subtotal === undefined ? null : Number(sale.subtotal) || 0,
    desconto: Number(sale.desconto) || 0,
    frete: Number(sale.frete) || 0,
    pagamento: String(sale.pagamento || ''),
    valorRecebido: Number(sale.valorRecebido) || 0,
    troco: Number(sale.troco) || 0,
    observacao: String(sale.observacao || ''),
    status: String(sale.status || ''),
    itens: items.map((it) => ({
      code: String(it?.code || it?.codigo || ''),
      nome: String(it?.nome || it?.name || it?.descricao || 'Item'),
      qtd: Number(it?.qtd ?? it?.quantidade) || 0,
      precoUnit: Number(it?.precoUnit ?? it?.preco) || 0,
      subtotal: Number(it?.subtotal) || 0
    }))
  };
};

const driverDeliveryView = (delivery, sale, docs) => ({
  id: String(delivery.id || ''),
  saleId: String(delivery.saleId || ''),
  customer: String(delivery.customer || delivery.customerName || '').trim() || 'Cliente',
  phone: String(delivery.phone || '').trim(),
  address: String(delivery.address || '').trim(),
  street: String(delivery.street || '').trim(),
  city: String(delivery.city || '').trim(),
  cep: String(delivery.cep || '').trim(),
  neighborhood: String(delivery.neighborhood || '').trim(),
  note: String(delivery.note || '').trim(),
  status: normalizeDriverStatus(delivery.status),
  createdAt: String(delivery.createdAt || ''),
  startedAt: String(delivery.startedAt || ''),
  deliveredAt: String(delivery.deliveredAt || ''),
  destination: deliveryDestinationText(delivery),
  googleAddress: googleAddressText(delivery),
  sale: driverSaleSummary(sale),
  fiscalDocs: (Array.isArray(docs) ? docs : []).map((doc) => ({
    id: String(doc.id || ''),
    kind: String(doc.kind || 'Documento fiscal'),
    number: String(doc.number || ''),
    series: String(doc.series || ''),
    date: String(doc.date || ''),
    status: String(doc.status || ''),
    total: Number(doc.total) || 0,
    note: String(doc.note || '')
  }))
});

const buildDriverData = async () => {
  const [erp, sales, customers] = await Promise.all([getErp(), getSales(), getCustomers()]);
  const salesById = new Map((Array.isArray(sales) ? sales : []).map((s) => [String(s?.id || ''), s]));
  const docsBySale = new Map();
  for (const doc of (Array.isArray(erp.fiscalDocs) ? erp.fiscalDocs : [])) {
    const key = String(doc?.saleId || '');
    if (!key) continue;
    if (!docsBySale.has(key)) docsBySale.set(key, []);
    docsBySale.get(key).push(doc);
  }
  const deliveries = enrichDeliveries(erp.deliveries, customers)
    .filter((d) => normalizeDriverStatus(d.status) !== 'finalizada')
    .map((d) => {
      const saleId = String(d.saleId || '');
      return driverDeliveryView(d, salesById.get(saleId), docsBySale.get(saleId) || []);
    });
  return {
    ok: true,
    company: {
      name: String(erp.generalConfig?.companyName || 'Daggo Química').trim() || 'Daggo Química'
    },
    origin: {
      address: String(erp.generalConfig?.factoryAddress || '').trim()
    },
    deliveries,
    generatedAt: new Date().toISOString()
  };
};

const haversineMeters = (a, b) => {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const lat1 = rad(a.lat);
  const lat2 = rad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

const orderStopsGreedy = (origin, stops) => {
  const left = stops.slice();
  const ordered = [];
  let current = origin;
  while (left.length) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < left.length; i += 1) {
      const dist = haversineMeters(current, left[i]);
      if (dist < bestDist) { bestDist = dist; bestIdx = i; }
    }
    const [next] = left.splice(bestIdx, 1);
    ordered.push(next);
    current = next;
  }
  return ordered;
};

const fetchOsrm = async (servicePath, timeoutMs = 25000) => {
  let res;
  try {
    res = await fetchComTimeout(`https://router.project-osrm.org${servicePath}`, {
      headers: {
        'User-Agent': 'DaggoEntregas/1.0 (roteiro de entregas; contato@dagogoquimica.com.br)',
        'Accept': 'application/json'
      }
    }, timeoutMs);
  } catch {
    throw new HttpError(502, 'Não foi possível calcular a rota agora. Verifique a internet do servidor e tente novamente.');
  }
  if (!res.ok) throw new HttpError(502, `Serviço de rotas indisponível (HTTP ${res.status}). Tente novamente em instantes.`);
  const data = await res.json().catch(() => null);
  if (!data || data.code !== 'Ok') throw new HttpError(422, 'Não foi possível calcular uma rota de carro para os endereços selecionados.');
  return data;
};

const optimizeDeliveryRoute = async (rawIds) => {
  const erp = await getErp();
  const origin = String(erp.generalConfig?.factoryAddress || '').trim();
  if (!origin) {
    throw new HttpError(400, 'Endereço da fábrica não configurado. Informe-o em Configurações → Configurações gerais do ERP.');
  }
  const customers = await getCustomers();
  const deliveries = enrichDeliveries(erp.deliveries, customers);
  const ids = [...new Set((Array.isArray(rawIds) ? rawIds : []).map((x) => String(x || '').trim()).filter(Boolean))];
  if (ids.length > 25) throw new HttpError(400, 'Selecione no máximo 25 entregas por rota.');

  let selected;
  if (ids.length) {
    const byId = new Map(deliveries.map((d) => [d.id, d]));
    const missing = ids.filter((id) => !byId.has(id));
    if (missing.length) throw new HttpError(404, 'Algumas entregas selecionadas não existem mais. Atualize a lista e tente novamente.');
    selected = ids.map((id) => byId.get(id));
    const finalized = selected.filter((d) => normalizeDriverStatus(d.status) === 'finalizada');
    if (finalized.length) {
      throw new HttpError(409, 'Entregas finalizadas não entram no cálculo da rota. Desmarque-as ou reabra a entrega no ERP.');
    }
  } else {
    selected = deliveries.filter((d) => normalizeDriverStatus(d.status) !== 'finalizada');
  }
  if (!selected.length) throw new HttpError(400, 'Nenhuma entrega ativa para montar a rota. Cadastre uma entrega no ERP.');

  const cacheKey = ['trip', origin, ...selected.map((d) => [d.id, d.address, d.city].map((x) => String(x || '')).join('~'))]
    .map(normalizePlaceKey)
    .join('|');
  const cached = routeCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 30 * 60 * 1000) return cached.data;

  const originPlace = await geocodePlace(withBrasil(origin));
  if (!originPlace) {
    throw new HttpError(404, 'Endereço da fábrica não encontrado no mapa. Revise o endereço em Configurações → Configurações gerais do ERP.');
  }

  const resolved = [];
  const skipped = [];
  for (const d of selected) {
    const destination = deliveryDestinationText(d);
    const match = destination ? await resolveDestinationPlace(destination, String(d.city || '').trim()) : null;
    if (!match) {
      skipped.push({
        deliveryId: d.id,
        customer: String(d.customer || '').trim() || 'Cliente',
        address: destination || 'Endereço não informado',
        reason: 'Endereço não localizado no mapa.'
      });
      continue;
    }
    const status = normalizeDriverStatus(d.status);
    resolved.push({
      deliveryId: d.id,
      customer: String(d.customer || '').trim() || 'Cliente',
      address: destination,
      googleAddress: googleAddressText(d),
      city: String(d.city || '').trim(),
      cep: String(d.cep || '').trim(),
      phone: String(d.phone || '').trim(),
      status,
      lat: match.place.lat,
      lon: match.place.lon,
      label: match.place.label,
      approximate: match.approximate || !String(d.address || '').trim()
    });
  }
  if (!resolved.length) {
    throw new HttpError(422, 'Não foi possível localizar no mapa o endereço de nenhuma das entregas selecionadas.');
  }

  const pointStr = (p) => `${Number(p.lon).toFixed(6)},${Number(p.lat).toFixed(6)}`;
  let orderedStops;
  let geometry;
  let distance;
  let duration;
  let legs = [];
  let optimizedBy = 'OSRM (melhor rota)';

  if (resolved.length === 1) {
    const data = await fetchOsrm(`/route/v1/driving/${pointStr(originPlace)};${pointStr(resolved[0])}?overview=full&geometries=geojson&steps=false&alternatives=false`);
    const route = data.routes?.[0];
    if (!route?.geometry?.coordinates?.length) throw new HttpError(422, 'Não foi possível traçar uma rota de carro para o endereço selecionado.');
    orderedStops = resolved;
    geometry = route.geometry;
    distance = route.distance;
    duration = route.duration;
    legs = Array.isArray(route.legs) ? route.legs : [];
  } else {
    const coords = [pointStr(originPlace), ...resolved.map(pointStr)].join(';');
    try {
      const data = await fetchOsrm(`/trip/v1/driving/${coords}?roundtrip=false&source=first&destination=any&steps=false&geometries=geojson&overview=full`);
      const trip = data.trips?.[0];
      const waypoints = Array.isArray(data.waypoints) ? data.waypoints : [];
      if (!trip?.geometry?.coordinates?.length || waypoints.length !== resolved.length + 1 || Number(waypoints[0]?.waypoint_index) !== 0) {
        throw new Error('Resposta de otimização inválida.');
      }
      const paired = resolved.map((stop, i) => ({ stop, wp: waypoints[i + 1] }));
      const idxs = paired.map(({ wp }) => Number(wp?.waypoint_index));
      if (paired.some(({ wp }) => Number(wp?.trips_index) !== 0) || idxs.some((n) => !Number.isInteger(n) || n < 1) || new Set(idxs).size !== resolved.length) {
        throw new Error('Ordem de paradas inválida.');
      }
      paired.sort((a, b) => Number(a.wp.waypoint_index) - Number(b.wp.waypoint_index));
      orderedStops = paired.map(({ stop }) => stop);
      geometry = trip.geometry;
      distance = trip.distance;
      duration = trip.duration;
      legs = Array.isArray(trip.legs) ? trip.legs : [];
    } catch (err) {
      console.warn('[rota entregador] otimização OSRM indisponível, usando proximidade:', err?.message || err);
      optimizedBy = 'Estimativa por proximidade (OSRM indisponível para otimizar)';
      orderedStops = orderStopsGreedy(originPlace, resolved);
      const fallbackCoords = [pointStr(originPlace), ...orderedStops.map(pointStr)].join(';');
      const data = await fetchOsrm(`/route/v1/driving/${fallbackCoords}?overview=full&geometries=geojson&steps=false&alternatives=false`);
      const route = data.routes?.[0];
      if (!route?.geometry?.coordinates?.length) throw new HttpError(422, 'Não foi possível traçar uma rota de carro para os endereços selecionados.');
      geometry = route.geometry;
      distance = route.distance;
      duration = route.duration;
      legs = Array.isArray(route.legs) ? route.legs : [];
    }
  }

  const stops = orderedStops.map((stop, i) => ({
    order: i + 1,
    deliveryId: stop.deliveryId,
    customer: stop.customer,
    address: stop.address,
    googleAddress: stop.googleAddress,
    city: stop.city,
    cep: stop.cep,
    phone: stop.phone,
    status: stop.status,
    lat: stop.lat,
    lon: stop.lon,
    label: stop.label,
    approximate: !!stop.approximate,
    legDistance: Number(legs?.[i]?.distance) || 0,
    legDuration: Number(legs?.[i]?.duration) || 0
  }));

  const data = {
    ok: true,
    provider: optimizedBy,
    origin: { query: origin, lat: originPlace.lat, lon: originPlace.lon, label: originPlace.label },
    geometry,
    distance: Number(distance) || 0,
    duration: Number(duration) || 0,
    stops,
    skipped,
    approximate: stops.some((s) => s.approximate),
    generatedAt: new Date().toISOString()
  };
  routeCache.set(cacheKey, { at: Date.now(), data });
  if (routeCache.size > ROUTE_CACHE_LIMIT) routeCache.delete(routeCache.keys().next().value);
  return data;
};

const driverDeliveryRoute = async (deliveryId) => {
  const id = String(deliveryId || '').trim();
  if (!id) throw new HttpError(400, 'Informe a entrega para calcular a rota.');
  const erp = await getErp();
  const rawDelivery = (Array.isArray(erp.deliveries) ? erp.deliveries : []).find((d) => d && d.id === id);
  if (!rawDelivery) throw new HttpError(404, 'Entrega não encontrada. Atualize a lista.');
  const delivery = enrichDelivery(rawDelivery, await getCustomers());
  const origin = String(erp.generalConfig?.factoryAddress || '').trim();
  if (!origin) throw new HttpError(400, 'Endereço da fábrica não configurado. Informe-o em Configurações → Configurações gerais do ERP.');
  const destination = deliveryDestinationText(delivery);
  if (!destination) throw new HttpError(400, 'Endereço de entrega não informado no cadastro da entrega.');
  const data = await resolveDeliveryRoute(origin, destination, String(delivery.city || '').trim());
  const out = { ...data, deliveryId: id };
  if (!String(delivery.address || '').trim()) {
    out.destination = { ...out.destination, approximate: true };
  }
  out.destination = { ...out.destination, googleAddress: googleAddressText(delivery) };
  return out;
};

let driverMutationQueue = Promise.resolve();
const queueDriverMutation = (task) => {
  const run = driverMutationQueue.then(task);
  driverMutationQueue = run.catch(() => {});
  return run;
};

const updateDriverDeliveryStatus = (id, action, { clientActionId = '', createdAt = '', driver = null } = {}) => queueDriverMutation(async () => {
  const cleanId = String(id || '').trim();
  const rawAction = String(action || '').trim().toLowerCase();
  const actions = {
    start: 'start', iniciar: 'start', em_rota: 'start',
    finish: 'finish', finalizar: 'finish', finalizada: 'finish', entregar: 'finish',
    reopen: 'reopen', reabrir: 'reopen', preparando: 'reopen'
  };
  const act = actions[rawAction];
  const cleanClientActionId = String(clientActionId || '').trim();
  if (cleanClientActionId && !/^[A-Za-z0-9_-]{8,100}$/.test(cleanClientActionId)) {
    throw new HttpError(400, 'Código da ação offline inválido.');
  }
  if (!cleanId) throw new HttpError(400, 'Informe a entrega.');
  if (!act) throw new HttpError(400, 'Ação inválida. Use start, finish ou reopen.');
  const erp = await getErp();
  const actionLog = Array.isArray(erp.driverActionLog) ? erp.driverActionLog : [];
  if (cleanClientActionId) {
    const previous = actionLog.find((item) => String(item?.id || '') === cleanClientActionId);
    if (previous) {
      if (String(previous.deliveryId || '') !== cleanId || String(previous.action || '') !== act) {
        throw new HttpError(409, 'Código da ação offline já usado para outra entrega/ação.');
      }
      return {
        ok: true,
        id: cleanId,
        action: act,
        status: normalizeDriverStatus(previous.status),
        startedAt: previous.startedAt || '',
        deliveredAt: previous.deliveredAt || '',
        clientActionId: cleanClientActionId,
        duplicate: true
      };
    }
  }
  const list = Array.isArray(erp.deliveries) ? erp.deliveries : [];
  const idx = list.findIndex((d) => d && d.id === cleanId);
  if (idx < 0) throw new HttpError(404, 'Entrega não encontrada. Atualize a lista.');
  const rec = { ...list[idx] };
  const current = normalizeDriverStatus(rec.status);
  const serverNow = new Date();
  const clientTime = new Date(createdAt);
  const now = (!Number.isNaN(clientTime.getTime())
    && clientTime.getTime() <= serverNow.getTime() + 5 * 60 * 1000
    && clientTime.getTime() >= serverNow.getTime() - 366 * 24 * 60 * 60 * 1000)
    ? clientTime.toISOString()
    : serverNow.toISOString();
  if (act === 'start') {
    if (current === 'finalizada') {
      throw new HttpError(409, 'Esta entrega já foi finalizada. Reabra a entrega antes de iniciar uma nova rota.');
    }
    rec.status = 'em_rota';
    rec.startedAt = rec.startedAt || now;
    rec.deliveredAt = '';
  } else if (act === 'finish') {
    if (current === 'preparando') throw new HttpError(409, 'Inicie a rota antes de finalizar a entrega.');
    if (current === 'em_rota') {
      rec.status = 'finalizada';
      rec.startedAt = rec.startedAt || now;
      rec.deliveredAt = now;
    }
  } else {
    rec.status = 'preparando';
    rec.startedAt = '';
    rec.deliveredAt = '';
  }
  if (driver && (driver.name || driver.id)) {
    rec.driverId = String(driver.id || rec.driverId || '').trim();
    rec.driverName = String(driver.name || rec.driverName || rec.driver || '').trim();
  }
  list[idx] = rec;
  erp.deliveries = list;
  if (cleanClientActionId) {
    erp.driverActionLog = [{
      id: cleanClientActionId,
      deliveryId: cleanId,
      action: act,
      status: normalizeDriverStatus(rec.status),
      startedAt: rec.startedAt || '',
      deliveredAt: rec.deliveredAt || '',
      createdAt: now,
      processedAt: serverNow.toISOString(),
      driverId: String(driver?.id || '')
    }, ...actionLog].slice(0, 5000);
  }
  await saveErp(erp);
  return {
    ok: true,
    id: cleanId,
    action: act,
    status: normalizeDriverStatus(rec.status),
    startedAt: rec.startedAt || '',
    deliveredAt: rec.deliveredAt || '',
    clientActionId: cleanClientActionId,
    duplicate: false
  };
});

const isSupportedVideoUrl = (url) => {
  const host = url.hostname.replace(/^www\./i, '').toLowerCase();
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0] || '';
    return /^[A-Za-z0-9_-]{11}$/.test(id);
  }
  if (['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)) {
    const id = /^\/watch\/?$/.test(url.pathname)
      ? (url.searchParams.get('v') || '')
      : (url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/)?.[1] || '');
    return /^[A-Za-z0-9_-]{11}$/.test(id);
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    return Boolean(url.pathname.match(/(?:^|\/)(?:video\/)?(\d{6,})/));
  }
  return /\.(mp4|webm|ogg|ogv|mov)$/i.test(url.pathname);
};

const handleSaveVideos = async (body) => {
  const raw = Array.isArray(body?.videos) ? body.videos : Array.isArray(body?.urls) ? body.urls : null;
  if (!raw) throw new HttpError(400, 'Envie a lista de vídeos (videos ou urls).');
  if (raw.length > 50) throw new HttpError(400, 'Limite de 50 vídeos.');

  const previous = await getVideos();
  const previousDates = new Map(
    previous.map((video) => [video.url, video.criadoEm]).filter(([, createdAt]) => createdAt)
  );
  const now = new Date().toISOString();
  const videos = [];
  const byUrl = new Map();
  for (const item of raw) {
    const isObject = Boolean(item && typeof item === 'object' && !Array.isArray(item));
    const url = (isObject ? String(item.url || '') : String(item || '')).trim();
    const titulo = (isObject ? String(item.titulo ?? item.title ?? '') : '').trim();
    const descricao = (isObject ? String(item.descricao ?? item.description ?? '') : '').trim();
    if (!url) continue;
    if (url.length > 500) throw new HttpError(400, 'URL de vídeo muito longa.');
    if (titulo.length > MAX_VIDEO_TITLE_LENGTH) {
      throw new HttpError(400, `Título do vídeo muito longo (máximo ${MAX_VIDEO_TITLE_LENGTH} caracteres).`);
    }
    if (descricao.length > MAX_VIDEO_DESCRIPTION_LENGTH) {
      throw new HttpError(400, `Descrição do vídeo muito longa (máximo ${MAX_VIDEO_DESCRIPTION_LENGTH} caracteres).`);
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new HttpError(400, `URL de vídeo inválida: ${url}`);
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new HttpError(400, 'Use apenas URLs http ou https para os vídeos.');
    }
    if (!isSupportedVideoUrl(parsed)) {
      throw new HttpError(400, `Link de vídeo não reconhecido: ${url}. Use YouTube, Vimeo ou arquivo direto (.mp4).`);
    }
    if (byUrl.has(url)) {
      const existing = byUrl.get(url);
      if (!existing.titulo && titulo) existing.titulo = titulo;
      if (!existing.descricao && descricao) existing.descricao = descricao;
      continue;
    }
    const video = { url, titulo, descricao, criadoEm: previousDates.get(url) || now };
    byUrl.set(url, video);
    videos.push(video);
  }

  await saveVideos(videos);
  return { videos };
};

// ---------- Fotos da galeria ----------
const PHOTO_DATA_URL = /^data:image\/(?:jpeg|png|webp|gif);base64,/i;
const BASE64_BODY = /^[A-Za-z0-9+/]+={0,2}$/;

const isSupportedPhotoUrl = (value) => {
  if (PHOTO_DATA_URL.test(value)) {
    const payload = value.slice(value.indexOf(',') + 1);
    return payload.length > 0 && payload.length % 4 === 0 && BASE64_BODY.test(payload);
  }
  try {
    const parsed = new URL(value);
    return ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    return false;
  }
};

const handleSavePhotos = async (body) => {
  const raw = Array.isArray(body?.photos) ? body.photos : Array.isArray(body?.fotos) ? body.fotos : null;
  if (!raw) throw new HttpError(400, 'Envie a lista de fotos (photos ou fotos).');

  const previous = await getPhotos();
  const previousDates = new Map(
    previous.map((photo) => [photo.url, photo.criadoEm]).filter(([, createdAt]) => createdAt)
  );
  const now = new Date().toISOString();
  const photos = [];
  const byUrl = new Set();
  const usedIds = new Set();
  for (const item of raw) {
    const isObject = Boolean(item && typeof item === 'object' && !Array.isArray(item));
    const url = String(isObject ? (item.url ?? item.src ?? '') : (item || '')).trim();
    const titulo = (isObject ? String(item.titulo ?? item.title ?? '') : '').trim();
    const descricao = (isObject ? String(item.descricao ?? item.legenda ?? item.caption ?? '') : '').trim();
    const rawGrupo = (isObject ? String(item.grupo ?? item.group ?? '') : '').trim();
    const grupo = PHOTO_GROUP_PATTERN.test(rawGrupo) ? rawGrupo : '';
    if (!url) continue;
    if (url.length > MAX_PHOTO_URL_LENGTH) {
      throw new HttpError(400, 'Imagem muito grande. Envie uma foto menor (até cerca de 600 KB).');
    }
    if (titulo.length > MAX_PHOTO_TITLE_LENGTH) {
      throw new HttpError(400, `Título da foto muito longo (máximo ${MAX_PHOTO_TITLE_LENGTH} caracteres).`);
    }
    if (descricao.length > MAX_PHOTO_DESCRIPTION_LENGTH) {
      throw new HttpError(400, `Descrição da foto muito longa (máximo ${MAX_PHOTO_DESCRIPTION_LENGTH} caracteres).`);
    }
    if (!isSupportedPhotoUrl(url)) {
      throw new HttpError(400, 'Foto inválida. Envie uma imagem JPG, PNG, WebP ou GIF ou use um link http(s) de imagem.');
    }
    if (byUrl.has(url)) continue;
    if (photos.length >= MAX_PHOTOS) throw new HttpError(400, `Limite de ${MAX_PHOTOS} fotos na galeria.`);

    let id = isObject ? String(item.id || '').trim() : '';
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || usedIds.has(id)) {
      do {
        id = `foto-${Date.now().toString(36)}-${randomInt(1000, 9999)}`;
      } while (usedIds.has(id));
    }
    usedIds.add(id);
    byUrl.add(url);
    photos.push({ id, url, titulo, descricao, grupo, criadoEm: previousDates.get(url) || now });
  }

  await savePhotos(photos);
  return { photos };
};

// ---------- Clientes (cadastro + pedidos) ----------
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cleanText = (value, max, label) => {
  const text = String(value ?? '').trim();
  if (text.length > max) throw new HttpError(400, `${label} muito longo (máximo ${max} caracteres).`);
  return text;
};

const parseCustomerProfile = (raw) => {
  const nome = cleanText(raw?.nome, 120, 'Nome');
  const email = cleanText(raw?.email, 160, 'E-mail').toLowerCase();
  const telefone = cleanText(raw?.telefone, 40, 'Telefone');
  const endereco = cleanText(raw?.endereco, 200, 'Endereço');
  const cidade = cleanText(raw?.cidade, 100, 'Cidade');
  const cpfCnpj = digitsOnly(raw?.cpfCnpj);
  if (nome.length < 3) throw new HttpError(400, 'Informe seu nome completo.');
  if (!EMAIL_PATTERN.test(email)) throw new HttpError(400, 'Informe um e-mail válido.');
  if (![11, 14].includes(cpfCnpj.length)) throw new HttpError(400, 'Informe um CPF ou CNPJ válido.');
  return { nome, email, telefone, cpfCnpj, endereco, cidade };
};

const upsertCustomer = async (profile, source = 'pedido') => {
  const email = String(profile?.email || '').trim().toLowerCase();
  if (!email) return null;
  const clean = {
    nome: String(profile.nome || '').trim(),
    email,
    telefone: String(profile.telefone || '').trim(),
    cpfCnpj: digitsOnly(profile.cpfCnpj),
    endereco: String(profile.endereco || '').trim(),
    cidade: String(profile.cidade || '').trim()
  };
  const customers = await getCustomers();
  const index = customers.findIndex((customer) => customer.email === email);
  const now = new Date().toISOString();
  if (index >= 0) {
    const existing = customers[index];
    const alreadyCombined = existing.origem === 'cadastro+pedido' || existing.origem === source;
    customers[index] = {
      ...existing,
      nome: clean.nome || existing.nome,
      telefone: clean.telefone || existing.telefone,
      cpfCnpj: clean.cpfCnpj || existing.cpfCnpj,
      endereco: clean.endereco || existing.endereco,
      cidade: clean.cidade || existing.cidade,
      origem: alreadyCombined ? existing.origem : 'cadastro+pedido',
      criadoEm: existing.criadoEm || now,
      atualizadoEm: now
    };
    await saveCustomers(customers);
    return customers[index];
  }
  const created = { ...clean, situacao: 'Pendente', origem: source, criadoEm: now, atualizadoEm: now };
  customers.push(created);
  await saveCustomers(customers);
  return created;
};

const normalizeCustomerStatus = (value, fallback = 'Ativo') => {
  const v = String(value ?? '').trim().toLowerCase();
  if (!v) return fallback;
  if (['pendente', 'pending'].includes(v)) return 'Pendente';
  if (['inativo', 'inactive'].includes(v)) return 'Inativo';
  if (['ativo', 'ativa', 'active'].includes(v)) return 'Ativo';
  return fallback;
};

const isValidCpf = (value) => {
  const d = digitsOnly(value);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(d[i]) * (10 - i);
  let dv1 = (sum * 10) % 11;
  if (dv1 === 10) dv1 = 0;
  if (dv1 !== Number(d[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(d[i]) * (11 - i);
  let dv2 = (sum * 10) % 11;
  if (dv2 === 10) dv2 = 0;
  return dv2 === Number(d[10]);
};

const isValidCnpj = (value) => {
  const d = digitsOnly(value);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const calc = (len) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * weights[i];
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
};

const validateCustomerDocument = (value) => {
  const doc = digitsOnly(value);
  if (doc.length === 11) return { type: 'CPF', digits: doc, valid: isValidCpf(doc) };
  if (doc.length === 14) return { type: 'CNPJ', digits: doc, valid: isValidCnpj(doc) };
  return { type: doc ? 'Documento' : '', digits: doc, valid: false };
};

const sanitizeCreditCheck = (value) => {
  if (!value || typeof value !== 'object') return null;
  const statusRaw = String(value.status || '').trim().toLowerCase();
  const status = statusRaw === 'ok' ? 'ok' : (statusRaw === 'restricao' ? 'restricao' : (statusRaw || 'ok'));
  return {
    status,
    provedor: String(value.provedor || '').trim().slice(0, 80),
    modo: String(value.modo || '').trim().slice(0, 20) || 'interno',
    resumo: String(value.resumo || '').trim().slice(0, 600),
    restricoes: Array.isArray(value.restricoes)
      ? value.restricoes.slice(0, 30).map((x) => String(x ?? '').trim().slice(0, 300)).filter(Boolean)
      : [],
    documento: digitsOnly(value.documento || '').slice(0, 20),
    consultadoEm: String(value.consultadoEm || '').trim().slice(0, 40)
  };
};

const normalizeCustomerRecord = (raw = {}, existing = null) => {
  const now = new Date().toISOString();
  const nome = cleanText(raw?.nome ?? existing?.nome ?? '', 120, 'Nome');
  const email = cleanText(raw?.email ?? existing?.email ?? '', 160, 'E-mail').toLowerCase();
  const telefone = cleanText(raw?.telefone ?? existing?.telefone ?? '', 40, 'Telefone');
  const cidade = cleanText(raw?.cidade ?? existing?.cidade ?? '', 100, 'Cidade');
  const cpfCnpj = digitsOnly(raw?.cpfCnpj ?? existing?.cpfCnpj ?? '');
  const observacao = cleanText(raw?.observacao ?? raw?.['observação'] ?? existing?.observacao ?? existing?.['observação'] ?? '', 500, 'Observação');
  const classificacao = cleanText(raw?.classificacao ?? existing?.classificacao ?? '', 80, 'Classificação');
  const limiteCreditRaw = Number(raw?.limiteCredito ?? existing?.limiteCredito ?? 0);
  const limiteCredito = Number.isFinite(limiteCreditRaw) ? Math.max(0, Math.round(limiteCreditRaw * 100) / 100) : 0;
  const toleranciaRaw = Number(raw?.toleranciaDias ?? existing?.toleranciaDias ?? 0);
  const toleranciaDias = Number.isFinite(toleranciaRaw) ? Math.max(0, Math.round(toleranciaRaw)) : 0;
  const bloqueado = raw?.bloqueado !== undefined ? raw.bloqueado === true || raw.bloqueado === 'true' || raw.bloqueado === '1' : Boolean(existing?.bloqueado);
  if (nome.length < 2) throw new HttpError(400, 'Informe o nome do cliente.');
  if (email && !EMAIL_PATTERN.test(email)) throw new HttpError(400, 'Informe um e-mail válido.');
  if (cpfCnpj && ![11, 14].includes(cpfCnpj.length)) throw new HttpError(400, 'Informe um CPF ou CNPJ válido.');

  // Campos extras (cadastro completo estilo Velo)
  const codigo = cleanText(raw?.codigo ?? raw?.cdigo ?? existing?.codigo ?? existing?.cdigo ?? '', 40, 'Código');
  const tipoCliente = cleanText(raw?.tipoCliente ?? existing?.tipoCliente ?? 'Pessoa física', 30, 'Tipo de cliente');
  const apelido = cleanText(raw?.apelido ?? existing?.apelido ?? '', 120, 'Apelido');
  const dataNascimento = cleanText(raw?.dataNascimento ?? existing?.dataNascimento ?? '', 20, 'Data de nascimento');
  const rg = cleanText(raw?.rg ?? existing?.rg ?? '', 30, 'RG');
  const inscricaoEstadual = cleanText(raw?.inscricaoEstadual ?? existing?.inscricaoEstadual ?? '', 40, 'Inscrição estadual');
  const tipoTel = cleanText(raw?.tipoTel ?? existing?.tipoTel ?? 'Celular', 30, 'Tipo tel.');
  const contato = cleanText(raw?.contato ?? existing?.contato ?? '', 120, 'Contato');
  const situacao = normalizeCustomerStatus(
    raw?.situacao ?? existing?.situacao,
    existing ? normalizeCustomerStatus(existing?.situacao, 'Ativo') : 'Pendente'
  );
  const consultaCredito = sanitizeCreditCheck(raw?.consultaCredito ?? existing?.consultaCredito ?? null);
  const ativadoEm = cleanText(raw?.ativadoEm ?? existing?.ativadoEm ?? '', 40, 'Ativado em');
  const tabelaPreco = cleanText(raw?.tabelaPreco ?? existing?.tabelaPreco ?? '', 80, 'Tabela de preços');
  const saldoRaw = Number(raw?.saldo ?? existing?.saldo ?? 0);
  const saldo = Number.isFinite(saldoRaw) ? Math.round(saldoRaw * 100) / 100 : 0;
  const cleanList = (val, prev, maxItems, mapFn) => {
    const src = Array.isArray(val) ? val : (Array.isArray(prev) ? prev : []);
    return src.slice(0, maxItems).map(mapFn).filter(Boolean);
  };
  const enderecos = cleanList(raw?.enderecos, existing?.enderecos, 20, (e) => {
    const o = {
      cep: cleanText(e?.cep, 15, 'CEP'), estado: cleanText(e?.estado, 40, 'Estado'), cidade: cleanText(e?.cidade, 100, 'Cidade'),
      endereco: cleanText(e?.endereco ?? e?.logradouro ?? '', 200, 'Endereço'), numero: cleanText(e?.numero ?? e?.nmero ?? '', 20, 'Número'),
      complemento: cleanText(e?.complemento, 120, 'Complemento'), bairro: cleanText(e?.bairro, 100, 'Bairro'), referencia: cleanText(e?.referencia, 200, 'Referência')
    };
    return (o.cep || o.endereco || o.cidade || o.bairro || o.numero) ? o : null;
  });
  const telefones = cleanList(raw?.telefones, existing?.telefones, 20, (t) => {
    const o = { tipo: cleanText(t?.tipo, 30, 'Tipo tel.'), numero: cleanText(t?.numero ?? t?.nmero ?? '', 40, 'Telefone'), contato: cleanText(t?.contato, 120, 'Contato') };
    return (o.numero || o.contato) ? o : null;
  });
  const emails = cleanList(raw?.emails, existing?.emails, 20, (e) => {
    const o = { email: cleanText(e?.email, 160, 'E-mail').toLowerCase(), contato: cleanText(e?.contato, 120, 'Contato') };
    return (o.email || o.contato) ? o : null;
  });
  const anotacoes = cleanList(raw?.anotacoes, existing?.anotacoes, 100, (a) => {
    const o = { texto: cleanText(a?.texto, 1000, 'Anotação'), data: cleanText(a?.data, 40, 'Data'), incluirNfe: !!a?.incluirNfe };
    return o.texto ? o : null;
  });
  // Endereço também fica espelhado em campos simples (usados pelo formulário e pelas entregas)
  const e0 = enderecos[0] || {};
  const endereco = cleanText(raw?.endereco ?? raw?.logradouro ?? e0.endereco ?? existing?.endereco ?? '', 200, 'Endereço');
  const cep = cleanText(raw?.cep ?? e0.cep ?? existing?.cep ?? '', 15, 'CEP');
  const estado = cleanText(raw?.estado ?? e0.estado ?? existing?.estado ?? '', 40, 'Estado');
  const numero = cleanText(raw?.numero ?? raw?.nmero ?? e0.numero ?? existing?.numero ?? existing?.nmero ?? '', 20, 'Número');
  const complemento = cleanText(raw?.complemento ?? e0.complemento ?? existing?.complemento ?? '', 120, 'Complemento');
  const bairro = cleanText(raw?.bairro ?? e0.bairro ?? existing?.bairro ?? '', 100, 'Bairro');
  const referencia = cleanText(raw?.referencia ?? e0.referencia ?? existing?.referencia ?? '', 200, 'Referência');
  const fornecedorProduto = !!(raw?.fornecedorProduto ?? existing?.fornecedorProduto);
  const fornecedorServico = !!(raw?.fornecedorServico ?? existing?.fornecedorServico);
  const fornecedorTransporte = !!(raw?.fornecedorTransporte ?? existing?.fornecedorTransporte);
  const funcionario = !!(raw?.funcionario ?? existing?.funcionario);

  return {
    nome, email, telefone, cpfCnpj, endereco, cidade, observacao,
    cep, estado, numero, complemento, bairro, referencia,
    classificacao, limiteCredito, toleranciaDias, bloqueado,
    origem: cleanText(raw?.origem ?? existing?.origem ?? 'pdv', 40, 'Origem') || 'pdv',
    criadoEm: existing?.criadoEm || now,
    atualizadoEm: now,
    codigo, tipoCliente, apelido, dataNascimento, rg, inscricaoEstadual, tipoTel, contato, situacao,
    consultaCredito, ativadoEm,
    tabelaPreco, saldo, enderecos, telefones, emails, anotacoes,
    fornecedorProduto, fornecedorServico, fornecedorTransporte, funcionario
  };
};

const handleCreateCustomer = async (body) => {
  const raw = body?.cliente && typeof body.cliente === 'object' ? body.cliente : body;
  const wantsStrict = Boolean(String(raw?.cpfCnpj || '').trim() || String(raw?.endereco || '').trim() || String(raw?.cidade || '').trim() || (String(raw?.email || '').trim() && String(raw?.origem || '') !== 'pdv'));
  if (wantsStrict) {
    const profile = parseCustomerProfile(raw || {});
    const customers = await getCustomers();
    const index = customers.findIndex((customer) => customer.email === profile.email);
    const now = new Date().toISOString();
    if (index >= 0) {
      const existing = customers[index];
      if (existing.origem === 'cadastro' || existing.origem === 'cadastro+pedido') {
        throw new HttpError(409, 'Já existe um cadastro com este e-mail.');
      }
      const extra = {
        classificacao: cleanText(raw?.classificacao ?? existing?.classificacao ?? '', 80, 'Classificação'),
        limiteCredito: Math.max(0, Number(raw?.limiteCredito ?? existing?.limiteCredito ?? 0) || 0),
        toleranciaDias: Math.max(0, Math.round(Number(raw?.toleranciaDias ?? existing?.toleranciaDias ?? 0) || 0)),
        bloqueado: raw?.bloqueado !== undefined ? (raw.bloqueado === true || raw.bloqueado === 'true' || raw.bloqueado === '1') : Boolean(existing?.bloqueado)
      };
      const updated = { ...existing, ...profile, ...extra, origem: 'cadastro+pedido', criadoEm: existing.criadoEm || now, atualizadoEm: now, observacao: cleanText(raw?.observacao ?? existing?.observacao, 500, 'Observação') };
      customers[index] = updated;
      await saveCustomers(customers);
      return { customer: updated, created: false };
    }
    const extra = {
      classificacao: cleanText(raw?.classificacao, 80, 'Classificação'),
      limiteCredito: Math.max(0, Number(raw?.limiteCredito) || 0),
      toleranciaDias: Math.max(0, Math.round(Number(raw?.toleranciaDias) || 0)),
      bloqueado: raw?.bloqueado === true || raw?.bloqueado === 'true' || raw?.bloqueado === '1'
    };
    const customer = { ...profile, ...extra, situacao: 'Pendente', origem: cleanText(raw?.origem, 40, 'Origem') || 'cadastro', criadoEm: now, atualizadoEm: now, observacao: cleanText(raw?.observacao, 500, 'Observação') };
    customers.push(customer);
    await saveCustomers(customers);
    return { customer, created: true };
  }

  // Cadastro rápido (PDV): nome + telefone/email opcionais
  const customers = await getCustomers();
  const nome = cleanText(raw?.nome, 120, 'Nome');
  const telefone = digitsOnly(raw?.telefone);
  const email = cleanText(raw?.email, 160, 'E-mail').toLowerCase();
  if (nome.length < 2) throw new HttpError(400, 'Informe o nome do cliente.');
  if (email && !EMAIL_PATTERN.test(email)) throw new HttpError(400, 'Informe um e-mail válido.');
  let index = -1;
  if (email) index = customers.findIndex((c) => c.email === email);
  if (index < 0 && telefone) index = customers.findIndex((c) => digitsOnly(c.telefone) === telefone && String(c.nome || '').trim().toLowerCase() === nome.toLowerCase());
  const now = new Date().toISOString();
  if (index >= 0) {
    const existing = customers[index];
    const updated = { ...existing, nome: nome || existing.nome, telefone: telefone || existing.telefone, email: email || existing.email, observacao: cleanText(raw?.observacao ?? existing?.observacao, 500, 'Observação'), atualizadoEm: now };
    customers[index] = updated;
    await saveCustomers(customers);
    return { customer: updated, created: false };
  }
  const customer = { nome, email, telefone, cpfCnpj: '', endereco: '', cidade: '', observacao: cleanText(raw?.observacao, 500, 'Observação'), classificacao: cleanText(raw?.classificacao, 80, 'Classificação'), limiteCredito: Math.max(0, Number(raw?.limiteCredito) || 0), toleranciaDias: Math.max(0, Math.round(Number(raw?.toleranciaDias) || 0)), bloqueado: raw?.bloqueado === true, situacao: 'Pendente', origem: cleanText(raw?.origem, 40, 'Origem') || 'pdv', criadoEm: now, atualizadoEm: now };
  customers.push(customer);
  await saveCustomers(customers);
  return { customer, created: true };
};

const handleUpsertCustomerAdmin = async (body) => {
  const raw = body?.cliente && typeof body.cliente === 'object' ? body.cliente : body;
  const customers = await getCustomers();
  const idEmail = cleanText(raw?.email, 160, 'E-mail').toLowerCase();
  const idPhone = digitsOnly(raw?.telefone);
  const idOriginalEmail = cleanText(raw?.originalEmail, 160, 'E-mail original').toLowerCase();
  const idOriginalPhone = digitsOnly(raw?.originalTelefone || '');
  const idOriginalName = cleanText(raw?.originalNome || '', 120, 'Nome original').trim().toLowerCase();
  let index = -1;
  if (idOriginalEmail) index = customers.findIndex((c) => c.email === idOriginalEmail);
  if (index < 0 && idEmail) index = customers.findIndex((c) => c.email === idEmail);
  if (index < 0 && idOriginalPhone) {
    index = customers.findIndex((c) => digitsOnly(c.telefone) === idOriginalPhone && (!idOriginalName || String(c.nome || '').trim().toLowerCase() === idOriginalName));
    if (index < 0) index = customers.findIndex((c) => digitsOnly(c.telefone) === idOriginalPhone);
  }
  if (index < 0 && idOriginalName) index = customers.findIndex((c) => String(c.nome || '').trim().toLowerCase() === idOriginalName);
  if (index < 0 && idPhone && String(raw?.nome || '').trim()) index = customers.findIndex((c) => digitsOnly(c.telefone) === idPhone && String(c.nome||'').trim().toLowerCase() === String(raw.nome).trim().toLowerCase());
  const existing = index >= 0 ? customers[index] : null;
  const rawForNormalize = raw && typeof raw === 'object' ? { ...raw } : {};
  // O PDV só cria clientes novos: se o cadastro já existir, não rebaixa um cliente ativo para Pendente.
  // Edições feitas pelo formulário do ERP enviam os campos "original*" e podem alterar a situação livremente.
  const isErpEditForm = Boolean(idOriginalEmail || idOriginalPhone || idOriginalName);
  if (existing && !isErpEditForm && String(raw?.origem || '').trim().toLowerCase() === 'pdv' && normalizeCustomerStatus(raw?.situacao, '') === 'Pendente') {
    rawForNormalize.situacao = normalizeCustomerStatus(existing?.situacao, 'Ativo');
  }
  const record = normalizeCustomerRecord(rawForNormalize, existing);
  if (index >= 0) customers[index] = { ...customers[index], ...record };
  else customers.push(record);
  await saveCustomers(customers);
  return { ok: true, customer: record, created: !existing };
};

const findCustomerIndexForAction = (customers, raw = {}) => {
  const list = Array.isArray(customers) ? customers : [];
  const key = cleanText(raw?.key ?? raw?.chave ?? '', 200, 'Cliente');
  const email = cleanText(raw?.email ?? '', 160, 'E-mail').toLowerCase();
  const phone = digitsOnly(raw?.telefone ?? raw?.phone ?? '');
  const nome = cleanText(raw?.nome ?? '', 120, 'Nome').trim().toLowerCase();
  if (key) {
    let index = list.findIndex((c) => String(c?.email || '') === key);
    if (index < 0) index = list.findIndex((c) => String(c?.telefone || '') === key);
    if (index < 0) index = list.findIndex((c) => String(c?.nome || '') === key);
    if (index < 0) index = list.findIndex((c) => [c?.email, c?.telefone, c?.nome].some((v) => String(v ?? '').trim().toLowerCase() === key.toLowerCase()));
    if (index >= 0) return index;
  }
  if (email) {
    const index = list.findIndex((c) => String(c?.email || '').toLowerCase() === email);
    if (index >= 0) return index;
  }
  if (phone) {
    const index = list.findIndex((c) => digitsOnly(c?.telefone || '') === phone);
    if (index >= 0) return index;
  }
  if (nome) {
    const index = list.findIndex((c) => String(c?.nome || '').trim().toLowerCase() === nome);
    if (index >= 0) return index;
  }
  return -1;
};

const normalizeTextKey = (value) => String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

const getCreditBureauConfig = (erp) => {
  const cfg = erp?.creditBureauConfig && typeof erp.creditBureauConfig === 'object' ? erp.creditBureauConfig : {};
  const providerRaw = String(CREDIT_BUREAU_PROVIDER || cfg.provider || '').trim().toLowerCase();
  const provider = providerRaw === 'serasa' ? 'serasa' : (providerRaw === 'spc' ? 'spc' : '');
  const endpoint = String(CREDIT_BUREAU_ENDPOINT || cfg.endpoint || '').trim();
  const token = String(CREDIT_BUREAU_TOKEN || cfg.token || '').trim();
  const enabled = CREDIT_BUREAU_ENDPOINT
    ? true
    : (cfg.enabled === true || cfg.enabled === 'true' || cfg.enabled === 1 || cfg.enabled === '1');
  return { enabled, provider, endpoint, token };
};

const creditProviderLabel = (provider) => (provider === 'serasa' ? 'Serasa Experian' : (provider === 'spc' ? 'SPC Brasil' : 'SPC / Serasa'));

const runInternalCreditAnalysis = async (customer, docInfo) => {
  const erp = await getErp();
  const restrictions = [];
  const checks = [];
  const addCheck = (label, ok, detail) => checks.push({ label, ok: !!ok, detail: String(detail || '') });

  addCheck(
    `Validação de ${docInfo.type || 'documento'}`,
    docInfo.valid,
    docInfo.valid ? 'Documento válido.' : 'CPF/CNPJ inválido ou não informado.'
  );
  if (!docInfo.valid) restrictions.push(`${docInfo.type || 'CPF/CNPJ'} inválido ou não informado.`);

  const notBlocked = !customer.bloqueado;
  addCheck('Bloqueio no cadastro', notBlocked, notBlocked ? 'Cliente não está bloqueado no cadastro.' : 'Cliente marcado como bloqueado por dívida vencida.');
  if (!notBlocked) restrictions.push('Cliente bloqueado por dívida vencida no cadastro.');

  const today = toSaoPauloDate(new Date());
  const nameKey = normalizeTextKey(customer.nome);
  const docDigits = digitsOnly(customer.cpfCnpj);
  const overdue = (Array.isArray(erp?.receivables) ? erp.receivables : []).filter((r) => {
    const status = String(r?.status || '').trim().toLowerCase();
    if (status === 'pago' || status === 'cancelado') return false;
    if (!r?.dueDate || String(r.dueDate) >= today) return false;
    const rDoc = digitsOnly(r?.cpfCnpj || r?.documento || '');
    if (docDigits && rDoc && rDoc === docDigits) return true;
    const rName = normalizeTextKey(r?.customer || r?.cliente || '');
    return Boolean(nameKey && rName && (rName === nameKey || rName.includes(nameKey) || nameKey.includes(rName)));
  });
  const noOverdue = overdue.length === 0;
  const overdueTotal = overdue.reduce((sum, r) => sum + (Number(r?.amount) || 0), 0);
  addCheck(
    'Contas a receber vencidas (interno)',
    noOverdue,
    noOverdue ? 'Nenhuma conta vencida em aberto.' : `${overdue.length} conta(s) vencida(s) em aberto (${overdueTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}).`
  );
  if (!noOverdue) restrictions.push(`${overdue.length} conta(s) a receber vencida(s) em aberto no ERP.`);

  const custName = customer.nome || 'Cliente';
  const ok = restrictions.length === 0;
  return {
    status: ok ? 'ok' : 'restricao',
    ok,
    provedor: 'Análise interna',
    modo: 'interno',
    resumo: ok
      ? 'Nenhuma restrição encontrada na análise rápida interna.'
      : `${restrictions.length} restrição(ões) encontrada(s) na análise rápida interna.`,
    restricoes: restrictions,
    checagens: checks,
    documento: docDigits,
    documentoLabel: docInfo.type || 'Documento',
    cliente: custName,
    consultadoEm: new Date().toISOString()
  };
};

const callExternalCreditBureau = async (cfg, customer, docInfo) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (cfg.token) {
      headers.Authorization = `Bearer ${cfg.token}`;
      headers['X-API-Key'] = cfg.token;
    }
    let res;
    try {
      res = await fetch(cfg.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          provider: cfg.provider || '',
          documento: docInfo.digits,
          tipoDocumento: docInfo.type,
          nome: customer.nome || '',
          dataNascimento: customer.dataNascimento || '',
          email: customer.email || '',
          telefone: customer.telefone || '',
          tipoCliente: customer.tipoCliente || '',
          clienteId: customer.codigo || customer.email || customer.telefone || customer.nome || ''
        }),
        signal: controller.signal
      });
    } catch (error) {
      if (error?.name === 'AbortError') throw new HttpError(504, 'Tempo esgotado ao consultar o provedor de crédito.');
      throw new HttpError(502, `Não foi possível consultar o provedor de crédito: ${error.message || 'falha de rede'}.`);
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* resposta não JSON */ }
    if (!res.ok) {
      const msg = data?.error || data?.message || data?.mensagem || `HTTP ${res.status}`;
      throw new HttpError(502, `Provedor de crédito retornou erro: ${msg}`);
    }
    if (!data || typeof data !== 'object') throw new HttpError(502, 'Resposta inválida do provedor de crédito.');

    const rawRestrictions = data.restricoes ?? data.restrictions ?? data.pendencias ?? data.pendências ?? data.registros ?? data.ocorrencias ?? data.ocorrências ?? data.debts ?? [];
    const restrictions = (Array.isArray(rawRestrictions) ? rawRestrictions : [rawRestrictions])
      .map((item) => {
        if (item == null || item === '') return '';
        if (typeof item === 'string') return item;
        if (typeof item === 'object') return String(item.descricao || item.descrição || item.message || item.mensagem || item.tipo || item.type || JSON.stringify(item));
        return String(item);
      })
      .map((x) => String(x).trim())
      .filter(Boolean);
    const statusRaw = normalizeTextKey(data.status ?? data.situacao ?? data.situação ?? data.result ?? data.resultado ?? '');
    const negativeStatus = /(restric|irregular|inadimpl|bloque|recus|negativ|reprov)/.test(statusRaw);
    const positiveStatus = /(regular|sem restric|nada consta|aprovado|limpo|ok|liberado)/.test(statusRaw);
    let ok = false;
    if (data.aprovado === false || data.restricao === true || data.hasRestrictions === true) ok = false;
    else if (data.aprovado === true || data.restricao === false) ok = restrictions.length === 0;
    else if (restrictions.length) ok = false;
    else if (negativeStatus) ok = false;
    else if (positiveStatus) ok = true;
    else if (data.score != null && !restrictions.length) ok = true;
    else throw new HttpError(502, 'Resposta do provedor de crédito não reconhecida (informe status/restrições).');

    const resumo = String(
      data.resumo ?? data.message ?? data.mensagem ?? data.descricao ?? data.descrição ??
      (ok ? 'Nenhuma restrição encontrada no provedor.' : (restrictions.length ? `${restrictions.length} restrição(ões) encontrada(s).` : 'Restrição encontrada no provedor.'))
    ).trim();
    return {
      status: ok ? 'ok' : 'restricao',
      ok,
      provedor: creditProviderLabel(cfg.provider),
      modo: 'externo',
      resumo,
      restricoes: restrictions,
      checagens: [
        { label: `Consulta ${creditProviderLabel(cfg.provider)}`, ok, detail: resumo },
        ...(data.score != null ? [{ label: 'Score', ok: true, detail: String(data.score) }] : [])
      ],
      documento: docInfo.digits,
      documentoLabel: docInfo.type || 'Documento',
      cliente: customer.nome || 'Cliente',
      consultadoEm: new Date().toISOString()
    };
  } finally {
    clearTimeout(timer);
  }
};

const handleCreditCheckCustomer = async (body) => {
  const raw = body?.cliente && typeof body.cliente === 'object' ? body.cliente : (body || {});
  const customers = await getCustomers();
  const index = findCustomerIndexForAction(customers, raw);
  if (index < 0) throw new HttpError(404, 'Cliente não encontrado.');
  const customer = customers[index];
  const docInfo = validateCustomerDocument(customer.cpfCnpj);
  if (!docInfo.digits) throw new HttpError(400, 'Informe o CPF/CNPJ do cliente antes de consultar.');
  const erp = await getErp();
  const cfg = getCreditBureauConfig(erp);
  let result;
  if (cfg.enabled && cfg.endpoint) {
    result = await callExternalCreditBureau(cfg, customer, docInfo);
  } else {
    result = await runInternalCreditAnalysis(customer, docInfo);
  }
  const now = new Date().toISOString();
  const consultaCredito = sanitizeCreditCheck({
    status: result.status,
    provedor: result.provedor,
    modo: result.modo,
    resumo: result.resumo,
    restricoes: result.restricoes,
    documento: result.documento,
    consultadoEm: now
  });
  const updated = { ...customer, consultaCredito, atualizadoEm: now };
  customers[index] = updated;
  await saveCustomers(customers);
  return { ok: true, customer: updated, result: { ...result, consultadoEm: now } };
};

const handleActivateCustomer = async (body) => {
  const raw = body?.cliente && typeof body.cliente === 'object' ? body.cliente : (body || {});
  const force = raw?.force === true || raw?.force === 'true' || raw?.force === 1 || raw?.force === '1';
  const customers = await getCustomers();
  const index = findCustomerIndexForAction(customers, raw);
  if (index < 0) throw new HttpError(404, 'Cliente não encontrado.');
  const customer = customers[index];
  const check = sanitizeCreditCheck(customer.consultaCredito);
  const consultaOk = !!(check && check.consultadoEm && check.status === 'ok');
  if (!force && !consultaOk) {
    throw new HttpError(400, 'Faça a consulta do cliente com resultado OK antes de ativar.');
  }
  const hasLimit = Object.prototype.hasOwnProperty.call(raw || {}, 'limiteCredito') && raw?.limiteCredito !== '' && raw?.limiteCredito != null;
  const limiteCredito = hasLimit
    ? Math.max(0, Number(raw.limiteCredito) || 0)
    : Math.max(0, Number(customer.limiteCredito) || 0);
  if (limiteCredito > 0 && !consultaOk) {
    throw new HttpError(400, 'Cliente com restrição ou sem consulta OK não pode receber limite de crédito. Libere com limite 0 (sem limite).');
  }
  const now = new Date().toISOString();
  const updated = { ...customer, situacao: 'Ativo', limiteCredito, ativadoEm: now, atualizadoEm: now };
  customers[index] = updated;
  await saveCustomers(customers);
  return { ok: true, customer: updated };
};

const handleReleaseCustomerCredit = async (body) => {
  const raw = body?.cliente && typeof body.cliente === 'object' ? body.cliente : (body || {});
  const customers = await getCustomers();
  const index = findCustomerIndexForAction(customers, raw);
  if (index < 0) throw new HttpError(404, 'Cliente não encontrado.');
  const customer = customers[index];
  const [sales, erp] = await Promise.all([getSales(), getErp()]);
  const history = customerSalesHistory(customer, sales);
  const today = toSaoPauloDate(new Date());
  const info = buildCustomerCreditRelease(customer, history, erp, today);
  if (!info.elegivel) {
    const detail = info.motivos.length ? info.motivos.join(' ') : 'O cliente ainda não cumpre os requisitos de crédito.';
    throw new HttpError(400, `Limite não liberado: ${detail}`);
  }
  const now = new Date().toISOString();
  const updated = {
    ...customer,
    limiteCredito: info.limiteLiberar,
    creditoLiberadoEm: now,
    creditoLiberadoValor: info.limiteLiberar,
    atualizadoEm: now
  };
  customers[index] = updated;
  await saveCustomers(customers);
  return { ok: true, customer: updated, creditoLiberacao: info };
};

const handleDeleteCustomerAdmin = async (body) => {
  const raw = body?.cliente && typeof body.cliente === 'object' ? body.cliente : (body || {});
  const key = cleanText(raw?.key, 200, 'Cliente');
  const email = cleanText(raw?.email, 160, 'E-mail').toLowerCase();
  const nome = cleanText(raw?.nome, 120, 'Nome');
  const customers = await getCustomers();
  let index = -1;
  if (key) index = customers.findIndex((c) => String(c.email || c.nome || '') === key);
  if (index < 0 && email) index = customers.findIndex((c) => String(c.email || '').toLowerCase() === email);
  if (index < 0 && nome) index = customers.findIndex((c) => String(c.nome || '').trim().toLowerCase() === nome.toLowerCase());
  if (index < 0) throw new HttpError(404, 'Cliente não encontrado.');
  const [removed] = customers.splice(index, 1);
  await saveCustomers(customers);
  return { ok: true, removed: { nome: removed?.nome || '', email: removed?.email || '' } };
};

const addMonthsYmd = (ymd, months) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const total = (mo - 1) + months;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const nd = Math.min(d, lastDay);
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
};

const monthsBetweenYmd = (fromYmd, toYmd) => {
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fromYmd || ''));
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(toYmd || ''));
  if (!a || !b) return 0;
  let months = (Number(b[1]) - Number(a[1])) * 12 + (Number(b[2]) - Number(a[2]));
  if (Number(b[3]) < Number(a[3])) months -= 1;
  return Math.max(0, months);
};

const customerSalesHistory = (customer, sales) => {
  const phone = digitsOnly(customer.telefone);
  return sales.filter((s) => {
    const sp = digitsOnly(s?.cliente?.telefone);
    const samePhone = phone && sp && phone === sp;
    const sameName = !phone && customer.nome && String(s?.cliente?.nome || '').trim().toLowerCase() === String(customer.nome).trim().toLowerCase();
    return samePhone || sameName;
  });
};

const buildCustomerCreditRelease = (customer, history, erp, today) => {
  const restrictions = [];
  if (customer.bloqueado) restrictions.push('Cliente bloqueado no cadastro.');
  const check = sanitizeCreditCheck(customer.consultaCredito);
  if (check && check.consultadoEm && check.status !== 'ok') {
    const detail = Array.isArray(check.restricoes) && check.restricoes.length
      ? check.restricoes.join(' ')
      : 'Consulta SPC/Serasa com restrição.';
    restrictions.push(detail);
  }

  const nameKey = normalizeTextKey(customer.nome);
  const docDigits = digitsOnly(customer.cpfCnpj);
  const overdue = (Array.isArray(erp?.receivables) ? erp.receivables : []).filter((r) => {
    const status = String(r?.status || '').trim().toLowerCase();
    if (status === 'pago' || status === 'cancelado') return false;
    if (!r?.dueDate || String(r.dueDate) >= today) return false;
    const rDoc = digitsOnly(r?.cpfCnpj || r?.documento || '');
    if (docDigits && rDoc && rDoc === docDigits) return true;
    const rName = normalizeTextKey(r?.customer || r?.cliente || '');
    return Boolean(nameKey && rName && (rName === nameKey || rName.includes(nameKey) || nameKey.includes(rName)));
  });
  if (overdue.length) restrictions.push(`${overdue.length} conta(s) a receber vencida(s) em aberto.`);

  const lateSales = history.filter((s) => {
    const status = String(s?.status || '').toLowerCase();
    if (/(atras|vencid|inadimpl)/.test(status)) return true;
    const due = String(s?.vencimento || s?.dueDate || s?.dataVencimento || '').slice(0, 10);
    return Boolean(due && due < today && !/(conclu|pago|receb|quitad|cancelad)/.test(status));
  });
  if (lateSales.length) restrictions.push(`${lateSales.length} venda(s) com pagamento em atraso.`);

  const dated = history
    .map((s) => {
      const raw = s?.criadoEm || s?.data || s?.createdAt;
      const date = raw ? new Date(raw) : null;
      const ymd = date && !Number.isNaN(date.getTime()) ? toSaoPauloDate(date) : '';
      return { sale: s, ymd };
    })
    .filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.ymd))
    .sort((a, b) => a.ymd.localeCompare(b.ymd));

  const firstDate = dated[0]?.ymd || '';
  const lastDate = dated[dated.length - 1]?.ymd || '';
  const monthsHistory = firstDate ? monthsBetweenYmd(firstDate, today) : 0;
  const eligibleDate = firstDate ? addMonthsYmd(firstDate, 3) : '';
  const tempoOk = Boolean(firstDate && eligibleDate && today >= eligibleDate);
  const total = Math.round(history.reduce((acc, s) => acc + (Number(s.total) || 0), 0) * 100) / 100;
  const quantidade = history.length;
  const monthsForAvg = Math.max(1, monthsHistory);
  const mediaMensal = Math.round((total / monthsForAvg) * 100) / 100;
  const limitePrevisto = total > 0 ? mediaMensal : 0;

  const motivos = [...restrictions];
  if (!quantidade) motivos.push('Cliente ainda não possui compras registradas.');
  else if (!tempoOk) motivos.push('Histórico de compras inferior a 3 meses.');
  const semAtraso = lateSales.length === 0 && overdue.length === 0;
  const elegivel = motivos.length === 0 && quantidade > 0 && tempoOk && semAtraso && limitePrevisto > 0;
  const temPrevisao = quantidade > 0 && Boolean(firstDate) && restrictions.length === 0 && lateSales.length === 0 && overdue.length === 0;
  const previsaoLiberacao = elegivel ? today : (temPrevisao && !tempoOk ? eligibleDate : (temPrevisao && tempoOk ? today : null));

  return {
    elegivel,
    limiteLiberar: elegivel ? limitePrevisto : 0,
    limitePrevisto,
    liberacaoEm: elegivel ? today : null,
    previsaoLiberacao: previsaoLiberacao || null,
    dataElegibilidade: eligibleDate || null,
    primeiraCompra: firstDate || null,
    ultimaCompra: lastDate || null,
    mesesCompras: monthsHistory,
    quantidadeCompras: quantidade,
    totalCompras: total,
    mediaMensal,
    restricoes: restrictions,
    motivos,
    semAtraso,
    regra: 'Mais de 3 meses de compras sem nenhum atraso e sem restrições.'
  };
};

const handleGetCustomers = async () => {
  const [customers, sales, erp, orders] = await Promise.all([getCustomers(), getSales(), getErp(), getOrders()]);
  const today = toSaoPauloDate(new Date());
  const enriched = customers.map((c) => {
    const history = customerSalesHistory(c, sales);
    const total = Math.round(history.reduce((acc, s) => acc + (Number(s.total) || 0), 0) * 100) / 100;
    const ordered = history.slice().sort((a, b) => String(b?.criadoEm || '').localeCompare(String(a?.criadoEm || '')));
    const last = ordered[0]?.criadoEm || null;
    const creditoLiberacao = buildCustomerCreditRelease(c, history, erp, today);
    const pedidosDoCliente = orders.filter(o => 
      String(o.email || o.cliente?.email || '').trim().toLowerCase() === String(c.email || '').trim().toLowerCase()
    ).map(formatOrderForAdmin).sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));

    const paidOrders = pedidosDoCliente.filter((order) => order.status === 'pago');
    const totalPago = paidOrders.reduce((sum, order) => sum + (order.pagoValor ?? (Number(order.total) || 0)), 0);

    return {
      ...c,
      historicoCompras: {
        quantidade: history.length,
        total,
        ultimaCompra: ordered[0]?.criadoEm || null,
        primeiraCompra: creditoLiberacao.primeiraCompra
      },
      creditoLiberacao,
      compras: ordered.slice(0, 20),
      pedidos: pedidosDoCliente,
      totalPedidos: pedidosDoCliente.length,
      pedidosPagos: paidOrders.length,
      totalPago: Math.round(totalPago * 100) / 100
    };
  });
  const summary = {
    totalClientes: enriched.length,
    clientesComPedidos: enriched.filter((c) => c.totalPedidos > 0).length,
    totalPedidos: enriched.reduce((sum, c) => sum + c.totalPedidos, 0),
    pedidosPagos: enriched.reduce((sum, c) => sum + c.pedidosPagos, 0),
    pedidosAguardando: enriched.reduce((sum, c) => sum + c.pedidos.filter((o) => o.status !== 'pago').length, 0),
    totalPago: Math.round(enriched.reduce((sum, c) => sum + c.totalPago, 0) * 100) / 100
  };
  return { customers: enriched, summary };
};

const normalizeDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const formatOrderForAdmin = (order) => {
  const itens = Object.entries(order.items || {}).flatMap(([codigo, rawQty]) => {
    const product = PRODUCTS[codigo];
    const unidades = Number(rawQty) || 0;
    if (!product) return [];
    return [{
      codigo,
      nome: product.name,
      unidades,
      caixas: unidades / product.unitsPerBox,
      precoUnitario: product.priceCents / 100,
      subtotal: Math.round(product.priceCents * unidades) / 100
    }];
  });
  const cliente = order.cliente || {};
  const paidValue = order.pagoValor !== null && order.pagoValor !== undefined && Number.isFinite(Number(order.pagoValor))
    ? Number(order.pagoValor)
    : null;
  return {
    id: order.id,
    status: order.status || 'aguardando',
    origem: order.origem || 'asaas',
    pagamento: order.pagamento || 'BOLETO',
    criadoEm: order.criadoEm || null,
    pagoEm: order.pagoEm || null,
    pagoValor: paidValue,
    total: Number(order.total) || 0,
    vencimento: order.boleto?.vencimento || null,
    invoiceUrl: order.boleto?.invoiceUrl || '',
    bankSlipUrl: order.boleto?.bankSlipUrl || '',
    paymentId: order.boleto?.paymentId || '',
    itens,
    entrega: {
      nome: cliente.nome || '',
      email: String(cliente.email || order.email || '').trim().toLowerCase(),
      telefone: cliente.telefone || '',
      endereco: cliente.endereco || '',
      cidade: cliente.cidade || '',
      cpfCnpj: digitsOnly(cliente.cpfCnpj)
    },
    avisos: {
      whatsappVendedor: order.whatsappVendedor?.sent === true,
      whatsappCliente: order.whatsappCliente?.sent === true,
      email: order.emailEnviado?.sent === true
    }
  };
};

const buildAdminCustomers = (customers, orders) => {
  const map = new Map();
  for (const customer of customers) {
    if (!customer.email) continue;
    map.set(customer.email, {
      nome: customer.nome || '',
      email: customer.email,
      telefone: customer.telefone || '',
      cpfCnpj: digitsOnly(customer.cpfCnpj),
      endereco: customer.endereco || '',
      cidade: customer.cidade || '',
      origem: customer.origem || 'cadastro',
      criadoEm: normalizeDate(customer.criadoEm) || new Date().toISOString(),
      atualizadoEm: normalizeDate(customer.atualizadoEm) || normalizeDate(customer.criadoEm) || new Date().toISOString(),
      pedidos: []
    });
  }

  for (const order of orders) {
    const email = String(order.email || order.cliente?.email || '').trim().toLowerCase();
    if (!email) continue;
    const data = order.cliente || {};
    let customer = map.get(email);
    if (!customer) {
      customer = {
        nome: data.nome || '',
        email,
        telefone: data.telefone || '',
        cpfCnpj: digitsOnly(data.cpfCnpj),
        endereco: data.endereco || '',
        cidade: data.cidade || '',
        origem: 'pedido',
        criadoEm: normalizeDate(order.criadoEm) || new Date().toISOString(),
        atualizadoEm: normalizeDate(order.criadoEm) || new Date().toISOString(),
        pedidos: []
      };
      map.set(email, customer);
    } else {
      if (!customer.nome && data.nome) customer.nome = data.nome;
      if (!customer.telefone && data.telefone) customer.telefone = data.telefone;
      if (!customer.cpfCnpj && data.cpfCnpj) customer.cpfCnpj = digitsOnly(data.cpfCnpj);
      if (!customer.endereco && data.endereco) customer.endereco = data.endereco;
      if (!customer.cidade && data.cidade) customer.cidade = data.cidade;
    }
    const orderDate = normalizeDate(order.criadoEm);
    if (orderDate && orderDate < customer.criadoEm) customer.criadoEm = orderDate;
    customer.pedidos.push(formatOrderForAdmin(order));
  }

  const list = [...map.values()].map((customer) => {
    customer.pedidos.sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
    const paidOrders = customer.pedidos.filter((order) => order.status === 'pago');
    const totalPago = paidOrders.reduce((sum, order) => sum + (order.pagoValor ?? (Number(order.total) || 0)), 0);
    return {
      ...customer,
      totalPedidos: customer.pedidos.length,
      pedidosPagos: paidOrders.length,
      totalPago: Math.round(totalPago * 100) / 100,
      ultimoPedidoEm: customer.pedidos[0]?.criadoEm || null
    };
  });

  list.sort((a, b) => {
    const aDate = a.ultimoPedidoEm || a.criadoEm;
    const bDate = b.ultimoPedidoEm || b.criadoEm;
    return String(bDate).localeCompare(String(aDate)) || a.nome.localeCompare(b.nome, 'pt-BR');
  });

  const summary = {
    totalClientes: list.length,
    clientesComPedidos: list.filter((customer) => customer.totalPedidos > 0).length,
    totalPedidos: list.reduce((sum, customer) => sum + customer.totalPedidos, 0),
    pedidosPagos: list.reduce((sum, customer) => sum + customer.pedidosPagos, 0),
    pedidosAguardando: list.reduce((sum, customer) => sum + customer.pedidos.filter((order) => order.status !== 'pago').length, 0),
    totalPago: Math.round(list.reduce((sum, customer) => sum + customer.totalPago, 0) * 100) / 100
  };

  return { customers: list, summary };
};

const handleCheckout = async (body) => {
  const cliente = body?.cliente || {};
  const nome = String(cliente.nome || '').trim();
  const email = String(cliente.email || '').trim().toLowerCase();
  const telefone = String(cliente.telefone || '').trim();
  const endereco = String(cliente.endereco || '').trim();
  const cidade = String(cliente.cidade || '').trim();
  const cpfCnpj = digitsOnly(cliente.cpfCnpj);
  const pagamento = String(body?.pagamento || body?.billingType || 'BOLETO').trim().toUpperCase();

  if (nome.length < 3) throw new HttpError(400, 'Informe seu nome completo.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Informe um e-mail válido.');
  if (![11, 14].includes(cpfCnpj.length)) throw new HttpError(400, 'Informe um CPF ou CNPJ válido para emitir o boleto.');
  if (!endereco) throw new HttpError(400, 'Informe seu endereço para entrega.');
  if (!['BOLETO', 'PIX'].includes(pagamento)) throw new HttpError(400, 'Forma de pagamento inválida. Escolha boleto ou PIX.');

  const items = {};
  let totalCents = 0;
  for (const [code, rawQty] of Object.entries(body?.items || {})) {
    const product = PRODUCTS[code];
    if (!product) throw new HttpError(400, `Produto inválido: ${code}.`);
    const qty = Number(rawQty);
    if (!Number.isInteger(qty) || qty <= 0 || qty % product.unitsPerBox !== 0) {
      throw new HttpError(400, `Quantidade inválida para ${product.name}: venda somente por caixa fechada (${product.unitsPerBox} unidades).`);
    }
    items[code] = qty;
    totalCents += product.priceCents * qty;
  }
  if (!Object.keys(items).length) throw new HttpError(400, 'Seu carrinho está vazio.');

  const id = `DG-${String(Date.now()).slice(-8)}${randomInt(10, 99)}`;
  const now = new Date();
  const dueDate = toSaoPauloDate(new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000));
  const total = totalCents / 100;

  const order = {
    id,
    email,
    items,
    total,
    criadoEm: now.toISOString(),
    status: 'aguardando',
    origem: 'asaas',
    pagamento,
    cliente: { nome, email, telefone, endereco, cidade, cpfCnpj },
    boleto: {
      linha: '',
      digits: '',
      nossoNumero: '',
      vencimento: new Date(`${dueDate}T12:00:00-03:00`).toISOString(),
      invoiceUrl: '',
      bankSlipUrl: '',
      paymentId: ''
    }
  };

  const customerId = await findOrCreateCustomer({ nome, email, cpfCnpj, telefone });
  const payment = await createPayment({
    customerId,
    billingType: pagamento,
    value: total,
    dueDate,
    description: `Pedido ${id} — Daggo Química`,
    externalReference: id
  });

  order.boleto = {
    ...order.boleto,
    invoiceUrl: payment.invoiceUrl || '',
    bankSlipUrl: payment.bankSlipUrl || '',
    paymentId: payment.id
  };
  order.asaasCustomerId = customerId;

  if (pagamento === 'PIX') {
    const qr = await getPixQrCode(payment.id);
    order.pix = {
      payload: qr.payload,
      encodedImage: qr.encodedImage,
      expirationDate: toIsoOr(qr.expirationDate, order.boleto.vencimento)
    };
  } else {
    const field = await getIdentificationField(payment.id);
    order.boleto = {
      ...order.boleto,
      linha: field.linha,
      digits: field.digits,
      nossoNumero: field.nossoNumero || payment.nossoNumero || ''
    };
  }

  await addOrder(order);
  try {
    await upsertCustomer({ ...order.cliente }, 'pedido');
  } catch (error) {
    console.error(`[clientes] falha ao salvar cliente do pedido ${id}: ${error.message}`);
  }
  console.log(`[checkout] pedido ${id} criado (${pagamento}) — ${total.toFixed(2)} — pagamento ${payment.id} (${ASAAS_ENV})`);
  return { order: sanitizeOrder(order) };
};

const handleGetOrder = async (id, url) => {
  let order = await getOrder(id);
  const email = String(url.searchParams.get('email') || '').trim().toLowerCase();
  if (!order || (email && order.email !== email)) throw new HttpError(404, 'Pedido não encontrado.');

  // Ainda aguardando? Confere direto no Asaas — assim o pedido é confirmado mesmo
  // se o webhook atrasar ou não estiver configurado (ex.: testes rodando local).
  if (order.status !== 'pago' && order.origem === 'asaas' && order.boleto?.paymentId) {
    const payment = await getPayment(order.boleto.paymentId);
    if (payment && PAID_STATUSES.has(payment.status)) {
      const result = await markOrderPaid(order.id, {
        event: `ASAAS_${payment.status}`,
        paymentDate: payment.paymentDate || payment.clientPaymentDate || payment.confirmedDate,
        value: payment.value
      });
      if (result?.order) order = result.order;
    }
  }
  return { order: sanitizeOrder(order) };
};

const parsePaidAt = (paymentDate) => {
  if (!paymentDate) return new Date().toISOString();
  const parsed = new Date(/^\d{4}-\d{2}-\d{2}$/.test(paymentDate) ? `${paymentDate}T12:00:00-03:00` : paymentDate);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
};

// Marca como pago e dispara os avisos (idempotente: não repete WhatsApp/e-mail).
const markOrderPaid = async (orderId, { event, paymentDate, value }) => {
  if (processingOrders.has(orderId)) return { busy: true, order: await getOrder(orderId), duplicate: true };
  processingOrders.add(orderId);
  try {
    const order = await getOrder(orderId);
    if (!order) return null;
    const alreadyPaid = order.status === 'pago';
    const updated = await updateOrder(order.id, {
      status: 'pago',
      pagoEm: alreadyPaid && order.pagoEm ? order.pagoEm : parsePaidAt(paymentDate),
      pagoValor: Number(value ?? order.pagoValor ?? order.total),
      asaasEvento: event
    });
    const patch = await notifyPaidOrder(updated);
    if (Object.keys(patch).length) await updateOrder(order.id, patch);
    const finalOrder = await getOrder(order.id);
    console.log(`[pagamento] ${event} — pedido ${order.id} ${alreadyPaid ? '(já pago, completando avisos)' : 'marcado como PAGO'}`);
    return { order: finalOrder, duplicate: alreadyPaid };
  } finally {
    processingOrders.delete(orderId);
  }
};

const notifyPaidOrder = async (order) => {
  const pagoEm = order.pagoEm || new Date().toISOString();
  const baseOrder = { ...order, status: 'pago', pagoEm };
  const patch = {};

  if (!order.whatsappVendedor?.sent) {
    try {
      const sent = await sendWhatsApp(SELLER_WHATSAPP, buildWhatsAppMessage(baseOrder));
      patch.whatsappVendedor = { sent: true, ...sent, para: SELLER_WHATSAPP, em: new Date().toISOString() };
    } catch (error) {
      patch.whatsappVendedor = { sent: false, erro: error.message, para: SELLER_WHATSAPP, em: new Date().toISOString() };
      console.error(`[webhook] falha ao avisar vendedor do pedido ${order.id}: ${error.message}`);
    }
  }

  if (!order.whatsappCliente?.sent) {
    const clientePhone = withCountryCode(order.cliente?.telefone);
    if (clientePhone.length < 12) {
      patch.whatsappCliente = { sent: false, erro: 'Telefone/WhatsApp do cliente não informado.', em: new Date().toISOString() };
    } else {
      try {
        const sent = await sendWhatsApp(clientePhone, buildCustomerThankYouMessage(baseOrder));
        patch.whatsappCliente = { sent: true, ...sent, para: clientePhone, em: new Date().toISOString() };
      } catch (error) {
        patch.whatsappCliente = { sent: false, erro: error.message, para: clientePhone, em: new Date().toISOString() };
        console.error(`[webhook] falha ao avisar cliente do pedido ${order.id}: ${error.message}`);
      }
    }
  }

  if (!order.emailEnviado?.sent && RESEND_API_KEY) {
    patch.emailEnviado = await sendConfirmationEmail(baseOrder);
  }

  return patch;
};

const handleAsaasWebhook = async (req, body) => {
  if (!ASAAS_WEBHOOK_TOKEN) throw new HttpError(503, 'ASAAS_WEBHOOK_TOKEN não configurado no servidor.');
  const receivedToken = String(req.headers['asaas-access-token'] || '');
  if (receivedToken !== ASAAS_WEBHOOK_TOKEN) throw new HttpError(401, 'Token do webhook inválido.');

  const event = String(body?.event || '');
  const payment = body?.payment || {};
  if (!PAID_EVENTS.has(event)) {
    return { received: true, ignored: event || 'evento-sem-tipo' };
  }

  const refId = String(payment.externalReference || '').trim();
  let order = refId ? await getOrder(refId) : null;
  if (!order && payment.id) {
    // fallback: procura pelo id da cobrança salvo no pedido (quando externalReference não veio)
    order = await findOrderByPaymentId(payment.id);
  }
  if (!order) {
    // Pode ser uma venda PDV (pré-venda) confirmada pelo Asaas
    try {
      const sales = await getSales();
      const sale = (Array.isArray(sales)?sales:[]).find((s) => String(s?.id||'') === refId) ||
                   (Array.isArray(sales)?sales:[]).find((s) => String(s?.charge?.paymentId||'') === String(payment.id||'')) ||
                   (Array.isArray(sales)?sales:[]).find((s) => Array.isArray(s?.charge?.charges) && s.charge.charges.some(c => String(c?.paymentId||'') === String(payment.id||'')));
      if (sale) {
        if (String(sale.status || '') === 'concluida') {
          return { received: true, saleId: sale.id, status: sale.status, duplicate: true };
        }
        const updated = await updateSale(sale.id, {
          status: 'concluida',
          fulfillmentStatus: 'liberado',
          paidAt: parsePaidAt(payment.paymentDate || payment.clientPaymentDate || payment.confirmedDate),
          paymentConfirmedValue: Number(payment.value) || Number(sale.total) || 0,
          paymentEvent: event
        });
        const finalSale = updated || sale;
        // aplica estoque (idempotente por note/stockAppliedAt)
        if (!finalSale.stockAppliedAt) {
          if (await applySaleStockToErp(finalSale)) {
            await updateSale(finalSale.id, { stockAppliedAt: new Date().toISOString() });
          }
        }
        // sincroniza pré-venda do ERP quando o pagamento é confirmado
        try {
          const erp = await getErp();
          const preSales = Array.isArray(erp.preSales) ? erp.preSales : [];
          let touched = false;
          for (const ps of preSales) {
            if (String(ps?.saleId || '') === String(finalSale.id)) {
              ps.status = 'faturada';
              ps.paidAt = finalSale.paidAt || finalSale.paymentConfirmedAt || new Date().toISOString();
              ps.paymentConfirmedAt = ps.paidAt;
              touched = true;
            }
          }
          if (touched) await saveErp(erp);
        } catch (err) {
          console.error('[webhook] falha ao atualizar pré-venda confirmada:', err?.message || err);
        }
        // cria entrega automaticamente se não existir
        try {
          const erp = await getErp();
          erp.deliveries = Array.isArray(erp.deliveries) ? erp.deliveries : [];
          const exists = erp.deliveries.some((d) => String(d.saleId || '') === String(finalSale.id));
          if (!exists) {
            const customerName = String(finalSale?.cliente?.nome || 'Cliente');
            const delivery = {
              id: `dlv-${Date.now().toString(36)}${Math.random().toString(36).slice(2,8)}`,
              saleId: finalSale.id,
              customer: customerName,
              customerName,
              phone: String(finalSale?.cliente?.telefone || ''),
              address: '',
              city: '',
              status: 'preparando',
              createdAt: new Date().toISOString(),
              origin: 'pdv-pagamento-confirmado',
              total: Number(finalSale.total) || 0,
              items: (Array.isArray(finalSale.itens)?finalSale.itens:[]).map(it => ({ name: it.nome, qty: it.qtd, code: it.code }))
            };
            try {
              Object.assign(delivery, enrichDelivery(delivery, await getCustomers()));
            } catch {}
            erp.deliveries.unshift(delivery);
            await updateSale(finalSale.id, { deliveryId: delivery.id });
            await saveErp(erp);
          }
        } catch (err) {
          console.error('[webhook] falha ao criar entrega da venda confirmada:', err?.message || err);
        }
        return { received: true, saleId: sale.id, status: 'concluida', duplicate: false };
      }
    } catch (err) {
      console.error('[webhook] falha ao confirmar venda PDV:', err?.message || err);
    }
    console.warn(`[webhook] ${event} recebido, mas pedido/venda não encontrado (externalReference=${refId || 'vazio'}, payment=${payment.id || '?'})`);
    return { received: true, ignored: 'pedido-nao-encontrado' };
  }

  const result = await markOrderPaid(order.id, {
    event,
    paymentDate: payment.paymentDate || payment.clientPaymentDate || payment.confirmedDate,
    value: payment.value
  });
  if (!result?.order) return { received: true, ignored: 'pedido-nao-encontrado' };
  const finalOrder = result.order;

  return {
    received: true,
    orderId: order.id,
    status: finalOrder.status,
    duplicate: result.duplicate === true,
    whatsappVendedor: finalOrder.whatsappVendedor?.sent === true,
    whatsappCliente: finalOrder.whatsappCliente?.sent === true,
    email: finalOrder.emailEnviado?.sent === true
  };
};

// ---------- Site estático (opcional: o mesmo servidor também publica o site) ----------
// ---------- PDV / Vendas ----------
const PAYMENT_METHODS = new Set([
  'dinheiro', 'pix', 'pix_m', 'pix_pos', 'cartao_credito', 'cartao_debito',
  'cheque', 'boleto', 'credito_loja', 'transferencia', 'vale', 'crediario', 'a_prazo', 'pontos', 'outro'
]);
const CASH_METHODS = new Set(['dinheiro']);

const salePaymentEntries = (sale) => {
  if (Array.isArray(sale?.pagamentos) && sale.pagamentos.length) {
    return sale.pagamentos
      .map((p) => ({ metodo: PAYMENT_METHODS.has(String(p?.metodo || '')) ? String(p.metodo) : (String(p?.metodo || '').trim() || 'outro'), valor: Math.round((Number(p?.valor) || 0) * 100) / 100 }))
      .filter((p) => p.valor > 0);
  }
  return [{ metodo: sale?.pagamento || 'outro', valor: Math.round((Number(sale?.total) || 0) * 100) / 100 }];
};

const normalizeMoney = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
};

const makeSaleId = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = String(randomInt(0, 100000)).padStart(5, '0');
  return `V${y}${m}${d}-${rand}`;
};

const handleGetCatalog = async () => {
  const produtos = await getProducts(PDV_CATALOG);
  return { produtos: produtos.filter((p) => p.active !== false) };
};

const handleGetProductsAdmin = async () => {
  const produtos = await getProducts(PDV_CATALOG);
  return { produtos };
};

const handleSaveProducts = async (body) => {
  const raw = Array.isArray(body?.produtos) ? body.produtos : null;
  if (!raw) throw new HttpError(400, 'Envie a lista de produtos (produtos).');
  if (raw.length > 2000) throw new HttpError(400, 'Muitos produtos.');
  const existing = await getProducts(PDV_CATALOG);
  const existingByCode = new Map(existing.map((p) => [String(p.code || '').toLowerCase(), p]));
  const cleaned = raw.map((item, index) => {
    const name = String(item?.name || item?.nome || '').trim();
    const code = String(item?.code || item?.codigo || '').trim() || `DG-${String(index + 1).padStart(3, '0')}`;
    const price = Number(item?.price ?? item?.preco);
    if (!name) return null;
    if (!Number.isFinite(price) || price < 0 || price > 999999) throw new HttpError(400, `Pre?o inv?lido para "${name}".`);
    const prev = existingByCode.get(code.toLowerCase()) || {};
    const image = String(item?.image ?? item?.imagem ?? prev.image ?? '').trim();
    const next = { ...prev, code, name, price: Math.round(price * 100) / 100, active: item?.active !== false };
    if (image) next.image = image; else delete next.image;
    return next;
  }).filter(Boolean);
  const seen = new Set();
  const deduped = [];
  for (const p of cleaned) {
    const key = p.code.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(p);
  }
  const saved = await saveProducts(deduped);
  return { ok: true, produtos: saved };
};

const handleUpsertProduct = async (body) => {
  const name = String(body?.name || body?.nome || '').trim();
  if (!name) throw new HttpError(400, 'Nome do produto é obrigatório.');
  const code = String(body?.code || body?.codigo || '').trim();
  const price = Number(body?.price ?? body?.preco);
  if (!Number.isFinite(price) || price < 0 || price > 999999) throw new HttpError(400, 'Preço inválido.');
  const products = await getProducts(PDV_CATALOG);
  const finalCode = code || `DG-${String(products.length + 1).padStart(3, '0')}`;
  const idx = products.findIndex((p) => p.code.toLowerCase() === finalCode.toLowerCase());
  const next = { code: finalCode, name, price: Math.round(price * 100) / 100, active: body?.active !== false };
  if (idx >= 0) products[idx] = { ...products[idx], ...next };
  else products.push(next);
  const saved = await saveProducts(products);
  return { ok: true, produto: next, produtos: saved };
};

const handleDashboard = async (url) => {
  const sales = await getSales();
  const now = new Date();
  const today = toSaoPauloDate(now);
  const days = Math.max(1, Math.min(90, Number(url.searchParams.get('days')) || 30));
  const fromDate = new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
  const from = toSaoPauloDate(fromDate);

  const inRange = sales.filter((s) => {
    const day = toSaoPauloDate(new Date(s.criadoEm));
    return day >= from && day <= today;
  });

  const byDayMap = new Map();
  for (const s of inRange) {
    const day = toSaoPauloDate(new Date(s.criadoEm));
    const prev = byDayMap.get(day) || { date: day, total: 0, quantidade: 0 };
    prev.total = Math.round((prev.total + (Number(s.total) || 0)) * 100) / 100;
    prev.quantidade += 1;
    byDayMap.set(day, prev);
  }
  const byDay = Array.from(byDayMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  const todaySales = sales.filter((s) => toSaoPauloDate(new Date(s.criadoEm)) === today);
  const sum = (arr) => Math.round(arr.reduce((acc, s) => acc + (Number(s.total) || 0), 0) * 100) / 100;

  const totalRange = sum(inRange);
  const totalToday = sum(todaySales);
  const ticketMedio = inRange.length ? Math.round((totalRange / inRange.length) * 100) / 100 : 0;

  const byPayment = {};
  for (const s of inRange) {
    for (const p of salePaymentEntries(s)) {
      byPayment[p.metodo] = Math.round(((byPayment[p.metodo] || 0) + p.valor) * 100) / 100;
    }
  }

  const productMap = new Map();
  for (const s of inRange) {
    for (const it of (s.itens || [])) {
      const key = (it.code || it.nome || 'item').toString();
      const prev = productMap.get(key) || { code: it.code || '', nome: it.nome || 'Item', qtd: 0, total: 0 };
      prev.qtd = Math.round((prev.qtd + (Number(it.qtd) || 0)) * 100) / 100;
      prev.total = Math.round((prev.total + (Number(it.subtotal) || 0)) * 100) / 100;
      productMap.set(key, prev);
    }
  }
  const topProdutos = Array.from(productMap.values()).sort((a, b) => b.total - a.total).slice(0, 8);

  return {
    periodo: { from, to: today, days },
    hoje: { total: totalToday, quantidade: todaySales.length },
    resumo: { total: totalRange, quantidade: inRange.length, ticketMedio },
    porPagamento: byPayment,
    porDia: byDay,
    topProdutos
  };
};

const handleCreateSale = async (body, { seller } = {}) => {
  const localId = String(body?.localId || '').trim();
  if (localId && !/^[A-Za-z0-9_-]{8,100}$/.test(localId)) {
    throw new HttpError(400, 'Código offline da venda inválido.');
  }
  const rawItens = Array.isArray(body?.itens) ? body.itens : [];
  if (rawItens.length === 0) throw new HttpError(400, 'Adicione pelo menos um item na venda.');
  if (rawItens.length > 200) throw new HttpError(400, 'Muitos itens na venda.');

  const itens = rawItens.map((item) => {
    const nome = String(item?.nome || '').trim();
    const code = String(item?.code || '').trim();
    const qtd = Number(item?.qtd);
    const precoUnit = normalizeMoney(item?.precoUnit);
    if (!nome) throw new HttpError(400, 'Item sem nome.');
    if (!Number.isFinite(qtd) || qtd <= 0 || qtd > 9999) throw new HttpError(400, `Quantidade inválida para "${nome}".`);
    if (precoUnit < 0 || precoUnit > 999999) throw new HttpError(400, `Preço inválido para "${nome}".`);
    const subtotal = Math.round(qtd * precoUnit * 100) / 100;
    return { code, nome, qtd, precoUnit, subtotal };
  });

  const subtotal = Math.round(itens.reduce((sum, it) => sum + it.subtotal, 0) * 100) / 100;
  const desconto = Math.min(subtotal, normalizeMoney(body?.desconto));
  const frete = normalizeMoney(body?.frete);
  if (frete > 999999) throw new HttpError(400, 'Valor de frete inválido.');
  const total = Math.round((subtotal - desconto + frete) * 100) / 100;

  const clienteNome = String(body?.cliente?.nome || body?.clienteNome || '').trim().slice(0, 120);
  const clienteTelefone = digitsOnly(body?.cliente?.telefone || body?.clienteTelefone || '').slice(0, 20);
  const observacao = String(body?.observacao || '').trim().slice(0, 500);
  const vendedor = seller ? seller.name : String(body?.vendedor || body?.seller || '').trim().slice(0, 80);
  const vendedorId = seller ? seller.id : '';
  const tabelaPreco = String(body?.tabelaPreco || '').trim().slice(0, 120);
  const caixa = String(body?.caixa || '').trim().slice(0, 80);

  // Pagamentos: lista (pagamento dividido) ou formato legado (pagamento + valorRecebido).
  const rawPays = Array.isArray(body?.pagamentos) ? body.pagamentos.slice(0, 12) : [];
  let pagamentos = [];
  let troco = 0;
  if (rawPays.length) {
    for (const raw of rawPays) {
      const metodo = PAYMENT_METHODS.has(String(raw?.metodo || '')) ? String(raw.metodo) : 'outro';
      const valor = normalizeMoney(raw?.valor);
      if (valor <= 0) continue;
      const parcelas = metodo === 'cartao_credito' || metodo === 'crediario' ? Math.min(24, Math.max(1, Math.round(Number(raw?.parcelas) || 1))) : 1;
      const recebido = CASH_METHODS.has(metodo) ? Math.max(valor, normalizeMoney(raw?.valorRecebido)) : valor;
      const trocoParcial = CASH_METHODS.has(metodo) ? Math.max(0, Math.round((recebido - valor) * 100) / 100) : 0;
      troco = Math.round((troco + trocoParcial) * 100) / 100;
      pagamentos.push({
        metodo,
        valor,
        parcelas,
        bandeira: String(raw?.bandeira || '').trim().slice(0, 30),
        autorizacao: String(raw?.autorizacao || '').trim().slice(0, 40),
        valorRecebido: Math.round(recebido * 100) / 100,
        troco: trocoParcial
      });
    }
    const pago = Math.round(pagamentos.reduce((sum, p) => sum + p.valor, 0) * 100) / 100;
    if (!pagamentos.length) throw new HttpError(400, 'Informe ao menos uma forma de pagamento.');
    if (Math.abs(pago - total) > 0.015) {
      throw new HttpError(400, pago < total ? 'O valor pago é menor que o total da venda.' : 'O valor pago é maior que o total da venda.');
    }
  } else {
    const pagamento = PAYMENT_METHODS.has(String(body?.pagamento || '')) ? String(body.pagamento) : 'dinheiro';
    const valorRecebido = CASH_METHODS.has(pagamento) ? normalizeMoney(body?.valorRecebido) : total;
    if (CASH_METHODS.has(pagamento) && valorRecebido < total) {
      throw new HttpError(400, 'Valor recebido em dinheiro é menor que o total.');
    }
    troco = CASH_METHODS.has(pagamento) ? Math.max(0, Math.round((valorRecebido - total) * 100) / 100) : 0;
    pagamentos = [{
      metodo: pagamento,
      valor: total,
      parcelas: pagamento === 'cartao_credito' || pagamento === 'crediario' ? Math.min(24, Math.max(1, Math.round(Number(body?.parcelas) || 1))) : 1,
      bandeira: '',
      autorizacao: '',
      valorRecebido: Math.round(valorRecebido * 100) / 100,
      troco
    }];
  }

  const principal = pagamentos.slice().sort((a, b) => b.valor - a.valor)[0];
  const pagamento = principal?.metodo || 'dinheiro';
  const temDinheiro = pagamentos.some((p) => CASH_METHODS.has(p.metodo));
  const valorRecebido = Math.round((temDinheiro
    ? pagamentos.reduce((sum, p) => sum + (CASH_METHODS.has(p.metodo) ? p.valorRecebido : p.valor), 0)
    : total) * 100) / 100;

  const serverNow = new Date();
  const clientCreatedAt = new Date(body?.criadoEm);
  const criadoEm = (!Number.isNaN(clientCreatedAt.getTime())
    && clientCreatedAt.getTime() <= serverNow.getTime() + 5 * 60 * 1000
    && clientCreatedAt.getTime() >= serverNow.getTime() - 366 * 24 * 60 * 60 * 1000)
    ? clientCreatedAt.toISOString()
    : serverNow.toISOString();
  const metodos = pagamentos.map((p) => String(p.metodo || ''));
  const hasPix = metodos.includes('pix') || metodos.includes('pix_m') || metodos.includes('pix_pos');
  const hasBoleto = metodos.includes('boleto');
  const hasPrazo = metodos.includes('a_prazo');
  const hasCrediario = metodos.includes('crediario');
  if (hasCrediario) {
    const crediarioTotal = Math.round(pagamentos.filter((p) => p.metodo === 'crediario').reduce((sum, p) => sum + (Number(p.valor) || 0), 0) * 100) / 100;
    const customers = await getCustomers();
    const phone = digitsOnly(clienteTelefone);
    const nameKey = normalizeTextKey(clienteNome);
    const list = Array.isArray(customers) ? customers : [];
    const found = (phone && list.find((c) => digitsOnly(c?.telefone || c?.phone || '') === phone))
      || (nameKey && list.find((c) => normalizeTextKey(c?.nome || c?.name || '') === nameKey))
      || null;
    const limit = Math.round((Number(found?.limiteCredito) || 0) * 100) / 100;
    if (!found || found.bloqueado) {
      throw new HttpError(400, 'Cliente sem limite de crédito. Não é possível vender no crediário para este cliente.');
    }
    if (limit <= 0) {
      throw new HttpError(400, 'Cliente sem limite de crédito. Não é possível vender no crediário para este cliente. Libere um limite de crédito no cadastro antes de vender.');
    }
    if (crediarioTotal > limit + 0.005) {
      throw new HttpError(400, `Limite de crédito insuficiente: limite disponível ${moneyBR(limit)}, valor no crediário ${moneyBR(crediarioTotal)}. Não é possível vender no crediário para este cliente.`);
    }
  }
  const parcelas = Math.max(1, Math.round(Number((pagamentos.find(p=>p.metodo==='crediario'||p.metodo==='a_prazo')||{}).parcelas || 1)));
  const prazoDias = Math.max(1, Math.round(Number((pagamentos.find(p=>p.metodo==='a_prazo')||{}).prazoDias || body?.prazoDias || 30)));
  // a_prazo agora gera 1 boleto (único) com prazo em dias
  const crediarioGeraBoleto = hasCrediario;
  const needsCharge = hasPix || hasBoleto || crediarioGeraBoleto || hasPrazo;
  const isPrazoOnly = false;
  const isCrediarioOnly = false;

  // Para boleto/pix/crediário/a prazo (boleto): pré-venda aguardando pagamento (só conclui via confirmação/webhook).
  let status = 'concluida';
  let fulfillmentStatus = 'concluida';
  if (needsCharge) { status = 'aguardando_pagamento'; fulfillmentStatus = 'aguardando_pagamento'; }

  const sale = {
    id: makeSaleId(),
    localId,
    criadoEm,
    itens,
    subtotal,
    desconto,
    frete,
    total,
    pagamento,
    pagamentos,
    valorRecebido,
    troco,
    cliente: { nome: clienteNome, telefone: clienteTelefone },
    vendedor,
    vendedorId,
    tabelaPreco,
    caixa,
    observacao,
    origem: 'pdv',
    status,
    fulfillmentStatus
  };

  // Cobrança Asaas (PIX/boleto/crediário parcelado) para a pré-venda
  let charge = null;
  const providedCharge = body?.charge && (body.charge.paymentId || Array.isArray(body.charge.charges)) ? body.charge : null;
  if (providedCharge) {
    charge = providedCharge;
    sale.charge = charge;
  } else if (needsCharge) {
    try {
      const billingType = hasPix ? 'PIX' : 'BOLETO';
      // tenta pegar dados completos do cliente cadastrado
      let clienteExtra = { nome: clienteNome, telefone: clienteTelefone, email: '', cpfCnpj: '', endereco: '', cidade: '' };
      try {
        const customers = await getCustomers();
        const tel = digitsOnly(clienteTelefone);
        const found = (Array.isArray(customers) ? customers : []).find((c) => tel && digitsOnly(c?.telefone || c?.phone || '') === tel) ||
                      (Array.isArray(customers) ? customers : []).find((c) => clienteNome && String(c?.nome || c?.name || '').trim().toLowerCase() === clienteNome.toLowerCase());
        if (found) {
          clienteExtra = {
            nome: String(found.nome || found.name || clienteNome).trim(),
            telefone: String(found.telefone || found.phone || clienteTelefone).trim(),
            email: String(found.email || '').trim(),
            cpfCnpj: digitsOnly(found.cpfCnpj || found.cpf || found.cnpj || found.document || found.documento || ''),
            endereco: String(found.endereco || found.address || found.logradouro || '').trim(),
            cidade: String(found.cidade || found.city || '').trim()
          };
        }
      } catch {}

      if (ASAAS_API_KEY && clienteExtra.cpfCnpj && [11,14].includes(clienteExtra.cpfCnpj.length)) {
        const customerId = await findOrCreateCustomer({ nome: clienteExtra.nome || clienteNome || 'Cliente PDV', email: clienteExtra.email || `${digitsOnly(clienteTelefone)||'cliente'}@daggo.local`, cpfCnpj: clienteExtra.cpfCnpj, telefone: clienteExtra.telefone || clienteTelefone });
        const nParcelas = (billingType === 'BOLETO' && hasCrediario) ? parcelas : 1;
        const valorParcela = Math.round((total / nParcelas) * 100) / 100;
        let acumulado = 0;
        const charges = [];
        for (let i = 0; i < nParcelas; i++) {
          const isLast = i === nParcelas - 1;
          const valor = isLast ? Math.round((total - acumulado) * 100) / 100 : valorParcela;
          acumulado = Math.round((acumulado + valor) * 100) / 100;
          const dueDays = hasPrazo ? prazoDias : (3 + i * 30);
          const dueDate = toSaoPauloDate(new Date(Date.now() + dueDays * 24 * 60 * 60 * 1000));
          const payment = await createPayment({
            customerId,
            billingType,
            value: valor,
            dueDate,
            description: `Venda ${sale.id} (${i+1}/${nParcelas}) — Daggo Química`,
            externalReference: sale.id
          });
          const entry = {
            provider: 'asaas',
            billingType,
            paymentId: payment.id,
            invoiceUrl: payment.invoiceUrl || '',
            bankSlipUrl: payment.bankSlipUrl || '',
            dueDate,
            installment: i + 1,
            installments: nParcelas,
            value: valor
          };
          if (billingType === 'PIX') {
            const qr = await getPixQrCode(payment.id);
            entry.pix = { payload: qr.payload || '', encodedImage: qr.encodedImage || '', expirationDate: toIsoOr(qr.expirationDate, '') };
          } else {
            const field = await getIdentificationField(payment.id);
            entry.boleto = { linha: field.linha || '', digits: field.digits || '', nossoNumero: field.nossoNumero || payment.nossoNumero || '' };
          }
          charges.push(entry);
        }
        // compat: primeiro como principal
        charge = { ...charges[0], charges, installments: nParcelas };
        sale.charge = charge;
        sale.asaasCustomerId = customerId;
      } else {
        sale.charge = { provider: 'asaas', billingType: hasPix ? 'PIX' : 'BOLETO', pending: true, reason: !(process.env.ASAAS_API_KEY || process.env.ASAAS_TOKEN) ? 'Asaas não configurado no servidor.' : 'CPF/CNPJ do cliente é obrigatório para gerar boleto/PIX. Complete o cadastro do cliente.' };
        sale.chargeError = sale.charge.reason;
      }
    } catch (err) {
      console.error('[pdv] falha ao gerar cobrança da venda:', err?.message || err);
      sale.charge = { provider: 'asaas', billingType: hasPix ? 'PIX' : 'BOLETO', pending: true, reason: err?.message || 'Falha ao gerar cobrança.' };
      sale.chargeError = sale.charge.reason;
    }
  }

  // A prazo aprovado: cria entrega automaticamente
  if (isPrazoOnly) {
    try {
      const erp = await getErp();
      erp.deliveries = Array.isArray(erp.deliveries) ? erp.deliveries : [];
      const delivery = {
        id: `dlv-${Date.now().toString(36)}${Math.random().toString(36).slice(2,8)}`,
        saleId: sale.id,
        customer: clienteNome || 'Cliente',
        customerName: clienteNome || 'Cliente',
        phone: clienteTelefone || '',
        address: '',
        city: '',
        status: 'preparando',
        createdAt: new Date().toISOString(),
        origin: 'pdv-a-prazo',
        total: total,
        items: itens.map(it => ({ name: it.nome, qty: it.qtd, code: it.code }))
      };
      // tenta preencher endereço do cliente
      try {
        Object.assign(delivery, enrichDelivery(delivery, await getCustomers()));
      } catch {}
      erp.deliveries.unshift(delivery);
      sale.deliveryId = delivery.id;
      await saveErp(erp);
    } catch (err) {
      console.error('[pdv] falha ao criar entrega automática (a prazo):', err?.message || err);
    }
  }

  // envio autom?tico WhatsApp do pedido (e cobran?a quando houver)
  let whatsapp = null;
  try {
    const waPhone = digitsOnly(clienteTelefone || '');
    if (waPhone && ZAPI_CHANNEL_ID && ZAPI_SECRET_KEY) {
      const items = (Array.isArray(itens) ? itens : []).slice(0, 20);
      const lines = items.map((it) => `- ${Number(it.qtd||0)}x ${it.nome} (R$ ${(Number(it.qtd||0)*Number(it.precoUnit||0)).toFixed(2).replace('.', ',')})`).join('\n');
      const base = `Ol?${clienteNome ? ' ' + clienteNome : ''}! Segue o seu pedido ${sale.id}.\n\n${lines}\n\nTotal: R$ ${Number(total).toFixed(2).replace('.', ',')}`;
      let msg = base;
      const ch = sale.charge || charge;
      if (ch && !ch.pending && ch.provider === 'asaas') {
        if (ch.billingType === 'PIX' && ch?.pix?.payload) msg = base + `\n\nPIX (copia e cola):\n${ch.pix.payload}`;
        else if (Array.isArray(ch.charges) && ch.charges.length > 1) msg = base + '\n\n' + ch.charges.map((c,i)=>{ const link=c.bankSlipUrl||c.invoiceUrl||''; const dig=c.boleto?.linha||c.boleto?.digits||''; return `Boleto ${i+1}/${ch.charges.length} (R$ ${Number(c.value||0).toFixed(2).replace('.',',')} - venc. ${c.dueDate||''}): ${link}${dig ? '\nLinha digit?vel: '+dig : ''}`; }).join('\n\n');
        else { const link=ch.bankSlipUrl||ch.invoiceUrl||''; const dig=ch?.boleto?.linha||ch?.boleto?.digits||''; if (link || dig) msg = base + `\n\nBoleto: ${link}${dig ? '\nLinha digit?vel: '+dig : ''}`; }
      }
      const r = await sendWhatsApp(waPhone, msg);
      whatsapp = { sent: true, messageId: r?.messageId || null };
      sale.whatsappCharge = whatsapp;
      sale.whatsappOrder = whatsapp;
    }
  } catch (e) {
    console.error('[pdv] falha ao enviar WhatsApp do pedido:', e?.message || e);
    whatsapp = { sent: false, error: e?.message || String(e) };
    sale.whatsappCharge = whatsapp;
    sale.whatsappOrder = whatsapp;
  }

  // Também registra como Pré-venda no ERP (aba Pré-vendas)
  try {
    const erp = await getErp();
    erp.preSales = Array.isArray(erp.preSales) ? erp.preSales : [];
    const exists = erp.preSales.some((p) => String(p.saleId || p.id || '') === String(sale.id));
    if (!exists) {
      const _pay = sale?.pagamento;
      const _payObj = (_pay && typeof _pay === 'object' && !Array.isArray(_pay)) ? _pay : {};
      const _metodoRaw = String(
        (typeof _pay === 'string' ? _pay : '') ||
        _payObj.metodo || _payObj.forma || _payObj.method || _payObj.tipo ||
        (Array.isArray(_payObj.metodos) ? (typeof _payObj.metodos[0] === 'string' ? _payObj.metodos[0] : (_payObj.metodos[0]?.metodo || _payObj.metodos[0]?.forma || '')) : '') ||
        ''
      ).toLowerCase().trim();
      const _metodoLabel = ({ pix:'Pix', boleto:'Boleto', a_prazo:'A prazo (boleto)', crediario:'Credi?rio', dinheiro:'Dinheiro', cash:'Dinheiro', cartao_credito:'Cart?o de cr?dito', cartao_debito:'Cart?o de d?bito', credito:'Cart?o de cr?dito', debito:'Cart?o de d?bito', transferencia:'Transfer?ncia' }[_metodoRaw] || (_metodoRaw ? _metodoRaw : ''));
      const _noteParts = [];
      if (_metodoRaw === 'a_prazo' && _payObj.prazoDias) _noteParts.push(`Prazo: ${_payObj.prazoDias} dia(s)`);
      erp.preSales.unshift({
        id: `pv-${Date.now().toString(36)}${Math.random().toString(36).slice(2,7)}`,
        saleId: sale.id,
        date: String(sale.criadoEm || '').slice(0,10) || todaySP(),
        customer: sale.cliente?.nome || 'Consumidor final',
        phone: sale.cliente?.telefone || '',
        seller: sale.vendedor || '',
        total: Number(sale.total) || 0,
        status: 'aguardando_pagamento',
        payment: sale.pagamento || '',
        method: _metodoLabel || _metodoRaw || '',
        note: _noteParts.join(' | '),
        items: (Array.isArray(sale.itens)?sale.itens:[]).map(it => ({ name: it.nome, qty: it.qtd, price: it.precoUnit, code: it.code })),
        charge: sale.charge || null,
        origin: 'pdv',
        createdAt: new Date().toISOString()
      });
      await saveErp(erp);
    }
  } catch (e) {
    console.error('[pdv] falha ao criar pré-venda no ERP:', e?.message || e);
  }

  const saved = await addSale(sale);
  return { ok: true, venda: saved.sale, duplicate: saved.duplicate, charge: saved.sale?.charge || charge || null, whatsapp };
};

// Baixa de estoque no ERP para cada venda concluída (não impede a venda em caso de falha).
const applySaleStockToErp = async (sale) => {
  try {
    if (!sale || !Array.isArray(sale.itens) || !sale.itens.length) return true;
    const erp = await getErp();
    const catalog = await getProducts(PDV_CATALOG);
    const norm = (v) => String(v || '').trim().toLowerCase();
    const day = toSaoPauloDate(new Date(sale.criadoEm || Date.now()));
    if ((erp.stockMoves || []).some((move) => String(move?.note || '') === `Venda PDV ${sale.id}`)) return true;
    const operator = sale.vendedor || 'PDV';
    let changed = false;
    for (const item of sale.itens) {
      const codeN = norm(item.code);
      const nameN = norm(item.nome);
      let prod = (codeN && erp.products.find((p) => norm(p.code) === codeN)) || erp.products.find((p) => norm(p.name) === nameN);
      if (!prod) {
        const cat = (codeN && catalog.find((p) => norm(p.code) === codeN)) || catalog.find((p) => norm(p.name) === nameN);
        // Item manual/avulso sem cadastro (nem no ERP, nem no catálogo): não baixa estoque.
        if (!cat && !codeN) continue;
        prod = {
          id: `prd-${Date.now().toString(36)}${randomInt(0, 100000).toString(36)}`,
          code: item.code || cat?.code || '',
          name: cat?.name || item.nome,
          type: 'simples',
          brandId: '',
          groupId: '',
          unitId: '',
          gradeId: '',
          cost: 0,
          price: Number(cat?.price) || Number(item.precoUnit) || 0,
          promoPrice: 0,
          wholesalePrice: 0,
          wholesaleMinQty: 0,
          stock: 0,
          minStock: 0,
          active: true
        };
        erp.products.push(prod);
      }
      prod.stock = Math.round(((Number(prod.stock) || 0) - (Number(item.qtd) || 0)) * 100) / 100;
      erp.stockMoves.push({
        id: `mov-${Date.now().toString(36)}${randomInt(0, 100000).toString(36)}`,
        date: day,
        type: 'saida',
        productCode: prod.code || item.code || '',
        productName: prod.name || item.nome,
        qty: Number(item.qtd) || 0,
        fromLocation: '',
        toLocation: '',
        note: `Venda PDV ${sale.id}`,
        user: operator
      });
      changed = true;
    }
    if (changed) await saveErp(erp);
    return true;
  } catch (err) {
    console.error('[erp] Falha ao baixar estoque da venda:', err?.message || err);
    return false;
  }
};

const handleGetSales = async (url, { seller } = {}) => {
  const all = await getSales();
  const date = String(url.searchParams.get('date') || '').trim();
  const from = String(url.searchParams.get('from') || '').trim();
  const to = String(url.searchParams.get('to') || '').trim();

  const filtered = all.filter((sale) => {
    if (seller) {
      const sameId = seller.id && String(sale?.vendedorId || '') === seller.id;
      const sameName = seller.name && String(sale?.vendedor || '').trim().toLowerCase() === seller.name.toLowerCase();
      if (!sameId && !sameName) return false;
    }
    const day = toSaoPauloDate(new Date(sale.criadoEm));
    if (date) return day === date;
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  });

  const resumo = filtered.reduce((acc, sale) => {
    acc.quantidade += 1;
    acc.total += Number(sale.total) || 0;
    acc.desconto += Number(sale.desconto) || 0;
    for (const p of salePaymentEntries(sale)) {
      acc.porPagamento[p.metodo] = (acc.porPagamento[p.metodo] || 0) + p.valor;
    }
    return acc;
  }, { quantidade: 0, total: 0, desconto: 0, porPagamento: {} });
  resumo.total = Math.round(resumo.total * 100) / 100;
  resumo.desconto = Math.round(resumo.desconto * 100) / 100;
  for (const k of Object.keys(resumo.porPagamento)) resumo.porPagamento[k] = Math.round(resumo.porPagamento[k] * 100) / 100;

  return { vendas: filtered, resumo };
};

const handleGetSale = async (id) => {
  const sale = await getSale(id);
  if (!sale) throw new HttpError(404, 'Venda não encontrada.');
  return { venda: sale };
};
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(HERE, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};
const BLOCKED = ['.env', '.env.example', '.gitignore', 'backend', 'tools', '.git', 'node_modules', 'package.json', 'package-lock.json', 'index.js', 'render.yaml'].map((name) => path.join(SITE_DIR, name));

const serveStatic = async (res, pathname) => {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return false; }
  if (rel === '/' || rel === '') rel = '/index.html';
  const filePath = path.resolve(SITE_DIR, `.${rel}`);
  if (!filePath.startsWith(SITE_DIR + path.sep)) return false;
  if (BLOCKED.some((blocked) => filePath === blocked || filePath.startsWith(blocked + path.sep))) return false;
  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const noStore = ['.html', '.js', '.css', '.webmanifest'].includes(ext);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': noStore ? 'no-store' : 'no-cache' });
    if (res.req?.method === 'HEAD') res.end();
    else res.end(data);
    return true;
  } catch {
    return false;
  }
};

const ENV_FILE_PATH = process.env.DAGGO_ENV_FILE
  ? path.resolve(process.env.DAGGO_ENV_FILE)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');

const CONFIG_KEYS = [
  { key:'ASAAS_API_KEY', label:'Asaas API Key', group:'Asaas (Pix/Boleto)', secret:true },
  { key:'ASAAS_ENV', label:'Asaas Ambiente (sandbox/production)', group:'Asaas (Pix/Boleto)', secret:false },
  { key:'ASAAS_WEBHOOK_TOKEN', label:'Asaas Webhook Token', group:'Asaas (Pix/Boleto)', secret:true },
  { key:'ZAPI_CHANNEL_ID', label:'Z-API Channel ID', group:'WhatsApp (Z-API)', secret:true },
  { key:'ZAPI_SECRET_KEY', label:'Z-API Secret Key', group:'WhatsApp (Z-API)', secret:true },
  { key:'RESEND_API_KEY', label:'Resend API Key', group:'E-mail (Resend)', secret:true },
  { key:'EMAIL_FROM', label:'E-mail remetente (EMAIL_FROM)', group:'E-mail (Resend)', secret:false },
  { key:'CASH_REPORT_EMAIL', label:'E-mail relat?rio do caixa', group:'E-mail (Resend)', secret:false },
  { key:'SELLER_WHATSAPP', label:'WhatsApp vendedor (opcional)', group:'WhatsApp (Z-API)', secret:false },
  { key:'VIDEOS_ADMIN_TOKEN', label:'Token Admin (painel)', group:'Sistema', secret:true },
  { key:'APP_GITHUB_REPO', label:'GitHub repositório (usuario/repositorio)', group:'Atualizações (GitHub)', secret:false },
  { key:'APP_GITHUB_BRANCH', label:'GitHub branch (main)', group:'Atualizações (GitHub)', secret:false },
  { key:'APP_GITHUB_TOKEN', label:'GitHub Token (repo privado)', group:'Atualizações (GitHub)', secret:true },
  { key:'AI_API_KEY', label:'Chave da IA externa (Anthropic/compatível)', group:'Daggo IA', secret:true },
  { key:'AI_MODEL', label:'Modelo da IA externa', group:'Daggo IA', secret:false },
  { key:'AI_BASE_URL', label:'URL base da IA externa (padr?o https://api.anthropic.com)', group:'Daggo IA', secret:false },
  { key:'NUVEMSHOP_STORE_ID', label:'Nuvemshop Store ID', group:'Nuvemshop', secret:false },
  { key:'NUVEMSHOP_TOKEN', label:'Nuvemshop Token de acesso', group:'Nuvemshop', secret:true },
  { key:'EFI_CLIENT_ID', label:'EFI Client ID', group:'EFI (Pix/Boleto)', secret:false },
  { key:'EFI_CLIENT_SECRET', label:'EFI Client Secret', group:'EFI (Pix/Boleto)', secret:true },
  { key:'EFI_PIX_KEY', label:'EFI Chave Pix', group:'EFI (Pix/Boleto)', secret:false },
  { key:'EFI_CERT_PATH', label:'EFI Caminho do certificado A1 (.p12/.pfx)', group:'EFI (Pix/Boleto)', secret:false },
  { key:'EFI_CERT_PASSWORD', label:'EFI Senha do certificado A1', group:'EFI (Pix/Boleto)', secret:true },
  { key:'EFI_SANDBOX', label:'EFI Ambiente sandbox (true/false)', group:'EFI (Pix/Boleto)', secret:false },
];

function maskSecret(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '*'.repeat(s.length);
  return s.slice(0,4) + '*'.repeat(Math.max(4, s.length-8)) + s.slice(-4);
}

async function readEnvFileMap() {
  try {
    const raw = await fs.readFile(ENV_FILE_PATH, 'utf8');
    const map = {};
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let val = m[2] ?? '';
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1,-1);
      map[m[1]] = val;
    }
    return map;
  } catch {
    return {};
  }
}

async function writeEnvFileMap(updates) {
  const existing = await readEnvFileMap();
  const merged = { ...existing, ...updates };
  // remove empty? keep empty as empty string to allow clearing
  const lines = [];
  const seen = new Set();
  // preserve order of known keys first
  for (const def of CONFIG_KEYS) {
    if (Object.prototype.hasOwnProperty.call(merged, def.key)) {
      lines.push(`${def.key}=${String(merged[def.key] ?? '')}`);
      seen.add(def.key);
    }
  }
  // keep any other existing keys
  for (const [k,v] of Object.entries(merged)) {
    if (seen.has(k)) continue;
    lines.push(`${k}=${String(v ?? '')}`);
  }
  await fs.mkdir(path.dirname(ENV_FILE_PATH), { recursive: true });
  await fs.writeFile(ENV_FILE_PATH, lines.join('\n') + '\n', 'utf8');
  return merged;
}

function getConfigKeysPayload(map) {
  return {
    ok: true,
    file: ENV_FILE_PATH,
    keys: CONFIG_KEYS.map(def => {
      const value = String((map && map[def.key]) ?? process.env[def.key] ?? '');
      return {
        ...def,
        configured: Boolean(String(value || '').trim()),
        masked: def.secret ? maskSecret(value) : String(value || ''),
        value: def.secret ? '' : String(value || ''), // never return secret values
      };
    })
  };
}

// ---------- Vitrine publica (catalogo digital) ----------
const storefrontPayload = async () => {
  const [produtos, erp] = await Promise.all([getProducts(PDV_CATALOG), getErp()]);
  const cfg = erp?.catalogConfig || {};
  const enabled = cfg.enabled !== false;
  const deliveryRates = (Array.isArray(erp?.deliveryRates) ? erp.deliveryRates : [])
    .filter((r) => r && r.active !== false)
    .map((r) => ({
      name: String(r.name || '').trim(),
      city: String(r.city || '').trim(),
      fee: normalizeMoney(r.fee),
      minOrder: normalizeMoney(r.minOrder),
      note: String(r.note || '').trim()
    }))
    .filter((r) => r.name);
  return {
    ok: true,
    enabled,
    storeName: String(erp?.generalConfig?.companyName || erp?.settings?.storeName || 'Daggo Química').trim(),
    catalogConfig: {
      title: String(cfg.title || 'Catálogo Daggo').trim(),
      description: String(cfg.description || '').trim(),
      whatsapp: digitsOnly(cfg.whatsapp || ''),
      showPrice: cfg.showPrice !== false,
      delivery: cfg.delivery !== false,
      pickup: cfg.pickup !== false,
      note: String(cfg.note || '').trim()
    },
    produtos: enabled
      ? produtos
        .filter((p) => p.active !== false)
        .map((p) => ({ code: p.code, name: p.name, price: normalizeMoney(p.price), image: p.image || '' }))
      : [],
    deliveryRates
  };
};

const handleCreateStorefrontOrder = async (body) => {
  const erp = await getErp();
  const cfg = erp?.catalogConfig || {};
  if (cfg.enabled === false) throw new HttpError(403, 'O catálogo digital está desativado no momento.');
  const customer = body?.customer || {};
  const name = String(customer.name || customer.nome || body?.name || '').trim().slice(0, 120);
  const phone = digitsOnly(customer.phone || customer.telefone || body?.phone || '').slice(0, 20);
  const email = String(customer.email || body?.email || '').trim().toLowerCase().slice(0, 160);
  const address = String(customer.address || customer.endereco || body?.address || '').trim().slice(0, 300);
  const city = String(customer.city || customer.cidade || body?.city || '').trim().slice(0, 120);
  const note = String(body?.note || '').trim().slice(0, 500);
  const mode = String(body?.mode || body?.deliveryMode || 'retirada').trim().toLowerCase();
  const isDelivery = mode === 'entrega' || mode === 'delivery' || body?.delivery === true;
  if (name.length < 2) throw new HttpError(400, 'Informe seu nome.');
  if (phone.length < 10) throw new HttpError(400, 'Informe um telefone/WhatsApp válido com DDD.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Informe um e-mail válido.');
  if (isDelivery && cfg.delivery === false) throw new HttpError(400, 'Entrega não está disponível no catálogo.');
  if (!isDelivery && cfg.pickup === false) throw new HttpError(400, 'Retirada não está disponível no catálogo.');
  if (isDelivery && address.length < 5) throw new HttpError(400, 'Informe o endereço para entrega.');

  const rawItems = Array.isArray(body?.items)
    ? body.items
    : (body?.items && typeof body.items === 'object' ? Object.entries(body.items).map(([code, qty]) => ({ code, qty })) : []);
  if (!rawItems.length) throw new HttpError(400, 'Seu carrinho está vazio.');
  if (rawItems.length > 200) throw new HttpError(400, 'Carrinho com itens demais.');

  const produtos = await getProducts(PDV_CATALOG);
  const byCode = new Map(
    produtos
      .filter((p) => p.active !== false)
      .map((p) => [String(p.code || '').trim().toLowerCase(), p])
  );
  let subtotal = 0;
  const lines = [];
  for (const raw of rawItems) {
    const code = String(raw?.code || raw?.codigo || '').trim();
    const qty = Math.round(Number(raw?.qty ?? raw?.quantidade ?? 0));
    const product = byCode.get(code.toLowerCase());
    if (!product) throw new HttpError(400, `Produto indisponível: ${code || 'sem código'}.`);
    if (!Number.isFinite(qty) || qty <= 0 || qty > 999) throw new HttpError(400, `Quantidade inválida para ${product.name}.`);
    subtotal += product.price * qty;
    lines.push(`${qty}x ${product.name} (${moneyBR(product.price * qty)})`);
  }
  subtotal = Math.round(subtotal * 100) / 100;

  let rate = null;
  if (isDelivery) {
    const rateName = String(body?.deliveryRate || body?.rate || '').trim();
    if (rateName) {
      const rates = (Array.isArray(erp?.deliveryRates) ? erp.deliveryRates : []).filter((r) => r && r.active !== false);
      rate = rates.find((r) => normalizePlaceKey(r.name) === normalizePlaceKey(rateName)) || null;
      if (!rate) throw new HttpError(400, 'Taxa de entrega inválida para a região selecionada.');
      const minOrder = normalizeMoney(rate.minOrder);
      if (minOrder > 0 && subtotal < minOrder) {
        throw new HttpError(400, `Pedido mínimo para ${rate.name}: ${moneyBR(minOrder)}.`);
      }
    }
  }
  const fee = rate ? normalizeMoney(rate.fee) : 0;
  const total = Math.round((subtotal + fee) * 100) / 100;

  const now = new Date();
  const order = {
    id: `ped-${Date.now().toString(36)}${randomInt(100, 999)}`,
    date: toSaoPauloDate(now),
    customer: name,
    phone,
    items: lines.join('; ').slice(0, 2000),
    total,
    status: 'novo',
    note: [
      email ? `E-mail: ${email}` : '',
      isDelivery ? `Entrega: ${address}${city ? `, ${city}` : ''}` : 'Retirada na loja',
      rate ? `Taxa de entrega: ${rate.name} (${moneyBR(fee)})` : '',
      note ? `Obs.: ${note}` : '',
      'Origem: loja online'
    ].filter(Boolean).join(' | ').slice(0, 2000),
    createdAt: now.toISOString(),
    origin: 'storefront'
  };
  const catalogOrders = Array.isArray(erp.catalogOrders) ? erp.catalogOrders : [];
  await saveErp({ ...erp, catalogOrders: [...catalogOrders, order] });
  try {
    await upsertCustomer({ nome: name, email, telefone: phone, endereco: address, cidade: city }, 'pedido');
  } catch (error) {
    console.error(`[storefront] falha ao salvar cliente do pedido ${order.id}: ${error.message}`);
  }
  return {
    ok: true,
    order: { id: order.id, date: order.date, status: order.status, total: order.total },
    whatsapp: digitsOnly(cfg.whatsapp || '')
  };
};

// ---------- Nuvemshop (sincronizacao de pedidos, estoque e categorias) ----------
const nvsText = (value) => {
  if (value && typeof value === 'object') {
    return String(value.pt || value['pt-BR'] || value.es || value.en || Object.values(value).find(Boolean) || '').trim();
  }
  return String(value ?? '').trim();
};

const nuvemshopFetch = async (storeId, token, route, timeoutMs = 20000) => {
  const url = `https://api.nuvemshop.com.br/v1/${encodeURIComponent(storeId)}${route}`;
  let response;
  try {
    response = await fetchComTimeout(url, {
      headers: {
        Authentication: `bearer ${token}`,
        'User-Agent': 'DaggoQuimica/1.0 (erp@daggochem.com)',
        Accept: 'application/json'
      }
    }, timeoutMs);
  } catch (error) {
    throw new HttpError(502, `Não foi possível falar com a Nuvemshop: ${error.message}`);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new HttpError(502, 'Nuvemshop recusou as credenciais (confira o Store ID e o token de acesso).');
    }
    const msg = nvsText(data?.message || data?.error || (Array.isArray(data?.errors) ? data.errors.join(' ') : '')) || `HTTP ${response.status}`;
    throw new HttpError(502, `Nuvemshop: ${msg}`);
  }
  return Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
};

const mapNuvemshopOrderStatus = (order) => {
  const status = String(order?.status || '').toLowerCase();
  const pay = String(order?.payment_status || '').toLowerCase();
  const ship = String(order?.shipping_status || '').toLowerCase();
  if (status === 'cancelled' || status === 'canceled') return 'cancelado';
  if (ship === 'delivered') return 'entregue';
  if (ship === 'shipped' || status === 'closed') return 'enviado';
  if (pay === 'paid') return 'pago';
  return 'pendente';
};

const handleNuvemshopSync = async (body) => {
  const erp = await getErp();
  const cfg = erp?.nuvemshopConfig || {};
  const storeId = digitsOnly(body?.storeId || cfg.storeId || process.env.NUVEMSHOP_STORE_ID || '').slice(0, 30);
  const token = String(body?.token || cfg.token || process.env.NUVEMSHOP_TOKEN || '').trim();
  if (!storeId || !token) {
    throw new HttpError(400, 'Informe o Store ID e o token de acesso da Nuvemshop (ou configure NUVEMSHOP_STORE_ID e NUVEMSHOP_TOKEN no servidor).');
  }
  const today = toSaoPauloDate(new Date());
  const errors = [];
  const safeFetch = async (route) => {
    try { return await nuvemshopFetch(storeId, token, route); }
    catch (error) { errors.push(error.message); return null; }
  };
  const [ordersRaw, productsRaw, categoriesRaw] = await Promise.all([
    safeFetch('/orders?per_page=200&page=1'),
    safeFetch('/products?per_page=200&page=1'),
    safeFetch('/categories?per_page=200&page=1')
  ]);
  if (ordersRaw === null && productsRaw === null && categoriesRaw === null) {
    throw new HttpError(502, errors[0] || 'Falha ao sincronizar com a Nuvemshop.');
  }

  const orders = (ordersRaw || []).map((o) => {
    const num = o?.number ?? o?.id;
    const created = String(o?.created_at || '').slice(0, 10);
    const items = Array.isArray(o?.products)
      ? o.products.map((p) => `${p?.quantity || 1}x ${nvsText(p?.name) || 'Produto'}`).filter(Boolean).join('; ')
      : '';
    const pay = String(o?.payment_status || '').toLowerCase();
    const ship = String(o?.shipping_status || '').toLowerCase();
    return {
      id: `nvp-${o?.id}`,
      number: `#${num}`,
      date: /^\d{4}-\d{2}-\d{2}$/.test(created) ? created : today,
      customer: String(o?.contact_name || o?.customer?.name || `Cliente #${num}`).trim().slice(0, 120),
      total: normalizeMoney(o?.total),
      status: mapNuvemshopOrderStatus(o),
      note: [
        items,
        o?.contact_email ? `E-mail: ${o.contact_email}` : '',
        o?.contact_phone ? `Tel.: ${o.contact_phone}` : '',
        pay ? `Pagamento: ${pay}` : '',
        ship ? `Envio: ${ship}` : ''
      ].filter(Boolean).join(' | ').slice(0, 1000)
    };
  }).filter((o) => o.id && o.id !== 'nvp-undefined');

  const stockItems = [];
  for (const p of (productsRaw || [])) {
    const name = nvsText(p?.name) || `Produto #${p?.id}`;
    const variants = Array.isArray(p?.variants) && p.variants.length
      ? p.variants
      : [{ id: p?.id, sku: p?.sku || '', stock: p?.stock ?? 0, values: [] }];
    for (const v of variants) {
      const vals = Array.isArray(v?.values)
        ? v.values.map((x) => nvsText(x?.pt || x?.name || x)).filter(Boolean).join('/')
        : '';
      stockItems.push({
        id: `nvs-${v?.id || p?.id}`,
        product: (vals ? `${name} (${vals})` : name).slice(0, 160),
        sku: String(v?.sku || '').trim().slice(0, 80),
        stock: Number(v?.stock ?? 0) || 0,
        syncedAt: today,
        status: 'sincronizado',
        note: `Nuvemshop produto ${p?.id}${v?.id ? ` / variante ${v.id}` : ''}`
      });
    }
  }

  const categories = (categoriesRaw || []).map((c) => {
    const parent = Array.isArray(c?.parent) ? c.parent : null;
    return {
      id: `nvc-${c?.id}`,
      name: (nvsText(c?.name) || `Categoria #${c?.id}`).slice(0, 120),
      externalId: String(c?.id ?? ''),
      parent: parent ? (nvsText(parent.name) || String(parent.id ?? '')) : '',
      active: true
    };
  }).filter((c) => c.externalId);

  const lastSyncAt = new Date().toISOString();
  await saveErp({
    ...erp,
    nuvemshopOrders: orders,
    nuvemshopStock: stockItems,
    nuvemshopCategories: categories,
    nuvemshopConfig: { ...cfg, storeId, token, lastSyncAt }
  });
  const counts = { orders: orders.length, stock: stockItems.length, categories: categories.length };
  return { ok: true, imported: counts, counts, lastSyncAt, errors: errors.slice(0, 3) };
};

// ---------- EFI (Pix e boleto) ----------
const efiReadConfig = async () => {
  const erp = await getErp();
  const cfg = erp?.efiConfig || {};
  const sandboxEnv = process.env.EFI_SANDBOX;
  const sandbox = sandboxEnv !== undefined && String(sandboxEnv).trim() !== ''
    ? /^(1|true|sim|yes)$/i.test(String(sandboxEnv).trim())
    : cfg.sandbox !== false;
  return {
    clientId: String(process.env.EFI_CLIENT_ID || cfg.clientId || '').trim(),
    clientSecret: String(process.env.EFI_CLIENT_SECRET || cfg.clientSecret || '').trim(),
    pixKey: String(process.env.EFI_PIX_KEY || cfg.pixKey || '').trim(),
    sandbox
  };
};

const efiTlsOptions = async () => {
  const certPath = String(process.env.EFI_CERT_PATH || '').trim();
  const certB64 = String(process.env.EFI_CERT_BASE64 || '').trim();
  const keyPath = String(process.env.EFI_KEY_PATH || '').trim();
  const passphrase = String(process.env.EFI_CERT_PASSWORD || '') || undefined;
  if (certPath && keyPath) {
    try {
      const [cert, key] = await Promise.all([fs.readFile(path.resolve(certPath)), fs.readFile(path.resolve(keyPath))]);
      return { cert, key };
    } catch {
      throw new HttpError(503, 'Certificado/chave PEM da EFI não encontrados nos caminhos EFI_CERT_PATH / EFI_KEY_PATH.');
    }
  }
  if (certPath) {
    try { return { pfx: await fs.readFile(path.resolve(certPath)), passphrase }; }
    catch { throw new HttpError(503, `Certificado A1 da EFI não encontrado em EFI_CERT_PATH (${certPath}).`); }
  }
  if (certB64) {
    try {
      const pfx = Buffer.from(certB64, 'base64');
      if (!pfx.length) throw new Error('vazio');
      return { pfx, passphrase };
    } catch {
      throw new HttpError(503, 'EFI_CERT_BASE64 inválido.');
    }
  }
  throw new HttpError(503, 'Certificado A1 da EFI não configurado. Defina EFI_CERT_PATH (arquivo .p12/.pfx) ou EFI_CERT_BASE64 no servidor.');
};

const efiErrorDetail = (response) => {
  const d = response?.data;
  const msg = d?.error_description
    || d?.error?.message
    || d?.message
    || (Array.isArray(d?.errors) ? d.errors.map((e) => e?.message || e?.description || e).join(' ') : '')
    || (typeof d?.nome === 'string' ? d.nome : '')
    || response?.text
    || '';
  return String(msg || `HTTP ${response?.status || 'sem resposta'}`).slice(0, 300);
};

const efiRequest = (options, tlsOptions, bodyObj) => new Promise((resolve) => {
  const payload = bodyObj !== undefined ? JSON.stringify(bodyObj) : null;
  const req = https.request({
    method: options.method || 'GET',
    hostname: options.hostname,
    path: options.path,
    headers: {
      Accept: 'application/json',
      ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      ...(options.headers || {})
    },
    agent: new https.Agent({ ...tlsOptions, keepAlive: false }),
    timeout: 20000
  }, (resp) => {
    const chunks = [];
    resp.on('data', (chunk) => chunks.push(chunk));
    resp.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = null; }
      const status = resp.statusCode || 0;
      resolve({ status, ok: status >= 200 && status < 300, data, text });
    });
  });
  req.on('timeout', () => { req.destroy(new Error('Tempo esgotado ao falar com a EFI.')); });
  req.on('error', (error) => {
    resolve({ status: 0, ok: false, data: null, text: `Falha de conexão com a EFI: ${error.message}` });
  });
  if (payload) req.write(payload);
  req.end();
});

const efiAccessToken = async ({ tlsOptions, sandbox, kind }, cfg) => {
  const base = kind === 'pix'
    ? (sandbox ? 'https://pix-h.api.efi.com.br' : 'https://pix.api.efi.com.br')
    : (sandbox ? 'https://cobrancas-h.api.efi.com.br' : 'https://cobrancas.api.efi.com.br');
  const hostname = new URL(base).hostname;
  const tokenPath = kind === 'pix' ? '/oauth2/token' : '/v2/authorize';
  const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
  const response = await efiRequest({
    method: 'POST',
    hostname,
    path: tokenPath,
    headers: { Authorization: `Basic ${basic}` }
  }, tlsOptions, { grant_type: 'client_credentials' });
  if (!response.ok || !response.data?.access_token) {
    throw new HttpError(502, `EFI recusou as credenciais: ${efiErrorDetail(response)}`);
  }
  return { token: response.data.access_token, hostname };
};

const handleEfiPix = async (body) => {
  const cfg = await efiReadConfig();
  if (!cfg.clientId || !cfg.clientSecret) {
    throw new HttpError(503, 'EFI não configurada no servidor. Defina EFI_CLIENT_ID e EFI_CLIENT_SECRET (ou preencha em Configurações → EFI).');
  }
  if (!cfg.pixKey) {
    throw new HttpError(503, 'Chave Pix da EFI não configurada. Defina EFI_PIX_KEY (ou preencha a chave Pix em Configurações → EFI).');
  }
  const valor = normalizeMoney(body?.valor ?? body?.value);
  if (!(valor > 0)) throw new HttpError(400, 'Informe um valor maior que zero.');
  const tlsOptions = await efiTlsOptions();
  const { token, hostname } = await efiAccessToken({ tlsOptions, sandbox: cfg.sandbox, kind: 'pix' }, cfg);
  let txid = String(body?.txid || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 35);
  if (txid.length < 26) txid = `${Date.now().toString(36)}${randomBytes(14).toString('hex')}`.slice(0, 35).padEnd(26, '0');
  const expiracao = Math.min(3600, Math.max(300, Math.round(Number(body?.expiracao || 3600))));
  const devedorNome = String(body?.cliente?.nome || body?.nome || '').trim().slice(0, 120);
  const devedorDoc = digitsOnly(body?.cliente?.cpfCnpj || body?.cpfCnpj || '');
  const cob = {
    calendario: { expiracao },
    valor: { original: valor.toFixed(2) },
    chave: cfg.pixKey,
    solicitacaoPagador: String(body?.descricao || body?.description || 'Cobrança Daggo Química').trim().slice(0, 140)
  };
  if (devedorNome && [11, 14].includes(devedorDoc.length)) {
    cob.devedor = { nome: devedorNome, [devedorDoc.length === 11 ? 'cpf' : 'cnpj']: devedorDoc };
  }
  const cobRes = await efiRequest({
    method: 'PUT',
    hostname,
    path: `/v2/cob/${txid}`,
    headers: { Authorization: `Bearer ${token}` }
  }, tlsOptions, cob);
  if (!cobRes.ok) throw new HttpError(502, `EFI (Pix) recusou a cobrança: ${efiErrorDetail(cobRes)}`);
  const locId = cobRes.data?.loc?.id;
  let pixCopiaECola = '';
  let qrImage = '';
  if (locId) {
    const qrRes = await efiRequest({
      method: 'GET',
      hostname,
      path: `/v2/loc/${encodeURIComponent(locId)}/qrcode`,
      headers: { Authorization: `Bearer ${token}` }
    }, tlsOptions);
    if (qrRes.ok) {
      pixCopiaECola = String(qrRes.data?.qrcode || '');
      qrImage = String(qrRes.data?.imagemQrcode || '');
    }
  }
  return {
    ok: true,
    charge: {
      provider: 'efi',
      type: 'pix',
      sandbox: cfg.sandbox,
      txid,
      status: String(cobRes.data?.status || 'ATIVA'),
      valor,
      locId: locId || null,
      location: String(cobRes.data?.loc?.location || ''),
      pixCopiaECola,
      qrImage,
      criacao: String(cobRes.data?.calendario?.criacao || ''),
      expiracao
    }
  };
};

const handleEfiBoleto = async (body) => {
  const cfg = await efiReadConfig();
  if (!cfg.clientId || !cfg.clientSecret) {
    throw new HttpError(503, 'EFI não configurada no servidor. Defina EFI_CLIENT_ID e EFI_CLIENT_SECRET (ou preencha em Configurações → EFI).');
  }
  const valor = normalizeMoney(body?.valor ?? body?.value);
  if (!(valor > 0)) throw new HttpError(400, 'Informe um valor maior que zero.');
  const venc = String(body?.vencimento || body?.dueDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(venc) || Number.isNaN(new Date(`${venc}T12:00:00-03:00`).getTime())) {
    throw new HttpError(400, 'Informe o vencimento no formato AAAA-MM-DD.');
  }
  if (venc < toSaoPauloDate(new Date())) throw new HttpError(400, 'O vencimento não pode ser anterior a hoje.');
  const cliente = body?.cliente || body?.customer || body || {};
  const nome = String(cliente.nome || cliente.name || '').trim().slice(0, 120);
  const email = String(cliente.email || '').trim().toLowerCase();
  const doc = digitsOnly(cliente.cpfCnpj || cliente.cpf || cliente.cnpj || cliente.document || '');
  const tel = digitsOnly(cliente.telefone || cliente.phone || cliente.celular || '').slice(0, 20);
  if (nome.length < 3) throw new HttpError(400, 'Informe o nome do cliente.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Informe um e-mail válido do cliente.');
  if (![11, 14].includes(doc.length)) throw new HttpError(400, 'Informe um CPF ou CNPJ válido do cliente.');
  const descricao = String(body?.descricao || body?.description || 'Cobrança Daggo Química').trim().slice(0, 140);
  const mensagem = String(body?.mensagem || body?.message || '').trim().slice(0, 200);
  const tlsOptions = await efiTlsOptions();
  const { token, hostname } = await efiAccessToken({ tlsOptions, sandbox: cfg.sandbox, kind: 'boleto' }, cfg);
  const bankingBillet = {
    expire_at: venc,
    customer: {
      name: nome,
      email,
      ...(doc.length === 11 ? { cpf: doc } : { cnpj: doc }),
      ...(tel ? { phone_number: tel } : {})
    }
  };
  if (mensagem) bankingBillet.message = mensagem;
  const res = await efiRequest({
    method: 'POST',
    hostname,
    path: '/v2/charge/one-step',
    headers: { Authorization: `Bearer ${token}` }
  }, tlsOptions, {
    items: [{ name: descricao, value: Math.round(valor * 100), amount: 1 }],
    payment: { banking_billet: bankingBillet }
  });
  if (!res.ok) throw new HttpError(502, `EFI (boleto) recusou a cobrança: ${efiErrorDetail(res)}`);
  const d = res.data?.data || res.data || {};
  const boleto = {
    provider: 'efi',
    type: 'boleto',
    sandbox: cfg.sandbox,
    chargeId: String(d.charge_id ?? res.data?.code ?? ''),
    barcode: String(d.barcode || ''),
    link: String(d.link || ''),
    billetLink: String(d.billet_link || ''),
    pdfUrl: String(d.pdf?.charge || ''),
    expireAt: String(d.expire_at || venc),
    status: String(d.status || 'waiting'),
    total: normalizeMoney(d.total ?? valor),
    customer: nome,
    description: descricao
  };
  if (body?.save !== false) {
    try {
      const erp = await getErp();
      const boletos = Array.isArray(erp.boletos) ? erp.boletos : [];
      const id = `bol-${boleto.chargeId || Date.now().toString(36)}`;
      await saveErp({
        ...erp,
        boletos: [
          ...boletos.filter((b) => String(b?.id || '') !== id),
          {
            id,
            customer: nome,
            description: descricao,
            amount: boleto.total,
            dueDate: venc,
            status: 'pendente',
            paidAt: '',
            linha: boleto.barcode,
            note: `EFI ${boleto.chargeId}`,
            efiChargeId: boleto.chargeId,
            boletoLink: boleto.billetLink || boleto.link || ''
          }
        ]
      });
    } catch (error) {
      console.error('[efi/boleto] falha ao salvar boleto no ERP:', error?.message || error);
    }
  }
  return { ok: true, boleto };
};

// ---------- Asaas (boleto avulso e remessa) ----------
const handleAsaasBoleto = async (body) => {
  if (!(process.env.ASAAS_API_KEY || process.env.ASAAS_TOKEN)) {
    throw new HttpError(400, 'Asaas não configurado no servidor.');
  }
  const cliente = body?.cliente || body?.customer || body || {};
  const nome = String(cliente.nome || cliente.name || '').trim().slice(0, 120);
  const email = String(cliente.email || '').trim().toLowerCase();
  const doc = digitsOnly(cliente.cpfCnpj || cliente.cpf || cliente.cnpj || cliente.document || '');
  const tel = digitsOnly(cliente.telefone || cliente.phone || cliente.celular || '').slice(0, 20);
  const valor = normalizeMoney(body?.valor ?? body?.value ?? body?.amount);
  const venc = String(body?.vencimento || body?.dueDate || '').trim();
  if (nome.length < 3) throw new HttpError(400, 'Informe o nome do cliente.');
  if (!(valor > 0)) throw new HttpError(400, 'Informe um valor maior que zero.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(venc) || Number.isNaN(new Date(`${venc}T12:00:00-03:00`).getTime())) {
    throw new HttpError(400, 'Informe o vencimento no formato AAAA-MM-DD.');
  }
  if (venc < toSaoPauloDate(new Date())) throw new HttpError(400, 'O vencimento não pode ser anterior a hoje.');
  if (![11, 14].includes(doc.length)) throw new HttpError(400, 'Informe um CPF ou CNPJ válido do cliente.');
  const descricao = String(body?.descricao || body?.description || 'Boleto — Daggo Química').trim().slice(0, 140);
  const customerId = await findOrCreateCustomer({
    nome,
    email: email || `${doc}@daggo.local`,
    cpfCnpj: doc,
    telefone: tel
  });
  const payment = await createBoletoPayment({
    customerId,
    value: valor,
    dueDate: venc,
    description: descricao,
    externalReference: String(body?.externalReference || '').trim().slice(0, 80)
  });
  const field = await getIdentificationField(payment.id);
  const boleto = {
    paymentId: payment.id,
    customerId,
    customer: nome,
    value: valor,
    dueDate: venc,
    description: descricao,
    invoiceUrl: payment.invoiceUrl || '',
    bankSlipUrl: payment.bankSlipUrl || '',
    linha: field.linha || '',
    digits: field.digits || '',
    nossoNumero: field.nossoNumero || payment.nossoNumero || ''
  };
  if (body?.save !== false) {
    try {
      const erp = await getErp();
      const boletos = Array.isArray(erp.boletos) ? erp.boletos : [];
      await saveErp({
        ...erp,
        boletos: [
          ...boletos.filter((b) => String(b?.asaasPaymentId || '') !== payment.id),
          {
            id: `bol-${payment.id}`,
            customer: nome,
            description: descricao,
            amount: valor,
            dueDate: venc,
            status: 'pendente',
            paidAt: '',
            linha: boleto.linha,
            note: `Asaas ${payment.id}`,
            asaasPaymentId: payment.id,
            invoiceUrl: boleto.invoiceUrl,
            bankSlipUrl: boleto.bankSlipUrl
          }
        ]
      });
    } catch (error) {
      console.error('[asaas/boleto] falha ao salvar boleto no ERP:', error?.message || error);
    }
  }
  return { ok: true, boleto };
};

const handleAsaasRemessa = async (body) => {
  const erp = await getErp();
  const boletos = Array.isArray(erp.boletos) ? erp.boletos : [];
  const pending = boletos.filter((b) => b && b.status !== 'pago' && b.status !== 'cancelado');
  if (!pending.length) throw new HttpError(400, 'Não há boletos em aberto para gerar a remessa.');
  const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = pending.map((b) => [
    b.customer || '',
    b.description || '',
    (Number(b.amount) || 0).toFixed(2).replace('.', ','),
    b.dueDate || '',
    b.linha || '',
    b.status || 'pendente'
  ].map(csvEsc).join(';'));
  const csv = ['Sacado;Descrição;Valor;Vencimento;Linha digitavel;Status', ...rows].join('\r\n');
  const remittances = Array.isArray(erp.remittances) ? erp.remittances : [];
  const total = Math.round(pending.reduce((sum, b) => sum + (Number(b.amount) || 0), 0) * 100) / 100;
  const remittance = {
    id: `rem-${Date.now().toString(36)}${randomInt(100, 999)}`,
    date: toSaoPauloDate(new Date()),
    bank: 'Asaas (arquivo local)',
    agreement: String(body?.agreement || 'Asaas').trim().slice(0, 60),
    seq: remittances.length + 1,
    count: pending.length,
    total,
    status: 'gerada',
    note: String(body?.note || `Remessa local gerada com ${pending.length} boleto(s) em aberto (envio bancário depende de integração habilitada).`).trim().slice(0, 500)
  };
  await saveErp({ ...erp, remittances: [...remittances, remittance] });
  return { ok: true, remittance, csv, count: remittance.count, total };
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-admin-token, x-driver-token, x-seller-token, x-producao-token',
      'Access-Control-Max-Age': '86400'
    });
    res.end();
    return;
  }

  try {
    if ((req.method === 'GET' || req.method === 'HEAD') && path.startsWith('/api/')) {
      // Rotas de API são tratadas abaixo; qualquer /api/* desconhecida cai no 404 do final.
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      const served = await serveStatic(res, url.pathname);
      if (served) return;
    }

    const readLocalVersion = async () => {
      try {
        const versionFile = fileURLToPath(new URL('../version.json', import.meta.url));
        const raw = await fs.readFile(versionFile, 'utf8');
        return JSON.parse(raw);
      } catch {
        return { version: 'dev', build: 0, githubRepo: '', githubBranch: 'main' };
      }
    };

    const getGithubUpdateConfig = async () => {
      const local = await readLocalVersion();
      const repo = String(local.githubRepo || process.env.APP_GITHUB_REPO || '').trim();
      const branch = String(local.githubBranch || process.env.APP_GITHUB_BRANCH || 'main').trim() || 'main';
      const token = String(process.env.APP_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '').trim();
      return { local, repo, branch, token };
    };

    const githubHeaders = (token, extra = {}) => {
      const h = { 'User-Agent': 'Daggo-Updater', ...extra };
      if (token) h.Authorization = `Bearer ${token}`;
      return h;
    };

    if (req.method === 'GET' && path === '/api/app/version') {
      const { local, repo, branch, token } = await getGithubUpdateConfig();
      let remote = null;
      let updateAvailable = false;
      if (repo) {
        try {
          const apiUrl = `https://api.github.com/repos/${repo}/contents/version.json?ref=${encodeURIComponent(branch)}`;
          const r = await fetch(apiUrl, { cache: 'no-store', headers: githubHeaders(token, { Accept: 'application/vnd.github.raw' }) });
          if (r.ok) {
            remote = await r.json().catch(() => null);
            const rv = String(remote?.version || '');
            const lv = String(local?.version || '');
            if (rv && lv && rv !== lv) updateAvailable = true;
          } else {
            // fallback para raw p?blico
            const rawUrl = `https://raw.githubusercontent.com/${repo}/${branch}/version.json`;
            const r2 = await fetch(rawUrl, { cache: 'no-store', headers: githubHeaders(token) });
            if (r2.ok) {
              remote = await r2.json().catch(() => null);
              const rv = String(remote?.version || '');
              const lv = String(local?.version || '');
              if (rv && lv && rv !== lv) updateAvailable = true;
            }
          }
        } catch {}
      }
      json(res, 200, { ok: true, ...local, githubRepo: repo, githubBranch: branch, githubConfigured: Boolean(repo), githubPrivate: Boolean(token), remoteVersion: remote?.version || null, updateAvailable });
      return;
    }

    if (req.method === 'POST' && path === '/api/app/update') {
      // Atualizar arquivos do servidor é operação administrativa.
      verifyAdmin(req);
      const { local, repo, branch, token } = await getGithubUpdateConfig();
      if (!repo) { json(res, 400, { ok:false, error: 'Reposit?rio GitHub n?o configurado. Configure APP_GITHUB_REPO em Configura??es > Chaves / Integra??es.' }); return; }
      try {
        const pathMod = await import('node:path');
        const osMod = await import('node:os');
        const cp = await import('node:child_process');
        const rootDir = fileURLToPath(new URL('..', import.meta.url));
        const tmpDir = pathMod.join(osMod.tmpdir(), 'daggo-update-' + Date.now());
        const zipPath = pathMod.join(tmpDir, 'update.zip');
        await fs.mkdir(tmpDir, { recursive: true });
        const zipUrl = `https://api.github.com/repos/${repo}/zipball/${encodeURIComponent(branch)}`;
        const r = await fetch(zipUrl, { headers: githubHeaders(token, { Accept: 'application/vnd.github+json' }) });
        if (!r.ok) throw new Error(`Falha ao baixar atualização (${r.status}). Verifique repo/branch/token.`);
        const buf = Buffer.from(await r.arrayBuffer());
        await fs.writeFile(zipPath, buf);
        // Extrai usando PowerShell (Windows)
        const ps = `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${tmpDir.replace(/'/g, "''")}' -Force`;
        await new Promise((resolve, reject) => {
          cp.execFile('powershell', ['-NoProfile','-Command', ps], { windowsHide: true }, (err) => err ? reject(err) : resolve());
        });
        const entries = await fs.readdir(tmpDir, { withFileTypes: true });
        const extracted = entries.find(e => e.isDirectory() && e.name !== '__MACOSX');
        if (!extracted) throw new Error('Pacote de atualização inválido.');
        const srcDir = pathMod.join(tmpDir, extracted.name);
        const copyDir = async (src, dest) => {
          await fs.mkdir(dest, { recursive: true });
          const items = await fs.readdir(src, { withFileTypes: true });
          for (const it of items) {
            const sPath = pathMod.join(src, it.name);
            const dPath = pathMod.join(dest, it.name);
            const relNorm = dPath.replace(rootDir, '').replace(/^[/\\]+/, '').replace(/\\/g, '/');
            if (['node_modules','.git','.env'].includes(it.name)) continue;
            if (relNorm.startsWith('backend/data')) continue;
            if (relNorm.startsWith('desktop/dist') || relNorm.startsWith('desktop/node_modules')) continue;
            if (it.isDirectory()) await copyDir(sPath, dPath);
            else if (it.isFile()) {
              await fs.mkdir(pathMod.dirname(dPath), { recursive: true });
              await fs.copyFile(sPath, dPath);
            }
          }
        };
        await copyDir(srcDir, rootDir);
        json(res, 200, { ok: true, updated: true, version: (await readLocalVersion()).version || null });
      } catch (e) {
        console.error('[update] erro', e);
        json(res, 500, { ok:false, error: e?.message || String(e) });
      }
      return;
    }

    if (req.method === 'GET' && path === '/api/health') {
      json(res, 200, {
        ok: true,
        asaasAmbiente: ASAAS_ENV,
        asaasConfigurado: Boolean(ASAAS_API_KEY),
        webhookConfigurado: Boolean(ASAAS_WEBHOOK_TOKEN),
        zapiConfigurado: Boolean(ZAPI_CHANNEL_ID && ZAPI_SECRET_KEY),
        vendedorWhatsApp: SELLER_WHATSAPP,
        emailConfigurado: Boolean(RESEND_API_KEY),
        videosAdminConfigurado: Boolean(VIDEOS_ADMIN_TOKEN),
        adminConfigurado: Boolean(VIDEOS_ADMIN_TOKEN),
        iaConfigurada: Boolean(AI_API_KEY),
        nuvemshopConfigurado: Boolean(process.env.NUVEMSHOP_TOKEN || process.env.NUVEMSHOP_STORE_ID),
        efiConfigurado: Boolean((process.env.EFI_CLIENT_ID || process.env.EFI_CLIENT_SECRET) && (process.env.EFI_CERT_PATH || process.env.EFI_CERT_BASE64)),
        armazenamento: storeInfo().type,
        dataDir: dataDirInfo().dir
      });
      return;
    }

    if (req.method === 'GET' && path === '/api/videos') {
      const videos = await getVideos();
      json(res, 200, { videos });
      return;
    }

    if (req.method === 'POST' && path === '/api/videos') {
      verifyAdmin(req);
      const body = await readJson(req);
      const result = await handleSaveVideos(body);
      json(res, 200, result);
      return;
    }

    if (req.method === 'GET' && path === '/api/photos') {
      const photos = await getPhotos();
      json(res, 200, { photos });
      return;
    }

    if (req.method === 'POST' && path === '/api/photos') {
      verifyAdmin(req);
      const body = await readJson(req, MAX_PHOTOS_BODY_BYTES);
      const result = await handleSavePhotos(body);
      json(res, 200, result);
      return;
    }

    if (req.method === 'POST' && path === '/api/customers') {
      const body = await readJson(req);
      const result = await handleCreateCustomer(body);
      json(res, 201, result);
      return;
    }

    if (req.method === 'GET' && path === '/api/customers') {
      await authorizePdv(req);
      const result = await handleGetCustomers();
      json(res, 200, result);
      return;
    }

    if (req.method === 'POST' && path === '/api/customers/upsert') {
      verifyAdmin(req);
      const body = await readJson(req);
      const result = await handleUpsertCustomerAdmin(body);
      json(res, 200, result);
      return;
    }

    if (req.method === 'POST' && path === '/api/customers/delete') {
      verifyAdmin(req);
      const body = await readJson(req);
      const result = await handleDeleteCustomerAdmin(body);
      json(res, 200, result);
      return;
    }

    if (req.method === 'POST' && path === '/api/customers/credit-check') {
      verifyAdmin(req);
      const body = await readJson(req);
      json(res, 200, await handleCreditCheckCustomer(body));
      return;
    }

    if (req.method === 'POST' && path === '/api/customers/activate') {
      verifyAdmin(req);
      const body = await readJson(req);
      json(res, 200, await handleActivateCustomer(body));
      return;
    }
    if (req.method === 'POST' && path === '/api/customers/release-credit') {
      verifyAdmin(req);
      const body = await readJson(req);
      json(res, 200, await handleReleaseCustomerCredit(body));
      return;
    }
    if (req.method === 'GET' && path === '/api/geo/reverse') {
      await authorizePdv(req);
      const lat = Number(url.searchParams.get('lat'));
      const lon = Number(url.searchParams.get('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        throw new HttpError(400, 'Informe uma localização válida (latitude e longitude).');
      }
      json(res, 200, await reverseGeocodeLocation(lat, lon));
      return;
    }
    if (req.method === 'GET' && path === '/api/catalog') {
      json(res, 200, await handleGetCatalog());
      return;
    }

    if (req.method === 'GET' && path === '/api/products') {
      verifyAdmin(req);
      json(res, 200, await handleGetProductsAdmin());
      return;
    }

    if (req.method === 'POST' && path === '/api/products') {
      verifyAdmin(req);
      const body = await readJson(req);
      json(res, 200, await handleSaveProducts(body));
      return;
    }

    if (req.method === 'POST' && path === '/api/products/upsert') {
      verifyAdmin(req);
      const body = await readJson(req);
      json(res, 200, await handleUpsertProduct(body));
      return;
    }

    if (req.method === 'GET' && path === '/api/dashboard') {
      verifyAdmin(req);
      json(res, 200, await handleDashboard(url));
      return;
    }

    if (req.method === 'GET' && path === '/api/finance') {
      verifyAdmin(req);
      json(res, 200, await getFinance());
      return;
    }

    if (req.method === 'POST' && path === '/api/finance') {
      verifyAdmin(req);
      const body = await readJson(req, 2_000_000);
      const saved = await saveFinance(body);
      json(res, 200, { ok: true, ...saved });
      return;
    }

    if (req.method === 'GET' && path === '/api/results') {
      verifyAdmin(req);
      const days = Math.max(1, Math.min(365, Number(url.searchParams.get('days')) || 30));
      const sales = await getSales();
      const now = new Date();
      const fromDate = new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
      const from = toSaoPauloDate(fromDate);
      const today = toSaoPauloDate(now);
      const inRange = sales.filter((s) => { const day = toSaoPauloDate(new Date(s.criadoEm)); return day >= from && day <= today; });
      const total = Math.round(inRange.reduce((a,s)=>a+(Number(s.total)||0),0)*100)/100;
      const quantidade = inRange.length;
      const ticket = quantidade ? Math.round((total/quantidade)*100)/100 : 0;

      const byProduct = new Map();
      const byCustomer = new Map();
      const bySeller = new Map();
      const byDay = new Map();
      for (const s of inRange) {
        const day = toSaoPauloDate(new Date(s.criadoEm));
        byDay.set(day, Math.round(((byDay.get(day)||0) + (Number(s.total)||0))*100)/100);
        const cname = String(s?.cliente?.nome || 'Sem cliente').trim() || 'Sem cliente';
        const ckey = cname.toLowerCase();
        const cprev = byCustomer.get(ckey) || { nome: cname, total: 0, quantidade: 0 };
        cprev.total = Math.round((cprev.total + (Number(s.total)||0))*100)/100;
        cprev.quantidade += 1;
        byCustomer.set(ckey, cprev);

        const seller = String(s?.vendedor || 'Sem vendedor').trim() || 'Sem vendedor';
        const skey = seller.toLowerCase();
        const sprev = bySeller.get(skey) || { nome: seller, total: 0, quantidade: 0 };
        sprev.total = Math.round((sprev.total + (Number(s.total)||0))*100)/100;
        sprev.quantidade += 1;
        bySeller.set(skey, sprev);

        for (const it of (s.itens||[])) {
          const key = String(it.code || it.nome || 'item');
          const prev = byProduct.get(key) || { code: it.code||'', nome: it.nome||'Item', qtd: 0, total: 0 };
          prev.qtd = Math.round((prev.qtd + (Number(it.qtd)||0))*100)/100;
          prev.total = Math.round((prev.total + (Number(it.subtotal)||0))*100)/100;
          byProduct.set(key, prev);
        }
      }
      const topProdutos = Array.from(byProduct.values()).sort((a,b)=>b.qtd-a.qtd || b.total-a.total).slice(0,10);
      const topClientes = Array.from(byCustomer.values()).sort((a,b)=>b.total-a.total).slice(0,10);
      const topVendedores = Array.from(bySeller.values()).sort((a,b)=>b.total-a.total).slice(0,10);
      const porDia = Array.from(byDay.entries()).map(([date,total])=>({date,total})).sort((a,b)=>a.date.localeCompare(b.date));

      json(res, 200, { periodo:{from,to:today,days}, resumo:{total,quantidade,ticket}, topProduto: topProdutos[0]||null, topCliente: topClientes[0]||null, topVendedor: topVendedores[0]||null, topProdutos, topClientes, topVendedores, porDia });
      return;
    }

    // ---------- Daggo IA ----------
    if (req.method === 'POST' && path === '/api/assistant/chat') {
      const body = await readJson(req);
      json(res, 200, await handleAssistantChat(req, body));
      return;
    }

    // ---------- App do vendedor (PDV) ----------
    if (req.method === 'GET' && path === '/api/seller/data') {
      const seller = await verifySeller(req);
      const erp = await getErp();
      json(res, 200, { ok: true, seller, erp: sellerPdvErp(erp, seller) });
      return;
    }

    // ---------- App do entregador ----------
    if (req.method === 'GET' && path === '/api/driver/data') {
      const driver = await verifyDriver(req);
      json(res, 200, { ...(await buildDriverData()), driver });
      return;
    }

    if (req.method === 'GET' && path === '/api/driver/route') {
      await verifyDriver(req);
      const deliveryId = String(url.searchParams.get('deliveryId') || '').trim();
      json(res, 200, await driverDeliveryRoute(deliveryId));
      return;
    }

    if (req.method === 'POST' && path === '/api/driver/route/optimize') {
      await verifyDriver(req);
      const body = await readJson(req);
      const ids = Array.isArray(body?.deliveryIds) ? body.deliveryIds : (Array.isArray(body?.ids) ? body.ids : []);
      json(res, 200, await optimizeDeliveryRoute(ids));
      return;
    }

    const driverStatusMatch = path.match(/^\/api\/driver\/deliveries\/([^/]+)\/status$/);
    if (req.method === 'POST' && driverStatusMatch) {
      const driver = await verifyDriver(req);
      const body = await readJson(req);
      const action = body?.action ?? body?.status ?? '';
      json(res, 200, await updateDriverDeliveryStatus(decodeURIComponent(driverStatusMatch[1]), action, {
        clientActionId: body?.clientActionId,
        createdAt: body?.createdAt,
        driver
      }));
      return;
    }

    if (req.method === 'GET' && path === '/api/erp/route') {
      verifyAdmin(req);
      const origin = String(url.searchParams.get('origin') || '').trim();
      const destination = String(url.searchParams.get('destination') || '').trim();
      const city = String(url.searchParams.get('city') || '').trim();
      if (!origin || !destination) throw new HttpError(400, 'Informe o endereço de origem e o endereço de destino.');
      if (origin.length > 300 || destination.length > 300 || city.length > 120) {
        throw new HttpError(400, 'Endereço muito longo para calcular a rota.');
      }
      json(res, 200, await resolveDeliveryRoute(origin, destination, city));
      return;
    }

    const recChargeMatch = path.match(/^\/api\/finance\/receivables\/([^/]+)\/charge-whatsapp$/);
    if (req.method === 'POST' && recChargeMatch) {
      // Removido bypass opcional: if (VIDEOS_ADMIN_TOKEN) verifyAdmin(req);
      verifyAdmin(req);
      const recId = decodeURIComponent(recChargeMatch[1] || '');
      const erp = await getErp();
      const recs = Array.isArray(erp.receivables) ? erp.receivables : [];
      const rec = recs.find(r => String(r?.id) === String(recId));
      if (!rec) throw new HttpError(404, 'Conta a receber n?o encontrada.');

      const normName = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
      const customers = await getCustomers('pdv');
      const cust = (Array.isArray(customers) ? customers : []).find(c => normName(c?.nome || c?.name) === normName(rec.customer));
      const body = await readJson(req).catch(() => ({}));
      const phone = String(body?.phone || cust?.whatsapp || cust?.telefone || cust?.celular || cust?.phone || '').replace(/\D/g, '');
      if (!phone) throw new HttpError(400, 'Cliente sem telefone/WhatsApp cadastrado. Cadastre o telefone do cliente ou informe o n?mero.');

      const valor = Number(rec.amount || 0).toLocaleString('pt-BR', { style:'currency', currency:'BRL' });
      const venc = rec.dueDate ? String(rec.dueDate).split('-').reverse().join('/') : 'n?o informado';
      const metodo = String(rec.method || '').trim();
      const desc = String(rec.description || 'Cobran?a').trim();
      const nome = String(rec.customer || 'cliente').trim();
      const linhas = [
        `Ol?, ${nome}!`,
        `Aqui ? da Daggo Qu?mica.`,
        ``,
        `Lembrete de cobran?a:`,
        `? ${desc}`,
        `? Valor: ${valor}`,
        `? Vencimento: ${venc}`,
      ];
      if (metodo) linhas.push(`? Forma: ${metodo}`);
      linhas.push('', 'Se j? tiver pago, pode desconsiderar esta mensagem.');
      const message = linhas.join('\n');

      let result;
      try {
        result = await sendWhatsApp(phone, message);
      } catch (err) {
        throw new HttpError(400, err?.message || 'Falha ao enviar WhatsApp.');
      }
      json(res, 200, { ok: true, sent: true, phone, message, result });
      return;
    }

    if (req.method === 'GET' && path === '/api/config/keys') {
      // Removido bypass opcional: if (VIDEOS_ADMIN_TOKEN) verifyAdmin(req);
      verifyAdmin(req);
      const map = await readEnvFileMap();
      json(res, 200, getConfigKeysPayload(map));
      return;
    }

    if (req.method === 'POST' && path === '/api/config/keys') {
      // Removido bypass opcional: if (VIDEOS_ADMIN_TOKEN) verifyAdmin(req);
      verifyAdmin(req);
      const body = await readJson(req, 200_000);
      const incoming = (body && typeof body === 'object' && body.keys && typeof body.keys === 'object') ? body.keys : body;
      const updates = {};
      for (const def of CONFIG_KEYS) {
        if (!incoming || !Object.prototype.hasOwnProperty.call(incoming, def.key)) continue;
        const raw = String(incoming[def.key] ?? '').trim();
        // if secret and empty string sent, do not overwrite existing (use clear=true to clear)
        if (def.secret && !raw && !incoming[def.key + '__clear']) continue;
        if (incoming[def.key + '__clear']) {
          updates[def.key] = '';
          process.env[def.key] = '';
          continue;
        }
        updates[def.key] = raw;
        process.env[def.key] = raw;
      }
      const merged = await writeEnvFileMap(updates);
      refreshRuntimeConfigFromEnv();
      json(res, 200, { ok: true, saved: Object.keys(updates), ...getConfigKeysPayload(merged) });
      return;
    }


    // -----------------------------------------------------------------
    // Produ??o (app simples / integra??es): lista produtos e lan?a produ??o
    // -----------------------------------------------------------------
    if (req.method === 'GET' && path === '/api/producao/acesso') {
      const auth = await authorizeProduction(req);
      json(res, 200, { ok: true, usuario: auth.user || { id: 'admin', name: 'Administrador' }, papel: auth.role });
      return;
    }

    if (req.method === 'GET' && (path === '/api/producao/produtos' || path === '/api/produtos')) {
      await authorizeProduction(req);
      const [erp, catalog] = await Promise.all([getErp(), getProducts(PDV_CATALOG)]);
      const erpProducts = Array.isArray(erp?.products) ? erp.products : [];
      const byCode = new Map();
      const byName = new Map();
      for (const p of erpProducts) {
        const code = String(p?.code || '').trim();
        const name = String(p?.name || '').trim();
        if (code) byCode.set(normalizeTextKey(code), p);
        if (name) byName.set(normalizeTextKey(name), p);
      }
      const list = [];
      const seen = new Set();
      const push = (item) => {
        const code = String(item.codigo || '').trim();
        const nome = String(item.nome || '').trim();
        const key = normalizeTextKey(code) || normalizeTextKey(nome);
        if (!key || seen.has(key) || !nome) return;
        seen.add(key);
        list.push(item);
      };
      for (const c of (Array.isArray(catalog) ? catalog : [])) {
        const code = String(c?.code || '').trim();
        const ep = byCode.get(normalizeTextKey(code)) || byName.get(normalizeTextKey(c?.name || '')) || null;
        push({
          codigo: code,
          codigoBarras: String(ep?.barcode || c?.barcode || '').trim(),
          nome: String(c?.name || ep?.name || '').trim(),
          unidade: String(ep?.unitId || ep?.unit || c?.unit || 'UN').trim() || 'UN',
          estoque: Number(ep?.stock || 0),
          preco: Number(c?.price || ep?.price || 0)
        });
      }
      for (const p of erpProducts) {
        push({
          codigo: String(p?.code || '').trim(),
          codigoBarras: String(p?.barcode || '').trim(),
          nome: String(p?.name || '').trim(),
          unidade: String(p?.unitId || p?.unit || 'UN').trim() || 'UN',
          estoque: Number(p?.stock || 0),
          preco: Number(p?.price || 0)
        });
      }
      json(res, 200, { produtos: list });
      return;
    }

    if (req.method === 'POST' && path === '/api/producao') {
      const productionAuth = await authorizeProduction(req);
      const body = await readJson(req, 2_000_000);
      const lancamentos = Array.isArray(body?.lancamentos) ? body.lancamentos : null;
      if (!lancamentos) throw new HttpError(400, 'Envie os lançamentos (lancamentos).');
      if (lancamentos.length > 500) throw new HttpError(400, 'Muitos lançamentos.');
      const erp = await getErp();
      erp.products = Array.isArray(erp.products) ? erp.products : [];
      erp.stockMoves = Array.isArray(erp.stockMoves) ? erp.stockMoves : [];
      erp.productions = Array.isArray(erp.productions) ? erp.productions : [];
      erp.productionInputs = Array.isArray(erp.productionInputs) ? erp.productionInputs : [];
      erp.productionFormulas = Array.isArray(erp.productionFormulas) ? erp.productionFormulas : [];
      const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
      const byCode = new Map();
      const byName = new Map();
      for (const p of erp.products) {
        const code = String(p?.code || '').trim();
        const name = String(p?.name || '').trim();
        if (code) byCode.set(normalizeTextKey(code), p);
        if (name) byName.set(normalizeTextKey(name), p);
      }
      const existingExternalIds = new Set(
        erp.productions.map((p) => String(p?.externalId || '').trim()).filter(Boolean)
      );
      const today = new Date().toISOString().slice(0, 10);
      const inputList = erp.productionInputs;
      const formulas = erp.productionFormulas;
      const findFormula = (prod, raw) => {
        const fid = String(raw?.formulaId || raw?.formula || '').trim();
        if (fid) {
          const byId = formulas.find((f) => String(f?.id || '') === fid);
          if (byId) return byId;
        }
        const codeKey = normalizeTextKey(String(prod?.code || '').trim());
        const nameKey = normalizeTextKey(String(prod?.name || '').trim());
        return formulas.find((f) => {
          const fk = normalizeTextKey(String(f?.productKey || '').trim());
          if (fk && ((codeKey && fk === codeKey) || (nameKey && fk === nameKey))) return true;
          const fc = normalizeTextKey(String(f?.productCode || '').trim());
          if (fc && codeKey && fc === codeKey) return true;
          const fn = normalizeTextKey(String(f?.productName || '').trim());
          if (fn && nameKey && fn === nameKey) return true;
          return false;
        }) || null;
      };
      const findInput = (ins) => {
        const id = String(ins?.id || '').trim();
        if (id) {
          const rec = inputList.find((x) => String(x?.id || '') === id);
          if (rec) return rec;
        }
        const nm = normalizeTextKey(String(ins?.name || '').trim());
        if (!nm) return null;
        return inputList.find((x) => normalizeTextKey(String(x?.name || '').trim()) === nm) || null;
      };
      const applied = [];
      const planned = [];
      const totals = new Map();
      for (const raw of lancamentos) {
        const extId = String(raw?.id || '').trim();
        if (extId && existingExternalIds.has(extId)) {
          applied.push({ id: extId, duplicado: true });
          continue;
        }
        const codigo = String(raw?.codigo || raw?.code || '').trim();
        const nome = String(raw?.produto || raw?.name || raw?.nome || '').trim();
        const qtd = round2(raw?.quantidade ?? raw?.qty ?? raw?.qtd);
        if ((!nome && !codigo) || !(qtd > 0)) continue;
        let p = (codigo ? byCode.get(normalizeTextKey(codigo)) : null) || (nome ? byName.get(normalizeTextKey(nome)) : null);
        if (!p) {
          p = {
            id: 'prd-' + Math.random().toString(36).slice(2, 10),
            code: codigo,
            name: nome || codigo || 'Produto',
            type: 'simples', brandId: '', groupId: '', unitId: String(raw?.unidade || raw?.unit || 'UN').trim() || 'UN', gradeId: '',
            cost: 0, price: 0, promoPrice: 0, wholesalePrice: 0, wholesaleMinQty: 0,
            stock: 0, minStock: 0, image: '', active: true
          };
          erp.products.push(p);
          if (codigo) byCode.set(normalizeTextKey(codigo), p);
          if (nome) byName.set(normalizeTextKey(nome), p);
        }
        const formula = findFormula(p, raw);
        const used = [];
        const formulaIns = Array.isArray(formula?.insumos) ? formula.insumos : [];
        if (formulaIns.length) {
          const yieldQty = Number(formula.yieldQty) > 0 ? Number(formula.yieldQty) : 1;
          const factor = qtd / yieldQty;
          for (const ins of formulaIns) {
            const rec = findInput(ins);
            if (!rec) continue;
            const want = round2(Number(ins?.qty || 0) * factor);
            if (!(want > 0)) continue;
            used.push({ rec, want });
            totals.set(rec, round2((totals.get(rec) || 0) + want));
          }
        }
        const recDate = String(raw?.data || '').slice(0, 10) || today;
        const note = String(raw?.observacao || raw?.note || '').trim() || 'Lançamento pelo app de produção';
        planned.push({ raw, extId, codigo, nome, qtd, p, recDate, note, used });
      }
      for (const [rec, want] of totals.entries()) {
        const stock = Number(rec.stock || 0);
        if (stock + 1e-9 < want) {
          const unit = rec.unit || 'Un';
          throw new HttpError(400, 'Estoque insuficiente de "' + (rec.name || rec.id) + '" (disponível ' + round2(stock) + ' ' + unit + '; necessário ' + want + ' ' + unit + ').');
        }
      }
      for (const item of planned) {
        const { raw, extId, qtd, p, recDate, note, used } = item;
        p.stock = round2(Number(p.stock || 0) + qtd);
        let inputsCost = 0;
        const recInputs = [];
        for (const { rec, want } of used) {
          rec.stock = round2(Number(rec.stock || 0) - want);
          const unitCost = Number(rec.cost || 0);
          inputsCost += want * unitCost;
          recInputs.push({ id: rec.id, code: rec.code || '', name: rec.name || '', unit: rec.unit || 'Un', qty: want, cost: unitCost });
        }
        const recCost = recInputs.length ? round2(inputsCost / qtd) : round2(Number(p.cost || 0));
        const rec = {
          id: 'prod-' + Math.random().toString(36).slice(2, 10),
          date: recDate,
          productCode: p.code || item.codigo,
          productName: p.name || item.nome,
          qty: qtd,
          cost: recCost,
          note,
          inputs: recInputs,
          source: String(raw?.leitura || raw?.source || '').trim(),
          externalId: extId
        };
        erp.productions.push(rec);
        erp.stockMoves.push({
          id: 'mov-' + Math.random().toString(36).slice(2, 10),
          date: recDate,
          type: 'producao',
          productCode: rec.productCode,
          productName: rec.productName,
          qty: qtd,
          fromLocation: 'Produção',
          toLocation: 'Estoque',
          note,
          user: String(raw?.operador || productionAuth?.user?.name || 'App Produção').trim() || 'App Produção'
        });
        if (extId) existingExternalIds.add(extId);
        applied.push({
          id: extId || rec.id,
          codigo: rec.productCode,
          produto: rec.productName,
          quantidade: qtd,
          estoque: p.stock,
          insumos: recInputs.map((i) => ({ id: i.id, nome: i.name, quantidade: i.qty, unidade: i.unit }))
        });
      }
      if (applied.some((x) => !x.duplicado)) await saveErp(erp);
      json(res, 200, { ok: true, aplicados: applied.filter((x) => !x.duplicado).length, itens: applied });
      return;
    }
    if (req.method === 'GET' && path === '/api/erp') {
      verifyAdmin(req);
      json(res, 200, await getErp());
      return;
    }

    if (req.method === 'POST' && path === '/api/erp') {
      verifyAdmin(req);
      const body = await readJson(req, 5_000_000);
      const prev = await getErp();
      const prevDeliveryIds = new Set((Array.isArray(prev?.deliveries) ? prev.deliveries : []).map((d) => String(d?.id || '')));
      const saved = await saveErp(body);
      // Baixa de estoque quando uma entrega entra na aba/lista de entregas
      try {
        const nextDeliveries = Array.isArray(saved?.deliveries) ? saved.deliveries : (Array.isArray(body?.deliveries) ? body.deliveries : []);
        const newDeliveries = nextDeliveries.filter((d) => d && d.id && !prevDeliveryIds.has(String(d.id)));
        if (newDeliveries.length) {
          const sales = await getSales();
          const list = Array.isArray(sales) ? sales : [];
          let touched = false;
          for (const d of newDeliveries) {
            const saleId = String(d.saleId || '').trim();
            if (!saleId) continue;
            const sale = list.find((s) => String(s.id) === saleId);
            if (!sale || sale.stockAppliedAt) continue;
            if (await applySaleStockToErp(sale)) {
              sale.stockAppliedAt = new Date().toISOString();
              touched = true;
            }
          }
          if (touched) await saveSales(list);
        }
      } catch (e) {
        console.error('[erp] Falha ao baixar estoque ao criar entrega:', e?.message || e);
      }
      json(res, 200, { ok: true, ...saved });
      return;
    }

    if (req.method === 'GET' && path === '/api/finance/summary') {
      verifyAdmin(req);
      const finance = await getFinance();
      const month = String(url.searchParams.get('month') || '').trim(); // YYYY-MM
      const txs = finance.transactions.filter((t) => !month || String(t.date || '').startsWith(month));
      const sum = (arr) => Math.round(arr.reduce((a, b) => a + (Number(b.amount) || 0), 0) * 100) / 100;
      const receitas = sum(txs.filter(t => t.type === 'receita'));
      const despesas = sum(txs.filter(t => t.type === 'despesa'));
      const saldo = Math.round((receitas - despesas) * 100) / 100;

      const byCategory = {};
      for (const t of txs) {
        if (t.type === 'transferencia') continue;
        const key = t.categoryId || 'sem-categoria';
        byCategory[key] = byCategory[key] || { categoryId: key, receita: 0, despesa: 0 };
        byCategory[key][t.type] += Number(t.amount) || 0;
      }
      for (const k of Object.keys(byCategory)) {
        byCategory[k].receita = Math.round(byCategory[k].receita * 100) / 100;
        byCategory[k].despesa = Math.round(byCategory[k].despesa * 100) / 100;
      }

      // monthly series (last 12 months)
      const byMonthMap = new Map();
      for (const t of finance.transactions) {
        const m = String(t.date || '').slice(0,7);
        if (!m) continue;
        const prev = byMonthMap.get(m) || { month: m, receita: 0, despesa: 0, saldo: 0 };
        if (t.type === 'receita') prev.receita += Number(t.amount) || 0;
        if (t.type === 'despesa') prev.despesa += Number(t.amount) || 0;
        byMonthMap.set(m, prev);
      }
      const byMonth = Array.from(byMonthMap.values()).map(v => ({
        month: v.month,
        receita: Math.round(v.receita*100)/100,
        despesa: Math.round(v.despesa*100)/100,
        saldo: Math.round((v.receita-v.despesa)*100)/100
      })).sort((a,b)=>a.month.localeCompare(b.month)).slice(-12);

      // account balances
      const accountBalances = finance.accounts.map((acc) => {
        let bal = Number(acc.openingBalance) || 0;
        for (const t of finance.transactions) {
          if (t.type === 'receita' && t.accountId === acc.id) bal += Number(t.amount) || 0;
          if (t.type === 'despesa' && t.accountId === acc.id) bal -= Number(t.amount) || 0;
          if (t.type === 'transferencia' && t.accountId === acc.id) bal -= Number(t.amount) || 0;
          if (t.type === 'transferencia' && t.toAccountId === acc.id) bal += Number(t.amount) || 0;
        }
        return { ...acc, balance: Math.round(bal * 100) / 100 };
      });

      json(res, 200, {
        month: month || null,
        totals: { receitas, despesas, saldo },
        byCategory: Object.values(byCategory),
        byMonth,
        accounts: accountBalances,
        counts: { transactions: txs.length, goals: finance.goals.length, budgets: finance.budgets.length, notes: finance.notes.length }
      });
      return;
    }

    if (req.method === 'GET' && path === '/api/finance/export.csv') {
      verifyAdmin(req);
      const finance = await getFinance();
      const header = ['id','data','tipo','descricao','valor','contaId','contaDestinoId','categoriaId','tags','status','observacao'];
      const esc = (v) => '"' + String(v ?? '').replace(/"/g,'""') + '"';
      const rows = finance.transactions.map((t) => [t.id,t.date,t.type,t.description,t.amount,t.accountId,t.toAccountId,t.categoryId,(t.tags||[]).join('|'),t.status,t.note].map(esc).join(';'));
      const csv = '\uFEFF' + header.join(';') + '\n' + rows.join('\n');
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="financeiro-daggo.csv"',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(csv);
      return;
    }

    if (req.method === 'GET' && path === '/api/finance/backup.json') {
      verifyAdmin(req);
      const finance = await getFinance();
      const payload = JSON.stringify({ exportedAt: new Date().toISOString(), finance }, null, 2);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="backup-daggo.json"',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(payload);
      return;
    }

    if (req.method === 'POST' && path === '/api/sales') {
      const auth = await authorizePdv(req);
      const body = await readJson(req);
      const result = await handleCreateSale(body, { seller: auth.seller });
      const pendingPayment = ['aguardando_pagamento', 'aguardando_aprovacao'].includes(String(result.venda?.status || ''));
      if (!pendingPayment && !result.venda.stockAppliedAt && await applySaleStockToErp(result.venda)) {
        const updated = await updateSale(result.venda.id, { stockAppliedAt: new Date().toISOString() });
        if (updated) result.venda = updated;
      }
      json(res, result.duplicate ? 200 : 201, result);
      return;
    }

    const saleStatusMatch = path.match(/^\/api\/sales\/([^/]+)\/status$/);
    if (req.method === 'POST' && saleStatusMatch) {
      // Removido bypass opcional: try { verifyAdmin(req); } catch {}
      verifyAdmin(req);
      const saleId = decodeURIComponent(saleStatusMatch[1]);
      const body = await readJson(req).catch(() => ({}));
      const nextStatus = String(body.status || '').trim().toLowerCase();
      const nextFulfillment = String(body.fulfillmentStatus || '').trim().toLowerCase();
      const sales = await getSales();
      const list = Array.isArray(sales) ? sales : [];
      const sale = list.find((s) => String(s.id) === String(saleId));
      if (!sale) { json(res, 404, { error: 'Venda n?o encontrada.' }); return; }
      if (nextStatus) sale.status = nextStatus;
      if (nextFulfillment) sale.fulfillmentStatus = nextFulfillment;
      if (nextStatus === 'concluida' || nextStatus === 'pago') {
        sale.paymentConfirmedValue = Number(sale.total) || Number(sale.paymentConfirmedValue) || 0;
        sale.paymentConfirmedAt = sale.paymentConfirmedAt || new Date().toISOString();
      }
      await saveSales(list);

      // sincroniza pr?-venda do ERP (se existir)
      try {
        const erp = await getErp();
        const preSales = Array.isArray(erp.preSales) ? erp.preSales : [];
        const ps = preSales.find((p) => String(p.saleId || '') === String(saleId));
        if (ps) {
          if (nextFulfillment === 'faturada' || nextStatus === 'concluida' || nextStatus === 'pago') {
            ps.status = 'faturada';
            ps.paidAt = sale.paymentConfirmedAt || ps.paidAt || '';
          }
          if (nextStatus === 'aguardando_pagamento') {
            ps.status = 'aguardando_pagamento';
            ps.paidAt = '';
          }
          await saveErp(erp);
        }
      } catch {}

      json(res, 200, { ok: true, sale });
      return;
    }

    if (req.method === 'GET' && path === '/api/sales') {
      const auth = await authorizePdv(req);
      const result = await handleGetSales(url, { seller: auth.seller });
      json(res, 200, result);
      return;
    }

    const saleMatch = path.match(/^\/api\/sales\/([^/]+)$/);
    if (req.method === 'GET' && saleMatch) {
      verifyAdmin(req);
      const result = await handleGetSale(decodeURIComponent(saleMatch[1]));
      json(res, 200, result);
      return;
    }

    if (req.method === 'POST' && path === '/api/pdv/charge') {
      await authorizePdv(req);
      const body = await readJson(req);
      const metodo = String(body?.metodo || '').trim();
      const hasPix = ['pix','pix_m','pix_pos'].includes(metodo);
      const hasBoleto = metodo === 'boleto';
      const hasPrazo = metodo === 'a_prazo';
      const hasCrediario = metodo === 'crediario';
      if (!hasPix && !hasBoleto && !hasCrediario && !hasPrazo) { json(res, 400, { error: 'Método inválido para cobrança.' }); return; }
      const total = normalizeMoney(body?.valor);
      if (!(total > 0)) { json(res, 400, { error: 'Valor inválido.' }); return; }
      const parcelas = Math.max(1, Math.round(Number(body?.parcelas || 1)));
      const prazoDias = Math.max(1, Math.round(Number(body?.prazoDias || 30)));
      const clienteNome = String(body?.cliente?.nome || '').trim().slice(0,120);
      const clienteTelefone = digitsOnly(body?.cliente?.telefone || '').slice(0,20);
      const billingType = hasPix ? 'PIX' : 'BOLETO';
      let clienteExtra = { nome: clienteNome, telefone: clienteTelefone, email: '', cpfCnpj: '' };
      try {
        const customers = await getCustomers();
        const tel = digitsOnly(clienteTelefone);
        const found = (Array.isArray(customers)?customers:[]).find((c)=> tel && digitsOnly(c?.telefone||c?.phone||'')===tel) ||
                      (Array.isArray(customers)?customers:[]).find((c)=> clienteNome && String(c?.nome||c?.name||'').trim().toLowerCase()===clienteNome.toLowerCase());
        if (found) clienteExtra = { nome: String(found.nome||found.name||clienteNome).trim(), telefone: String(found.telefone||found.phone||clienteTelefone).trim(), email: String(found.email||'').trim(), cpfCnpj: digitsOnly(found.cpfCnpj||found.cpf||found.cnpj||found.document||found.documento||'') };
      } catch {}
      if (!(process.env.ASAAS_API_KEY || process.env.ASAAS_TOKEN)) { json(res, 400, { error: 'Asaas não configurado no servidor.' }); return; }
      if (!clienteExtra.cpfCnpj || ![11,14].includes(clienteExtra.cpfCnpj.length)) { json(res, 400, { error: 'CPF/CNPJ do cliente é obrigatório para gerar cobrança. Complete o cadastro do cliente.' }); return; }
      const customerId = await findOrCreateCustomer({ nome: clienteExtra.nome || clienteNome || 'Cliente PDV', email: clienteExtra.email || `${digitsOnly(clienteTelefone)||'cliente'}@daggo.local`, cpfCnpj: clienteExtra.cpfCnpj, telefone: clienteExtra.telefone || clienteTelefone });
      const nParcelas = (billingType === 'BOLETO' && hasCrediario) ? parcelas : 1;
      const valorParcela = Math.round((total / nParcelas) * 100) / 100;
      let acumulado = 0; const charges = [];
      for (let i=0;i<nParcelas;i++){
        const isLast = i===nParcelas-1;
        const valor = isLast ? Math.round((total-acumulado)*100)/100 : valorParcela;
        acumulado = Math.round((acumulado+valor)*100)/100;
        const dueDays = hasPrazo ? prazoDias : (3 + i*30);
        const dueDate = toSaoPauloDate(new Date(Date.now() + dueDays * 24*60*60*1000));
        const payment = await createPayment({ customerId, billingType, value: valor, dueDate, description: `Cobrança PDV (${i+1}/${nParcelas}) — Daggo Química`, externalReference: '' });
        const entry = { provider:'asaas', billingType, paymentId: payment.id, invoiceUrl: payment.invoiceUrl||'', bankSlipUrl: payment.bankSlipUrl||'', dueDate, installment:i+1, installments:nParcelas, value: valor };
        if (billingType === 'PIX') { const qr = await getPixQrCode(payment.id); entry.pix = { payload: qr.payload||'', encodedImage: qr.encodedImage||'', expirationDate: toIsoOr(qr.expirationDate,'') }; }
        else { const field = await getIdentificationField(payment.id); entry.boleto = { linha: field.linha||'', digits: field.digits||'', nossoNumero: field.nossoNumero||payment.nossoNumero||'' }; }
        charges.push(entry);
      }
      const charge = { ...charges[0], charges, installments:nParcelas, customerId };

      // Envio automático por WhatsApp (Z-API) quando possível
      let whatsapp = { sent: false };
      const waPhone = digitsOnly(clienteTelefone || clienteExtra.telefone || '');
      try {
        if (waPhone) {
          const base = `Olá${clienteExtra.nome ? ' ' + clienteExtra.nome : ''}! Segue o pagamento da sua compra no valor de R$ ${Number(total).toFixed(2).replace('.', ',')}.`;
          let msg = base;
          if (billingType === 'PIX' && charge?.pix?.payload) msg = base + `\n\nPIX (copia e cola):\n${charge.pix.payload}`;
          else if (charges.length > 1) msg = base + '\n\n' + charges.map((c,i)=>{ const link=c.bankSlipUrl||c.invoiceUrl||''; const dig=c.boleto?.linha||c.boleto?.digits||''; return `Boleto ${i+1}/${charges.length} (R$ ${Number(c.value||0).toFixed(2).replace('.',',')} - venc. ${c.dueDate||''}): ${link}${dig ? '\nLinha digitável: '+dig : ''}`; }).join('\n\n');
          else { const link=charge.bankSlipUrl||charge.invoiceUrl||''; const dig=charge?.boleto?.linha||charge?.boleto?.digits||''; msg = base + (link ? `\n\nBoleto: ${link}${dig ? '\nLinha digitável: '+dig : ''}` : ''); }
          const r = await sendWhatsApp(waPhone, msg);
          whatsapp = { sent: true, messageId: r?.messageId || null };
        } else {
          whatsapp = { sent: false, error: 'Telefone do cliente ausente.' };
        }
      } catch (e) {
        console.error('[pdv/charge] falha ao enviar WhatsApp:', e?.message || e);
        whatsapp = { sent: false, error: e?.message || String(e) };
      }

      json(res, 200, { ok:true, charge, whatsapp });
      return;
    }

    if (req.method === 'POST' && path === '/api/checkout') {
      const body = await readJson(req);
      const result = await handleCheckout(body);
      json(res, 201, result);
      return;
    }

    if (req.method === 'GET' && path === '/api/storefront') {
      json(res, 200, await storefrontPayload());
      return;
    }

    if (req.method === 'POST' && path === '/api/storefront/order') {
      const body = await readJson(req);
      const result = await handleCreateStorefrontOrder(body);
      json(res, 201, result);
      return;
    }

    if (req.method === 'POST' && path === '/api/nuvemshop/sync') {
      verifyAdmin(req);
      const body = await readJson(req);
      const result = await handleNuvemshopSync(body);
      json(res, 200, result);
      return;
    }

    if (req.method === 'POST' && path === '/api/efi/pix') {
      await authorizePdv(req);
      const body = await readJson(req);
      const result = await handleEfiPix(body);
      json(res, 200, result);
      return;
    }

    if (req.method === 'POST' && path === '/api/efi/boleto') {
      verifyAdmin(req);
      const body = await readJson(req);
      const result = await handleEfiBoleto(body);
      json(res, 200, result);
      return;
    }

    if (req.method === 'POST' && path === '/api/asaas/boleto') {
      verifyAdmin(req);
      const body = await readJson(req);
      const result = await handleAsaasBoleto(body);
      json(res, 200, result);
      return;
    }

    if (req.method === 'POST' && path === '/api/asaas/remessa') {
      verifyAdmin(req);
      const body = await readJson(req);
      const result = await handleAsaasRemessa(body);
      json(res, 200, result);
      return;
    }

    const orderMatch = path.match(/^\/api\/orders\/([^/]+)$/);
    if (req.method === 'GET' && orderMatch) {
      const result = await handleGetOrder(decodeURIComponent(orderMatch[1]), url);
      json(res, 200, result);
      return;
    }

    if (req.method === 'POST' && path === '/api/webhook/asaas') {
      const body = await readJson(req);
      const result = await handleAsaasWebhook(req, body);
      json(res, 200, result);
      return;
    }

    json(res, 404, { error: 'Rota não encontrada.' });
  } catch (error) {
    if (error instanceof HttpError) {
      json(res, error.status, { error: error.message });
      return;
    }
    if (error instanceof AsaasError) {
      console.error(`[erro] ${error.message}`);
      json(res, error.status, { error: error.message });
      return;
    }
    if (error && error.code === 'DAGGO_DATA_INVALID') {
      console.error('[dados]', error.message);
      json(res, 500, { error: 'Arquivo de dados inválido ou corrompido. Restaure o backup (.bak) da pasta de dados e tente novamente.' });
      return;
    }
    console.error('[erro]', error);
    json(res, 500, { error: 'Erro interno no servidor.' });
  }
});

const lanUrls = () => {
  const nets = os.networkInterfaces();
  const urls = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) urls.push('http://' + net.address + ':' + PORT);
    }
  }
  return urls;
};

const CASH_AUTO_EMAIL = process.env.CASH_REPORT_EMAIL || 'dyego.th@outlook.com';
const cashAutoState = { openKey: '', closeKey: '' };

const sendReportEmail = async ({ to, subject, text }) => {
  if (!RESEND_API_KEY) return { sent: false, motivo: 'RESEND_API_KEY n?o configurada' };
  const response = await fetch(`${RESEND_BASE_URL}/emails`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESEND_API_KEY}` },
    body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, text })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return { sent: false, motivo: data?.message || `Resend ${response.status}` };
  return { sent: true, id: data?.id || '' };
};

const buildCashReportText = ({ date, mode, sales, closing }) => {
  const total = (sales||[]).reduce((a,s)=>a + (Number(s.total)||0), 0);
  const byPay = {};
  for (const s of (sales||[])) {
    const k = String(s.pagamento || s.payment || 'outro').toLowerCase();
    byPay[k] = (byPay[k] || 0) + (Number(s.total)||0);
  }
  const lines = [];
  lines.push(`Daggo - ${mode === 'open' ? 'Abertura de caixa' : 'Fechamento de caixa'}`);
  lines.push(`Data: ${date}`);
  lines.push(`Hor?rio: ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
  lines.push('');
  if (mode === 'open') {
    lines.push('Caixa aberto automaticamente ?s 06:00.');
  } else {
    lines.push('Caixa fechado automaticamente ?s 20:00.');
    lines.push(`Quantidade de vendas: ${(sales||[]).length}`);
    lines.push(`Total vendido: R$ ${total.toFixed(2)}`);
    lines.push('');
    lines.push('Por forma de pagamento:');
    Object.keys(byPay).sort().forEach(k => lines.push(`- ${k}: R$ ${Number(byPay[k]).toFixed(2)}`));
    if (closing) {
      lines.push('');
      lines.push(`Abertura (fundo): R$ ${Number(closing.opening||0).toFixed(2)}`);
      lines.push(`Dinheiro contado: R$ ${Number(closing.closing||0).toFixed(2)}`);
      lines.push(`Esperado: R$ ${Number(closing.expected||0).toFixed(2)}`);
      lines.push(`Diferen?a: R$ ${Number(closing.diff||0).toFixed(2)}`);
      lines.push(`Status: ${closing.status || ''}`);
    }
    lines.push('');
    lines.push('Vendas:');
    for (const s of (sales||[])) {
      lines.push(`- ${s.id || ''} | ${String(s.criadoEm||'').slice(11,16)} | ${s.cliente?.nome || 'Consumidor final'} | ${s.pagamento || ''} | R$ ${Number(s.total||0).toFixed(2)}`);
    }
  }
  return lines.join('\n');
};

const getSalesForDate = async (dateStr) => {
  const sales = await getSales();
  const list = Array.isArray(sales) ? sales : [];
  return list.filter(s => String(s.criadoEm || '').slice(0,10) === dateStr);
};

const autoOpenCash = async () => {
  const now = new Date();
  const date = toSaoPauloDate(now);
  const key = `open:${date}`;
  if (cashAutoState.openKey === key) return;
  cashAutoState.openKey = key;
  try {
    const erp = await getErp();
    erp.cashClosings = Array.isArray(erp.cashClosings) ? erp.cashClosings : [];
    const already = erp.cashClosings.some(c => c.date === date && String(c.note||'').toLowerCase().includes('abertura autom?tica'));
    if (!already) {
      erp.cashClosings.unshift({
        id: `cx-open-${Date.now().toString(36)}`,
        date,
        user: 'Sistema',
        opening: 0,
        sales: 0,
        cashIn: 0,
        cashOut: 0,
        closing: 0,
        expected: 0,
        diff: 0,
        status: 'aberto',
        salesCount: 0,
        note: 'Abertura autom?tica (06:00)',
        createdAt: new Date().toISOString()
      });
      await saveErp(erp);
    }
    const text = buildCashReportText({ date, mode: 'open', sales: [], closing: null });
    const mail = await sendReportEmail({ to: CASH_AUTO_EMAIL, subject: `Daggo PDV - Caixa aberto (${date})`, text });
    console.log('[caixa] abertura autom?tica', date, mail);
  } catch (e) {
    console.error('[caixa] falha abertura autom?tica:', e?.message || e);
  }
};

const autoCloseCash = async () => {
  const now = new Date();
  const date = toSaoPauloDate(now);
  const key = `close:${date}`;
  if (cashAutoState.closeKey === key) return;
  cashAutoState.closeKey = key;
  try {
    const sales = await getSalesForDate(date);
    const total = sales.reduce((a,s)=>a + (Number(s.total)||0), 0);
    const cashSales = sales.filter(s => /dinheiro|cash/i.test(String(s.pagamento||''))).reduce((a,s)=>a + (Number(s.total)||0), 0);
    const erp = await getErp();
    erp.cashClosings = Array.isArray(erp.cashClosings) ? erp.cashClosings : [];
    const already = erp.cashClosings.some(c => c.date === date && String(c.note||'').toLowerCase().includes('fechamento autom?tico'));
    const closing = {
      id: `cx-close-${Date.now().toString(36)}`,
      date,
      user: 'Sistema',
      opening: 0,
      sales: total,
      cashIn: 0,
      cashOut: 0,
      closing: cashSales,
      expected: cashSales,
      diff: 0,
      status: 'fechado',
      salesCount: sales.length,
      note: 'Fechamento autom?tico (20:00)',
      createdAt: new Date().toISOString()
    };
    if (!already) {
      erp.cashClosings.unshift(closing);
      await saveErp(erp);
    }
    const text = buildCashReportText({ date, mode: 'close', sales, closing });
    const mail = await sendReportEmail({ to: CASH_AUTO_EMAIL, subject: `Daggo PDV - Fechamento de caixa (${date})`, text });
    console.log('[caixa] fechamento autom?tico', date, mail);
  } catch (e) {
    console.error('[caixa] falha fechamento autom?tico:', e?.message || e);
  }
};

const startCashAutoScheduler = () => {
  const tick = async () => {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
      const hh = Number(parts.find(p=>p.type==='hour')?.value || '0');
      const mm = Number(parts.find(p=>p.type==='minute')?.value || '0');
      const mins = hh*60 + mm;
      if (mins >= 6*60 && mins < 6*60+5) await autoOpenCash();
      if (mins >= 20*60 && mins < 20*60+5) await autoCloseCash();
    } catch (e) {
      console.error('[caixa] scheduler:', e?.message || e);
    }
  };
  tick();
  setInterval(tick, 60 * 1000);
};

server.listen(PORT, '0.0.0.0', () => {
  startCashAutoScheduler();
  const urls = lanUrls();
  if (urls.length) {
    console.log('Abra no celular (PDV):');
    for (const u of urls) console.log('  ' + u + '/pdv.html');
    console.log('App do entregador (Daggo Entregas):');
    for (const u of urls) console.log('  ' + u + '/entregador.html');
  }
  console.log(`Daggo Química backend ouvindo em http://localhost:${PORT}`);
  console.log(`Asaas: ${ASAAS_ENV} | Z-API: ${ZAPI_CHANNEL_ID ? 'configurado' : 'FALTA configurar'} | Webhook token: ${ASAAS_WEBHOOK_TOKEN ? 'ok' : 'FALTA configurar'} | Painel admin: ${VIDEOS_ADMIN_TOKEN ? 'ok' : 'FALTA configurar'} | Pedidos: ${storeInfo().type}`);
});







