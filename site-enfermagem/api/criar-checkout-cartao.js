/**
 * Endpoint Serverless: Criação de Checkout Seguro de Cartão (até 12x) via Mercado Pago
 * Compatível com Vercel usando o mesmo MERCADOPAGO_ACCESS_TOKEN já configurado.
 */
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Utilize POST.' });
  }

  const mpAccessToken = process.env.MERCADOPAGO_ACCESS_TOKEN || process.env.VITE_MERCADOPAGO_ACCESS_TOKEN;

  if (!mpAccessToken) {
    return res.status(500).json({
      error: 'MERCADOPAGO_ACCESS_TOKEN não configurado no servidor.'
    });
  }

  try {
    const { userId, email, nome, valor = 97.00 } = req.body || {};

    const emailAluno = email || `aluno_${Date.now()}@plantaoaprova.com.br`;
    const nomeAluno = (nome || 'Aluno Plantão Aprova').trim();

    const baseUrl =
      req.headers.origin ||
      (req.headers.host ? `https://${req.headers.host}` : 'https://plantao-aprova.vercel.app');
    const webhookUrl =
      process.env.WEBHOOK_URL ||
      process.env.VITE_WEBHOOK_URL ||
      `${baseUrl}/api/webhook-mercadopago`;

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
        email: emailAluno,
        name: nomeAluno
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
      body: JSON.stringify(preferencePayload)
    });

    const mpData = await mpRes.json();

    if (!mpRes.ok || !mpData.init_point) {
      console.error('[MercadoPago Checkout Cartao Error]:', mpData);
      return res.status(mpRes.status || 500).json({
        error: mpData.message || 'Erro ao gerar checkout de cartão no Mercado Pago.',
        details: mpData
      });
    }

    return res.status(200).json({
      id: mpData.id,
      initPoint: mpData.init_point
    });
  } catch (err) {
    console.error('[API criar-checkout-cartao exception]:', err);
    return res.status(500).json({
      error: 'Erro interno ao gerar link de cartão.',
      message: err.message
    });
  }
}
