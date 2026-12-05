import QRCode from 'qrcode';

/**
 * Utilitário de Criptografia / Checksum CRC16 (Padrão Banco Central / EMV BR Code)
 */
function crc16(str) {
  let crc = 0xFFFF;
  for (let c = 0; c < str.length; c++) {
    crc ^= str.charCodeAt(c) << 8;
    for (let i = 0; i < 8; i++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
      } else {
        crc = (crc << 1) & 0xFFFF;
      }
    }
  }
  return (crc & 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
}

function emvField(id, val) {
  const len = String(val.length).padStart(2, '0');
  return `${id}${len}${val}`;
}

/**
 * Gera string no padrão BR Code / PIX oficial do Banco Central
 */
export function formatarPixCopiaECola({
  chavePix,
  nomeRecebedor = 'PLANTAO APROVA',
  cidade = 'BRASILIA',
  valor = 97.00,
  txid
}) {
  const chaveLimpa = String(chavePix || '').trim();
  const txidFinal = String(txid || `PA${Date.now().toString().slice(-8)}`).replace(/[^a-zA-Z0-9]/g, '').slice(0, 25);
  const nomeFinal = nomeRecebedor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().slice(0, 25);
  const cidadeFinal = cidade.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().slice(0, 15);

  const merchantInfo = emvField('00', 'br.gov.bcb.pix') + emvField('01', chaveLimpa);
  const additionalData = emvField('05', txidFinal);

  let payload =
    emvField('00', '01') +
    emvField('01', '12') +
    emvField('26', merchantInfo) +
    emvField('52', '0000') +
    emvField('53', '986') +
    emvField('54', Number(valor).toFixed(2)) +
    emvField('58', 'BR') +
    emvField('59', nomeFinal) +
    emvField('60', cidadeFinal) +
    emvField('62', additionalData) +
    '6304';

  payload += crc16(payload);
  return { payload, txid: txidFinal };
}

/**
 * Cria a cobrança PIX com QR Code dinâmico renderizável
 */
export async function gerarCobrancaPix({ user, valor = 97.00, contato }) {
  // 1. Sempre tenta primeiro via endpoint serverless seguro (/api/criar-pix), mantendo o token MP 100% secreto no servidor
  let erroApiMsg = '';
  try {
    const emailAluno = user?.email || (contato && contato.includes('@') ? contato : `aluno_${Date.now()}@plantaoaprova.com.br`);
    const nomeAluno = user?.user_metadata?.nome || 'Aluno Plantão Aprova';

    const res = await fetch('/api/criar-pix', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: user?.id || null,
        email: emailAluno,
        nome: nomeAluno,
        valor
      })
    });

    const data = await res.json().catch(() => ({}));

    if (res.ok && data.copiaECola) {
      const qrCodeDataUrl = data.qrCodeBase64 || await QRCode.toDataURL(data.copiaECola, { width: 260, margin: 1 });
      return {
        id: data.id,
        txid: String(data.id),
        valor,
        copiaECola: data.copiaECola,
        qrCodeDataUrl,
        ticketUrl: data.ticketUrl,
        expiraEmMinutos: 15,
        gateway: 'mercadopago'
      };
    }
    erroApiMsg = data?.error || `Falha na API de pagamento (HTTP ${res.status}).`;
  } catch (errApi) {
    erroApiMsg = errApi?.message || 'Não foi possível conectar ao servidor de pagamento PIX.';
  }

  // 2. Fallback somente se VITE_PIX_CHAVE real estiver configurada (nunca gera QR Code inválido em produção)
  const chavePixOficial = import.meta.env.VITE_PIX_CHAVE;
  if (!chavePixOficial) {
    throw new Error(erroApiMsg || 'Pagamento PIX temporariamente indisponível. Tente novamente em instantes.');
  }

  const nomeRecebedor = import.meta.env.VITE_PIX_NOME || 'PLANTAO APROVA EDUCACIONAL';
  const cidade = import.meta.env.VITE_PIX_CIDADE || 'CAMPINAS';

  const txid = `VIP${(user?.id || 'TEST').replace(/-/g, '').slice(0, 8).toUpperCase()}${Date.now().toString().slice(-6)}`;

  const { payload, txid: txidGerado } = formatarPixCopiaECola({
    chavePix: chavePixOficial,
    nomeRecebedor,
    cidade,
    valor,
    txid
  });

  const qrCodeDataUrl = await QRCode.toDataURL(payload, {
    width: 260,
    margin: 1,
    color: {
      dark: '#0f172a',
      light: '#ffffff'
    },
    errorCorrectionLevel: 'M'
  });

  return {
    id: txidGerado,
    txid: txidGerado,
    valor,
    copiaECola: payload,
    qrCodeDataUrl,
    expiraEmMinutos: 15,
    criadoEm: new Date().toISOString(),
    gateway: 'direto'
  };
}

/**
 * Cria link oficial de Checkout Seguro Mercado Pago para Cartão de Crédito (até 12x) — Fallback Checkout Pro
 */
export async function gerarCheckoutCartao({ user, valor = 97.00, contato }) {
  const emailAluno =
    user?.email ||
    (contato && contato.includes('@') ? contato : `aluno_${Date.now()}@plantaoaprova.com.br`);
  const nomeAluno = user?.user_metadata?.nome || 'Aluno Plantão Aprova';

  const res = await fetch('/api/criar-checkout-cartao', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: user?.id || null,
      email: emailAluno,
      nome: nomeAluno,
      valor
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.initPoint) {
    throw new Error(data?.error || 'Não foi possível abrir o checkout de cartão agora.');
  }

  return data;
}

/**
 * Processa pagamento transparente com Cartão de Crédito (até 12x) usando token PCI-DSS do Card Payment Brick
 * Os dados sensíveis do cartão nunca passam pelo nosso servidor.
 */
export async function processarPagamentoCartaoTransparente({ cardFormData, user, contato, deviceId }) {
  const emailPayer =
    cardFormData?.payer?.email ||
    user?.email ||
    (contato && contato.includes('@') ? contato : '');
  const nomeAluno = user?.user_metadata?.nome || 'Aluno Plantão Aprova';

  const res = await fetch('/api/criar-pagamento-cartao', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: user?.id || null,
      email: emailPayer,
      nome: nomeAluno,
      token: cardFormData?.token,
      issuer_id: cardFormData?.issuer_id,
      payment_method_id: cardFormData?.payment_method_id,
      installments: cardFormData?.installments,
      payer: {
        email: emailPayer,
        identification: cardFormData?.payer?.identification || null
      },
      deviceId: deviceId || ''
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Não foi possível aprovar o pagamento com este cartão.');
  }

  return data;
}
