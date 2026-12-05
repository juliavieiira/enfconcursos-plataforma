-- ==============================================================================
-- CHECAGEM TRIPLA FINAL (SQL v3): BLINDAGEM DE RPCs + ANTI-STORAGE DoS
-- ==============================================================================
-- Cole no SQL Editor do Supabase e clique em Run (opcional mas recomendado!).
-- 1. Limita sortear_simulado a no máximo 60 questões por matéria (impede CPU DoS / scraping em massa).
-- 2. Trava SET search_path = public nos dois RPCs (elimina alertas do Supabase Security Advisor).
-- 3. Impõe limite de tamanho em profiles.nome (<= 120 chars) e profiles.whatsapp (<= 30 chars)
--    para bloquear ataques de Storage DoS (strings gigantes).
-- ==============================================================================

-- 1. Hardening do RPC sortear_simulado (teto máximo de 60 questões + search_path travado)
CREATE OR REPLACE FUNCTION public.sortear_simulado(
  p_banca TEXT,
  p_qtd_portugues INT DEFAULT 20,
  p_qtd_enfermagem INT DEFAULT 40
)
RETURNS SETOF public.questoes
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_qtd_pt INT := LEAST(GREATEST(COALESCE(p_qtd_portugues, 20), 0), 60);
  v_qtd_enf INT := LEAST(GREATEST(COALESCE(p_qtd_enfermagem, 40), 0), 60);
BEGIN
  RETURN QUERY
  (
    SELECT * FROM public.questoes
    WHERE (p_banca = 'TODAS' OR banca = p_banca) AND materia = 'Língua Portuguesa' AND ativo = TRUE
    ORDER BY random()
    LIMIT v_qtd_pt
  )
  UNION ALL
  (
    SELECT * FROM public.questoes
    WHERE (p_banca = 'TODAS' OR banca = p_banca) AND materia = 'Enfermagem' AND ativo = TRUE
    ORDER BY random()
    LIMIT v_qtd_enf
  );
END;
$$;

-- 2. Hardening do RPC obter_estatisticas_acervo (search_path travado)
CREATE OR REPLACE FUNCTION public.obter_estatisticas_acervo()
RETURNS TABLE (
  banca VARCHAR,
  materia VARCHAR,
  assunto VARCHAR,
  cargo VARCHAR,
  total BIGINT
)
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT q.banca, q.materia, q.assunto, q.cargo, COUNT(*)::BIGINT AS total
  FROM public.questoes q
  WHERE q.ativo = TRUE
  GROUP BY q.banca, q.materia, q.assunto, q.cargo;
END;
$$;

-- 3. Garante coluna whatsapp e aplica limite de tamanho (bloqueia Storage DoS)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS whatsapp TEXT;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_nome_len_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_nome_len_check CHECK (char_length(nome) <= 120);

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_whatsapp_len_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_whatsapp_len_check CHECK (whatsapp IS NULL OR char_length(whatsapp) <= 30);

SELECT 'Hardening v3 (RPCs + Anti-Storage DoS) aplicado com sucesso!' AS status;
