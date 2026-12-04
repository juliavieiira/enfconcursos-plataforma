import {
  UPSTREAM_TIMEOUT_MS,
  applyStrictCors,
  checkRateLimit,
  getTrustedBaseUrl,
  safeReadBody,
  sanitizeCheckoutInput
} from './_security.js';

/**
 * Endpoint Serverless Blindado (Triple-Check): Criação de Pagamento PIX via Mercado Pago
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

  const rl = checkRateLimit(req, { limit: 8, windowMs: 60_000, scope: 'pix' });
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
    console.error('[criar-pix] MERCADOPAGO_ACCESS_TOKEN ausente no servidor.');
    return res.status(500).json({
      error: 'Serviço de pagamento PIX temporariamente indisponível.'
    });
  }

  try {
    // IGNORA qualquer preço vindo do cliente — usa SEMPRE PRECO_VIP_OFICIAL (R$ 97,00)
    const { userId, email, firstName, lastName, valor } = sanitizeCheckoutInput(parsed.data);

    const idempotencyKey = `PA-${userId || 'ANON'}-${Date.now()}`;
    const baseUrl = getTrustedBaseUrl(req);
    const webhookUrl = process.env.WEBHOOK_URL || `${baseUrl}/api/webhook-mercadopago`;

    // 1. Tenta criar via API moderna de Orders (/v1/orders)
    try {
      const orderPayload = {
        type: 'online',
        total_amount: Number(valor).toFixed(2),
        external_reference: userId || '',
        processing_mode: 'automatic',
        transactions: {
          payments: [
            {
              amount: Number(valor).toFixed(2),
              payment_method: {
                id: 'pix',
                type: 'bank_transfer'
              }
            }
          ]
        },
        payer: {
          email
        }
      };

      const orderRes = await fetch('https://api.mercadopago.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${mpAccessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify(orderPayload),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
      });

      if (orderRes.ok) {
        const orderData = await orderRes.json();
        const paymentItem = orderData.transactions?.payments?.[0];
        const pm = paymentItem?.payment_method;

        if (pm?.qr_code) {
          return res.status(200).json({
            id: orderData.id,
            paymentId: paymentItem?.id,
            status: orderData.status,
            valor,
            copiaECola: pm.qr_code || '',
            qrCodeBase64: pm.qr_code_base64 ? `data:image/png;base64,${pm.qr_code_base64}` : null,
            ticketUrl: pm.ticket_url || null,
            tipoApi: 'orders'
          });
        }
      }
    } catch (orderErr) {
      console.warn('[MercadoPago Orders API fallback para Payments]:', orderErr.message);
    }

    // 2. Fallback via API oficial de Payments (/v1/payments)
    const mpPayload = {
      transaction_amount: Number(valor),
      description: 'Plano VIP Vitalício - Plantão Aprova',
      payment_method_id: 'pix',
      notification_url: webhookUrl,
      external_reference: userId || '',
      payer: {
        email,
        first_name: firstName,
        last_name: lastName
      }
    };

    const mpRes = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${mpAccessToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': idempotencyKey
      },
      body: JSON.stringify(mpPayload),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });

    const mpData = await mpRes.json();

    if (!mpRes.ok) {
      console.error('[MercadoPago PIX Error]:', mpRes.status, mpData?.message || mpData?.error);
      return res.status(502).json({
        error: 'Não foi possível gerar o PIX no Mercado Pago. Tente novamente em instantes.'
      });
    }

    const txData = mpData.point_of_interaction?.transaction_data;

    return res.status(200).json({
      id: mpData.id,
      status: mpData.status,
      valor,
      copiaECola: txData?.qr_code || '',
      qrCodeBase64: txData?.qr_code_base64 ? `data:image/png;base64,${txData.qr_code_base64}` : null,
      ticketUrl: txData?.ticket_url || null,
      expiraEm: mpData.date_of_expiration || null,
      tipoApi: 'payments'
    });
  } catch (err) {
    console.error('[API criar-pix exception]:', err.message);
    return res.status(500).json({ error: 'Erro interno ao processar pagamento.' });
  }
}
