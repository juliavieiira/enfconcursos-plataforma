import React, { useState, useEffect, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { AuthContext } from './AuthContextBase';
import { registrarTentativaCaderno } from '../services/cadernoErrosService';

const LIMITE_GRATUITO_DIARIO = 5;

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  // Modais de Autenticação e Upgrade
  const [modalAuthAberto, setModalAuthAberto] = useState(false);
  const [modalAuthModo, setModalAuthModo] = useState('login'); // 'login' | 'cadastro' | 'recuperar'
  const [modalUpgradeAberto, setModalUpgradeAberto] = useState(false);
  const [checkoutPendente, setCheckoutPendente] = useState(() => {
    try {
      return sessionStorage.getItem('pa_pending_vip_checkout') === '1';
    } catch {
      return false;
    }
  });

  const getDeviceDailyKey = () => {
    const hoje = new Date().toISOString().split('T')[0];
    return `pa_cota_dispositivo_${hoje}`;
  };

  const lerCotaDispositivoHoje = () => {
    try {
      return parseInt(localStorage.getItem(getDeviceDailyKey()) || '0', 10) || 0;
    } catch {
      return 0;
    }
  };

  const getDailyKey = useCallback((targetUser = user) => {
    const hoje = new Date().toISOString().split('T')[0];
    const uid = targetUser ? targetUser.id : 'visitante_anonimo';
    return `questoes_respondidas_${uid}_${hoje}`;
  }, [user]);

  const [questoesRespondidasHoje, setQuestoesRespondidasHoje] = useState(() => {
    const hoje = new Date().toISOString().split('T')[0];
    const anonCount = parseInt(localStorage.getItem(`questoes_respondidas_visitante_anonimo_${hoje}`) || '0', 10) || 0;
    return Math.max(anonCount, lerCotaDispositivoHoje());
  });

  // Carregar perfil do usuário no Supabase e sincronizar cota diária
  const carregarPerfil = useCallback(async (authUser) => {
    if (!authUser) {
      setProfile(null);
      return;
    }

    const hoje = new Date().toISOString().split('T')[0];
    const localCount = parseInt(localStorage.getItem(`questoes_respondidas_${authUser.id}_${hoje}`) || '0', 10) || 0;
    const deviceCount = lerCotaDispositivoHoje();

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authUser.id)
        .single();

      if (error && error.code !== 'PGRST116') {
        console.warn('Erro ao carregar perfil:', error.message);
      }

      const googleName = authUser.user_metadata?.full_name || authUser.user_metadata?.name || authUser.user_metadata?.nome;
      const metaWhatsapp = authUser.user_metadata?.whatsapp || '';

      if (data) {
        const updates = {};
        if (googleName && (!data.nome || data.nome === authUser.email.split('@')[0])) {
          data.nome = googleName;
          updates.nome = googleName;
        }
        if (metaWhatsapp && !data.whatsapp) {
          data.whatsapp = metaWhatsapp;
          updates.whatsapp = metaWhatsapp;
        }
        if (Object.keys(updates).length > 0) {
          supabase.from('profiles').update(updates).eq('id', authUser.id).catch(() => {});
        }
        setProfile(data);
        // Sincroniza contador diário (trava anti-burla: usa também a cota do dispositivo para contas gratuitas)
        const dataUltimo = data.data_ultimo_acesso ? String(data.data_ultimo_acesso).split('T')[0] : null;
        const dbCountHoje = dataUltimo === hoje ? (Number(data.questoes_respondidas_hoje) || 0) : 0;
        const ehVip = data.plano === 'vip' && data.status === 'ativo';
        const countFinal = ehVip ? Math.max(localCount, dbCountHoje) : Math.max(localCount, dbCountHoje, deviceCount);
        localStorage.setItem(`questoes_respondidas_${authUser.id}_${hoje}`, String(countFinal));
        if (!ehVip) {
          localStorage.setItem(getDeviceDailyKey(), String(countFinal));
        }
        setQuestoesRespondidasHoje(countFinal);
      } else {
        const countSemPerfil = Math.max(localCount, deviceCount);
        const fallbackProfile = {
          id: authUser.id,
          nome: googleName || authUser.email.split('@')[0],
          email: authUser.email,
          whatsapp: authUser.user_metadata?.whatsapp || '',
          plano: 'gratuito',
          status: 'ativo',
          limite_diario: LIMITE_GRATUITO_DIARIO,
          questoes_respondidas_hoje: countSemPerfil
        };
        setProfile(fallbackProfile);
        setQuestoesRespondidasHoje(countSemPerfil);
      }
    } catch (err) {
      console.error('Falha ao obter perfil do usuário:', err);
      setQuestoesRespondidasHoje(Math.max(localCount, deviceCount));
    }
  }, []);

  // Monitorar estado da sessão do Supabase
  useEffect(() => {
    let mounted = true;

    async function initSession() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (mounted) {
          if (session?.user) {
            setUser(session.user);
            await carregarPerfil(session.user);
          } else {
            setUser(null);
            setProfile(null);
          }
        }
      } catch (err) {
        console.error('Erro ao verificar sessão Supabase:', err);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    initSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!mounted) return;
      if (session?.user) {
        setUser(session.user);
        await carregarPerfil(session.user);
      } else {
        setUser(null);
        setProfile(null);
        const hoje = new Date().toISOString().split('T')[0];
        const count = parseInt(localStorage.getItem(`questoes_respondidas_visitante_anonimo_${hoje}`) || '0', 10) || 0;
        setQuestoesRespondidasHoje(Math.max(count, lerCotaDispositivoHoje()));
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription?.unsubscribe();
    };
  }, [carregarPerfil]);

  const isVip = Boolean(profile?.plano === 'vip' && profile?.status === 'ativo');
  const limiteDiario = isVip ? Infinity : LIMITE_GRATUITO_DIARIO;
  const questoesRestantesHoje = isVip ? Infinity : Math.max(0, limiteDiario - questoesRespondidasHoje);

  const podeResponderQuestao = () => {
    if (isVip) return true;
    return questoesRespondidasHoje < LIMITE_GRATUITO_DIARIO;
  };

  // Registra resposta no localStorage (por conta + por dispositivo anti-burla) e persiste no Supabase
  const registrarResposta = async (questaoOuId, respostaEscolhida, acertou = false) => {
    const key = getDailyKey();
    const novoTotal = questoesRespondidasHoje + 1;
    localStorage.setItem(key, novoTotal.toString());
    if (!isVip) {
      try {
        const novoDev = Math.max(novoTotal, lerCotaDispositivoHoje() + 1);
        localStorage.setItem(getDeviceDailyKey(), String(novoDev));
      } catch {
        // ignora erro de storage
      }
    }
    setQuestoesRespondidasHoje(novoTotal);

    // Registra automaticamente no Caderno de Erros inteligente
    if (questaoOuId && typeof questaoOuId === 'object') {
      try {
        registrarTentativaCaderno(questaoOuId, respostaEscolhida, acertou, user?.id);
      } catch (err) {
        console.warn('Erro ao atualizar caderno de erros:', err);
      }
    }

    if (user && isSupabaseConfigured()) {
      const isObj = questaoOuId && typeof questaoOuId === 'object';
      const payload = {
        user_id: user.id,
        questao_id: isObj ? questaoOuId.id : String(questaoOuId),
        banca: isObj ? (questaoOuId.banca || 'SELECON') : 'SELECON',
        materia: isObj ? (questaoOuId.materia || 'Enfermagem') : 'Enfermagem',
        assunto: isObj ? (questaoOuId.assunto || 'Geral') : 'Geral',
        resposta_escolhida: String(respostaEscolhida || ''),
        resposta_correta: isObj ? (questaoOuId.resposta_correta || '') : '',
        acertou: Boolean(acertou)
      };

      try {
        await supabase.from('user_answers').insert([payload]);
        await supabase
          .from('profiles')
          .update({
            questoes_respondidas_hoje: novoTotal,
            data_ultimo_acesso: new Date().toISOString()
          })
          .eq('id', user.id);
      } catch (err) {
        console.warn('Não foi possível sincronizar histórico no Supabase:', err);
      }
    }
  };

  const cadastrar = async (nome, identificador, password, tipoCanal = 'email', whatsappInformado = '', captchaToken = '') => {
    const raw = String(identificador || '').trim();
    const digitosId = raw.replace(/\D/g, '');
    const digitosWpp = String(whatsappInformado || '').replace(/\D/g, '').slice(0, 11);

    const formatarBr = (digs) => {
      if (digs.length < 10) return null;
      const ddd = digs.slice(0, 2);
      const num = digs.slice(2);
      return digs.length === 11
        ? `(${ddd}) ${num.slice(0, 5)}-${num.slice(5)}`
        : `(${ddd}) ${num.slice(0, 4)}-${num.slice(4)}`;
    };

    let emailFinal = raw.toLowerCase();
    let whatsappFinal = formatarBr(digitosWpp);

    if (tipoCanal === 'telefone' || (!raw.includes('@') && digitosId.length >= 10)) {
      emailFinal = `tel_${digitosId}@aluno.plantaoaprova.com.br`;
      whatsappFinal = formatarBr(digitosId);
    }

    const { data, error } = await supabase.auth.signUp({
      email: emailFinal,
      password,
      options: {
        ...(captchaToken ? { captchaToken } : {}),
        data: {
          nome,
          whatsapp: whatsappFinal,
          tipo_cadastro: emailFinal.startsWith('tel_') ? 'telefone' : 'email_whatsapp'
        }
      }
    });

    if (error) throw error;
    if (data?.user) {
      if (data?.session) {
        setUser(data.user);
        await carregarPerfil(data.user);
      }
      if (whatsappFinal) {
        supabase
          .from('profiles')
          .update({ whatsapp: whatsappFinal })
          .eq('id', data.user.id)
          .catch(() => {});
      }
    }
    return data;
  };

  const login = async (identificadorOuEmail, password, captchaToken = '') => {
    const raw = String(identificadorOuEmail || '').trim();
    const digitos = raw.replace(/\D/g, '');
    const isTelefone = !raw.includes('@') && digitos.length >= 10;
    let emailFinal = isTelefone ? `tel_${digitos}@aluno.plantaoaprova.com.br` : raw.toLowerCase();

    let { data, error } = await supabase.auth.signInWithPassword({
      email: emailFinal,
      password,
      ...(captchaToken ? { options: { captchaToken } } : {})
    });

    // Fallback retrocompatível para contas de telefone criadas antes da troca de marca
    if (error && isTelefone && !captchaToken) {
      const fallbackRes = await supabase.auth.signInWithPassword({
        email: `tel_${digitos}@aluno.enfconcursos.com.br`,
        password
      });
      if (!fallbackRes.error) {
        data = fallbackRes.data;
        error = null;
      }
    }

    if (error) throw error;
    if (data?.user) {
      setUser(data.user);
      await carregarPerfil(data.user);
    }
    return data;
  };

  const loginComGoogle = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin
      }
    });
    if (error) throw error;
  };

  const enviarLinkMagico = async (email) => {
    const { data, error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: window.location.origin,
        shouldCreateUser: true
      }
    });
    if (error) throw error;
    return data;
  };

  const verificarCodigoOtp = async (email, token) => {
    const { data, error } = await supabase.auth.verifyOtp({
      email,
      token: token.trim(),
      type: 'email'
    });
    if (error) throw error;
    if (data?.user) {
      setUser(data.user);
      await carregarPerfil(data.user);
    }
    return data;
  };

  const logout = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
  };

  const recuperarSenha = async (email, captchaToken = '') => {
    const { data, error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin,
      ...(captchaToken ? { captchaToken } : {})
    });
    if (error) throw error;
    return data;
  };

  // Recarrega o perfil oficial do aluno a partir do Supabase (ex: após retorno do checkout)
  const recarregarPerfil = async () => {
    if (user) {
      await carregarPerfil(user);
    }
  };

  // Bloqueio de segurança anti-fraude: plano só é concedido via webhook oficial de pagamento
  const atualizarPlano = async () => {
    console.warn('[Segurança Plantão Aprova] A elevação manual de plano pelo cliente foi desativada. O status VIP é validado estritamente via confirmação de pagamento oficial.');
    await recarregarPerfil();
  };

  const abrirModalAuth = (modo = 'login') => {
    setModalAuthModo(modo);
    setModalAuthAberto(true);
  };

  const fecharModalAuth = () => setModalAuthAberto(false);
  const abrirModalUpgrade = () => setModalUpgradeAberto(true);
  const fecharModalUpgrade = () => setModalUpgradeAberto(false);

  const solicitarLoginParaCheckout = () => {
    setCheckoutPendente(true);
    try {
      sessionStorage.setItem('pa_pending_vip_checkout', '1');
    } catch {
      // ignora erro de storage
    }
    setModalUpgradeAberto(false);
    setModalAuthModo('cadastro');
    setModalAuthAberto(true);
  };

  const limparCheckoutPendente = useCallback(() => {
    setCheckoutPendente(false);
    try {
      sessionStorage.removeItem('pa_pending_vip_checkout');
    } catch {
      // ignora erro de storage
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        isVip,
        isSupabaseConfigured: isSupabaseConfigured(),
        questoesRespondidasHoje,
        limiteDiario,
        questoesRestantesHoje,
        podeResponderQuestao,
        registrarResposta,
        cadastrar,
        login,
        loginComGoogle,
        enviarLinkMagico,
        verificarCodigoOtp,
        logout,
        recuperarSenha,
        recarregarPerfil,
        atualizarPlano,
        modalAuthAberto,
        modalAuthModo,
        abrirModalAuth,
        fecharModalAuth,
        modalUpgradeAberto,
        abrirModalUpgrade,
        fecharModalUpgrade,
        checkoutPendente,
        solicitarLoginParaCheckout,
        limparCheckoutPendente
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export default AuthProvider;
