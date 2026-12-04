import crypto from 'crypto';

/**
 * Módulo Central de Segurança AppSec — Plantão Aprova
 * Arquivo prefixado com "_" para NÃO ser exposto como rota HTTP pela Vercel.
 */

export const PRECO_VIP_OFICIAL = 97.00;

const ALLOWED_ORIGINS_PROD = new Set([
  'https://plantao-aprova.vercel.app',
  'https://plantaoaprova.com.br',
  'https://www.plantaoaprova.com.br'
]);

const ALLOWED_ORIGINS_DEV = new Set([
  'http://localhost:8080',
  'http://localhost:5173',
  'http://127.0.0.1:8080',
  'http://127.0.0.1:5173'
]);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

// Rate limiter em memória por instância serverless (proteção básica contra spam/flood)
const rateBuckets = new Map();

export function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
}

export function checkRateLimit(req, { limit = 8, windowMs = 60_000, scope = 'api' } = {}) {
  const ip = getClientIp(req);
  const key = `${scope}:${ip}`;
  const now = Date.now();

  // Limpeza leve para evitar crescimento indefinido da tabela
  if (rateBuckets.size > 500) {
    for (const [k, v] of rateBuckets.entries()) {
      if (now > v.resetAt) rateBuckets.delete(k);
    }
  }

  let bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(key, bucket);
  }

  bucket.count += 1;
  const remaining = Math.max(0, limit - bucket.count);
  const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

  return {
    allowed: bucket.count <= limit,
    remaining,
    retryAfterSec
  };
}

/**
 * Aplica CORS restrito apenas aos domínios oficiais do Plantão Aprova.
 * Retorna false se a origem browser for não autorizada (e já responde 403).
 */
export function applyStrictCors(req, res) {
  const origin = req.headers.origin;
  const isProd = process.env.VERCEL_ENV === 'production';

  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  res.setHeader('Cache-Control', 'no-store');

  if (!origin) {
    return true;
  }

  const allowed =
    ALLOWED_ORIGINS_PROD.has(origin) ||
    (!isProd && ALLOWED_ORIGINS_DEV.has(origin));

  if (!allowed) {
    res.status(403).json({ error: 'Origem não autorizada pela política de segurança.' });
    return false;
  }

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  return true;
}

export function isValidEmail(email) {
  return typeof email === 'string' && EMAIL_REGEX.test(email.trim().toLowerCase());
}

/**
 * Retorna exclusivamente uma baseUrl pertencente à allowlist oficial (bloqueia Host Header Injection).
 */
export function getTrustedBaseUrl(req) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS_PROD.has(origin)) {
    return origin;
  }
  const host = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '';
  const candidate = host ? `https://${host}` : '';
  if (ALLOWED_ORIGINS_PROD.has(candidate)) {
    return candidate;
  }
  return 'https://plantao-aprova.vercel.app';
}

/**
 * Lê req.body com segurança: se o cliente enviou JSON malformado, retorna { ok: false } para responder HTTP 400 limpo.
 */
export function safeReadBody(req) {
  try {
    const b = req.body;
    if (b === undefined || b === null) return { ok: true, data: {} };
    if (typeof b === 'string') {
      return { ok: true, data: JSON.parse(b) };
    }
    if (typeof b === 'object') return { ok: true, data: b };
    return { ok: false, data: null };
  } catch {
    return { ok: false, data: null };
  }
}

/**
 * Sanitiza e valida estritamente os campos do checkout (OWASP Top 10).
 * IGNORA qualquer preço enviado pelo navegador — usa sempre PRECO_VIP_OFICIAL.
 */
export function sanitizeCheckoutInput(body) {
  const raw = body && typeof body === 'object' ? body : {};

  // userId só é aceito se for um UUID válido (evita injeção no external_reference)
  const rawUserId = typeof raw.userId === 'string' ? raw.userId.trim() : '';
  const userId = UUID_REGEX.test(rawUserId) ? rawUserId : '';

  // E-mail validado e limitado
  const rawEmail = typeof raw.email === 'string' ? raw.email.trim().toLowerCase().slice(0, 120) : '';
  const email = EMAIL_REGEX.test(rawEmail)
    ? rawEmail
    : `aluno_${Date.now()}@plantaoaprova.com.br`;

  // Nome limpo de tags/caracteres de controle
  const rawNome = typeof raw.nome === 'string' ? raw.nome : '';
  const nomeLimpo = rawNome
    .replace(/[<>"'`\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'Aluno Plantão Aprova';

  const partes = nomeLimpo.split(' ');
  const firstName = partes[0] || 'Aluno';
  const lastName = partes.slice(1).join(' ') || 'Concurseiro';

  return {
    userId,
    email,
    nome: nomeLimpo,
    firstName,
    lastName,
    valor: PRECO_VIP_OFICIAL
  };
}

/**
 * Verifica a assinatura criptográfica HMAC-SHA256 (x-signature) do Webhook do Mercado Pago.
 * - Se MERCADOPAGO_WEBHOOK_SECRET estiver configurado: validação OBRIGATÓRIA com timingSafeEqual.
 * - Se ainda não estiver configurado: retorna { verified: false, skipped: true } para permitir transição sem downtime.
 */
export function verifyMercadoPagoSignature(req, paymentId) {
  const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET;
  if (!secret) {
    return { verified: false, skipped: true, reason: 'MERCADOPAGO_WEBHOOK_SECRET não configurado ainda.' };
  }

  const xSignature = req.headers['x-signature'];
  const xRequestId = req.headers['x-request-id'];

  if (!xSignature || typeof xSignature !== 'string') {
    return { verified: false, skipped: false, reason: 'Cabeçalho x-signature ausente.' };
  }

  let ts = '';
  let v1 = '';
  for (const part of xSignature.split(',')) {
    const [k, v] = part.split('=').map((s) => s?.trim());
    if (k === 'ts') ts = v || '';
    if (k === 'v1') v1 = v || '';
  }

  if (!ts || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) {
    return { verified: false, skipped: false, reason: 'Formato de x-signature inválido.' };
  }

  // Monta manifest oficial do Mercado Pago: id:<id>;request-id:<reqId>;ts:<ts>;
  const dataIdLower = paymentId ? String(paymentId).toLowerCase() : '';
  const manifestParts = [];
  if (dataIdLower) manifestParts.push(`id:${dataIdLower}`);
  if (xRequestId) manifestParts.push(`request-id:${xRequestId}`);
  manifestParts.push(`ts:${ts}`);
  const manifest = `${manifestParts.join(';')};`;

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(manifest)
    .digest('hex');

  const sigBuf = Buffer.from(v1.toLowerCase(), 'hex');
  const expBuf = Buffer.from(expectedHex.toLowerCase(), 'hex');

  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { verified: false, skipped: false, reason: 'Assinatura HMAC-SHA256 não confere.' };
  }

  return { verified: true, skipped: false };
}
