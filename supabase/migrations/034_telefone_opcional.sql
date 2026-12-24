-- ============================================================
-- CRM Nossa Ótica - Migration 034: telefone opcional
-- ============================================================
-- O telefone do cliente passa a ser só informativo: o cadastro
-- pode ser salvo sem WhatsApp e sem telefone de recado.
-- O formato (10 ou 11 números) continua sendo conferido quando
-- um número é informado.

ALTER TABLE public.clients DROP CONSTRAINT IF EXISTS clients_any_phone_check;
