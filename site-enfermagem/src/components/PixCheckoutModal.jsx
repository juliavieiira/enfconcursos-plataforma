import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/useAuth';
import { gerarCobrancaPix, gerarCheckoutCartao } from '../services/pixPaymentService';
import { CardCheckoutBrick } from './CardCheckoutBrick';
import confetti from 'canvas-confetti';
import {
  X,
  QrCode,
  Copy,
  Check,
  Clock,
  ShieldCheck,
  Sparkles,
  CreditCard,
  CheckCircle2,
  Lock,
  MessageCircle
} from 'lucide-react';

export const PixCheckoutModal = ({ aberto, aoFechar, valor = 97.00 }) => {
  const { user, isVip, recarregarPerfil } = useAuth();
  const [dadosPix, setDadosPix] = useState(null);
  const [erroPix, setErroPix] = useState('');
  const [tentativaPix, setTentativaPix] = useState(0);
  const [carregandoCartao, setCarregandoCartao] = useState(false);
  const [erroCartao, setErroCartao] = useState('');
  const [pagamentoCartaoAprovado, setPagamentoCartaoAprovado] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [contatoAluno, setContatoAluno] = useState('');
  const [tempoRestante, setTempoRestante] = useState(15 * 60); // 15 minutos
  const [abaAtiva, setAbaAtiva] = useState('pix'); // 'pix' | 'cartao'

  const mpPublicKey = String(import.meta.env.VITE_MERCADOPAGO_PUBLIC_KEY || '').trim();
  const carregando = aberto && !dadosPix && !erroPix;
  const isConfirmado = isVip || pagamentoCartaoAprovado;

  const pollingIntervalRef = useRef(null);
  const jaDisparouConfetti = useRef(false);

  // Gera o QR Code e código Copia e Cola ao abrir o modal
  useEffect(() => {
    if (!aberto) return;

    let ativo = true;

    gerarCobrancaPix({ user, valor })
      .then((resultado) => {
        if (ativo) {
          setErroPix('');
          setDadosPix(resultado);
        }
      })
      .catch((err) => {
        console.error('Falha ao gerar cobrança PIX:', err);
        if (ativo) {
          setErroPix(err?.message || 'Não foi possível gerar o QR Code PIX agora. Tente novamente.');
        }
      });

    return () => {
      ativo = false;
    };
  }, [aberto, user, valor, tentativaPix]);

  // Temporizador regressivo de 15 minutos
  useEffect(() => {
    if (!aberto || tempoRestante <= 0 || isConfirmado) return;

    const timer = setInterval(() => {
      setTempoRestante((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => clearInterval(timer);
  }, [aberto, tempoRestante, isConfirmado]);

  // Polling em segundo plano para identificar quando o pagamento for aprovado pelo webhook
  useEffect(() => {
    if (!aberto || isConfirmado) return;

    pollingIntervalRef.current = setInterval(async () => {
      if (recarregarPerfil) {
        await recarregarPerfil();
      }
    }, 3500);

    return () => {
      if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
    };
  }, [aberto, isConfirmado, recarregarPerfil]);

  // Se o usuário virar VIP enquanto o modal estiver aberto, comemora e finaliza
  useEffect(() => {
    if (isConfirmado && aberto && !jaDisparouConfetti.current) {
      jaDisparouConfetti.current = true;
      try {
        confetti({
          particleCount: 120,
          spread: 80,
          origin: { y: 0.6 }
        });
      } catch {
        // segue se confetti não carregar
      }
    }
  }, [isConfirmado, aberto]);

  if (!aberto) return null;

  const handleCopiar = async () => {
    if (!dadosPix?.copiaECola) return;
    try {
      await navigator.clipboard.writeText(dadosPix.copiaECola);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 3000);
    } catch {
      // Fallback para navegadores antigos
      const el = document.createElement('textarea');
      el.value = dadosPix.copiaECola;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 3000);
    }
  };

  const formatarTempo = (segundos) => {
    const m = Math.floor(segundos / 60);
    const s = segundos % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="modal-overlay animate-fade-in" onClick={aoFechar}>
      <div
        className="modal-content pix-modal-box"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '520px',
          width: '92%',
          maxHeight: '92vh',
          overflowY: 'auto',
          background: '#ffffff',
          borderRadius: '1.25rem',
          padding: '1.5rem',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          position: 'relative'
        }}
      >
        {/* Botão de Fechar */}
        <button
          className="btn-close-modal"
          onClick={aoFechar}
          title="Fechar"
          style={{ position: 'absolute', top: '1.25rem', right: '1.25rem' }}
        >
          <X size={20} />
        </button>

        {/* Estado 1: Pagamento Confirmado com Sucesso */}
        {isConfirmado ? (
          <div style={{ textAlign: 'center', padding: '2rem 1rem' }} className="animate-fade-in">
            <div
              style={{
                width: '72px',
                height: '72px',
                borderRadius: '50%',
                background: '#dcfce7',
                color: '#16a34a',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '1.25rem'
              }}
            >
              <CheckCircle2 size={44} />
            </div>
            <h2 style={{ fontSize: '1.6rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.5rem' }}>
              🎉 Parabéns! Pagamento Confirmado!
            </h2>
            <p style={{ color: '#475569', fontSize: '1.02rem', lineHeight: '1.6', marginBottom: '1.5rem' }}>
              Seu <strong>Plano VIP Vitalício</strong> foi ativado com sucesso! Você agora tem acesso ilimitado a todas as questões gabaritadas, simulados oficiais cronometrados e ao Caderno de Erros inteligente.
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={aoFechar}
              style={{
                padding: '0.9rem 2.2rem',
                fontSize: '1.05rem',
                fontWeight: 700,
                background: '#0d9488',
                borderRadius: '0.75rem'
              }}
            >
              Começar a Estudar Agora
            </button>
          </div>
        ) : (
          <>
            {/* Header com Abas */}
            <div style={{ textAlign: 'center', marginBottom: '1.15rem', paddingTop: '0.35rem' }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  background: '#fef3c7',
                  color: '#92400e',
                  padding: '0.32rem 0.78rem',
                  borderRadius: '9999px',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  marginBottom: '0.55rem',
                  maxWidth: 'calc(100% - 2.5rem)'
                }}
              >
                <Sparkles size={13} style={{ flexShrink: 0 }} />
                <span>ACESSO VITALÍCIO • ATÉ A POSSE</span>
              </div>
              <h2 style={{ fontSize: '1.38rem', fontWeight: 800, color: '#18211e', margin: '0 0 0.3rem' }}>
                Finalizar Assinatura VIP
              </h2>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.25rem' }}>
                <span style={{ fontSize: '0.98rem', color: '#64748b', textDecoration: 'line-through', whiteSpace: 'nowrap' }}>
                  R$ 197,00
                </span>
                <span style={{ fontSize: '1.65rem', fontWeight: 800, color: '#064e3b', whiteSpace: 'nowrap' }}>
                  R$ {valor.toFixed(2).replace('.', ',')}
                </span>
                <span style={{ fontSize: '0.8rem', color: '#515e59', fontWeight: 600, whiteSpace: 'nowrap' }}>
                  pagamento único
                </span>
              </div>
            </div>

            {/* Alternador de Método de Pagamento */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '0.35rem',
                background: '#f2ede3',
                border: '1px solid #dfd8ca',
                padding: '0.3rem',
                borderRadius: '0.75rem',
                marginBottom: '1.15rem'
              }}
            >
              <button
                type="button"
                onClick={() => setAbaAtiva('pix')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.35rem',
                  minWidth: 0,
                  padding: '0.6rem 0.45rem',
                  borderRadius: '0.55rem',
                  fontWeight: 700,
                  fontSize: '0.84rem',
                  border: 'none',
                  cursor: 'pointer',
                  transition: 'all 0.2s',
                  whiteSpace: 'nowrap',
                  background: abaAtiva === 'pix' ? '#ffffff' : 'transparent',
                  color: abaAtiva === 'pix' ? '#064e3b' : '#515e59',
                  boxShadow: abaAtiva === 'pix' ? '0 2px 6px rgba(0,0,0,0.08)' : 'none'
                }}
              >
                <QrCode size={16} style={{ flexShrink: 0 }} />
                <span>PIX Instantâneo</span>
              </button>

              <button
                type="button"
                onClick={() => setAbaAtiva('cartao')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.35rem',
                  minWidth: 0,
                  padding: '0.6rem 0.45rem',
                  borderRadius: '0.55rem',
                  fontWeight: 700,
                  fontSize: '0.84rem',
                  border: 'none',
                  cursor: 'pointer',
                  transition: 'all 0.2s',
                  whiteSpace: 'nowrap',
                  background: abaAtiva === 'cartao' ? '#ffffff' : 'transparent',
                  color: abaAtiva === 'cartao' ? '#064e3b' : '#515e59',
                  boxShadow: abaAtiva === 'cartao' ? '0 2px 6px rgba(0,0,0,0.08)' : 'none'
                }}
              >
                <CreditCard size={16} style={{ flexShrink: 0 }} />
                <span>Cartão até 12x</span>
              </button>
            </div>

            {/* Conteúdo Aba PIX */}
            {abaAtiva === 'pix' ? (
              <div>
                {carregando ? (
                  <div style={{ textAlign: 'center', padding: '2rem' }}>
                    <div
                      style={{
                        width: '40px',
                        height: '40px',
                        border: '3px solid #ccfbf1',
                        borderTopColor: '#0d9488',
                        borderRadius: '50%',
                        animation: 'spin 1s linear infinite',
                        margin: '0 auto 1rem'
                      }}
                    />
                    <p style={{ color: '#64748b', fontSize: '0.95rem' }}>Gerando QR Code oficial do Banco Central...</p>
                  </div>
                ) : erroPix ? (
                  <div
                    style={{
                      textAlign: 'center',
                      padding: '1.5rem',
                      background: '#fef2f2',
                      border: '1px solid #fecaca',
                      borderRadius: '0.85rem',
                      color: '#991b1b'
                    }}
                  >
                    <p style={{ fontWeight: 700, marginBottom: '0.45rem' }}>Não foi possível gerar o PIX agora</p>
                    <p style={{ fontSize: '0.86rem', marginBottom: '1rem', color: '#7f1d1d' }}>{erroPix}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setErroPix('');
                        setDadosPix(null);
                        setTentativaPix((n) => n + 1);
                      }}
                      style={{
                        background: '#0f6b4e',
                        color: '#ffffff',
                        border: 'none',
                        padding: '0.65rem 1.2rem',
                        borderRadius: '0.6rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      Tentar gerar PIX novamente
                    </button>
                  </div>
                ) : (
                  <div>
                    {/* Campo de Contato para alunos não logados */}
                    {!user && (
                      <div
                        style={{
                          background: '#f8fafc',
                          border: '1px solid #cbd5e1',
                          borderRadius: '0.75rem',
                          padding: '0.85rem 1rem',
                          marginBottom: '1rem',
                          textAlign: 'left'
                        }}
                      >
                        <label
                          style={{
                            display: 'block',
                            fontSize: '0.85rem',
                            fontWeight: 700,
                            color: '#1e293b',
                            marginBottom: '0.35rem'
                          }}
                        >
                          📱 Seu WhatsApp ou E-mail (para vincular seu VIP):
                        </label>
                        <input
                          type="text"
                          placeholder="ex: (11) 98765-4321 ou seu.email@exemplo.com"
                          value={contatoAluno}
                          onChange={(e) => setContatoAluno(e.target.value)}
                          style={{
                            width: '100%',
                            padding: '0.65rem 0.85rem',
                            borderRadius: '0.5rem',
                            border: '1px solid #94a3b8',
                            fontSize: '0.9rem',
                            outline: 'none',
                            boxSizing: 'border-box'
                          }}
                        />
                        <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.35rem' }}>
                          Seu Acesso VIP será liberado automaticamente após a confirmação do PIX.
                        </div>
                      </div>
                    )}

                    {/* Bloco do QR Code */}
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        background: '#f8fafc',
                        padding: '1.25rem',
                        borderRadius: '1rem',
                        border: '1px solid #e2e8f0',
                        marginBottom: '1rem'
                      }}
                    >
                      <div
                        style={{
                          background: '#ffffff',
                          padding: '0.65rem',
                          borderRadius: '0.75rem',
                          border: '1px solid #cbd5e1',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.05)',
                          marginBottom: '0.75rem'
                        }}
                      >
                        {dadosPix?.qrCodeDataUrl ? (
                          <img
                            src={dadosPix.qrCodeDataUrl}
                            alt="QR Code PIX para pagamento"
                            style={{ width: '175px', height: '175px', display: 'block' }}
                          />
                        ) : (
                          <div style={{ width: '175px', height: '175px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <QrCode size={64} color="#94a3b8" />
                          </div>
                        )}
                      </div>

                      {/* Timer de Expiração */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.4rem',
                          color: tempoRestante <= 180 ? '#dc2626' : '#64748b',
                          fontSize: '0.85rem',
                          fontWeight: 600
                        }}
                      >
                        <Clock size={15} />
                        <span>Este QR Code expira em: <strong>{formatarTempo(tempoRestante)}</strong></span>
                      </div>
                    </div>

                    {/* Bloco Copia e Cola */}
                    <div style={{ marginBottom: '1.15rem' }}>
                      <label
                        style={{
                          display: 'block',
                          fontSize: '0.85rem',
                          fontWeight: 700,
                          color: '#334155',
                          marginBottom: '0.4rem'
                        }}
                      >
                        Ou pague com o Código PIX Copia e Cola:
                      </label>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <input
                          type="text"
                          readOnly
                          value={dadosPix?.copiaECola || ''}
                          onClick={(e) => e.target.select()}
                          style={{
                            flex: 1,
                            padding: '0.75rem 0.9rem',
                            fontSize: '0.82rem',
                            fontFamily: 'monospace',
                            background: '#f8fafc',
                            border: '1px solid #cbd5e1',
                            borderRadius: '0.65rem',
                            color: '#475569',
                            outline: 'none'
                          }}
                        />
                        <button
                          type="button"
                          onClick={handleCopiar}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.4rem',
                            padding: '0.75rem 1.25rem',
                            background: copiado ? '#16a34a' : '#0d9488',
                            color: '#ffffff',
                            fontWeight: 700,
                            fontSize: '0.88rem',
                            border: 'none',
                            borderRadius: '0.65rem',
                            cursor: 'pointer',
                            transition: 'all 0.2s',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {copiado ? <Check size={16} /> : <Copy size={16} />}
                          <span>{copiado ? 'Copiado!' : 'Copiar Código'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Status de Sincronização em Tempo Real */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.5rem',
                        padding: '0.65rem',
                        background: '#f0fdf4',
                        border: '1px solid #bbf7d0',
                        borderRadius: '0.65rem',
                        color: '#166534',
                        fontSize: '0.86rem',
                        fontWeight: 600,
                        marginBottom: '1rem'
                      }}
                    >
                      <span
                        style={{
                          width: '8px',
                          height: '8px',
                          borderRadius: '50%',
                          background: '#22c55e',
                          display: 'inline-block',
                          boxShadow: '0 0 0 3px rgba(34, 197, 94, 0.25)',
                          animation: 'pulse 1.8s infinite'
                        }}
                      />
                      <span>Aguardando pagamento no app do seu banco... Liberação automática!</span>
                    </div>

                    {/* Instruções passo a passo */}
                    <div
                      style={{
                        fontSize: '0.82rem',
                        color: '#64748b',
                        lineHeight: '1.5',
                        background: '#f8fafc',
                        padding: '0.85rem',
                        borderRadius: '0.65rem',
                        border: '1px solid #e2e8f0'
                      }}
                    >
                      <div style={{ fontWeight: 700, color: '#334155', marginBottom: '0.25rem' }}>Instruções Rápidas:</div>
                      <div>1. Abra o aplicativo do seu banco (Nubank, Inter, Caixa, Itaú, etc.).</div>
                      <div>2. Escolha <strong>Área PIX</strong> &gt; <strong>Ler QR Code</strong> ou <strong>PIX Copia e Cola</strong>.</div>
                      <div>3. Cole o código ou aponte a câmera e confirme o pagamento de <strong>R$ 97,00</strong>.</div>
                    </div>

                    {/* Botão de Envio de Comprovante no WhatsApp (exibido somente se VITE_WHATSAPP_SUPORTE estiver configurado) */}
                    {import.meta.env.VITE_WHATSAPP_SUPORTE && (
                      <div style={{ marginTop: '0.85rem', textAlign: 'center' }}>
                        <a
                          href={`https://wa.me/${import.meta.env.VITE_WHATSAPP_SUPORTE}?text=${encodeURIComponent(`Olá! Acabei de realizar o PIX de R$ 97,00 no Plantão Aprova. Meu contato cadastrado é: ${contatoAluno || user?.email || 'Aluno'} (Pedido: ${dadosPix?.txid || ''})`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.45rem',
                            color: '#0d9488',
                            background: '#f0fdfa',
                            border: '1px solid #ccfbf1',
                            padding: '0.65rem 1rem',
                            borderRadius: '0.65rem',
                            fontSize: '0.84rem',
                            fontWeight: 700,
                            textDecoration: 'none',
                            width: '100%',
                            boxSizing: 'border-box'
                          }}
                        >
                          <MessageCircle size={16} color="#0d9488" />
                          <span>Já fez o PIX? Clique aqui para enviar o comprovante via WhatsApp</span>
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* Aba Cartão de Crédito — Checkout Transparente no Próprio Site (com fallback Checkout Pro) */
              <div style={{ padding: '0.25rem 0' }} className="animate-fade-in">
                {mpPublicKey ? (
                  <CardCheckoutBrick
                    publicKey={mpPublicKey}
                    valor={valor}
                    user={user}
                    contatoAluno={contatoAluno}
                    onAprovado={async () => {
                      setPagamentoCartaoAprovado(true);
                      if (recarregarPerfil) {
                        await recarregarPerfil();
                      }
                    }}
                    onTrocarParaPix={() => setAbaAtiva('pix')}
                    onFallbackCheckoutPro={async () => {
                      setErroCartao('');
                      setCarregandoCartao(true);
                      try {
                        const res = await gerarCheckoutCartao({
                          user,
                          valor,
                          contato: contatoAluno
                        });
                        const parsedUrl = new URL(res.initPoint);
                        if (parsedUrl.protocol !== 'https:' || !/(^|\.)mercadopago\.com(\.br)?$/i.test(parsedUrl.hostname)) {
                          throw new Error('Link de checkout inválido bloqueado por segurança.');
                        }
                        window.location.href = parsedUrl.toString();
                      } catch (err) {
                        setErroCartao(err?.message || 'Erro ao abrir checkout alternativo. Tente novamente.');
                        setCarregandoCartao(false);
                      }
                    }}
                  />
                ) : (
                  <div
                    style={{
                      background: '#faf7f0',
                      padding: '1.5rem',
                      borderRadius: '1rem',
                      border: '1px solid #dfd8ca',
                      marginBottom: '1rem',
                      textAlign: 'center'
                    }}
                  >
                    <CreditCard size={40} color="#064e3b" style={{ marginBottom: '0.75rem' }} />
                    <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#18211e', marginBottom: '0.35rem' }}>
                      Parcelamento no Cartão de Crédito
                    </h3>
                    <p style={{ color: '#515e59', fontSize: '0.92rem', marginBottom: '1rem' }}>
                      Parcele seu Acesso Vitalício em até <strong>12x</strong> no ambiente oficial seguro do <strong>Mercado Pago</strong>, com liberação automática na hora!
                    </p>
                    {erroCartao && (
                      <p style={{ color: '#b91c1c', fontSize: '0.85rem', marginBottom: '0.85rem', fontWeight: 600 }}>
                        {erroCartao}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={carregandoCartao}
                      className="btn-primary"
                      onClick={async () => {
                        setErroCartao('');
                        setCarregandoCartao(true);
                        try {
                          const res = await gerarCheckoutCartao({
                            user,
                            valor,
                            contato: contatoAluno
                          });
                          const parsedUrl = new URL(res.initPoint);
                          if (parsedUrl.protocol !== 'https:' || !/(^|\.)mercadopago\.com(\.br)?$/i.test(parsedUrl.hostname)) {
                            throw new Error('Link de checkout inválido bloqueado por segurança.');
                          }
                          window.location.href = parsedUrl.toString();
                        } catch (err) {
                          setErroCartao(err?.message || 'Erro ao abrir checkout de cartão. Tente novamente.');
                          setCarregandoCartao(false);
                        }
                      }}
                      style={{
                        padding: '0.85rem 1.75rem',
                        fontSize: '0.95rem',
                        fontWeight: 700,
                        background: carregandoCartao ? '#64748b' : '#064e3b',
                        borderRadius: '0.65rem',
                        cursor: carregandoCartao ? 'wait' : 'pointer'
                      }}
                    >
                      <span>
                        {carregandoCartao ? 'Abrindo Checkout Mercado Pago...' : 'Pagar com Cartão em até 12x'}
                      </span>
                    </button>
                    <p style={{ color: '#64748b', fontSize: '0.78rem', marginTop: '0.75rem' }}>
                      Aceita Visa, Mastercard, Elo, Amex e Hipercard • Ambiente 100% criptografado
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Rodapé de Segurança */}
            <div
              style={{
                marginTop: '1.25rem',
                paddingTop: '0.9rem',
                borderTop: '1px solid #f1f5f9',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '1.25rem',
                color: '#64748b',
                fontSize: '0.78rem'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <ShieldCheck size={16} color="#0d9488" />
                <span>Garantia de 7 dias</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <Lock size={15} color="#0d9488" />
                <span>Criptografia 256-bit</span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default PixCheckoutModal;
