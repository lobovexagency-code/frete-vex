CREATE TABLE IF NOT EXISTS shops (
  shop TEXT PRIMARY KEY,
  access_token_enc TEXT NOT NULL,
  granted_scopes TEXT,
  callback_token TEXT NOT NULL,
  carrier_service_id TEXT,
  carrier_status TEXT,
  carrier_error TEXT,
  origin_cep TEXT,
  calculation_mode TEXT NOT NULL DEFAULT 'TABLE_AUTO',
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rate_tables (
  id BIGSERIAL PRIMARY KEY,
  shop TEXT NOT NULL REFERENCES shops(shop) ON DELETE CASCADE,
  service TEXT NOT NULL,
  display_name TEXT NOT NULL,
  source_file TEXT NOT NULL,
  source_sheet TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'BRL',
  data JSONB NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(shop, service)
);

CREATE TABLE IF NOT EXISTS cep_routes (
  id BIGSERIAL PRIMARY KEY,
  shop TEXT NOT NULL REFERENCES shops(shop) ON DELETE CASCADE,
  cep_start INTEGER NOT NULL,
  cep_end INTEGER NOT NULL,
  sedex_code TEXT,
  pac_code TEXT,
  mini_code TEXT,
  sedex10_code TEXT,
  sedex12_code TEXT,
  sedex_pc_code TEXT,
  pac_pc_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS cep_routes_lookup_idx
  ON cep_routes(shop, cep_start, cep_end);

CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  shop TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS import_logs (
  id BIGSERIAL PRIMARY KEY,
  shop TEXT NOT NULL REFERENCES shops(shop) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  services JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE shops ALTER COLUMN calculation_mode SET DEFAULT 'TABLE_AUTO';
UPDATE shops SET calculation_mode = 'TABLE_AUTO' WHERE calculation_mode IN ('HYBRID', 'API_ONLY', 'TABLE_ONLY');
