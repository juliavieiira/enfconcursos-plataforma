import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/useAuth';
import { TurnstileWidget } from './TurnstileWidget';
import { X, Lock, Mail, User, Phone, ArrowRight, CheckCircle2, AlertCircle, KeyRound, Sparkles, Crown } from 'lucide-react';

const LOCKOUT_KEY = 'pa_auth_lockout_v1';
const MAX_TENTATIVAS_LOGIN = 5;
const DURACOES_BLOQUEIO_SEG = [120, 300, 900]; // 2 min -> 5 min -> 15 min

function lerLockout() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCKOUT_KEY) || '{}');
    return {
      falhas: Number(raw.falhas) || 0,
      bloqueadoAte: Number(raw.bloqueadoAte) || 0,
      nivel: Number(raw.nivel) || 0
    };
  } catch {
    return { falhas: 0, bloqueadoAte: 0, nivel: 0 };
  }
}

function salvarLockout(estado) {
  try {
    localStorage.setItem(LOCKOUT_KEY, JSON.stringify(estado));
  } catch {
    // ignora erro de storage
  }
}

function limparLockout() {
  try {
    localStorage.removeItem(LOCKOUT_KEY);
  } catch {
    // ignora erro de storage
  }
}

function formatarContagem(seg) {
  const m = Math.floor(seg / 60);
  const s = seg % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const DOMINIOS_DESCARTAVEIS = new Set([
  'teste.com', 'teste.com.br', 'test.com', 'fake.com', 'fake.com.br',
  'exemplo.com', 'exemplo.com.br', 'example.com', 'nada.com', 'a.com', 'aa.com', 'aaa.com',
  'asd.com', 'qwe.com', 'zzz.com', '123.com', 'email.com', 'emailfake.com',
  'mailinator.com', 'yopmail.com', 'guerrillamail.com', '10minutemail.com',
  'temp-mail.org', 'tempmail.com', 'tempmail.net', 'sharklasers.com',
  'trashmail.com', 'dispostable.com', 'getnada.com', 'mohmal.com',
  'maildrop.cc', 'throwawaymail.com', 'fakeinbox.com', 'mintemail.com'
]);

const TYPOS_DOMINIO = {
  'gamil.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gmai.com': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.com.br': 'gmail.com',
  'hotmal.com': 'hotmail.com',
  'hotmial.com': 'hotmail.com',
  'hotamil.com': 'hotmail.com',
  'hotmail.con': 'hotmail.com',
  'outlok.com': 'outlook.com',
  'outllok.com': 'outlook.com',
  'outlook.con': 'outlook.com',
  'yaho.com': 'yahoo.com.br',
  'yahooo.com': 'yahoo.com.br',
  'icoud.com': 'icloud.com'
};

function validarEmailCadastro(emailRaw) {
  const email = String(emailRaw || '').trim().toLowerCase();
  const match = email.match(/^([^\s@]{2,64})@([a-z0-9.-]+\.[a-z]{2,12})$/i);
  if (!match) {
    return 'Por favor, informe um e-mail real e válido (ex: seunome@gmail.com).';
  }
  const [, localPart, dominio] = match;
  if (TYPOS_DOMINIO[dominio]) {
    return `Por favor, confira seu e-mail: você quis dizer "${localPart}@${TYPOS_DOMINIO[dominio]}"?`;
  }
  if (DOMINIOS_DESCARTAVEIS.has(dominio) || /^(test|fake|temp|trash|spam)/i.test(dominio)) {
    return 'Por favor, utilize um e-mail pessoal real (e-mails temporários ou fictícios não são permitidos).';
  }
  if (/^(.)\1{4,}$/.test(localPart)) {
    return 'Por favor, informe um endereço de e-mail pessoal válido.';
  }
  return '';
}

function isWhatsappFalso(digitos) {
  if (digitos.length < 10 || digitos.length > 11) return true;
  if (/^(\d)\1+$/.test(digitos)) return true;
  if (/^(\d)\1{6,}$/.test(digitos.slice(2))) return true;
  if (['1234567890', '12345678901', '0123456789', '01234567890', '11999999999', '11987654321'].includes(digitos)) {
    return true;
  }
  const ddd = Number(digitos.slice(0, 2));
  if (ddd < 11 || ddd > 99) return true;
  return false;
}

const traduzirErroSupabase = (msg = '') => {
  const m = String(msg).toLowerCase();
  if (m.includes('invalid login credentials') || m.includes('invalid grant') || m.includes('invalid_credentials')) {
    return 'E-mail/telefone ou senha incorretos. Verifique seus dados de acesso.';
  }
  if (m.includes('user already registered') || m.includes('already registered')) {
    return 'Este e-mail ou telefone já está cadastrado. Clique em "Já tenho conta (Entrar)".';
  }
  if (m.includes('password should be at least')) {
    return 'A senha deve conter no mínimo 8 caracteres com letras e números.';
  }
  if (m.includes('email not confirmed')) {
    return 'E-mail ainda não confirmado. Verifique sua caixa de entrada e spam.';
  }
  if (m.includes('provider is not enabled') || m.includes('unsupported provider')) {
    return 'O login com Google está temporariamente indisponível. Entre com telefone/e-mail e senha.';
  }
  if (m.includes('rate limit') || m.includes('too many requests') || m.includes('over_email_send_rate_limit')) {
    return 'Muitas tentativas em pouco tempo por segurança. Aguarde alguns minutos e tente novamente.';
  }
  if (m.includes('captcha')) {
    return 'Verificação anti-robô expirada ou inválida. Aguarde a caixinha recarregar e tente novamente.';
  }
  if (m.includes('network') || m.includes('fetch')) {
    return 'Falha na conexão com o servidor. Verifique sua internet e tente novamente.';
  }
  // Preserva mensagens de validação amigáveis em português; oculta erros técnicos crus do servidor
  if (m.startsWith('por favor') || m.startsWith('a senha') || m.startsWith('as senhas') || m.startsWith('a recuperação')) {
    return msg;
  }
  return 'Não foi possível concluir o acesso agora. Verifique seus dados e tente novamente.';
};

export const AuthModal = () => {
  const {
    modalAuthAberto,
    modalAuthModo,
    fecharModalAuth,
    login,
    loginComGoogle,
    cadastrar,
    recuperarSenha,
    isSupabaseConfigured,
    checkoutPendente,
    limparCheckoutPendente
  } = useAuth();

  const [modoOverride, setModoOverride] = useState(null);
  const modo = modoOverride !== null ? modoOverride : (modalAuthModo || 'login');

  const [tipoCanal, setTipoCanal] = useState('email'); // usado na aba Login ('email' | 'telefone')
  const [nome, setNome] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [identificador, setIdentificador] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');

  const turnstileSiteKey = String(import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim();
  const [captchaToken, setCaptchaToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const [carregando, setCarregando] = useState(false);
  const [mensagemErro, setMensagemErro] = useState('');
  const [mensagemSucesso, setMensagemSucesso] = useState('');
  const [segundosBloqueio, setSegundosBloqueio] = useState(() => {
    const { bloqueadoAte } = lerLockout();
    return Math.max(0, Math.ceil((bloqueadoAte - Date.now()) / 1000));
  });

  useEffect(() => {
    if (segundosBloqueio <= 0) return;
    const timer = setInterval(() => {
      const { bloqueadoAte } = lerLockout();
      const restante = Math.max(0, Math.ceil((bloqueadoAte - Date.now()) / 1000));
      setSegundosBloqueio(restante);
    }, 1000);
    return () => clearInterval(timer);
  }, [segundosBloqueio]);

  // Formatação automática para números brasileiros (DD) 9XXXX-XXXX
  const formatarTelefoneBr = (valorBruto) => {
    const digitos = valorBruto.replace(/\D/g, '').slice(0, 11);
    if (digitos.length > 10) return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 7)}-${digitos.slice(7, 11)}`;
    if (digitos.length > 6) return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
    if (digitos.length > 2) return `(${digitos.slice(0, 2)}) ${digitos.slice(2)}`;
    if (digitos.length > 0) return `(${digitos}`;
    return '';
  };

  if (!modalAuthAberto) return null;

  const fechar = (cancelouCheckout = false) => {
    setModoOverride(null);
    setMensagemErro('');
    setMensagemSucesso('');
    setIdentificador('');
    setWhatsapp('');
    setSenha('');
    setConfirmarSenha('');
    setCaptchaToken('');
    if (cancelouCheckout && checkoutPendente) {
      limparCheckoutPendente();
    }
    fecharModalAuth();
  };

  const mudarModo = (novoModo) => {
    setModoOverride(novoModo);
    setMensagemErro('');
    setMensagemSucesso('');
    setIdentificador('');
    setWhatsapp('');
    setSenha('');
    setConfirmarSenha('');
    setCaptchaToken('');
    setTurnstileResetKey((k) => k + 1);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMensagemErro('');
    setMensagemSucesso('');

    if (modo === 'login') {
      const estadoAtual = lerLockout();
      const restante = Math.max(0, Math.ceil((estadoAtual.bloqueadoAte - Date.now()) / 1000));
      if (restante > 0) {
        setSegundosBloqueio(restante);
        setMensagemErro(`Muitas tentativas incorretas. Por segurança, aguarde ${formatarContagem(restante)} ou clique em "Esqueceu a senha?".`);
        return;
      }
    }

    if (turnstileSiteKey && !captchaToken) {
      setMensagemErro('Por favor, aguarde a verificação anti-robô concluir antes de continuar.');
      return;
    }

    setCarregando(true);

    try {
      const rawId = identificador.trim();
      const digitos = rawId.replace(/\D/g, '');
      const isTelefone = tipoCanal === 'telefone' || (!rawId.includes('@') && digitos.length >= 10);

      if (modo === 'cadastro') {
        const wppDigitos = whatsapp.replace(/\D/g, '');
        if (!nome.trim() || nome.trim().length < 3) throw new Error('Por favor, informe seu nome completo.');
        if (isWhatsappFalso(wppDigitos)) {
          throw new Error('Por favor, informe um número de WhatsApp real com DDD válido.');
        }
        const erroEmail = validarEmailCadastro(rawId);
        if (erroEmail) {
          throw new Error(erroEmail);
        }
        if (senha.length < 8 || !/[A-Za-z]/.test(senha) || !/\d/.test(senha)) {
          throw new Error('A senha deve ter pelo menos 8 caracteres, contendo letras e números.');
        }
        if (senha !== confirmarSenha) throw new Error('As senhas digitadas não coincidem.');

        await cadastrar(nome.trim(), rawId, senha, 'email', whatsapp.trim(), captchaToken);
        limparLockout();
        setSegundosBloqueio(0);
        setMensagemSucesso(
          checkoutPendente
            ? 'Conta criada! Abrindo o pagamento seguro do seu Acesso VIP...'
            : 'Conta criada com sucesso! Bem-vindo(a) ao Plantão Aprova.'
        );
        setTimeout(() => fechar(false), 900);
      } else if (modo === 'login') {
        if (!rawId) throw new Error('Por favor, informe seu e-mail ou telefone.');
        if (!senha) throw new Error('Por favor, informe sua senha.');
        await login(rawId, senha, captchaToken);
        limparLockout();
        setSegundosBloqueio(0);
        setMensagemSucesso(
          checkoutPendente
            ? 'Login confirmado! Abrindo o pagamento seguro do seu Acesso VIP...'
            : 'Login efetuado com sucesso!'
        );
        setTimeout(() => fechar(false), 800);
      } else if (modo === 'recuperar') {
        if (!rawId) throw new Error('Por favor, informe seu e-mail.');
        if (isTelefone) {
          throw new Error('A recuperação automática é enviada por e-mail. Caso seu cadastro seja por Telefone, entre em contato com o suporte.');
        }
        await recuperarSenha(rawId, captchaToken);
        setMensagemSucesso('Instruções de recuperação enviadas para o seu e-mail!');
      }
    } catch (err) {
      if (turnstileSiteKey) {
        setCaptchaToken('');
        setTurnstileResetKey((k) => k + 1);
      }
      if (modo === 'login') {
        const prev = lerLockout();
        const novasFalhas = prev.falhas + 1;
        if (novasFalhas >= MAX_TENTATIVAS_LOGIN) {
          const idx = Math.min(prev.nivel, DURACOES_BLOQUEIO_SEG.length - 1);
          const duracao = DURACOES_BLOQUEIO_SEG[idx];
          const bloqueadoAte = Date.now() + duracao * 1000;
          salvarLockout({ falhas: 0, bloqueadoAte, nivel: prev.nivel + 1 });
          setSegundosBloqueio(duracao);
          setMensagemErro(
            `Muitas tentativas incorretas (${MAX_TENTATIVAS_LOGIN} erros). Por segurança, o login foi bloqueado por ${formatarContagem(duracao)}. Use "Esqueceu a senha?" se precisar redefinir.`
          );
        } else {
          salvarLockout({ falhas: novasFalhas, bloqueadoAte: 0, nivel: prev.nivel });
          const restantes = MAX_TENTATIVAS_LOGIN - novasFalhas;
          const msgBase = traduzirErroSupabase(err?.message);
          setMensagemErro(
            restantes <= 2
              ? `${msgBase} (${restantes} tentativa${restantes === 1 ? '' : 's'} restante${restantes === 1 ? '' : 's'} antes do bloqueio temporário.)`
              : msgBase
          );
        }
      } else {
        setMensagemErro(traduzirErroSupabase(err?.message));
      }
    } finally {
      setCarregando(false);
    }
  };

  const handleGoogleLogin = async () => {
    setMensagemErro('');
    setMensagemSucesso('');
    setCarregando(true);
    try {
      await loginComGoogle();
      if (window.self !== window.top) {
        setMensagemSucesso('Janela de login aberta! Escolha sua conta do Google na janela que se abriu.');
        setCarregando(false);
      }
    } catch (err) {
      setMensagemErro(traduzirErroSupabase(err?.message));
      setCarregando(false);
    }
  };

  return (
    <div className="modal-overlay animate-fade-in" onClick={() => fechar(true)}>
      <div className="modal-content auth-modal-box" onClick={(e) => e.stopPropagation()}>
        {/* Botão de Fechar Flutuante */}
        <button
          className="btn-close-modal"
          onClick={() => fechar(true)}
          title="Fechar"
          style={{ position: 'absolute', top: '12px', right: '12px', zIndex: 10 }}
        >
          <X size={18} />
        </button>

        {/* Banner de Passo 1 de 2 quando o aluno clicou em Assinar VIP antes de logar */}
        {checkoutPendente && modo !== 'recuperar' && (
          <div
            className="animate-fade-in"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.55rem',
              background: 'linear-gradient(135deg, #fbf6ea 0%, #f4e8cd 100%)',
              border: '1px solid #d9b266',
              borderRadius: '10px',
              padding: '0.7rem 0.9rem',
              marginBottom: '0.85rem',
              marginTop: '0.45rem',
              textAlign: 'left',
              fontSize: '0.82rem',
              color: '#4a3a18',
              lineHeight: 1.45
            }}
          >
            <Crown size={18} color="#b45309" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <strong style={{ color: '#064e3b', display: 'block' }}>
                Passo 1 de 2 — Crie ou acesse sua conta para liberar seu VIP
              </strong>
              <span>
                Assim que você entrar, o pagamento (PIX ou Cartão em até 12x) abre na hora e seu Acesso Vitalício é ativado automaticamente na sua conta!
              </span>
            </div>
          </div>
        )}

        {/* Abas Alternadoras: Entrar / Criar Conta */}
        {modo !== 'recuperar' && (
          <div className="auth-tab-switch">
            <button
              type="button"
              className={`auth-tab-btn ${modo === 'login' ? 'active' : ''}`}
              onClick={() => mudarModo('login')}
            >
              Já tenho conta (Entrar)
            </button>
            <button
              type="button"
              className={`auth-tab-btn ${modo === 'cadastro' ? 'active' : ''}`}
              onClick={() => mudarModo('cadastro')}
            >
              Criar Conta Gratuita
            </button>
          </div>
        )}

        {/* Título Principal */}
        <div className="auth-title-area">
          <h2 className="auth-main-title">
            {modo === 'login' && 'Acesse sua Conta de Estudos'}
            {modo === 'cadastro' && (checkoutPendente ? 'Crie sua Conta para Liberar o VIP' : 'Comece a Estudar Gratuitamente')}
            {modo === 'recuperar' && 'Recuperação de Acesso'}
          </h2>
          <p className="auth-subtitle">
            {modo === 'login' && 'Acompanhe seu histórico, resolva simulados e audite seu rendimento.'}
            {modo === 'cadastro' && (checkoutPendente
              ? 'Leva menos de 15 segundos e garante acesso vitalício vinculado ao seu perfil.'
              : 'Cadastre-se para liberar 5 questões diárias e simulados oficiais.')}
            {modo === 'recuperar' && 'Digite seu e-mail para receber as instruções de redefinição de senha.'}
          </p>
        </div>

        {/* Banners de Sucesso ou Erro */}
        {mensagemErro && (
          <div className="auth-alert error animate-fade-in">
            <AlertCircle size={18} className="alert-icon" />
            <span>{mensagemErro}</span>
          </div>
        )}
        {mensagemSucesso && (
          <div className="auth-alert success animate-fade-in" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <CheckCircle2 size={18} className="alert-icon" style={{ flexShrink: 0 }} />
              <span>{mensagemSucesso}</span>
            </div>
          </div>
        )}

        {/* Botão de Autenticação Social com Google */}
        {modo !== 'recuperar' && (
          <div className="auth-social-area" style={{ marginBottom: '0.65rem' }}>
            <button
              type="button"
              className="btn-google-auth"
              onClick={handleGoogleLogin}
              disabled={carregando}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '0.62rem 0.85rem',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#1e293b',
                fontWeight: 600,
                fontSize: '0.88rem',
                cursor: 'pointer',
                boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
                transition: 'all 0.15s ease'
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                />
              </svg>
              <span>{modo === 'login' ? 'Entrar com o Google' : 'Continuar com o Google'}</span>
            </button>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              margin: '0.75rem 0',
              color: '#94a3b8',
              fontSize: '0.76rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.04em'
            }}>
              <div style={{ flex: 1, height: '1px', background: '#e2e8f0' }} />
              <span style={{ padding: '0 0.75rem' }}>ou acesse com senha segura</span>
              <div style={{ flex: 1, height: '1px', background: '#e2e8f0' }} />
            </div>
          </div>
        )}

        {/* Formulário Seguro com Senha */}
        <form onSubmit={handleSubmit} className="auth-form">
          {modo === 'cadastro' && (
            <>
              <div className="auth-input-group">
                <label>Nome Completo</label>
                <div className="auth-input-wrapper">
                  <User size={18} className="input-icon" />
                  <input
                    type="text"
                    placeholder="Ex: Dra. Mariana Costa"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="auth-input-group">
                <label>WhatsApp (com DDD)</label>
                <div className="auth-input-wrapper">
                  <Phone size={18} className="input-icon phone" />
                  <input
                    type="tel"
                    placeholder="(11) 99999-9999"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(formatarTelefoneBr(e.target.value))}
                    required
                  />
                </div>
                <span className="auth-helper-note">
                  Para avisos de editais, simulados extras e suporte VIP rápido.
                </span>
              </div>
            </>
          )}

          {/* CAMPO DE E-MAIL (no cadastro/recuperação) OU E-MAIL/TELEFONE (no login) */}
          <div className="auth-input-group">
            <div className="label-with-action">
              <label>
                {modo === 'recuperar'
                  ? 'E-mail Cadastrado'
                  : modo === 'cadastro'
                  ? 'E-mail'
                  : tipoCanal === 'telefone'
                  ? 'Telefone (com DDD)'
                  : 'E-mail'}
              </label>
              {modo === 'login' && (
                <div className="channel-switch-pills">
                  <button
                    type="button"
                    className={`channel-pill ${tipoCanal === 'email' ? 'active' : ''}`}
                    onClick={() => {
                      setTipoCanal('email');
                      setIdentificador('');
                    }}
                  >
                    <Mail size={12} />
                    <span>E-mail</span>
                  </button>
                  <button
                    type="button"
                    className={`channel-pill ${tipoCanal === 'telefone' ? 'active' : ''}`}
                    onClick={() => {
                      setTipoCanal('telefone');
                      setIdentificador('');
                    }}
                  >
                    <Phone size={12} />
                    <span>Telefone</span>
                  </button>
                </div>
              )}
            </div>

            <div className="auth-input-wrapper">
              {modo === 'login' && tipoCanal === 'telefone' ? (
                <>
                  <Phone size={18} className="input-icon phone" />
                  <input
                    type="tel"
                    placeholder="(11) 99999-9999"
                    value={identificador}
                    onChange={(e) => setIdentificador(formatarTelefoneBr(e.target.value))}
                    required
                  />
                </>
              ) : (
                <>
                  <Mail size={18} className="input-icon" />
                  <input
                    type="email"
                    placeholder="seu.email@exemplo.com"
                    value={identificador}
                    onChange={(e) => setIdentificador(e.target.value)}
                    required
                  />
                </>
              )}
            </div>
          </div>

          {modo !== 'recuperar' && (
            <div className="auth-input-group">
              <div className="label-with-action">
                <label>Senha</label>
                {modo === 'login' && (
                  <button
                    type="button"
                    className="link-forgot-password"
                    onClick={() => mudarModo('recuperar')}
                  >
                    Esqueceu a senha?
                  </button>
                )}
              </div>
              <div className="auth-input-wrapper">
                <Lock size={18} className="input-icon" />
                <input
                  type="password"
                  placeholder={modo === 'cadastro' ? 'Mínimo 8 caracteres (letras e números)' : 'Digite sua senha'}
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  required
                />
              </div>
            </div>
          )}

          {modo === 'cadastro' && (
            <div className="auth-input-group">
              <label>Confirmar Senha</label>
              <div className="auth-input-wrapper">
                <KeyRound size={18} className="input-icon" />
                <input
                  type="password"
                  placeholder="Repita sua senha"
                  value={confirmarSenha}
                  onChange={(e) => setConfirmarSenha(e.target.value)}
                  required
                />
              </div>
            </div>
          )}

          {turnstileSiteKey && (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              resetKey={turnstileResetKey}
              onToken={(token) => setCaptchaToken(token)}
              onError={() => setMensagemErro('Não foi possível validar o verificador anti-robô. Recarregue e tente novamente.')}
            />
          )}

          <button
            type="submit"
            className="btn-auth-submit"
            disabled={carregando || (modo === 'login' && segundosBloqueio > 0)}
          >
            {carregando ? (
              <span>Processando...</span>
            ) : modo === 'login' && segundosBloqueio > 0 ? (
              <>
                <Lock size={16} />
                <span>Aguarde {formatarContagem(segundosBloqueio)} para tentar novamente</span>
              </>
            ) : modo === 'login' ? (
              <>
                <span>{checkoutPendente ? 'Entrar e Ir para Pagamento' : 'Entrar na Minha Conta'}</span>
                <ArrowRight size={18} />
              </>
            ) : modo === 'cadastro' ? (
              <>
                <span>{checkoutPendente ? 'Criar Conta e Liberar Pagamento VIP' : 'Criar Minha Conta Grátis'}</span>
                <Sparkles size={18} />
              </>
            ) : (
              <span>Enviar Link de Recuperação</span>
            )}
          </button>
        </form>

        {/* Rodapé Alternador */}
        <div className="auth-modal-footer">
          {modo === 'recuperar' ? (
            <button
              type="button"
              className="btn-link-switch"
              onClick={() => mudarModo('login')}
            >
              ← Voltar para o Login
            </button>
          ) : modo === 'login' ? (
            <p>
              Ainda não tem conta?{' '}
              <button
                type="button"
                className="btn-link-switch"
                onClick={() => mudarModo('cadastro')}
              >
                Cadastre-se gratuitamente
              </button>
            </p>
          ) : (
            <p>
              Já possui conta cadastrada?{' '}
              <button
                type="button"
                className="btn-link-switch"
                onClick={() => mudarModo('login')}
              >
                Fazer Login
              </button>
            </p>
          )}

          {!isSupabaseConfigured && (
            <div className="mock-environment-notice" title="Conecte seu projeto Supabase no arquivo .env.local">
              <span>⚡ Modo Demonstração com Persistência Local Ativo</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default AuthModal;
