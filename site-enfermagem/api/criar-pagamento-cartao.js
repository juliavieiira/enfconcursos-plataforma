import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import {
  PRECO_VIP_OFICIAL,
  UPSTREAM_TIMEOUT_MS,
  applyStrictCors,
  checkRateLimit,
  getClientIp,
  getTrustedBaseUrl,
  isValidEmail,
  isValidUuid,
  safeReadBody,
  sanitizeCheckoutInput
} from './_security.js';

const REJECTION_MESSAGES = {
  cc_rejected_bad_filled_card_number: 'Número do cartão inválido. Confira os dígitos e tente novamente.',
  cc_rejected_bad_filled_date: 'Data de validade incorreta. Confira o mês e ano no seu cartão.',
  cc_rejected_bad_filled_other: 'Algum dado do cartão foi preenchido incorretamente. Revise e tente novamente.',
  cc_rejected_bad_filled_security_code: 'Código de segurança (CVV) inválido. Confira os 3 ou 4 dígitos no verso do cartão.',
  cc_rejected_blacklist: 'Não foi possível processar este cartão. Tente outro cartão ou pague via PIX instantâneo.',
  cc_rejected_call_for_authorize: 'Seu banco solicitou autorização para esta compra. Libere no app do banco ou tente novamente.',
  cc_rejected_card_disabled: 'Este cartão não está ativado para compras online. Ative no app do banco ou use outro cartão.',
  cc_rejected_card_error: 'Não foi possível processar este cartão no momento. Tente novamente ou use PIX instantâneo.',
  cc_rejected_duplicated_payment: 'Já existe uma tentativa idêntica recente. Aguarde 1 minuto ou confira seu acesso VIP.',
  cc_rejected_high_risk: 'Pagamento recusado pela análise antifraude. Tente outro cartão ou finalize na hora via PIX.',
  cc_rejected_insufficient_amount: 'Limite ou saldo insuficiente neste cartão. Tente parcelar ou usar outro cartão/PIX.',
  cc_rejected_invalid_installments: 'Este cartão não aceita a quantidade de parcelas selecionada. Escolha outra opção.',
  cc_rejected_max_attempts: 'Limite de tentativas atingido para este cartão. Use outro cartão ou pague via PIX instantâneo.',
  cc_rejected_other_reason: 'O banco emissor recusou o pagamento. Tente outro cartão ou finalize via PIX instantâneo.'
};

function traduzirMotivoRecusa(statusDetail) {
  if (!statusDetail || typeof statusDetail !== 'string') {
    return 'Não foi possível aprovar o pagamento com este cartão. Revise os dados ou tente via PIX.';
  }
  return REJECTION_MESSAGES[statusDetail] || 'O banco emissor recusou a transação. Tente outro cartão ou pague via PIX.';
}

function sanitizeCardToken(token) {
  if (typeof token !== 'string') return '';
  const clean = token.trim();
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(clean)) return '';
  return clean;
}

function sanitizePaymentMethodId(val) {
  if (typeof val !== 'string') return '';
  const clean = val.trim().toLowerCase();
  if (!/^[a-z0-9_]{2,32}$/.test(clean)) return '';
  return clean;
}

function sanitizeIdentification(ident) {
  if (!ident || typeof ident !== 'object') return null;
  const type = String(ident.type || 'CPF').trim().toUpperCase();
  if (type !== 'CPF' && type !== 'CNPJ') return null;
  const digits = String(ident.number || '').replace(/\D/g, '');
  if ((type === 'CPF' && digits.length !== 11) || (type === 'CNPJ' && digits.length !== 14)) {
    return null;
  }
  return { type, number: digits };
}

/**
 * Endpoint Serverless Blindado (Triple-Check PCI-DSS): Checkout Transparente de Cartão (até 12x)
 * - Rota prefixada com /api/criar- para herdar automaticamente a regra WAF da Vercel
 * - Recebe SOMENTE token criptografado gerado pelo cofre PCI-DSS do Mercado Pago (nunca vê número/CVV)
 * - Preço 100% travado no servidor em PRECO_VIP_OFICIAL (R$ 97,00)
 * - Rate limit rigoroso por IP (6 req/min) contra card testing
 * - Ativação VIP instantânea no Supabase ao receber status "approved" + Webhook como dupla garantia
 */
export default async function handler(req, res) {
  if (!applyStrictCors(req, res)) return;

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Utilize POST.' });
  }

  const rl = checkRateLimit(req, { limit: 6, windowMs: 60_000, scope: 'criar-pagamento-cartao' });
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return res.status(429).json({
      error: 'Muitas tentativas seguidas no cartão. Aguarde 1 minuto e tente novamente.'
    });
  }

  const parsed = safeReadBody(req, { requireJsonContentType: true });
  if (!parsed.ok) {
    return res.status(parsed.status || 400).json({ error: parsed.error || 'Requisição inválida.' });
  }

  const mpAccessToken = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!mpAccessToken) {
    console.error('[criar-pagamento-cartao] MERCADOPAGO_ACCESS_TOKEN ausente no servidor.');
    return res.status(500).json({
      error: 'Pagamento com cartão temporariamente indisponível.'
    });
  }

  try {
    const body = parsed.data;
    const token = sanitizeCardToken(body.token);
    const paymentMethodId = sanitizePaymentMethodId(body.payment_method_id);
    const installmentsNum = Number(body.installments);
    const installments = Number.isInteger(installmentsNum) && installmentsNum >= 1 && installmentsNum <= 12
      ? installmentsNum
      : 1;

    if (!token || !paymentMethodId) {
      return res.status(400).json({
        error: 'Dados criptografados do cartão inválidos. Preencha os campos do cartão e tente novamente.'
      });
    }

    const issuerRaw = body.issuer_id !== undefined && body.issuer_id !== null ? String(body.issuer_id).trim() : '';
    const issuerId = /^\d{1,12}$/.test(issuerRaw) ? issuerRaw : undefined;
    const identification = sanitizeIdentification(body.payer?.identification);

    // IGNORA qualquer valor enviado pelo cliente — trava sempre em PRECO_VIP_OFICIAL (R$ 97,00)
    const { userId, email, firstName, lastName, valor } = sanitizeCheckoutInput({
      userId: body.userId,
      email: body.payer?.email || body.email,
      nome: body.nome
    });

    const baseUrl = getTrustedBaseUrl(req);
    const webhookUrl = process.env.WEBHOOK_URL || `${baseUrl}/api/webhook-mercadopago`;
    const idempotencyKey = `card-${crypto.randomUUID()}`;

    const paymentPayload = {
      transaction_amount: Number(valor),
      token,
      description: 'Plano VIP Vitalício — Plantão Aprova (Enfermagem)',
      installments,
      payment_method_id: paymentMethodId,
      ...(issuerId ? { issuer_id: issuerId } : {}),
      statement_descriptor: 'PLANTAO APROVA',
      external_reference: userId || '',
      notification_url: webhookUrl,
      payer: {
        email,
        first_name: firstName,
        last_name: lastName,
        ...(identification ? { identification } : {})
      },
      additional_info: {
        items: [
          {
            id: 'plantao-aprova-vip',
            title: 'Plano VIP Vitalício — Plantão Aprova',
            description: 'Acesso ilimitado a todas as questões comentadas FCC e SELECON',
            category_id: 'learnings',
            quantity: 1,
            unit_price: Number(valor)
          }
        ]
      }
    };

    const mpHeaders = {
      Authorization: `Bearer ${mpAccessToken}`,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': idempotencyKey
    };

    const rawDeviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
    if (/^[a-zA-Z0-9._-]{8,128}$/.test(rawDeviceId)) {
      mpHeaders['X-meli-session-id'] = rawDeviceId;
    }

    const mpRes = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: mpHeaders,
      body: JSON.stringify(paymentPayload),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });

    const mpData = await mpRes.json().catch(() => ({}));

    if (!mpRes.ok || !mpData?.id) {
      console.error('[MercadoPago Card Transparente Error]:', mpRes.status, mpData?.message || mpData?.error);
      const causeCode = mpData?.cause?.[0]?.code;
      if (causeCode === 2067 || causeCode === 324) {
        return res.status(400).json({ error: 'CPF inválido. Confira o número digitado e tente novamente.' });
      }
      return res.status(502).json({
        error: 'Não foi possível processar o cartão agora. Confira os dados ou tente novamente em instantes.'
      });
    }

    const paymentId = String(mpData.id);
    const status = String(mpData.status || 'pending');
    const statusDetail = String(mpData.status_detail || '');
    const paidAmount = Number(mpData.transaction_amount || 0);
    const currencyId = String(mpData.currency_id || '').toUpperCase();
    const isLiveMode = mpData.live_mode !== false;
    const isProd = process.env.VERCEL_ENV === 'production';

    // Ativação imediata no Supabase se aprovado de fato (verificando moeda, valor e live_mode)
    let vipAtivado = false;
    if (
      status === 'approved' &&
      currencyId === 'BRL' &&
      paidAmount >= PRECO_VIP_OFICIAL - 0.01 &&
      (!isProd || isLiveMode)
    ) {
      const supabaseUrl = process.env.VITE_SUPABASE_URL;
      const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

      if (supabaseUrl && supabaseServiceKey) {
        try {
          const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
          let targetUserId = null;

          if (isValidUuid(userId)) {
            const { data: updatedById, error: errId } = await supabaseAdmin
              .from('profiles')
              .update({
                plano: 'vip',
                status: 'ativo',
                gateway_customer_id: String(email || ''),
                gateway_subscription_id: paymentId,
                data_ultimo_acesso: new Date().toISOString()
              })
              .eq('id', userId)
              .select('id');

            if (!errId && updatedById?.length > 0) {
              vipAtivado = true;
              targetUserId = updatedById[0].id;
            }
          }

          if (!vipAtivado && isValidEmail(email)) {
            const { data: updatedByEmail, error: errEmail } = await supabaseAdmin
              .from('profiles')
              .update({
                plano: 'vip',
                status: 'ativo',
                gateway_customer_id: String(email),
                gateway_subscription_id: paymentId,
                data_ultimo_acesso: new Date().toISOString()
              })
              .eq('email', email)
              .select('id');

            if (!errEmail && updatedByEmail?.length > 0) {
              vipAtivado = true;
              targetUserId = updatedByEmail[0].id;
            }
          }

          await supabaseAdmin
            .from('audit_logs')
            .insert([{
              evento: 'vip_ativado_cartao_transparente',
              user_id: targetUserId,
              detalhes: {
                paymentId,
                paidAmount,
                installments,
                paymentMethodId,
                ip: getClientIp(req),
                vipAtivado
              }
            }])
            .catch(() => {});
        } catch (dbErr) {
          console.error('[criar-pagamento-cartao] Aviso ao atualizar perfil imediato (webhook fará retry):', dbErr.message);
        }
      }
    }

    if (status === 'approved') {
      return res.status(200).json({
        ok: true,
        paymentId,
        status: 'approved',
        statusDetail,
        vipAtivado,
        message: 'Pagamento aprovado! Seu Plano VIP Vitalício já está ativo.'
      });
    }

    if (status === 'in_process' || status === 'pending' || status === 'authorized') {
      return res.status(200).json({
        ok: true,
        paymentId,
        status: 'in_process',
        statusDetail,
        vipAtivado: false,
        message: 'Pagamento em análise de segurança pelo banco. Assim que aprovado, seu VIP será liberado automaticamente!'
      });
    }

    return res.status(402).json({
      ok: false,
      paymentId,
      status,
      statusDetail,
      error: traduzirMotivoRecusa(statusDetail)
    });
  } catch (err) {
    console.error('[API criar-pagamento-cartao exception]:', err.message);
    return res.status(500).json({
      error: 'Erro interno ao processar pagamento com cartão. Tente novamente.'
    });
  }
}
