// Cliente mínimo da API do Asaas (v3) para criar cliente, boleto e obter a linha digitável.
// As variáveis de ambiente são lidas a cada chamada para refletir alterações feitas
// em Configurações → Chaves / Integrações sem precisar reiniciar o servidor.
const getBaseUrl = () => (process.env.ASAAS_BASE_URL || 'https://api-sandbox.asaas.com/v3').replace(/\/+$/, '');
const getApiKey = () => String(process.env.ASAAS_API_KEY || process.env.ASAAS_TOKEN || '').trim();

export class AsaasError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'AsaasError';
    this.status = status;
  }
}

const asaasFetch = async (method, route, body) => {
  const apiKey = getApiKey();
  if (!apiKey) throw new AsaasError('ASAAS_API_KEY não configurada no servidor.', 500);
  let response;
  try {
    response = await fetch(`${getBaseUrl()}${route}`, {
      method,
      headers: {
        access_token: apiKey,
        'Content-Type': 'application/json',
        'User-Agent': 'DaggoQuimica/1.0'
      },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch (error) {
    throw new AsaasError(`Não foi possível falar com o Asaas: ${error.message}`, 502);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = Array.isArray(data?.errors)
      ? data.errors.map((item) => item.description || item.code).filter(Boolean).join(' ')
      : '';
    const message = detail || data?.message || 'O Asaas recusou a solicitação.';
    if (response.status === 401 || response.status === 403) {
      throw new AsaasError(`Asaas: ${message} (confira a ASAAS_API_KEY e se é o ambiente sandbox/produção certo)`, 502);
    }
    throw new AsaasError(`Asaas: ${message}`, response.status === 400 ? 400 : 502);
  }
  return data;
};

export const findOrCreateCustomer = async ({ nome, email, cpfCnpj, telefone }) => {
  const query = new URLSearchParams({ email, limit: '1' });
  const found = await asaasFetch('GET', `/customers?${query.toString()}`);
  const existing = found?.data?.[0];
  if (existing?.id) return existing.id;

  const digitsPhone = String(telefone || '').replace(/\D/g, '');
  const created = await asaasFetch('POST', '/customers', {
    name: nome,
    email,
    cpfCnpj,
    ...(digitsPhone ? { mobilePhone: digitsPhone } : {}),
    externalReference: email,
    notificationDisabled: false
  });
  if (!created?.id) throw new AsaasError('Asaas não retornou o ID do cliente.', 502);
  return created.id;
};

export const createPayment = async ({ customerId, value, dueDate, description, externalReference, billingType = 'BOLETO' }) => {
  const payment = await asaasFetch('POST', '/payments', {
    customer: customerId,
    billingType,
    value: Number(value.toFixed(2)),
    dueDate,
    description,
    externalReference
  });
  if (!payment?.id) throw new AsaasError('Asaas não retornou o ID da cobrança.', 502);
  return payment;
};

export const createBoletoPayment = (args) => createPayment({ ...args, billingType: 'BOLETO' });

export const getPixQrCode = async (paymentId) => {
  const data = await asaasFetch('GET', `/payments/${paymentId}/pixQrCode`);
  if (!data?.payload) throw new AsaasError('Asaas não retornou o código PIX da cobrança.', 502);
  return {
    payload: data.payload || '',
    encodedImage: data.encodedImage || '',
    expirationDate: data.expirationDate || ''
  };
};

export const getPayment = async (paymentId) => {
  try {
    return await asaasFetch('GET', `/payments/${paymentId}`);
  } catch {
    return null;
  }
};

export const getIdentificationField = async (paymentId) => {
  try {
    const data = await asaasFetch('GET', `/payments/${paymentId}/identificationField`);
    return {
      linha: data?.identificationField || '',
      digits: data?.barCode || '',
      nossoNumero: data?.nossoNumero || ''
    };
  } catch {
    // Se a linha ainda não estiver disponível, o boleto continua acessível pelo invoiceUrl/bankSlipUrl.
    return { linha: '', digits: '', nossoNumero: '' };
  }
};
