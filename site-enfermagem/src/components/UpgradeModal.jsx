import React, { useState } from 'react';
import { useAuth } from '../context/useAuth';
import { PixCheckoutModal } from './PixCheckoutModal';
import { X, CheckCircle2, Crown, Zap, Sparkles, ShieldCheck, ArrowRight, Lock } from 'lucide-react';

export const UpgradeModal = ({ totalQuestoes = 0 }) => {
  const {
    user,
    modalUpgradeAberto,
    fecharModalUpgrade,
    isVip,
    checkoutPendente,
    solicitarLoginParaCheckout,
    limparCheckoutPendente
  } = useAuth();

  const [modalPixAberto, setModalPixAberto] = useState(false);

  // Assim que o aluno conclui o cadastro/login após clicar em Assinar VIP, abre o checkout automaticamente
  const exibirCheckout = modalPixAberto || (Boolean(user) && checkoutPendente && !isVip);

  if (!modalUpgradeAberto && !exibirCheckout) return null;

  const totalLabel = totalQuestoes > 0
    ? `${totalQuestoes.toLocaleString('pt-BR')} q. auditadas`
    : 'acervo completo auditado';

  const handleCheckout = () => {
    if (!user) {
      solicitarLoginParaCheckout();
      return;
    }
    setModalPixAberto(true);
  };

  const handleFecharCheckout = () => {
    setModalPixAberto(false);
    if (checkoutPendente) {
      limparCheckoutPendente();
    }
  };

  return (
    <>
      {modalUpgradeAberto && !exibirCheckout && (
        <div className="modal-overlay animate-fade-in" onClick={fecharModalUpgrade}>
      <div className="modal-content upgrade-modal-box" onClick={(e) => e.stopPropagation()}>
        {/* Botão de Fechar */}
        <button className="btn-close-modal" onClick={fecharModalUpgrade} title="Fechar">
          <X size={20} />
        </button>

        {/* Header de Impacto */}
        <div className="upgrade-header">
          <div className="upgrade-badge">
            <Crown size={18} color="#f59e0b" />
            <span>ACESSO VITALÍCIO • ATÉ A POSSE</span>
          </div>
          <h2 className="upgrade-title">
            Estude com Acesso Ilimitado até Conquistar a Sua Nomeação
          </h2>
          <p className="upgrade-subtitle">
            Sem mensalidades, sem cobranças automáticas e sem renovação recorrente. Pague uma única vez e tenha acesso irrestrito a todo o acervo de questões comentadas e simulados oficiais até o dia da sua posse.
          </p>
        </div>

        {/* Tabela Comparativa de Planos */}
        <div className="plans-comparison-grid">
          {/* Card Gratuito */}
          <div className={`plan-card free-plan ${!isVip ? 'active-user-plan' : ''}`}>
            <div className="plan-header">
              <h3>Plano Gratuito</h3>
              <p className="plan-desc">Degustação diária para conhecer o método</p>
              <div className="plan-price">
                <span className="price-val">R$ 0</span>
                <span className="price-period">/ para sempre</span>
              </div>
            </div>
            <ul className="plan-features">
              <li>
                <CheckCircle2 size={16} className="feat-icon check" />
                <span>5 questões comentadas por dia</span>
              </li>
              <li>
                <CheckCircle2 size={16} className="feat-icon check" />
                <span>Acesso ao Simulado Básico #01</span>
              </li>
              <li>
                <CheckCircle2 size={16} className="feat-icon check" />
                <span>Raio-X estatístico do Padrão da Banca</span>
              </li>
              <li className="disabled-feat">
                <Lock size={16} className="feat-icon lock" />
                <span>Sem resolução ilimitada de questões</span>
              </li>
            </ul>
            <div className="plan-action">
              {!isVip ? (
                <span className="current-plan-badge">Seu Plano Atual</span>
              ) : (
                <span className="current-plan-badge" style={{ opacity: 0.6 }}>Plano Inicial</span>
              )}
            </div>
          </div>

          {/* Card VIP Vitalício (Destaque Principal) */}
          <div className={`plan-card vip-plan highlighted ${isVip ? 'active-user-plan' : ''}`}>
            <div className="popular-ribbon">OFERTA VITALÍCIA • PAGAMENTO ÚNICO</div>
            <div className="plan-header">
              <div className="vip-icon-wrapper">
                <Crown size={22} color="#f59e0b" />
              </div>
              <h3>Plano VIP Vitalício</h3>
              <p className="plan-desc">Acesso total e irrestrito até a sua posse oficial</p>
              
              <div className="price-old-anchor">
                De <span style={{ textDecoration: 'line-through' }}>R$ 197,00</span> por apenas
              </div>

              <div className="plan-price">
                <span className="price-currency">R$</span>
                <span className="price-val">97</span>
                <span className="price-cents">,00</span>
                <span className="price-period">pagamento único</span>
              </div>

              <div className="price-installments-pill">
                ou 12x de <strong>R$ 9,74</strong> no cartão / PIX
              </div>
            </div>

            <ul className="plan-features">
              <li>
                <Zap size={16} className="feat-icon gold" />
                <strong>Resolução ILIMITADA de questões ({totalLabel})</strong>
              </li>
              <li>
                <CheckCircle2 size={16} className="feat-icon gold" />
                <span>Dissecação alternativa por alternativa com fundamentação</span>
              </li>
              <li>
                <CheckCircle2 size={16} className="feat-icon gold" />
                <span>Todos os Simulados Oficiais FCC e SELECON cronometrados</span>
              </li>
              <li>
                <CheckCircle2 size={16} className="feat-icon gold" />
                <span>Caderno de Erros Inteligente com Raio-X Cognitivo</span>
              </li>
              <li>
                <CheckCircle2 size={16} className="feat-icon gold" />
                <span>Novas bancas inclusas (IBAM, VUNESP, Consulpam, AOCP, FGV)</span>
              </li>
              <li>
                <CheckCircle2 size={16} className="feat-icon gold" />
                <strong>Acesso Vitalício: sem mensalidade nem pegadinhas no cartão</strong>
              </li>
            </ul>

            <div className="plan-action">
              {isVip ? (
                <div className="current-plan-badge vip">
                  <Sparkles size={16} />
                  <span>Você possui Acesso VIP Vitalício!</span>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn-upgrade-cta"
                  onClick={handleCheckout}
                >
                  <span>Garantir Acesso Vitalício por R$ 97</span>
                  <ArrowRight size={18} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Rodapé do Modal com Garantia e Botão de Teste Rápido */}
        <div className="upgrade-modal-footer">
          <div className="security-guarantee">
            <ShieldCheck size={18} color="#0d9488" />
            <span>Garantia incondicional de 7 dias • Acesso imediato via PIX ou Cartão • Pagamento único sem renovação automática</span>
          </div>

        </div>
      </div>
    </div>
      )}

      <PixCheckoutModal
        aberto={exibirCheckout}
        aoFechar={handleFecharCheckout}
        valor={97.00}
      />
    </>
  );
};

export default UpgradeModal;
