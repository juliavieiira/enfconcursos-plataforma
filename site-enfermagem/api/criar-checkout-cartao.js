import {
  UPSTREAM_TIMEOUT_MS,
  applyStrictCors,
  checkRateLimit,
  getTrustedBaseUrl,
  safeReadBody,
  sanitizeCheckoutInput
} from './_security.js';

/**
 * Endpoint Serverless Blindado (Triple-Check): Checkout Seguro de Cartão (até 12x) via Mercado Pago
 * - Preço fixado exclusivamente no servidor (imune a adulteração via DevTools)
 * - CORS restrito, limite de payload 16KB, proteção contra Prototype Pollution e Host Injection
 * - Rate limit por IP real de borda Vercel e timeout de 10s nas chamadas externas
 */
export default async function handler(req, res) {
  if (!applyStrictCors(req, res)) return;

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Utilize POST.' });
  }

  const rl = checkRateLimit(req, { limit: 8, windowMs: 60_000, scope: 'cartao' });
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return res.status(429).json({
      error: 'Muitas tentativas seguidas. Aguarde alguns segundos e tente novamente.'
    });
  }

  const parsed = safeReadBody(req, { requireJsonContentType: true });
  if (!parsed.ok) {
    return res.status(parsed.status || 400).json({ error: parsed.error || 'Requisição inválida.' });
  }

  const mpAccessToken = process.env.MERCADOPAGO_ACCESS_TOKEN;

  if (!mpAccessToken) {
    console.error('[criar-checkout-cartao] MERCADOPAGO_ACCESS_TOKEN ausente no servidor.');
    return res.status(500).json({
      error: 'Serviço de pagamento com cartão temporariamente indisponível.'
    });
  }

  try {
    // IGNORA qualquer preço vindo do cliente — usa SEMPRE PRECO_VIP_OFICIAL (R$ 97,00)
    const { userId, email, nome, valor } = sanitizeCheckoutInput(parsed.data);

    const baseUrl = getTrustedBaseUrl(req);
    const webhookUrl = process.env.WEBHOOK_URL || `${baseUrl}/api/webhook-mercadopago`;

    const preferencePayload = {
      items: [
        {
          id: 'plantao-aprova-vip',
          title: 'Plano VIP Vitalício — Plantão Aprova (Enfermagem)',
          description: 'Acesso ilimitado a todas as questões comentadas FCC e SELECON',
          quantity: 1,
          currency_id: 'BRL',
          unit_price: Number(valor)
        }
      ],
      payer: {
        email,
        name: nome
      },
      payment_methods: {
        excluded_payment_types: [
          { id: 'ticket' },
          { id: 'atm' }
        ],
        installments: 12
      },
      statement_descriptor: 'PLANTAO APROVA',
      external_reference: userId || '',
      notification_url: webhookUrl,
      back_urls: {
        success: `${baseUrl}/?pagamento=sucesso`,
        pending: `${baseUrl}/?pagamento=pendente`,
        failure: `${baseUrl}/?pagamento=falha`
      },
      auto_return: 'approved'
    };

    const mpRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${mpAccessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(preferencePayload),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });

    const mpData = await mpRes.json();

    if (!mpRes.ok || !mpData.init_point) {
      console.error('[MercadoPago Checkout Cartao Error]:', mpRes.status, mpData?.message || mpData?.error);
      return res.status(502).json({
        error: 'Não foi possível iniciar o checkout de cartão agora. Tente novamente em instantes.'
      });
    }

    return res.status(200).json({
      id: mpData.id,
      valor,
      initPoint: mpData.init_point
    });
  } catch (err) {
    console.error('[API criar-checkout-cartao exception]:', err.message);
    return res.status(500).json({
      error: 'Erro interno ao gerar link de cartão.'
    });
  }
}
