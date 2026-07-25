import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL não configurada.");
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.NODE_ENV === "production"
      ? { rejectUnauthorized: false }
      : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
});

export async function initDb() {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const sqlPath = path.resolve(currentDir, "../sql/init.sql");
  const sql = await fs.readFile(sqlPath, "utf8");
  await pool.query(sql);
  await pool.query("DELETE FROM oauth_states WHERE expires_at < NOW()");
}

export async function saveOauthState(state, shop) {
  await pool.query(
    `INSERT INTO oauth_states(state, shop, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '10 minutes')
     ON CONFLICT (state) DO UPDATE SET shop = EXCLUDED.shop, expires_at = EXCLUDED.expires_at`,
    [state, shop],
  );
}

export async function consumeOauthState(state, shop) {
  const result = await pool.query(
    `DELETE FROM oauth_states
     WHERE state = $1 AND shop = $2 AND expires_at >= NOW()
     RETURNING state`,
    [state, shop],
  );
  return result.rowCount === 1;
}

export async function upsertShop({
  shop,
  accessTokenEnc,
  grantedScopes,
  callbackToken,
}) {
  const result = await pool.query(
    `INSERT INTO shops(shop, access_token_enc, granted_scopes, callback_token)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (shop) DO UPDATE SET
       access_token_enc = EXCLUDED.access_token_enc,
       granted_scopes = EXCLUDED.granted_scopes,
       updated_at = NOW()
     RETURNING *`,
    [shop, accessTokenEnc, grantedScopes || "", callbackToken],
  );
  return result.rows[0];
}

export async function getShop(shop) {
  const result = await pool.query("SELECT * FROM shops WHERE shop = $1", [shop]);
  return result.rows[0] || null;
}

export async function updateShopCarrier(shop, values) {
  const result = await pool.query(
    `UPDATE shops SET
       carrier_service_id = COALESCE($2, carrier_service_id),
       carrier_status = $3,
       carrier_error = $4,
       updated_at = NOW()
     WHERE shop = $1
     RETURNING *`,
    [
      shop,
      values.carrierServiceId || null,
      values.carrierStatus || null,
      values.carrierError || null,
    ],
  );
  return result.rows[0] || null;
}

export async function updateShopSettings(shop, {
  originCep,
  calculationMode,
  settings,
}) {
  const result = await pool.query(
    `UPDATE shops SET
       origin_cep = $2,
       calculation_mode = $3,
       settings = $4::jsonb,
       updated_at = NOW()
     WHERE shop = $1
     RETURNING *`,
    [shop, originCep || null, calculationMode || "TABLE_AUTO", JSON.stringify(settings || {})],
  );
  return result.rows[0] || null;
}

export async function saveRateTable(shop, table) {
  const result = await pool.query(
    `INSERT INTO rate_tables(
       shop, service, display_name, source_file, source_sheet, currency, data, active
     ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,TRUE)
     ON CONFLICT (shop, service) DO UPDATE SET
       display_name = EXCLUDED.display_name,
       source_file = EXCLUDED.source_file,
       source_sheet = EXCLUDED.source_sheet,
       currency = EXCLUDED.currency,
       data = EXCLUDED.data,
       active = TRUE,
       imported_at = NOW()
     RETURNING *`,
    [
      shop,
      table.service,
      table.displayName,
      table.sourceFile,
      table.sourceSheet,
      table.currency || "BRL",
      JSON.stringify(table.data),
    ],
  );
  return result.rows[0];
}

export async function listRateTables(shop) {
  const result = await pool.query(
    `SELECT service, display_name, source_file, source_sheet, currency, data, active, imported_at
     FROM rate_tables
     WHERE shop = $1
     ORDER BY display_name`,
    [shop],
  );
  return result.rows;
}

export async function getRateTablesMap(shop) {
  const rows = await listRateTables(shop);
  return new Map(rows.filter((row) => row.active).map((row) => [row.service, row]));
}

export async function addImportLog(shop, fileName, services, warnings) {
  await pool.query(
    `INSERT INTO import_logs(shop, file_name, services, warnings)
     VALUES ($1,$2,$3::jsonb,$4::jsonb)`,
    [shop, fileName, JSON.stringify(services || []), JSON.stringify(warnings || [])],
  );
}

export async function listImportLogs(shop, limit = 10) {
  const result = await pool.query(
    `SELECT file_name, services, warnings, created_at
     FROM import_logs WHERE shop = $1
     ORDER BY created_at DESC LIMIT $2`,
    [shop, limit],
  );
  return result.rows;
}

export async function replaceCepRoutes(shop, routes) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM cep_routes WHERE shop = $1", [shop]);
    for (const route of routes) {
      await client.query(
        `INSERT INTO cep_routes(
          shop, cep_start, cep_end, sedex_code, pac_code, mini_code,
          sedex10_code, sedex12_code, sedex_pc_code, pac_pc_code
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          shop,
          route.cepStart,
          route.cepEnd,
          route.SEDEX || null,
          route.PAC || null,
          route.MINI_ENVIOS || null,
          route.SEDEX_10 || null,
          route.SEDEX_12 || null,
          route.SEDEX_PC || null,
          route.PAC_PC || null,
        ],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function findCepRoute(shop, cep) {
  const result = await pool.query(
    `SELECT * FROM cep_routes
     WHERE shop = $1 AND $2 BETWEEN cep_start AND cep_end
     ORDER BY (cep_end - cep_start) ASC
     LIMIT 1`,
    [shop, cep],
  );
  return result.rows[0] || null;
}

export async function countCepRoutes(shop) {
  const result = await pool.query(
    "SELECT COUNT(*)::int AS count FROM cep_routes WHERE shop = $1",
    [shop],
  );
  return result.rows[0]?.count || 0;
}
