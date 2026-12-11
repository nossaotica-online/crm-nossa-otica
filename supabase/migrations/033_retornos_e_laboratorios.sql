-- ============================================================
-- CRM Nossa Ótica - Migration 033: retornos e laboratórios
-- ============================================================
-- Quatro coisas novas, todas para a loja vender de novo para quem já é cliente
-- e saber onde está cada pedido:
--
--   clients.last_purchase_date   última compra trazida do sistema antigo
--                                (SIGA3) na importação por planilha
--   client_contacts              "já chamei" da troca de grau e do aniversário
--   service_orders.ready_notified_at   quando o cliente foi avisado que o
--                                óculos ficou pronto
--   laboratories                 cadastro de cada laboratório
--   lab_movements                cada ida e cada volta da O.S. ao laboratório
--
-- Pode ser rodada de novo sem erro.

BEGIN;

-- ------------------------------------------------------------
-- 1. Última compra do cliente (vem da importação)
-- ------------------------------------------------------------
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS last_purchase_date DATE;

-- ------------------------------------------------------------
-- 2. Aviso de óculos pronto
-- ------------------------------------------------------------
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS ready_notified_at TIMESTAMPTZ;

-- ------------------------------------------------------------
-- 3. Contatos de retorno (troca de grau / aniversário)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('troca_grau', 'aniversario')),
  contacted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_contacts_client_kind
  ON public.client_contacts(client_id, kind, contacted_at DESC);

ALTER TABLE public.client_contacts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS client_contacts_select ON public.client_contacts;
DROP POLICY IF EXISTS client_contacts_insert ON public.client_contacts;
DROP POLICY IF EXISTS client_contacts_delete ON public.client_contacts;

CREATE POLICY client_contacts_select ON public.client_contacts
  FOR SELECT TO authenticated USING (public.can_access_client(client_id));
CREATE POLICY client_contacts_insert ON public.client_contacts
  FOR INSERT TO authenticated WITH CHECK (public.can_access_client(client_id));
CREATE POLICY client_contacts_delete ON public.client_contacts
  FOR DELETE TO authenticated USING (public.can_access_client(client_id));

-- ------------------------------------------------------------
-- 4. Cadastro de laboratórios
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.laboratories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  phone TEXT CHECK (char_length(COALESCE(phone, '')) <= 40),
  contact_name TEXT CHECK (char_length(COALESCE(contact_name, '')) <= 120),
  avg_days SMALLINT CHECK (avg_days IS NULL OR avg_days BETWEEN 0 AND 120),
  notes TEXT CHECK (char_length(COALESCE(notes, '')) <= 1000),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS laboratories_name_unique
  ON public.laboratories (lower(trim(name)));

DROP TRIGGER IF EXISTS laboratories_updated_at ON public.laboratories;
CREATE TRIGGER laboratories_updated_at
  BEFORE UPDATE ON public.laboratories
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- Os laboratórios que a O.S. já oferecia entram cadastrados.
INSERT INTO public.laboratories (name)
SELECT lab FROM unnest(ARRAY[
  'Unilentes', 'Vision Lab', 'Prolentes', 'Art Lentes', 'Hoya', 'Orlac', 'Solótica', 'Optix'
]) AS lab
WHERE NOT EXISTS (
  SELECT 1 FROM public.laboratories l WHERE lower(trim(l.name)) = lower(trim(lab))
);

ALTER TABLE public.laboratories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS laboratories_select ON public.laboratories;
DROP POLICY IF EXISTS laboratories_insert ON public.laboratories;
DROP POLICY IF EXISTS laboratories_update ON public.laboratories;
DROP POLICY IF EXISTS laboratories_delete ON public.laboratories;

CREATE POLICY laboratories_select ON public.laboratories
  FOR SELECT TO authenticated USING (public.tem_permissao('ordens'));
CREATE POLICY laboratories_insert ON public.laboratories
  FOR INSERT TO authenticated WITH CHECK (public.tem_permissao('ordens'));
CREATE POLICY laboratories_update ON public.laboratories
  FOR UPDATE TO authenticated
  USING (public.tem_permissao('ordens')) WITH CHECK (public.tem_permissao('ordens'));
CREATE POLICY laboratories_delete ON public.laboratories
  FOR DELETE TO authenticated USING (public.tem_permissao('ordens') AND public.pode_excluir());

-- ------------------------------------------------------------
-- 5. Ida e volta da O.S. ao laboratório
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lab_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_order_id UUID NOT NULL REFERENCES public.service_orders(id) ON DELETE CASCADE,
  laboratory TEXT NOT NULL CHECK (char_length(trim(laboratory)) BETWEEN 1 AND 120),
  direction TEXT NOT NULL CHECK (direction IN ('saida', 'entrada')),
  moved_on DATE NOT NULL DEFAULT CURRENT_DATE,
  expected_return DATE,
  reason TEXT NOT NULL DEFAULT 'primeiro_envio'
    CHECK (reason IN ('primeiro_envio', 'refazer_lente', 'ajuste', 'montagem', 'garantia', 'outro')),
  notes TEXT CHECK (char_length(COALESCE(notes, '')) <= 1000),
  created_by UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lab_movements_order
  ON public.lab_movements(service_order_id, moved_on DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lab_movements_lab
  ON public.lab_movements(lower(laboratory));

ALTER TABLE public.lab_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lab_movements_select ON public.lab_movements;
DROP POLICY IF EXISTS lab_movements_insert ON public.lab_movements;
DROP POLICY IF EXISTS lab_movements_delete ON public.lab_movements;

-- Segue a O.S.: quem enxerga a ordem enxerga as idas e voltas dela. O
-- EXISTS roda com as policies de service_orders de quem está logado.
CREATE POLICY lab_movements_select ON public.lab_movements
  FOR SELECT TO authenticated
  USING (
    public.tem_permissao('ordens')
    AND EXISTS (SELECT 1 FROM public.service_orders so WHERE so.id = service_order_id)
  );
CREATE POLICY lab_movements_insert ON public.lab_movements
  FOR INSERT TO authenticated
  WITH CHECK (
    public.tem_permissao('ordens')
    AND EXISTS (SELECT 1 FROM public.service_orders so WHERE so.id = service_order_id)
  );
CREATE POLICY lab_movements_delete ON public.lab_movements
  FOR DELETE TO authenticated
  USING (
    public.tem_permissao('ordens')
    AND public.pode_excluir()
    AND EXISTS (SELECT 1 FROM public.service_orders so WHERE so.id = service_order_id)
  );

-- O que já foi para o laboratório pela O.S. antiga vira a primeira saída do
-- histórico, para a lista "No laboratório agora" não nascer vazia.
INSERT INTO public.lab_movements (service_order_id, laboratory, direction, moved_on, expected_return, reason, notes, created_by)
SELECT so.id, so.laboratory, 'saida', so.lab_sent_date, so.lab_due_date, 'primeiro_envio',
       'Trazido da O.S. (antes do histórico de laboratório).', NULL
FROM public.service_orders so
WHERE so.laboratory IS NOT NULL
  AND trim(so.laboratory) <> ''
  AND so.lab_sent_date IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.lab_movements m WHERE m.service_order_id = so.id);

-- ------------------------------------------------------------
-- 6. Ninguém de fora do login chega nessas tabelas
-- ------------------------------------------------------------
REVOKE ALL ON public.client_contacts, public.laboratories, public.lab_movements FROM anon;
GRANT SELECT, INSERT, DELETE ON public.client_contacts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.laboratories TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.lab_movements TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
