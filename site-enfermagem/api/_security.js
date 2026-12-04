import crypto from 'crypto';

/**
 * Módulo Central de Segurança AppSec (Triple-Check Hardened) — Plantão Aprova
 * Arquivo prefixado com "_" para NÃO ser exposto como rota HTTP pela Vercel.
 */

export const PRECO_VIP_OFICIAL = 97.00;
export const MAX_BODY_BYTES = 16_384; // 16 KB (bloqueia ataques de payload gigante / DoS)
export const UPSTREAM_TIMEOUT_MS = 10_000; // 10s máx por chamada à API externa (Mercado Pago tem janela de 22s)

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

// Rate limiter em memória por instância serverless (proteção em camada de aplicação; complementa Vercel WAF)
const rateBuckets = new Map();

export function isValidUuid(val) {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

export function isValidEmail(email) {
  return typeof email === 'string' && EMAIL_REGEX.test(email.trim().toLowerCase());
}

/**
 * Extrai o IP real priorizando cabeçalhos confiáveis injetados pela borda da Vercel
 * (evita bypass de rate limit por falsificação de X-Forwarded-For).
 */
export function getClientIp(req) {
  const vercelFwd = req.headers['x-vercel-forwarded-for'];
  if (typeof vercelFwd === 'string' && vercelFwd.trim().length > 0) {
    return vercelFwd.split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim().length > 0) {
    return realIp.trim();
  }
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim().length > 0) {
    const parts = fwd.split(',').map((s) => s.trim()).filter(Boolean);
    return parts[parts.length - 1] || 'unknown';
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function checkRateLimit(req, { limit = 8, windowMs = 60_000, scope = 'api' } = {}) {
  const ip = getClientIp(req);
  const key = `${scope}:${ip}`;
  const now = Date.now();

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
  res.setHeader('X-Content-Type-Options', 'nosniff');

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
 * Verifica Content-Length e parseia req.body com proteção contra JSON malformado,
 * payloads gigantes (HTTP 413) e Prototype Pollution (__proto__, constructor, prototype).
 */
export function safeReadBody(req, { requireJsonContentType = false } = {}) {
  const contentLength = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: 'Payload excede o limite permitido.' };
  }

  if (requireJsonContentType) {
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (ct && !ct.includes('application/json')) {
      return { ok: false, status: 415, error: 'Content-Type deve ser application/json.' };
    }
  }

  try {
    let data = req.body;
    if (data === undefined || data === null || data === '') {
      return { ok: true, data: {} };
    }
    if (typeof data === 'string') {
      if (Buffer.byteLength(data, 'utf8') > MAX_BODY_BYTES) {
        return { ok: false, status: 413, error: 'Payload excede o limite permitido.' };
      }
      data = JSON.parse(data);
    }
    if (typeof data !== 'object' || Array.isArray(data) || data === null) {
      return { ok: false, status: 400, error: 'Corpo JSON deve ser um objeto válido.' };
    }

    // Bloqueia chaves perigosas de Prototype Pollution
    for (const badKey of ['__proto__', 'constructor', 'prototype']) {
      if (Object.prototype.hasOwnProperty.call(data, badKey)) {
        return { ok: false, status: 400, error: 'Chave não permitida no payload.' };
      }
    }

    return { ok: true, data };
  } catch {
    return { ok: false, status: 400, error: 'Corpo da requisição JSON inválido.' };
  }
}

/**
 * Sanitiza e valida estritamente os campos do checkout (OWASP Top 10).
 * IGNORA qualquer preço enviado pelo navegador — usa sempre PRECO_VIP_OFICIAL.
 */
export function sanitizeCheckoutInput(body) {
  const raw = body && typeof body === 'object' ? body : {};

  const rawUserId = typeof raw.userId === 'string' ? raw.userId.trim() : '';
  const userId = UUID_REGEX.test(rawUserId) ? rawUserId : '';

  const rawEmail = typeof raw.email === 'string' ? raw.email.trim().toLowerCase().slice(0, 120) : '';
  const email = EMAIL_REGEX.test(rawEmail)
    ? rawEmail
    : `aluno_${Date.now()}@plantaoaprova.com.br`;

  const rawNome = typeof raw.nome === 'string' ? raw.nome : '';
  const nomeLimpo = rawNome
    .replace(/[<>"'`\\]/g, '')
    .replace(/\p{Cc}/gu, '')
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

function buildMpManifest(idVal, xRequestId, ts) {
  const parts = [];
  if (idVal) parts.push(`id:${String(idVal).toLowerCase()}`);
  if (xRequestId) parts.push(`request-id:${xRequestId}`);
  parts.push(`ts:${ts}`);
  return `${parts.join(';')};`;
}

function timingSafeHexEquals(hexA, hexB) {
  const bufA = Buffer.from(hexA.toLowerCase(), 'hex');
  const bufB = Buffer.from(hexB.toLowerCase(), 'hex');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifica a assinatura criptográfica HMAC-SHA256 (x-signature) do Webhook do Mercado Pago
 * seguindo estritamente a especificação oficial do SDK Mercado Pago + defesa contra Replay Attack:
 * - Usa query['data.id'] conforme especificação oficial (omitindo se ausente na URL).
 * - Rejeita timestamps fora da janela de 15 minutos (suporta ts em segundos ou milissegundos).
 * - Compara hash em tempo constante (crypto.timingSafeEqual).
 */
export function verifyMercadoPagoSignature(req, bodyPaymentId = '') {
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
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k === 'ts') ts = v;
    if (k === 'v1') v1 = v;
  }

  if (!/^\d{10,13}$/.test(ts) || !/^[0-9a-f]{64}$/i.test(v1)) {
    return { verified: false, skipped: false, reason: 'Formato de x-signature inválido.' };
  }

  // Defesa contra Replay Attack: rejeita notificações com timestamp > 15 min de diferença
  const tsNum = Number(ts);
  const tsSec = ts.length === 13 ? Math.floor(tsNum / 1000) : tsNum;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsSec) > 900) {
    return { verified: false, skipped: false, reason: 'Timestamp x-signature expirado (possível replay).' };
  }

  const queryDataId = req.query?.['data.id'] || '';

  // 1. Manifest estrito conforme documentação oficial MP (data.id vindo da URL query string)
  const manifestUrl = buildMpManifest(queryDataId, xRequestId, ts);
  const expectedUrl = crypto.createHmac('sha256', secret).update(manifestUrl).digest('hex');
  if (timingSafeHexEquals(v1, expectedUrl)) {
    return { verified: true, skipped: false };
  }

  // 2. Compatibilidade caso o evento de teste/Order assine usando data.id do body
  if (bodyPaymentId && String(bodyPaymentId).toLowerCase() !== String(queryDataId).toLowerCase()) {
    const manifestBody = buildMpManifest(bodyPaymentId, xRequestId, ts);
    const expectedBody = crypto.createHmac('sha256', secret).update(manifestBody).digest('hex');
    if (timingSafeHexEquals(v1, expectedBody)) {
      return { verified: true, skipped: false };
    }
  }

  return { verified: false, skipped: false, reason: 'Assinatura HMAC-SHA256 não confere.' };
}
