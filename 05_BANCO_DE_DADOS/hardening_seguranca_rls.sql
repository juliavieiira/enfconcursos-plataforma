-- ==============================================================================
-- SCRIPT DE HARDENING DE SEGURANÇA E RLS - PLATAFORMA ENFCONCURSOS
-- ==============================================================================
-- Execute este script no SQL Editor do seu projeto Supabase (https://app.supabase.com)
--
-- OBJETIVO DESTE SCRIPT:
-- 1. Elimina brechas de auto-elevação de privilégios (alunos não podem alterar plano para 'vip' via DevTools).
-- 2. Protege colunas sensíveis da tabela 'profiles' (plano, data_expiracao_vip, status, limite_diario, gateway IDs).
-- 3. Assegura que apenas webhooks oficiais ou a role de serviço (service_role) possam ativar o VIP após pagamento.
-- 4. Mantém o aluno apto a atualizar campos permitidos (nome, whatsapp, questoes_respondidas_hoje, data_ultimo_acesso).
-- ==============================================================================

-- 1. Criação/Atualização da Função Trigger de Proteção
CREATE OR REPLACE FUNCTION public.proteger_colunas_sensiveis_perfil()
RETURNS TRIGGER AS $$
BEGIN
  -- Se a mutação vier de um cliente autenticado normal (role 'authenticated' ou 'anon')
  IF auth.role() = 'authenticated' OR auth.role() = 'anon' THEN
    -- Bloqueia alteração manual do plano
    IF NEW.plano IS DISTINCT FROM OLD.plano THEN
      RAISE EXCEPTION 'Acesso negado: O plano VIP só pode ser concedido após confirmação do webhook oficial de pagamento.';
    END IF;

    -- Bloqueia alteração manual da data de expiração VIP
    IF NEW.data_expiracao_vip IS DISTINCT FROM OLD.data_expiracao_vip THEN
      RAISE EXCEPTION 'Acesso negado: A alteração manual da data VIP é proibida.';
    END IF;

    -- Bloqueia alteração manual do limite diário
    IF NEW.limite_diario IS DISTINCT FROM OLD.limite_diario THEN
      RAISE EXCEPTION 'Acesso negado: O limite diário de questões é protegido pelo servidor.';
    END IF;

    -- Bloqueia alteração manual do status de conta
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Acesso negado: O status da conta só pode ser alterado por processos administrativos.';
    END IF;

    -- Bloqueia adulteração de IDs de cobrança / gateway
    IF NEW.gateway_customer_id IS DISTINCT FROM OLD.gateway_customer_id OR 
       NEW.gateway_subscription_id IS DISTINCT FROM OLD.gateway_subscription_id THEN
      RAISE EXCEPTION 'Acesso negado: Modificação direta de identificadores de pagamento proibida.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 2. Vinculação do Trigger na tabela profiles
DROP TRIGGER IF EXISTS trigger_proteger_perfil ON public.profiles;
CREATE TRIGGER trigger_proteger_perfil
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE PROCEDURE public.proteger_colunas_sensiveis_perfil();

-- 3. Verificação de Políticas RLS em public.profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Garante que alunos só possam ler o próprio perfil
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE tablename = 'profiles' AND policyname = 'Usuário pode visualizar seu próprio perfil'
  ) THEN
    CREATE POLICY "Usuário pode visualizar seu próprio perfil"
      ON public.profiles FOR SELECT
      USING (auth.uid() = id);
  END IF;
END $$;

-- 4. Verificação de Políticas RLS em public.questoes
ALTER TABLE public.questoes ENABLE ROW LEVEL SECURITY;

-- Garante que apenas leitura pública de questões ativas é permitida (escrita bloqueada)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE tablename = 'questoes' AND policyname = 'Permitir leitura pública de questões ativas'
  ) THEN
    CREATE POLICY "Permitir leitura pública de questões ativas"
      ON public.questoes FOR SELECT
      USING (ativo = TRUE);
  END IF;
END $$;

-- Confirmação
SELECT 'Hardening de segurança aplicado com sucesso na plataforma EnfConcursos!' AS resultado;
