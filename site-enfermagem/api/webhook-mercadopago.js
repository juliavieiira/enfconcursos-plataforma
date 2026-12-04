import { createClient } from '@supabase/supabase-js';
import {
  PRECO_VIP_OFICIAL,
  UPSTREAM_TIMEOUT_MS,
  checkRateLimit,
  verifyMercadoPagoSignature,
  getClientIp,
  isValidEmail,
  isValidUuid,
  safeReadBody
} from './_security.js';

/**
 * Webhook Blindado (Triple-Check) do Mercado Pago para Ativação & Estorno Automático VIP
 * Defesas em profundidade:
 * 1. Rate Limit por IP + limite de payload 16KB + defesa contra Prototype Pollution
 * 2. Validação criptográfica HMAC-SHA256 (x-signature) conforme SDK oficial MP + Anti-Replay (15 min)
 * 3. Reconsulta obrigatória na API autenticada do Mercado Pago (com timeout de 10s)
 * 4. Validação de moeda (BRL), ambiente real (live_mode em produção) e valor pago (>= PRECO_VIP_OFICIAL)
 * 5. Idempotência + verificação estrita de UUID e linhas afetadas (.select('id'))
 * 6. Revogação automática de VIP em caso de estorno (refunded) ou contestação (charged_back)
 * 7. Registro automático em audit_logs
 */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'GET') {
    return res.status(200).send('Webhook Plantão Aprova ativo.');
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const rl = checkRateLimit(req, { limit: 60, windowMs: 60_000, scope: 'webhook' });
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return res.status(429).json({ error: 'Rate limit excedido no webhook.' });
  }

  const parsed = safeReadBody(req);
  if (!parsed.ok) {
    return res.status(parsed.status || 400).json({ error: parsed.error || 'Payload JSON inválido.' });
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

    // 1. Verificação criptográfica HMAC-SHA256 (x-signature) + Anti-Replay
    const sigCheck = verifyMercadoPagoSignature(req, paymentId);
    if (!sigCheck.verified && !sigCheck.skipped) {
      console.warn(`[Webhook BLOQUEADO] Assinatura inválida de IP=${getClientIp(req)} | Motivo: ${sigCheck.reason}`);
      return res.status(401).json({ error: 'Assinatura de webhook inválida.' });
    }
    if (sigCheck.skipped) {
      console.warn('[Webhook Aviso] MERCADOPAGO_WEBHOOK_SECRET ainda não configurado — validando via consulta direta à API MP.');
    }

    // 2. Consulta o pagamento diretamente na API oficial do Mercado Pago (Orders e Payments)
    let paymentStatus = 'pending';
    let userId = null;
    let payerEmail = null;
    let finalId = paymentId;
    let paidAmount = 0;
    let currencyId = 'BRL';
    let isLiveMode = true;

    if (paymentId.startsWith('ORD') || eventType === 'order') {
      try {
        const orderRes = await fetch(`https://api.mercadopago.com/v1/orders/${encodeURIComponent(paymentId)}`, {
          headers: { Authorization: `Bearer ${mpAccessToken}` },
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
        });
        if (orderRes.ok) {
          const orderData = await orderRes.json();
          const paymentItem = orderData.transactions?.payments?.[0];
          const itemStatus = paymentItem?.status || orderData.status;
          if (orderData.status === 'processed' || itemStatus === 'approved') {
            paymentStatus = 'approved';
          } else if (itemStatus === 'refunded' || itemStatus === 'charged_back' || orderData.status === 'refunded') {
            paymentStatus = itemStatus === 'charged_back' ? 'charged_back' : 'refunded';
          }
          userId = orderData.external_reference || null;
          payerEmail = orderData.payer?.email || null;
          finalId = String(paymentItem?.id || orderData.id);
          paidAmount = Number(paymentItem?.amount || orderData.total_amount || 0);
          currencyId = String(orderData.currency || paymentItem?.currency || 'BRL').toUpperCase();
        }
      } catch (errOrder) {
        console.warn('[Webhook Order fetch warn]:', errOrder.message);
      }
    }

    if (paymentStatus === 'pending') {
      const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
        headers: { Authorization: `Bearer ${mpAccessToken}` },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
      });

      if (mpRes.ok) {
        const payment = await mpRes.json();
        paymentStatus = String(payment.status || 'pending');
        userId = payment.external_reference || null;
        payerEmail = payment.payer?.email || null;
        finalId = String(payment.id);
        paidAmount = Number(payment.transaction_amount || 0);
        currencyId = String(payment.currency_id || '').toUpperCase();
        isLiveMode = payment.live_mode !== false;
      }
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // 3. REVOGAÇÃO AUTOMÁTICA EM CASO DE ESTORNO OU CHARGEBACK (fraude financeira bloqueada!)
    if (paymentStatus === 'refunded' || paymentStatus === 'charged_back') {
      const { data: revogados } = await supabaseAdmin
        .from('profiles')
        .update({
          plano: 'gratuito',
          status: 'suspenso_estorno'
        })
        .eq('gateway_subscription_id', finalId)
        .select('id');

      await supabaseAdmin
        .from('audit_logs')
        .insert([{
          evento: 'vip_revogado_estorno',
          user_id: revogados?.[0]?.id || null,
          detalhes: {
            paymentId: finalId,
            paymentStatus,
            paidAmount,
            revogadosCount: revogados?.length || 0
          }
        }])
        .catch(() => {});

      return res.status(200).json({
        status: 'revoked',
        paymentId: finalId,
        reason: paymentStatus
      });
    }

    // 4. ATIVAÇÃO VIP: valida live_mode (em prod), moeda BRL e valor >= R$ 97,00!
    if (paymentStatus === 'approved') {
      const isProd = process.env.VERCEL_ENV === 'production';

      if (isProd && !isLiveMode) {
        console.warn(`[Webhook BLOQUEADO - SANDBOX EM PROD] Payment=${finalId}`);
        return res.status(200).json({ status: 'rejected_sandbox' });
      }

      if (currencyId !== 'BRL') {
        console.error(`[Webhook BLOQUEADO - MOEDA INVÁLIDA] Payment=${finalId} Currency=${currencyId}`);
        return res.status(200).json({ status: 'rejected_currency' });
      }

      if (paidAmount < PRECO_VIP_OFICIAL - 0.01) {
        console.error(
          `[Webhook BLOQUEADO - VALOR INSUFICIENTE] Payment=${finalId} ValorPago=${paidAmount} Esperado>=${PRECO_VIP_OFICIAL}`
        );
        await supabaseAdmin
          .from('audit_logs')
          .insert([{
            evento: 'pagamento_valor_insuficiente',
            user_id: isValidUuid(userId) ? userId : null,
            detalhes: { paymentId: finalId, paidAmount, expected: PRECO_VIP_OFICIAL, ip: getClientIp(req) }
          }])
          .catch(() => {});

        return res.status(200).json({
          status: 'rejected_amount',
          message: 'Valor pago inferior ao plano oficial.'
        });
      }

      // 4.1 Idempotência: verifica se este pagamento já foi processado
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

      // 4.2 Atualiza pelo UUID oficial validado e confirma se realmente atualizou 1 linha (.select('id'))
      if (isValidUuid(userId)) {
        const { data: updatedById, error: errId } = await supabaseAdmin
          .from('profiles')
          .update({
            plano: 'vip',
            status: 'ativo',
            gateway_customer_id: String(payerEmail || ''),
            gateway_subscription_id: finalId,
            data_ultimo_acesso: new Date().toISOString()
          })
          .eq('id', userId.trim())
          .select('id');

        if (!errId && updatedById?.length > 0) {
          usuarioAtualizado = true;
          targetUserId = updatedById[0].id;
        }
      }

      // 4.3 Fallback seguro por e-mail EXATO (sem wildcards ILIKE) caso external_reference não exista ou não encontre linha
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

        if (!errEmail && updatedRows?.length > 0) {
          usuarioAtualizado = true;
          targetUserId = updatedRows[0].id;
        }
      }

      // 4.4 Log de auditoria da ativação VIP (best-effort)
      await supabaseAdmin
        .from('audit_logs')
        .insert([{
          evento: 'vip_ativado_webhook',
          user_id: targetUserId,
          detalhes: {
            paymentId: finalId,
            paidAmount,
            currencyId,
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
