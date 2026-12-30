-- db/100_bot_subscriptions.sql - Assinaturas da hospedagem de bots.
--
-- Aplicar no BANCO DO SITE (o mesmo de 005_payments.sql), depois da 110 no banco do bot:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/100_bot_subscriptions.sql
--
-- Idempotente: reaplicar não sobrescreve preço nem configuração ajustados depois.
BEGIN;

-- ---------------------------------------------------------------- catálogo --
-- Um módulo novo é uma linha nova aqui: configurador, checkout e contratos leem desta tabela.
CREATE TABLE IF NOT EXISTS bot_plan_modules (
  code                text PRIMARY KEY CHECK (code ~ '^[A-Z][A-Za-z0-9]{1,39}$'), -- nome do BotModule no bot
  label               text NOT NULL,
  description         text NOT NULL DEFAULT '',
  monthly_price_cents integer NOT NULL CHECK (monthly_price_cents BETWEEN 0 AND 10000000),
  requires            text[] NOT NULL DEFAULT '{}',
  required            boolean NOT NULL DEFAULT false,  -- entra em toda assinatura (Base)
  active              boolean NOT NULL DEFAULT true,   -- false = fora de venda; contratos existentes seguem
  sort                integer NOT NULL DEFAULT 100,
  updated_at          timestamptz NOT NULL DEFAULT now()
);

INSERT INTO bot_plan_modules (code, label, description, monthly_price_cents, requires, required, sort) VALUES
  ('Base',    'Base',    'Moderação, segurança, boas-vindas, níveis, economia, sorteios e o painel no site.', 3990, '{}',        true,  0),
  ('Tickets', 'Tickets', 'Painel de atendimento, categorias, transcrições e avaliação.',                      1500, '{}',        false, 10),
  ('Sales',   'Vendas',  'Pix, tabela de produtos e orçamentos. Inclui Tickets.',                             2000, '{Tickets}', false, 20),
  ('Facs',    'Facções', 'Hierarquia, punições, farm, recrutamento, financeiro e ações.',                     2500, '{}',        false, 30)
ON CONFLICT (code) DO NOTHING;
-- Fora de venda: reveja o preço e coloque à venda em /dashboard/billing quando o bot em produção já tiver o módulo.
INSERT INTO bot_plan_modules (code, label, description, monthly_price_cents, active, sort) VALUES
  ('Integrations', 'Integrações', 'API e webhooks para ligar servidores FiveM, sites, n8n e outros sistemas.',  1500, false, 40),
  ('Backup',       'Backup',      'Cópias da estrutura do servidor, comparação e restauração.',                 1500, false, 50),
  ('Automation',   'Automações',  'Regras que agem sozinhas: quando algo acontece, o bot confere e faz.',       1500, false, 60)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS bot_plan_settings (
  id                    boolean PRIMARY KEY DEFAULT true CHECK (id),
  monthly_enabled       boolean NOT NULL DEFAULT true,
  annual_enabled        boolean NOT NULL DEFAULT true,
  annual_months_charged integer NOT NULL DEFAULT 10 CHECK (annual_months_charged BETWEEN 1 AND 12),
  trial_days            integer NOT NULL DEFAULT 0  CHECK (trial_days BETWEEN 0 AND 90), -- 0 = sem teste
  grace_days            integer NOT NULL DEFAULT 5  CHECK (grace_days BETWEEN 0 AND 60),
  reminder_days         integer NOT NULL DEFAULT 3  CHECK (reminder_days BETWEEN 1 AND 30),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
INSERT INTO bot_plan_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS bot_plan_promotions (
  code       text PRIMARY KEY CHECK (code ~ '^[A-Z0-9_-]{3,30}$'),
  percent    integer NOT NULL CHECK (percent BETWEEN 1 AND 90),
  cycles     integer CHECK (cycles BETWEEN 1 AND 60),   -- cobranças com desconto; NULL = enquanto durar o contrato
  max_uses   integer CHECK (max_uses > 0),
  expires_at timestamptz,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- --------------------------------------------------------------- contratos --
CREATE TABLE IF NOT EXISTS bot_contracts (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  text NOT NULL,             -- discord_user_id
  user_email               text NOT NULL,
  status                   text NOT NULL DEFAULT 'PENDING'
                           CHECK (status IN ('PENDING','TRIAL','ACTIVE','PAST_DUE','SUSPENDED','CANCELLED')),
  billing_interval         text NOT NULL CHECK (billing_interval IN ('month','year')),
  period_start             timestamptz,
  period_end               timestamptz,               -- pago (ou em teste) até aqui
  cancel_at_period_end     boolean NOT NULL DEFAULT false,
  trial_used               boolean NOT NULL DEFAULT false,
  bot_user_id              text,
  guild_id                 text,
  guild_name               text,
  promo_code               text,
  promo_percent            integer CHECK (promo_percent BETWEEN 1 AND 90),
  promo_cycles_left        integer CHECK (promo_cycles_left >= 0),
  -- Renovação automática no cartão (preapproval do Mercado Pago).
  provider_subscription_id text,
  provider_amount_cents    integer,
  provider_cancel_ids      text[] NOT NULL DEFAULT '{}', -- a cancelar no provedor; o job repete até conseguir
  provider_history         text[] NOT NULL DEFAULT '{}', -- toda recorrência que este contrato já teve
  -- O banco do bot é outro: a gravação lá é repetida até dar certo.
  sync_pending             boolean NOT NULL DEFAULT false,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CHECK (status IN ('PENDING','CANCELLED') OR period_end IS NOT NULL)
);
-- Um servidor nunca tem dois contratos vivos.
CREATE UNIQUE INDEX IF NOT EXISTS bot_contracts_live_guild_uq
  ON bot_contracts(guild_id) WHERE guild_id IS NOT NULL AND status <> 'CANCELLED';
CREATE UNIQUE INDEX IF NOT EXISTS bot_contracts_provider_uq
  ON bot_contracts(provider_subscription_id) WHERE provider_subscription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bot_contracts_user_idx ON bot_contracts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS bot_contracts_due_idx ON bot_contracts(status, period_end);

-- O preço fica gravado aqui: mudar o catálogo não muda contrato existente.
CREATE TABLE IF NOT EXISTS bot_contract_modules (
  contract_id uuid NOT NULL REFERENCES bot_contracts(id) ON DELETE CASCADE,
  module      text NOT NULL REFERENCES bot_plan_modules(code),
  price_cents integer NOT NULL CHECK (price_cents >= 0), -- por período do contrato (mês ou ano)
  remove_at   timestamptz,                               -- remoção agendada para o fim do período pago
  added_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (contract_id, module)
);

-- Liberação manual pelo suporte: não é cobrada e sempre tem motivo.
CREATE TABLE IF NOT EXISTS bot_contract_grants (
  id          bigserial PRIMARY KEY,
  contract_id uuid NOT NULL REFERENCES bot_contracts(id) ON DELETE CASCADE,
  module      text NOT NULL REFERENCES bot_plan_modules(code),
  reason      text NOT NULL CHECK (length(btrim(reason)) >= 3),
  granted_by  text NOT NULL,
  granted_at  timestamptz NOT NULL DEFAULT now(),
  revoked_by  text,
  revoked_at  timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS bot_contract_grants_live_uq
  ON bot_contract_grants(contract_id, module) WHERE revoked_at IS NULL;

-- O que cada pedido compra. "applied_at" é a trava: um pagamento nunca vale dois períodos.
CREATE TABLE IF NOT EXISTS bot_contract_charges (
  order_id       uuid PRIMARY KEY REFERENCES orders(id),
  contract_id    uuid NOT NULL REFERENCES bot_contracts(id),
  kind           text NOT NULL CHECK (kind IN ('period','upgrade')),
  items          jsonb NOT NULL,                       -- [{"module","priceCents"}] por período
  discount_cents integer NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  auto           boolean NOT NULL DEFAULT false,       -- cobrada pela renovação automática
  period_start   timestamptz,
  period_end     timestamptz,
  applied_at     timestamptz,
  reversed_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bot_contract_charges_contract_idx ON bot_contract_charges(contract_id, created_at DESC);

CREATE TABLE IF NOT EXISTS bot_contract_events (
  id          bigserial PRIMARY KEY,
  contract_id uuid REFERENCES bot_contracts(id) ON DELETE CASCADE, -- NULL = catálogo, promoções e regras
  actor       text NOT NULL,                           -- discord_user_id ou 'system'
  kind        text NOT NULL,
  reason      text,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bot_contract_events_contract_idx ON bot_contract_events(contract_id, created_at DESC);

-- Pedidos e pagamentos exigem um produto. O valor de cada pedido vem do contrato, nunca deste preço.
INSERT INTO products (code, family, name, price_cents, currency, is_lifetime, recurring_eligible, fulfillment_kind)
VALUES ('bot-subscription', 'bot', 'Assinatura do bot', 0, 'BRL', false, false, 'bot_subscription')
ON CONFLICT (code) DO NOTHING;

COMMIT;
