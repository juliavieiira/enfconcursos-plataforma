-- ==============================================================================
-- ETAPA 3: HARDENING DE SEGURANÇA MULTI-TENANT v2 — PLANTÃO APROVA (SUPABASE)
-- ==============================================================================
-- Cole e execute este script inteiro no SQL Editor do Supabase:
-- https://supabase.com/dashboard -> seu projeto -> SQL Editor -> New query -> Run
--
-- O QUE ESTE SCRIPT BLINDA (100% IDEMPOTENTE — PODE RODAR COM SEGURANÇA):
-- 1. Princípio do Menor Privilégio: revoga GRANT ALL de anon/authenticated e libera
--    apenas as operações mínimas necessárias por tabela.
-- 2. Atualiza CHECK de status em profiles para suportar revogação por estorno ('suspenso_estorno').
-- 3. Fecha brecha de sequestro de e-mail em profiles + impede zerar cota diária no mesmo dia
--    + trava SET search_path = public em funções SECURITY DEFINER (regra OWASP/Supabase).
-- 4. Garante isolamento Multi-Tenant (RLS) em profiles, user_answers e questoes.
-- 5. Cria tabela imutável public.audit_logs (acessível apenas via service_role/servidor)
--    para auditoria de ativações VIP, estornos e tentativas bloqueadas.
-- 6. Cria índice único parcial em gateway_subscription_id (idempotência a nível de banco).
-- ==============================================================================

-- 1. Atualiza constraint de status em public.profiles para incluir 'suspenso_estorno'
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_status_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_status_check
  CHECK (status IN ('ativo', 'cancelado', 'pendente', 'bloqueado', 'suspenso_estorno'));

-- 2. Índice único parcial em gateway_subscription_id (bloqueia race condition de webhook duplicado)
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_unique_gateway_sub
  ON public.profiles (gateway_subscription_id)
  WHERE gateway_subscription_id IS NOT NULL AND gateway_subscription_id <> '';

-- 3. Tabela Imutável de Auditoria (Logs críticos de pagamento, VIP e segurança)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id BIGSERIAL PRIMARY KEY,
  evento TEXT NOT NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  detalhes JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_evento_data
  ON public.audit_logs (evento, created_at DESC);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

-- Nenhuma policy para anon/authenticated em audit_logs -> acesso 100% bloqueado ao público (somente service_role)
REVOKE ALL ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.audit_logs_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.audit_logs TO service_role;
GRANT ALL ON SEQUENCE public.audit_logs_id_seq TO service_role;

-- 4. Princípio do Menor Privilégio nas tabelas principais (revoga GRANT ALL antigo)
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.user_answers FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.questoes FROM PUBLIC, anon, authenticated;

-- Permissões mínimas exatas para cada role:
-- 4.1 questoes: leitura apenas (anon e authenticated); escrita apenas service_role
GRANT SELECT ON TABLE public.questoes TO anon, authenticated;
GRANT ALL ON TABLE public.questoes TO service_role;

-- 4.2 profiles: somente usuários logados (authenticated) podem ler e atualizar seu próprio perfil (NUNCA deletar/inserir direto)
GRANT SELECT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.profiles TO service_role;

-- 4.3 user_answers: somente usuários logados podem ler e inserir suas respostas (NUNCA alterar/apagar histórico)
GRANT SELECT, INSERT ON TABLE public.user_answers TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.user_answers_id_seq TO authenticated;
GRANT ALL ON TABLE public.user_answers TO service_role;
GRANT ALL ON SEQUENCE public.user_answers_id_seq TO service_role;

-- 4.4 Remove privilégios excessivos padrão para futuras tabelas criadas
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;

-- 5. Função Trigger Blindada (com SET search_path = public contra Search-Path Hijacking)
CREATE OR REPLACE FUNCTION public.proteger_colunas_sensiveis_perfil()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Se a mutação vier do navegador (authenticated ou anon), protege todas as colunas críticas
  IF auth.role() IN ('authenticated', 'anon') THEN
    IF NEW.plano IS DISTINCT FROM OLD.plano THEN
      RAISE EXCEPTION 'Acesso negado: o plano VIP só pode ser alterado pelo webhook oficial de pagamento.';
    END IF;

    IF NEW.data_expiracao_vip IS DISTINCT FROM OLD.data_expiracao_vip THEN
      RAISE EXCEPTION 'Acesso negado: alteração manual da data VIP é proibida.';
    END IF;

    IF NEW.limite_diario IS DISTINCT FROM OLD.limite_diario THEN
      RAISE EXCEPTION 'Acesso negado: o limite diário é protegido pelo servidor.';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Acesso negado: o status da conta é protegido pelo servidor.';
    END IF;

    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Acesso negado: alteração direta do e-mail no perfil é proibida.';
    END IF;

    IF NEW.gateway_customer_id IS DISTINCT FROM OLD.gateway_customer_id OR
       NEW.gateway_subscription_id IS DISTINCT FROM OLD.gateway_subscription_id THEN
      RAISE EXCEPTION 'Acesso negado: modificação direta de identificadores de pagamento é proibida.';
    END IF;

    -- Impede que aluno gratuito zere manualmente seu contador de questões no mesmo dia
    IF OLD.plano = 'gratuito'
       AND OLD.data_ultimo_acesso IS NOT NULL
       AND (OLD.data_ultimo_acesso AT TIME ZONE 'UTC')::date = (NOW() AT TIME ZONE 'UTC')::date
       AND NEW.questoes_respondidas_hoje < OLD.questoes_respondidas_hoje THEN
      RAISE EXCEPTION 'Acesso negado: redução manual da cota diária é proibida.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_proteger_perfil ON public.profiles;
CREATE TRIGGER trigger_proteger_perfil
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE PROCEDURE public.proteger_colunas_sensiveis_perfil();

-- 5.1 Endurece também handle_new_user e handle_updated_at com SET search_path = public
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, nome, email, whatsapp, plano, status, limite_diario)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'nome', split_part(NEW.email, '@', 1)),
    LOWER(TRIM(NEW.email)),
    NEW.raw_user_meta_data->>'whatsapp',
    'gratuito',
    'ativo',
    5
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 6. Políticas RLS Multi-Tenant completas e explícitas em todas as tabelas
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questoes ENABLE ROW LEVEL SECURITY;

-- 6.1 profiles: usuário só vê e atualiza a própria linha (USING + WITH CHECK)
DROP POLICY IF EXISTS "Usuário pode visualizar seu próprio perfil" ON public.profiles;
CREATE POLICY "Usuário pode visualizar seu próprio perfil"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "Usuário pode atualizar seu próprio perfil básico" ON public.profiles;
CREATE POLICY "Usuário pode atualizar seu próprio perfil básico"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 6.2 user_answers: isolamento total por aluno (ninguém vê nem insere resposta de outro aluno)
DROP POLICY IF EXISTS "Usuário pode visualizar seu próprio histórico de respostas" ON public.user_answers;
CREATE POLICY "Usuário pode visualizar seu próprio histórico de respostas"
  ON public.user_answers FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Usuário pode registrar suas respostas" ON public.user_answers;
CREATE POLICY "Usuário pode registrar suas respostas"
  ON public.user_answers FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- 6.3 questoes: somente leitura de questões ativas
DROP POLICY IF EXISTS "Permitir leitura pública de questões ativas" ON public.questoes;
CREATE POLICY "Permitir leitura pública de questões ativas"
  ON public.questoes FOR SELECT
  TO anon, authenticated
  USING (ativo = TRUE);

-- 7. Confirmação visual final
SELECT
  'Hardening Multi-Tenant v2 aplicado com sucesso no Plantão Aprova!' AS status,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public') AS total_politicas_rls,
  (SELECT to_regclass('public.audit_logs') IS NOT NULL) AS tabela_auditoria_ativa;
