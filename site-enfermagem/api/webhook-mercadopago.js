import { createClient } from '@supabase/supabase-js';

/**
 * Webhook Oficial do Mercado Pago para Ativação Automática de Alunos VIP
 * Disparado pelo Banco Central / Mercado Pago assim que o PIX ou Cartão for pago.
 */
export default async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).send('Webhook Plantão Aprova Mercado Pago está ativo e operando.');
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const mpAccessToken = process.env.MERCADOPAGO_ACCESS_TOKEN || process.env.VITE_MERCADOPAGO_ACCESS_TOKEN;
  const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://nvbmpzpuqbdxlhkdxyri.supabase.co';
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!mpAccessToken || !supabaseServiceKey) {
    console.error('[Webhook Error]: Chaves MERCADOPAGO_ACCESS_TOKEN ou SUPABASE_SERVICE_ROLE_KEY ausentes.');
    return res.status(500).json({ error: 'Configuração de chaves do servidor incompleta.' });
  }

  try {
    const { action, type, data } = req.body || {};
    const query = req.query || {};

    // Obtém o ID do pagamento enviado pelo Mercado Pago
    const paymentId = data?.id || query['data.id'] || query.id;
    const eventType = type || query.type || action;

    console.log(`[Webhook MercadoPago Recebido] Evento: ${eventType}, Payment ID: ${paymentId}`);

    if (!paymentId) {
      // Confirma recebimento de testes/pings do Mercado Pago
      return res.status(200).json({ status: 'ok', message: 'Notificação recebida sem payment_id.' });
    }

    // 1. Consulta o pagamento diretamente na API oficial do Mercado Pago (suporta Payments e Orders)
    let isApproved = false;
    let userId = null;
    let payerEmail = null;
    let finalId = paymentId;

    if (String(paymentId).startsWith('ORD') || eventType === 'order') {
      try {
        const orderRes = await fetch(`https://api.mercadopago.com/v1/orders/${paymentId}`, {
          headers: { 'Authorization': `Bearer ${mpAccessToken}` }
        });
        if (orderRes.ok) {
          const orderData = await orderRes.json();
          const paymentItem = orderData.transactions?.payments?.[0];
          isApproved = orderData.status === 'processed' || paymentItem?.status === 'approved';
          userId = orderData.external_reference;
          payerEmail = orderData.payer?.email;
          finalId = paymentItem?.id || orderData.id;
          console.log(`[Webhook MercadoPago] Order ${paymentId} status: ${orderData.status}`);
        }
      } catch (errOrder) {
        console.warn('[Webhook Order fetch warn]:', errOrder.message);
      }
    }

    if (!isApproved) {
      const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
        headers: {
          'Authorization': `Bearer ${mpAccessToken}`
        }
      });

      if (mpRes.ok) {
        const payment = await mpRes.json();
        console.log(`[Webhook MercadoPago] Status do Pagamento ${paymentId}: ${payment.status}`);
        if (payment.status === 'approved') {
          isApproved = true;
          userId = payment.external_reference;
          payerEmail = payment.payer?.email;
          finalId = payment.id;
        }
      }
    }

    // 2. Se o status for aprovado, ativa o Plano VIP no Supabase
    if (isApproved) {

      const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

      let usuarioAtualizado = false;

      // 2.1 Se houver external_reference (ID do usuário), busca diretamente pelo ID
      if (userId && userId.length > 10) {
        const { error: errId } = await supabaseAdmin
          .from('profiles')
          .update({
            plano: 'vip',
            status: 'ativo',
            gateway_customer_id: String(payerEmail || ''),
            gateway_subscription_id: String(finalId),
            data_ultimo_acesso: new Date().toISOString()
          })
          .eq('id', userId);

        if (!errId) {
          usuarioAtualizado = true;
          console.log(`[Webhook Sucesso] Aluno ${userId} atualizado para VIP Vitalício com sucesso via ID!`);
        }
      }

      // 2.2 Fallback: se não atualizou por ID, busca pelo e-mail do pagador
      if (!usuarioAtualizado && payerEmail) {
        const { error: errEmail } = await supabaseAdmin
          .from('profiles')
          .update({
            plano: 'vip',
            status: 'ativo',
            gateway_subscription_id: String(finalId),
            data_ultimo_acesso: new Date().toISOString()
          })
          .ilike('email', payerEmail);

        if (!errEmail) {
          usuarioAtualizado = true;
          console.log(`[Webhook Sucesso] Aluno ${payerEmail} atualizado para VIP Vitalício via e-mail!`);
        }
      }

      return res.status(200).json({
        status: 'success',
        message: 'Pagamento aprovado e plano VIP ativado no banco de dados.',
        paymentId: finalId,
        usuarioAtualizado
      });
    }

    return res.status(200).json({
      status: 'pending',
      message: `Pagamento recebido. Aguardando aprovação.`
    });
  } catch (err) {
    console.error('[Webhook Fatal Exception]:', err);
    // Retorna 200 para evitar que o Mercado Pago fique tentando indefinidamente em caso de erro interno
    return res.status(200).json({ error: err.message });
  }
}
