import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import compression from "compression";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import multer from "multer";
import {
  addImportLog,
  countCepRoutes,
  getShop,
  initDb,
  listImportLogs,
  listRateTables,
  pool,
  replaceCepRoutes,
  saveOauthState,
  consumeOauthState,
  saveRateTable,
  updateShopSettings,
  upsertShop,
} from "./db.js";
import { lookupCep } from "./cep.js";
import { encryptText, timingSafeEqualText } from "./crypto.js";
import { calculateShippingRates, SERVICE_REGISTRY } from "./engine.js";
import { parseCepRoutes, parseCorreiosWorkbook } from "./parser.js";
import {
  buildOAuthUrl,
  ensureCarrierService,
  exchangeCodeForToken,
  normalizeShop,
  verifyOAuthHmac,
} from "./shopify.js";
import {
  renderDashboard,
  renderErrorPage,
  renderHome,
  renderTestResult,
} from "./ui.js";

const requiredEnv = [
  "APP_URL",
  "DATABASE_URL",
  "SHOPIFY_API_KEY",
  "SHOPIFY_API_SECRET",
  "APP_ENCRYPTION_KEY",
  "APP_SESSION_SECRET",
];
for (const key of requiredEnv) {
  if (!process.env[key]) throw new Error(`${key} não configurada.`);
}

const app = express();
const port = Number(process.env.PORT || 3000);
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === "production";

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet({ crossOriginResourcePolicy: { policy: "same-origin" } }));
app.use(compression());
app.use(cookieParser(process.env.APP_SESSION_SECRET));
app.use(express.json({ limit: "512kb" }));
app.use(express.urlencoded({ extended: false, limit: "512kb" }));
app.use(express.static(path.resolve(currentDir, "../public"), { maxAge: isProduction ? "1h" : 0 }));

const uploadTables = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 4 },
  fileFilter: (_req, file, callback) => {
    const allowed = /\.(xlsx|xls)$/i.test(file.originalname);
    callback(allowed ? null : new Error("Envie somente arquivos XLSX ou XLS."), allowed);
  },
});
const uploadRoutes = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const allowed = /\.(csv|xlsx|xls)$/i.test(file.originalname);
    callback(allowed ? null : new Error("A matriz de rotas deve ser CSV, XLSX ou XLS."), allowed);
  },
});

function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    signed: true,
    maxAge: 12 * 60 * 60 * 1000,
  };
}

function redirectToApp(res, shop, kind, message) {
  const params = new URLSearchParams({ shop });
  if (message) params.set(kind, message);
  res.redirect(`/app?${params.toString()}`);
}

function requireAdmin(req, res, next) {
  const shop = normalizeShop(req.query.shop || req.body.shop);
  const sessionShop = normalizeShop(req.signedCookies.vex_shop_session);
  if (!shop || !sessionShop || shop !== sessionShop) {
    return res.status(401).send(renderErrorPage({
      title: "Sessão inválida",
      message: "Abra o app novamente pelo admin da Shopify ou refaça a instalação.",
      status: 401,
    }));
  }
  req.shopDomain = shop;
  return next();
}

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, service: "vex-fretes-planilhas-shopify" });
  } catch (error) {
    res.status(503).json({ ok: false, error: error.message });
  }
});

app.get("/downloads/rotas-cep.csv", (_req, res) => {
  res.download(path.resolve(currentDir, "../templates/rotas-cep.csv"), "modelo-rotas-cep.csv");
});

app.get("/", (req, res) => {
  const shop = normalizeShop(req.query.shop);
  const sessionShop = normalizeShop(req.signedCookies.vex_shop_session);
  if (shop && sessionShop === shop) return res.redirect(`/app?shop=${encodeURIComponent(shop)}`);
  if (shop) return res.redirect(`/install?shop=${encodeURIComponent(shop)}`);
  return res.send(renderHome());
});

app.get("/install", async (req, res, next) => {
  try {
    const shop = normalizeShop(req.query.shop);
    if (!shop) return res.status(400).send(renderHome({ error: "Informe um domínio válido terminado em .myshopify.com." }));
    const state = crypto.randomBytes(24).toString("hex");
    await saveOauthState(state, shop);
    res.cookie("vex_oauth_state", state, { ...sessionCookieOptions(), maxAge: 10 * 60 * 1000 });
    return res.redirect(buildOAuthUrl(shop, state));
  } catch (error) {
    return next(error);
  }
});

app.get("/auth/callback", async (req, res, next) => {
  try {
    const shop = normalizeShop(req.query.shop);
    const state = String(req.query.state || "");
    if (!shop || !verifyOAuthHmac(req.query)) throw new Error("Assinatura OAuth da Shopify inválida.");
    if (!state || state !== req.signedCookies.vex_oauth_state) throw new Error("Estado OAuth inválido ou expirado.");
    if (!(await consumeOauthState(state, shop))) throw new Error("Estado OAuth já utilizado ou expirado.");

    const tokenPayload = await exchangeCodeForToken(shop, String(req.query.code || ""));
    const shopRow = await upsertShop({
      shop,
      accessTokenEnc: encryptText(tokenPayload.access_token),
      grantedScopes: tokenPayload.scope || "",
      callbackToken: crypto.randomBytes(32).toString("hex"),
    });

    let notice = "App conectado à Shopify.";
    try {
      await ensureCarrierService(shopRow);
      notice += " A transportadora foi registrada.";
    } catch (error) {
      notice += ` A transportadora ainda precisa ser ativada: ${error.message}`;
    }

    res.clearCookie("vex_oauth_state");
    res.cookie("vex_shop_session", shop, sessionCookieOptions());
    return redirectToApp(res, shop, "notice", notice);
  } catch (error) {
    return next(error);
  }
});

app.get("/app", requireAdmin, async (req, res, next) => {
  try {
    const [shop, tables, logs, routeCount] = await Promise.all([
      getShop(req.shopDomain),
      listRateTables(req.shopDomain),
      listImportLogs(req.shopDomain),
      countCepRoutes(req.shopDomain),
    ]);
    if (!shop) throw new Error("Loja não encontrada no banco do app.");
    return res.send(renderDashboard({
      shop,
      tables,
      logs,
      routeCount,
      notice: String(req.query.notice || ""),
      error: String(req.query.error || ""),
    }));
  } catch (error) {
    return next(error);
  }
});

app.post("/app/import", requireAdmin, uploadTables.array("tables", 4), async (req, res) => {
  try {
    if (!req.files?.length) throw new Error("Selecione pelo menos uma planilha.");
    let importedCount = 0;
    const allWarnings = [];
    for (const file of req.files) {
      const { tables, warnings } = parseCorreiosWorkbook(file.buffer, file.originalname);
      for (const table of tables) await saveRateTable(req.shopDomain, table);
      await addImportLog(req.shopDomain, file.originalname, tables.map((table) => table.service), warnings);
      importedCount += tables.length;
      allWarnings.push(...warnings);
    }
    const warningSuffix = allWarnings.length ? " Há alertas no histórico da importação." : "";
    return redirectToApp(res, req.shopDomain, "notice", `${importedCount} tabela(s) de serviço importada(s).${warningSuffix}`);
  } catch (error) {
    return redirectToApp(res, req.shopDomain, "error", error.message);
  }
});

app.post("/app/settings", requireAdmin, async (req, res) => {
  try {
    const originCep = String(req.body.originCep || "").replace(/\D/g, "");
    if (originCep.length !== 8) throw new Error("O CEP de origem precisa ter 8 dígitos.");
    const originAddress = await lookupCep(originCep);
    if (!originAddress?.state) throw new Error("Não foi possível identificar o estado do CEP de origem.");

    const enabledServices = {};
    for (const service of Object.keys(SERVICE_REGISTRY)) {
      enabledServices[service] = req.body[`service_${service}`] === "on";
    }
    const numeric = (name, fallback) => {
      const value = Number(req.body[name]);
      return Number.isFinite(value) ? value : fallback;
    };
    const settings = {
      enabledServices,
      originCity: originAddress.city || "",
      originState: originAddress.state,
      routeTier: Math.min(4, Math.max(1, Math.round(numeric("routeTier", 4)))),
      priorityCities: String(req.body.priorityCities || ""),
      packageLengthCm: Math.max(1, numeric("packageLengthCm", 20)),
      packageWidthCm: Math.max(1, numeric("packageWidthCm", 20)),
      packageHeightCm: Math.max(1, numeric("packageHeightCm", 5)),
      markupPercent: Math.max(-100, numeric("markupPercent", 0)),
      handlingFee: Math.max(0, numeric("handlingFee", 0)),
      impressoEligibility: ["ALL", "SKU_PREFIX", "DISABLED"].includes(req.body.impressoEligibility)
        ? req.body.impressoEligibility
        : "ALL",
      impressoSkuPrefixes: String(req.body.impressoSkuPrefixes || ""),
    };
    await updateShopSettings(req.shopDomain, {
      originCep,
      calculationMode: "TABLE_AUTO",
      settings,
    });
    const location = [originAddress.city, originAddress.state].filter(Boolean).join("/");
    return redirectToApp(res, req.shopDomain, "notice", `Configurações salvas. Origem identificada: ${location}.`);
  } catch (error) {
    return redirectToApp(res, req.shopDomain, "error", error.message);
  }
});

app.post("/app/routes", requireAdmin, uploadRoutes.single("routes"), async (req, res) => {
  try {
    if (!req.file) throw new Error("Selecione o arquivo de rotas.");
    const routes = parseCepRoutes(req.file.buffer, req.file.originalname);
    await replaceCepRoutes(req.shopDomain, routes);
    return redirectToApp(res, req.shopDomain, "notice", `${routes.length} faixa(s) de CEP importada(s) como substituição avançada.`);
  } catch (error) {
    return redirectToApp(res, req.shopDomain, "error", error.message);
  }
});

app.post("/app/carrier", requireAdmin, async (req, res) => {
  try {
    const shop = await getShop(req.shopDomain);
    await ensureCarrierService(shop);
    return redirectToApp(res, req.shopDomain, "notice", "Transportadora VEX Fretes por Planilha registrada/atualizada na Shopify.");
  } catch (error) {
    return redirectToApp(res, req.shopDomain, "error", `Não foi possível registrar a transportadora: ${error.message}`);
  }
});

app.post("/app/test", requireAdmin, async (req, res, next) => {
  try {
    const shop = await getShop(req.shopDomain);
    const destinationCep = String(req.body.destinationCep || "").replace(/\D/g, "");
    if (destinationCep.length !== 8) throw new Error("Informe um CEP de destino com 8 dígitos.");
    const destination = await lookupCep(destinationCep);
    const weightGrams = Math.max(1, Number(req.body.weightGrams || 0));
    const payload = {
      rate: {
        origin: {
          country: "BR",
          postal_code: shop.origin_cep,
          city: shop.settings?.originCity || "",
          province_code: shop.settings?.originState || "",
        },
        destination: {
          country: "BR",
          postal_code: destinationCep,
          city: destination?.city || "",
          province_code: destination?.state || "",
        },
        items: [{ sku: String(req.body.sku || ""), quantity: 1, grams: weightGrams, requires_shipping: true }],
        currency: "BRL",
        locale: "pt-BR",
      },
    };
    const result = await calculateShippingRates({ shopRow: shop, ratePayload: payload });
    return res.send(renderTestResult({ shop: req.shopDomain, payload, ...result }));
  } catch (error) {
    return next(error);
  }
});

app.post("/rates/:shop/:token", async (req, res) => {
  const startedAt = Date.now();
  try {
    const shopDomain = normalizeShop(req.params.shop);
    if (!shopDomain) return res.status(404).json({ rates: [] });
    const shop = await getShop(shopDomain);
    if (!shop || !shop.callback_token || !timingSafeEqualText(shop.callback_token, req.params.token)) {
      return res.status(404).json({ rates: [] });
    }
    const { rates, diagnostics } = await calculateShippingRates({ shopRow: shop, ratePayload: req.body });
    if (diagnostics.length) console.info("[rate-diagnostics]", shopDomain, diagnostics.join(" | "));
    console.info("[rate-request]", shopDomain, `${Date.now() - startedAt}ms`, `${rates.length} rate(s)`);
    return res.status(200).json({ rates });
  } catch (error) {
    console.error("[rate-error]", error);
    return res.status(500).json({ error: "Falha temporária ao calcular o frete." });
  }
});

app.use((_req, res) => {
  res.status(404).send(renderErrorPage({ title: "Página não encontrada", message: "Confira o endereço e tente novamente.", status: 404 }));
});

app.use((error, _req, res, _next) => {
  console.error(error);
  const status = error instanceof multer.MulterError ? 400 : 500;
  res.status(status).send(renderErrorPage({
    title: status === 400 ? "Arquivo inválido" : "Erro interno",
    message: error.message || "Ocorreu um erro inesperado.",
    status,
  }));
});

await initDb();
app.listen(port, () => {
  console.log(`VEX Fretes por Planilha ativo na porta ${port}`);
});
