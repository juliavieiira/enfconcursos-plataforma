import React, { useEffect, useId, useRef, useState } from 'react';
import { processarPagamentoCartaoTransparente } from '../services/pixPaymentService';
import { AlertCircle, Clock, Lock, QrCode, ShieldCheck } from 'lucide-react';

let mpSdkPromise = null;

function carregarSdkMercadoPago() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Ambiente sem navegador.'));
  }
  if (window.MercadoPago) {
    return Promise.resolve(window.MercadoPago);
  }
  if (mpSdkPromise) {
    return mpSdkPromise;
  }

  mpSdkPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-mp-sdk="v2"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.MercadoPago), { once: true });
      existing.addEventListener('error', () => {
        mpSdkPromise = null;
        reject(new Error('Não foi possível carregar o módulo seguro de cartão.'));
      }, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://sdk.mercadopago.com/js/v2';
    script.async = true;
    script.dataset.mpSdk = 'v2';
    script.onload = () => {
      if (window.MercadoPago) {
        resolve(window.MercadoPago);
      } else {
        mpSdkPromise = null;
        reject(new Error('SDK de pagamento não respondeu corretamente.'));
      }
    };
    script.onerror = () => {
      mpSdkPromise = null;
      reject(new Error('Não foi possível conectar ao ambiente seguro do Mercado Pago.'));
    };
    document.head.appendChild(script);
  });

  return mpSdkPromise;
}

/**
 * Checkout Transparente Oficial de Cartão de Crédito (Mercado Pago Card Payment Brick)
 * - Formulário PCI-DSS 100% dentro do site, sem redirecionar e sem exigir conta no Mercado Pago
 * - Tokenização direta no cofre criptografado do Mercado Pago
 * - Parcelamento em até 12x + aprovação e liberação VIP instantânea
 */
export const CardCheckoutBrick = ({
  publicKey,
  valor = 97.00,
  user,
  contatoAluno,
  onAprovado,
  onTrocarParaPix,
  onFallbackCheckoutPro
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const containerId = `mp-card-brick-${reactId}`;

  const [carregandoBrick, setCarregandoBrick] = useState(true);
  const [erroCarregamento, setErroCarregamento] = useState('');
  const [erroPagamento, setErroPagamento] = useState('');
  const [statusAnalise, setStatusAnalise] = useState('');
  const [tentativaMount, setTentativaMount] = useState(0);

  const propsRef = useRef({ user, contatoAluno, onAprovado });
  useEffect(() => {
    propsRef.current = { user, contatoAluno, onAprovado };
  }, [user, contatoAluno, onAprovado]);

  const emailInicialRef = useRef(
    user?.email && !user.email.startsWith('tel_')
      ? user.email
      : contatoAluno && contatoAluno.includes('@')
        ? contatoAluno.trim()
        : ''
  );

  useEffect(() => {
    if (!publicKey) return;

    let cancelado = false;
    let brickPronto = false;
    let brickController = null;

    const timeoutId = setTimeout(() => {
      if (!cancelado && !brickPronto) {
        setCarregandoBrick(false);
        setErroCarregamento(
          'O formulário de cartão demorou para responder (pode ser cache antigo ou bloqueador de anúncios no navegador).'
        );
      }
    }, 10000);

    const montarBrick = async () => {
      setCarregandoBrick(true);
      setErroCarregamento('');

      try {
        const MercadoPagoCtor = await carregarSdkMercadoPago();
        if (cancelado) return;

        const containerEl = document.getElementById(containerId);
        if (!containerEl) return;
        containerEl.innerHTML = '';

        const mp = new MercadoPagoCtor(publicKey, {
          locale: 'pt-BR',
          advancedFraudPrevention: true
        });
        const bricksBuilder = mp.bricks();
        const emailInicial = emailInicialRef.current;

        const settings = {
          initialization: {
            amount: Number(valor),
            ...(emailInicial ? { payer: { email: emailInicial } } : {})
          },
          customization: {
            visual: {
              hideFormTitle: true,
              texts: {
                formSubmit: `Pagar R$ ${Number(valor).toFixed(2).replace('.', ',')} com Cartão`
              },
              style: {
                theme: 'default',
                customVariables: {
                  baseColor: '#064e3b',
                  baseColorFirstVariant: '#04392b',
                  baseColorSecondVariant: '#032b23',
                  borderRadiusSmall: '8px',
                  borderRadiusMedium: '10px',
                  borderRadiusLarge: '12px'
                }
              }
            },
            paymentMethods: {
              minInstallments: 1,
              maxInstallments: 12,
              types: {
                excluded: ['debit_card']
              }
            }
          },
          callbacks: {
            onReady: () => {
              brickPronto = true;
              clearTimeout(timeoutId);
              if (!cancelado) {
                setCarregandoBrick(false);
              }
            },
            onSubmit: (cardFormData) => {
              return new Promise((resolve, reject) => {
                setErroPagamento('');
                setStatusAnalise('');

                const { user: currentUser, contatoAluno: currentContato, onAprovado: handleOk } = propsRef.current;
                const deviceId = typeof window !== 'undefined' ? (window.MP_DEVICE_SESSION_ID || '') : '';

                processarPagamentoCartaoTransparente({
                  cardFormData,
                  user: currentUser,
                  contato: currentContato,
                  deviceId
                })
                  .then((resultado) => {
                    if (cancelado) {
                      resolve();
                      return;
                    }
                    if (resultado.status === 'approved') {
                      resolve();
                      if (handleOk) handleOk(resultado);
                    } else {
                      setStatusAnalise(
                        resultado.message ||
                        'Pagamento recebido e em análise pelo banco. Assim que aprovado, seu VIP será liberado automaticamente!'
                      );
                      resolve();
                    }
                  })
                  .catch((err) => {
                    if (!cancelado) {
                      setErroPagamento(
                        err?.message || 'Não foi possível aprovar o pagamento. Revise os dados ou tente via PIX.'
                      );
                    }
                    reject(err);
                  });
              });
            },
            onError: (err) => {
              console.warn('[CardCheckoutBrick] Brick callback error:', err?.type || err?.message || err);
              if (!cancelado && (!brickPronto || err?.type === 'critical')) {
                clearTimeout(timeoutId);
                setCarregandoBrick(false);
                setErroCarregamento('Não foi possível iniciar o formulário de cartão nesta tela.');
              }
            }
          }
        };

        brickController = await bricksBuilder.create('cardPayment', containerId, settings);

        if (cancelado && brickController?.unmount) {
          brickController.unmount();
        }
      } catch (err) {
        console.error('[CardCheckoutBrick] Erro ao carregar Brick:', err);
        clearTimeout(timeoutId);
        if (!cancelado) {
          setCarregandoBrick(false);
          setErroCarregamento(err?.message || 'Não foi possível abrir o formulário de cartão agora.');
        }
      }
    };

    montarBrick();

    return () => {
      cancelado = true;
      clearTimeout(timeoutId);
      if (brickController?.unmount) {
        try {
          brickController.unmount();
        } catch {
          // ignora erro de unmount caso o container já tenha sido removido
        }
      }
    };
  }, [publicKey, valor, containerId, tentativaMount]);

  return (
    <div className="animate-fade-in" style={{ textAlign: 'left' }}>
      {/* Faixa de confiança: sem sair do site e sem conta Mercado Pago */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          background: '#fbf6ea',
          border: '1px solid #e0c997',
          borderRadius: '0.7rem',
          padding: '0.6rem 0.85rem',
          marginBottom: '0.85rem',
          fontSize: '0.8rem',
          color: '#4a3a18',
          fontWeight: 600
        }}
      >
        <Lock size={15} color="#064e3b" style={{ flexShrink: 0 }} />
        <span>
          Pague aqui mesmo em até <strong>12x no cartão</strong> — <strong>não precisa ter conta</strong> no Mercado Pago.
        </span>
      </div>

      {/* Feedback de análise bancária */}
      {statusAnalise && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.55rem',
            background: '#fffbeb',
            border: '1px solid #fcd34d',
            borderRadius: '0.75rem',
            padding: '0.85rem 1rem',
            marginBottom: '0.9rem',
            color: '#92400e',
            fontSize: '0.86rem',
            lineHeight: 1.5
          }}
        >
          <Clock size={18} color="#d97706" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <strong>Pagamento em análise!</strong>
            <div>{statusAnalise}</div>
          </div>
        </div>
      )}

      {/* Feedback de recusa traduzida do cartão */}
      {erroPagamento && (
        <div
          style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: '0.75rem',
            padding: '0.85rem 1rem',
            marginBottom: '0.9rem',
            color: '#991b1b',
            fontSize: '0.85rem',
            lineHeight: 1.45
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontWeight: 700 }}>
            <AlertCircle size={17} color="#dc2626" style={{ flexShrink: 0, marginTop: '1px' }} />
            <span>{erroPagamento}</span>
          </div>
          {onTrocarParaPix && (
            <button
              type="button"
              onClick={onTrocarParaPix}
              style={{
                marginTop: '0.6rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                background: '#064e3b',
                color: '#fde68a',
                border: 'none',
                borderRadius: '9999px',
                padding: '0.38rem 0.85rem',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <QrCode size={14} />
              <span>Pagar na hora via PIX (Aprovação Imediata)</span>
            </button>
          )}
        </div>
      )}

      {/* Loader enquanto o cofre PCI-DSS monta */}
      {carregandoBrick && !erroCarregamento && (
        <div style={{ textAlign: 'center', padding: '2rem 1rem' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              border: '3px solid #e2f2ec',
              borderTopColor: '#064e3b',
              borderRadius: '50%',
              animation: 'enfSpin 0.8s linear infinite',
              margin: '0 auto 0.85rem'
            }}
          />
          <p style={{ color: '#515e59', fontSize: '0.88rem', margin: 0 }}>
            Preparando ambiente criptografado de cartão...
          </p>
        </div>
      )}

      {/* Erro crítico de carregamento com botão de fallback seguro */}
      {erroCarregamento ? (
        <div
          style={{
            textAlign: 'center',
            padding: '1.25rem',
            background: '#faf7f0',
            border: '1px solid #dfd8ca',
            borderRadius: '0.85rem'
          }}
        >
          <p style={{ color: '#7f1d1d', fontSize: '0.88rem', fontWeight: 600, marginBottom: '0.85rem' }}>
            {erroCarregamento}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem', justifyContent: 'center' }}>
            <button
              type="button"
              onClick={() => {
                setErroCarregamento('');
                setTentativaMount((n) => n + 1);
              }}
              style={{
                background: '#ffffff',
                color: '#064e3b',
                border: '1px solid #064e3b',
                borderRadius: '0.65rem',
                padding: '0.7rem 1.15rem',
                fontWeight: 700,
                fontSize: '0.86rem',
                cursor: 'pointer'
              }}
            >
              Tentar Novamente
            </button>
            {onFallbackCheckoutPro && (
              <button
                type="button"
                onClick={onFallbackCheckoutPro}
                style={{
                  background: '#064e3b',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '0.65rem',
                  padding: '0.7rem 1.2rem',
                  fontWeight: 700,
                  fontSize: '0.86rem',
                  cursor: 'pointer'
                }}
              >
                Abrir Checkout Alternativo
              </button>
            )}
          </div>
        </div>
      ) : (
        /* Container oficial onde o Mercado Pago injeta os campos criptografados PCI-DSS */
        <div
          id={containerId}
          style={{
            minHeight: carregandoBrick ? '0px' : '280px'
          }}
        />
      )}

      <div
        style={{
          marginTop: '0.65rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.4rem',
          fontSize: '0.75rem',
          color: '#64748b',
          textAlign: 'center'
        }}
      >
        <ShieldCheck size={14} color="#064e3b" />
        <span>Processado com criptografia PCI-DSS pelo Mercado Pago • Visa, Master, Elo, Amex e Hipercard</span>
      </div>
    </div>
  );
};

export default CardCheckoutBrick;
