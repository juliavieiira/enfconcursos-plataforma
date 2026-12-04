/**
 * Endpoint Serverless: Criação de Pagamento PIX via Mercado Pago
 * Compatível com Vercel, Netlify e servidores Node.js.
 */
export default async function handler(req, res) {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Utilize POST.' });
  }

  const mpAccessToken = process.env.MERCADOPAGO_ACCESS_TOKEN || process.env.VITE_MERCADOPAGO_ACCESS_TOKEN;

  if (!mpAccessToken) {
    return res.status(500).json({
      error: 'MERCADOPAGO_ACCESS_TOKEN não configurado no servidor.',
      ajuda: 'Adicione MERCADOPAGO_ACCESS_TOKEN no arquivo .env ou no painel da sua hospedagem.'
    });
  }

  try {
    const { userId, email, nome, valor = 97.00 } = req.body || {};

    const emailAluno = email || `aluno_${Date.now()}@plantaoaprova.com.br`;
    const nomeAluno = nome || 'Aluno Plantão Aprova';
    const partesNome = nomeAluno.trim().split(' ');
    const firstName = partesNome[0] || 'Aluno';
    const lastName = partesNome.slice(1).join(' ') || 'Concurseiro';

    const idempotencyKey = `PA-${userId || 'ANON'}-${Date.now()}`;
    const baseUrl = req.headers.origin || (req.headers.host ? `https://${req.headers.host}` : 'https://plantaoaprova.com.br');
    const webhookUrl = process.env.WEBHOOK_URL || process.env.VITE_WEBHOOK_URL || `${baseUrl}/api/webhook-mercadopago`;

    // 1. Tenta criar via a nova API de Orders (padrão moderno do Mercado Pago)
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
          email: emailAluno
        }
      };

      const orderRes = await fetch('https://api.mercadopago.com/v1/orders', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${mpAccessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify(orderPayload)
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

    // 2. Fallback / Alternativa via API de Payments (/v1/payments)
    const mpPayload = {
      transaction_amount: Number(valor),
      description: 'Plano VIP Vitalício - Plantão Aprova',
      payment_method_id: 'pix',
      notification_url: webhookUrl,
      external_reference: userId || '',
      payer: {
        email: emailAluno,
        first_name: firstName,
        last_name: lastName
      }
    };

    const mpRes = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${mpAccessToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': idempotencyKey
      },
      body: JSON.stringify(mpPayload)
    });

    const mpData = await mpRes.json();

    if (!mpRes.ok) {
      console.error('[MercadoPago Error]:', mpData);
      return res.status(mpRes.status).json({
        error: mpData.message || 'Erro ao comunicar com a API do Mercado Pago.',
        details: mpData
      });
    }

    const txData = mpData.point_of_interaction?.transaction_data;

    return res.status(200).json({
      id: mpData.id,
      status: mpData.status,
      copiaECola: txData?.qr_code || '',
      qrCodeBase64: txData?.qr_code_base64 ? `data:image/png;base64,${txData.qr_code_base64}` : null,
      ticketUrl: txData?.ticket_url || null,
      expiraEm: mpData.date_of_expiration || null,
      tipoApi: 'payments'
    });
  } catch (err) {
    console.error('[API criar-pix exception]:', err);
    return res.status(500).json({ error: 'Erro interno ao processar pagamento.', message: err.message });
  }
}
