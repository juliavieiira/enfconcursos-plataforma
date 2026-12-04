import { createClient } from '@supabase/supabase-js';
import {
  PRECO_VIP_OFICIAL,
  verifyMercadoPagoSignature,
  getClientIp,
  isValidEmail,
  safeReadBody
} from './_security.js';

/**
 * Webhook Blindado do Mercado Pago para Ativação Automática de Alunos VIP
 * Defesas em profundidade:
 * 1. Validação criptográfica HMAC-SHA256 (x-signature) com timingSafeEqual quando MERCADOPAGO_WEBHOOK_SECRET está ativo
 * 2. Reconsulta obrigatória do status real diretamente na API autenticada do Mercado Pago
 * 3. Validação estrita do valor pago (>= PRECO_VIP_OFICIAL) antes de conceder VIP
 * 4. Idempotência para evitar reprocessamento duplicado
 * 5. Registro automático em audit_logs (quando a tabela existir no Supabase)
 */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    return res.status(200).send('Webhook Plantão Aprova ativo.');
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const parsed = safeReadBody(req);
  if (!parsed.ok) {
    return res.status(400).json({ error: 'Payload JSON inválido.' });
  }

  const mpAccessToken = process.env.MERCADOPAGO_ACCESS_TOKEN;
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!mpAccessToken || !supabaseUrl || !supabaseServiceKey) {
    console.error('[Webhook Error]: Variáveis críticas ausentes no servidor.');
    return res.status(500).json({ error: 'Configuração de servidor incompleta.' });
  }

  try {
    const { action, type, data } = parsed.data || {};
    const query = req.query || {};

    const rawPaymentId = data?.id || query['data.id'] || query.id;
    const paymentId = rawPaymentId ? String(rawPaymentId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) : '';
    const eventType = String(type || query.type || action || 'unknown').slice(0, 64);

    if (!paymentId) {
      return res.status(200).json({ status: 'ok', message: 'Ping recebido.' });
    }

    // 1. Verificação criptográfica HMAC-SHA256 (x-signature)
    const sigCheck = verifyMercadoPagoSignature(req, paymentId);
    if (!sigCheck.verified && !sigCheck.skipped) {
      console.warn(`[Webhook BLOQUEADO] Assinatura inválida de IP=${getClientIp(req)} | Motivo: ${sigCheck.reason}`);
      return res.status(401).json({ error: 'Assinatura de webhook inválida.' });
    }
    if (sigCheck.skipped) {
      console.warn('[Webhook Aviso] MERCADOPAGO_WEBHOOK_SECRET ainda não configurado — validando via consulta direta à API MP.');
    }

    // 2. Consulta o pagamento diretamente na API oficial do Mercado Pago (Orders e Payments)
    let isApproved = false;
    let userId = null;
    let payerEmail = null;
    let finalId = paymentId;
    let paidAmount = 0;

    if (paymentId.startsWith('ORD') || eventType === 'order') {
      try {
        const orderRes = await fetch(`https://api.mercadopago.com/v1/orders/${encodeURIComponent(paymentId)}`, {
          headers: { Authorization: `Bearer ${mpAccessToken}` }
        });
        if (orderRes.ok) {
          const orderData = await orderRes.json();
          const paymentItem = orderData.transactions?.payments?.[0];
          isApproved = orderData.status === 'processed' || paymentItem?.status === 'approved';
          userId = orderData.external_reference || null;
          payerEmail = orderData.payer?.email || null;
          finalId = String(paymentItem?.id || orderData.id);
          paidAmount = Number(paymentItem?.amount || orderData.total_amount || 0);
        }
      } catch (errOrder) {
        console.warn('[Webhook Order fetch warn]:', errOrder.message);
      }
    }

    if (!isApproved) {
      const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
        headers: { Authorization: `Bearer ${mpAccessToken}` }
      });

      if (mpRes.ok) {
        const payment = await mpRes.json();
        if (payment.status === 'approved') {
          isApproved = true;
          userId = payment.external_reference || null;
          payerEmail = payment.payer?.email || null;
          finalId = String(payment.id);
          paidAmount = Number(payment.transaction_amount || 0);
        }
      }
    }

    // 3. Se aprovado, valida o VALOR PAGO antes de conceder VIP (defesa dupla contra adulteração!)
    if (isApproved) {
      const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

      if (paidAmount < PRECO_VIP_OFICIAL - 0.01) {
        console.error(
          `[Webhook BLOQUEADO - VALOR INSUFICIENTE] Payment=${finalId} ValorPago=${paidAmount} Esperado>=${PRECO_VIP_OFICIAL}`
        );
        // Registra tentativa suspeita em audit_logs (best-effort)
        await supabaseAdmin
          .from('audit_logs')
          .insert([{
            evento: 'pagamento_valor_insuficiente',
            user_id: userId && userId.length > 10 ? userId : null,
            detalhes: { paymentId: finalId, paidAmount, expected: PRECO_VIP_OFICIAL, ip: getClientIp(req) }
          }])
          .catch(() => {});

        return res.status(200).json({
          status: 'rejected_amount',
          message: 'Valor pago inferior ao plano oficial.'
        });
      }

      // 3.1 Idempotência: verifica se este pagamento já foi processado
      const { data: jaProcessado } = await supabaseAdmin
        .from('profiles')
        .select('id, plano')
        .eq('gateway_subscription_id', finalId)
        .maybeSingle();

      if (jaProcessado?.plano === 'vip') {
        return res.status(200).json({
          status: 'already_processed',
          paymentId: finalId
        });
      }

      let usuarioAtualizado = false;
      let targetUserId = null;

      // 3.2 Atualiza pelo UUID oficial (external_reference)
      if (userId && userId.length > 10) {
        const { error: errId } = await supabaseAdmin
          .from('profiles')
          .update({
            plano: 'vip',
            status: 'ativo',
            gateway_customer_id: String(payerEmail || ''),
            gateway_subscription_id: finalId,
            data_ultimo_acesso: new Date().toISOString()
          })
          .eq('id', userId);

        if (!errId) {
          usuarioAtualizado = true;
          targetUserId = userId;
        }
      }

      // 3.3 Fallback seguro por e-mail EXATO (sem wildcards ILIKE) caso external_reference não esteja presente
      if (!usuarioAtualizado && payerEmail && isValidEmail(payerEmail)) {
        const emailExato = payerEmail.trim().toLowerCase();
        const { data: updatedRows, error: errEmail } = await supabaseAdmin
          .from('profiles')
          .update({
            plano: 'vip',
            status: 'ativo',
            gateway_subscription_id: finalId,
            data_ultimo_acesso: new Date().toISOString()
          })
          .eq('email', emailExato)
          .select('id');

        if (!errEmail && updatedRows?.length) {
          usuarioAtualizado = true;
          targetUserId = updatedRows[0].id;
        }
      }

      // 3.4 Log de auditoria da ativação VIP (best-effort)
      await supabaseAdmin
        .from('audit_logs')
        .insert([{
          evento: 'vip_ativado_webhook',
          user_id: targetUserId,
          detalhes: {
            paymentId: finalId,
            paidAmount,
            signatureVerified: sigCheck.verified,
            usuarioAtualizado
          }
        }])
        .catch(() => {});

      return res.status(200).json({
        status: 'success',
        paymentId: finalId,
        usuarioAtualizado
      });
    }

    return res.status(200).json({ status: 'pending' });
  } catch (err) {
    console.error('[Webhook Fatal Exception]:', err.message);
    return res.status(200).json({ status: 'error_logged' });
  }
}
