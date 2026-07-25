import crypto from "node:crypto";
import { decryptText } from "./crypto.js";
import { updateShopCarrier } from "./db.js";

const API_VERSION = process.env.SHOPIFY_API_VERSION || "2026-07";
const CARRIER_NAME = "VEX Fretes Correios";

export function normalizeShop(value) {
  const shop = String(value || "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) ? shop : null;
}

export function buildOAuthUrl(shop, state) {
  const redirectUri = `${process.env.APP_URL}/auth/callback`;
  const params = new URLSearchParams({
    client_id: process.env.SHOPIFY_API_KEY,
    scope: process.env.SHOPIFY_SCOPES || "write_shipping",
    redirect_uri: redirectUri,
    state,
  });
  return `https://${shop}/admin/oauth/authorize?${params.toString()}`;
}

export function verifyOAuthHmac(query) {
  const hmac = String(query.hmac || "");
  if (!/^[a-f0-9]{64}$/i.test(hmac)) return false;
  const message = Object.entries(query)
    .filter(([key]) => key !== "hmac" && key !== "signature")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${Array.isArray(value) ? value.join(",") : value}`)
    .join("&");
  const digest = crypto
    .createHmac("sha256", process.env.SHOPIFY_API_SECRET)
    .update(message)
    .digest("hex");
  return crypto.timingSafeEqual(Buffer.from(digest), Buffer.from(hmac));
}

export async function exchangeCodeForToken(shop, code) {
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: process.env.SHOPIFY_API_KEY,
      client_secret: process.env.SHOPIFY_API_SECRET,
      code,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await response.json();
  if (!response.ok || !payload.access_token) {
    throw new Error(payload.error_description || payload.error || "Falha ao obter token da Shopify.");
  }
  return payload;
}

export async function shopifyGraphql(shop, accessToken, query, variables = {}) {
  const response = await fetch(`https://${shop}/admin/api/${API_VERSION}/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": accessToken,
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await response.json();
  if (!response.ok || payload.errors) {
    throw new Error(
      payload.errors?.map((error) => error.message).join("; ") ||
        `Erro GraphQL Shopify ${response.status}`,
    );
  }
  return payload.data;
}

async function listCarrierServices(shop, accessToken) {
  const data = await shopifyGraphql(
    shop,
    accessToken,
    `query CarrierServiceList {
      carrierServices(first: 50) {
        edges { node { id name callbackUrl active supportsServiceDiscovery } }
      }
    }`,
  );
  return data.carrierServices.edges.map((edge) => edge.node);
}

export async function ensureCarrierService(shopRow) {
  const accessToken = decryptText(shopRow.access_token_enc);
  const callbackUrl = `${process.env.APP_URL}/rates/${encodeURIComponent(shopRow.shop)}/${shopRow.callback_token}`;

  try {
    const carriers = await listCarrierServices(shopRow.shop, accessToken);
    const current =
      carriers.find((carrier) => carrier.id === shopRow.carrier_service_id) ||
      carriers.find((carrier) => carrier.name === CARRIER_NAME);

    let carrier;
    if (current) {
      const data = await shopifyGraphql(
        shopRow.shop,
        accessToken,
        `mutation CarrierServiceUpdate($input: DeliveryCarrierServiceUpdateInput!) {
          carrierServiceUpdate(input: $input) {
            carrierService { id name callbackUrl active supportsServiceDiscovery }
            userErrors { field message }
          }
        }`,
        {
          input: {
            id: current.id,
            name: CARRIER_NAME,
            callbackUrl,
            active: true,
            supportsServiceDiscovery: true,
          },
        },
      );
      const errors = data.carrierServiceUpdate.userErrors || [];
      if (errors.length) throw new Error(errors.map((item) => item.message).join("; "));
      carrier = data.carrierServiceUpdate.carrierService;
    } else {
      const data = await shopifyGraphql(
        shopRow.shop,
        accessToken,
        `mutation CarrierServiceCreate($input: DeliveryCarrierServiceCreateInput!) {
          carrierServiceCreate(input: $input) {
            carrierService { id name callbackUrl active supportsServiceDiscovery }
            userErrors { field message }
          }
        }`,
        {
          input: {
            name: CARRIER_NAME,
            callbackUrl,
            active: true,
            supportsServiceDiscovery: true,
          },
        },
      );
      const errors = data.carrierServiceCreate.userErrors || [];
      if (errors.length) throw new Error(errors.map((item) => item.message).join("; "));
      carrier = data.carrierServiceCreate.carrierService;
    }

    await updateShopCarrier(shopRow.shop, {
      carrierServiceId: carrier.id,
      carrierStatus: "ACTIVE",
      carrierError: null,
    });
    return carrier;
  } catch (error) {
    await updateShopCarrier(shopRow.shop, {
      carrierServiceId: shopRow.carrier_service_id,
      carrierStatus: "ERROR",
      carrierError: error.message,
    });
    throw error;
  }
}
