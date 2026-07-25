import { buildPreferredRouteCode, resolveAddress, selectAvailableRouteCode } from "./cep.js";
import { findCepRoute, getRateTablesMap } from "./db.js";
import {
  asShopifyRate,
  calculateBillableWeight,
  calculateImportedTableRate,
  cleanPostalCode,
  getManualRouteCode,
  isImpressoEligible,
  totalCartWeight,
} from "./rates.js";

export const SERVICE_REGISTRY = {
  IMPRESSO_NACIONAL: {
    displayName: "Impresso Nacional",
    productCode: "20133",
    description: "Tarifa importada da planilha",
  },
  IMPRESSO_REG_MODICO: {
    displayName: "Impresso Registrado Módico",
    productCode: "20192",
    description: "Tarifa importada da planilha",
  },
  SEDEX: {
    displayName: "SEDEX",
    productCode: "03220",
    description: "Tarifa calculada pela planilha importada",
  },
  PAC: {
    displayName: "PAC",
    productCode: "03298",
    description: "Tarifa calculada pela planilha importada",
  },
  MINI_ENVIOS: {
    displayName: "Correios Mini Envios",
    productCode: "04227",
    description: "Tarifa calculada pela planilha importada",
  },
  SEDEX_10: {
    displayName: "SEDEX 10",
    productCode: "03158",
    description: "Tarifa calculada pela planilha importada",
  },
  SEDEX_12: {
    displayName: "SEDEX 12",
    productCode: "03140",
    description: "Tarifa calculada pela planilha importada",
  },
  SEDEX_PC: {
    displayName: "SEDEX Ponto de Coleta",
    productCode: "04090",
    description: "Tarifa calculada pela planilha importada",
  },
  PAC_PC: {
    displayName: "PAC Ponto de Coleta",
    productCode: "04000",
    description: "Tarifa calculada pela planilha importada",
  },
};

const IMPRESSO_SERVICES = new Set(["IMPRESSO_NACIONAL", "IMPRESSO_REG_MODICO"]);
const DEFAULT_SERVICES = new Set(["IMPRESSO_NACIONAL", "SEDEX", "PAC"]);

function isServiceEnabled(settings, service) {
  const configured = settings.enabledServices;
  if (!configured || typeof configured !== "object") return DEFAULT_SERVICES.has(service);
  return Boolean(configured[service]);
}

function adjustPrice(priceCents, settings) {
  const markupPercent = Number(settings.markupPercent || 0);
  const handlingFeeCents = Math.round(Number(settings.handlingFee || 0) * 100);
  const adjusted = priceCents * (1 + markupPercent / 100) + handlingFeeCents;
  return Math.max(0, Math.round(adjusted));
}

function buildRate(service, priceCents, settings) {
  const registry = SERVICE_REGISTRY[service];
  if (!registry || priceCents == null) return null;
  return asShopifyRate({
    serviceName: registry.displayName,
    serviceCode: `VEX_${service}`,
    priceCents: adjustPrice(priceCents, settings),
    description: registry.description,
  });
}

function getCountryCode(destination = {}) {
  return String(destination.country_code || destination.country || "BR").toUpperCase();
}

function destinationProvince(destination = {}) {
  return destination.province_code || destination.province || destination.state || "";
}

export async function calculateShippingRates({ shopRow, ratePayload }) {
  const diagnostics = [];
  const settings = shopRow.settings || {};
  const rate = ratePayload?.rate || ratePayload || {};
  const items = (rate.items || []).filter((item) => item.requires_shipping !== false);
  const country = getCountryCode(rate.destination);

  if (!["BR", "BRA", "BRASIL"].includes(country)) {
    return { rates: [], diagnostics: ["Destino fora do Brasil; o app não retornou tarifas."] };
  }

  const originCep = cleanPostalCode(
    rate.origin?.postal_code || rate.origin?.zip || shopRow.origin_cep,
  );
  const destinationCep = cleanPostalCode(
    rate.destination?.postal_code || rate.destination?.zip,
  );
  if (!originCep || !destinationCep) {
    return { rates: [], diagnostics: ["CEP de origem ou destino ausente/inválido."] };
  }

  const realWeightGrams = totalCartWeight(items);
  if (realWeightGrams <= 0) {
    return { rates: [], diagnostics: ["Os produtos do carrinho não possuem peso válido."] };
  }
  const weightGrams = calculateBillableWeight(realWeightGrams, settings);
  if (weightGrams !== Math.ceil(realWeightGrams)) {
    diagnostics.push(`Peso tarifável ajustado de ${Math.ceil(realWeightGrams)} g para ${weightGrams} g pelo peso cúbico.`);
  }

  const [originAddress, destinationAddress, tables, manualRouteRow] = await Promise.all([
    resolveAddress({
      postalCode: originCep,
      city: rate.origin?.city || settings.originCity,
      state: rate.origin?.province_code || rate.origin?.province || settings.originState,
    }),
    resolveAddress({
      postalCode: destinationCep,
      city: rate.destination?.city,
      state: destinationProvince(rate.destination),
    }),
    getRateTablesMap(shopRow.shop),
    findCepRoute(shopRow.shop, Number(destinationCep)),
  ]);

  const preferredRouteCode = buildPreferredRouteCode({
    origin: originAddress,
    destination: destinationAddress,
    settings,
  });
  diagnostics.push(
    `Rota automática: ${originAddress.city || originCep}/${originAddress.state || "?"} → ${destinationAddress.city || destinationCep}/${destinationAddress.state || "?"}; preferência ${preferredRouteCode}.`,
  );

  const responseRates = [];

  for (const service of IMPRESSO_SERVICES) {
    if (!isServiceEnabled(settings, service)) continue;
    if (settings.impressoEligibility === "DISABLED") continue;
    const table = tables.get(service);
    if (!table) continue;
    if (!isImpressoEligible(items, settings)) {
      diagnostics.push(`${SERVICE_REGISTRY[service].displayName}: carrinho fora da regra de elegibilidade.`);
      continue;
    }
    const cents = calculateImportedTableRate(table, weightGrams);
    const shippingRate = buildRate(service, cents, settings);
    if (shippingRate) responseRates.push(shippingRate);
  }

  const parcelServices = Object.keys(SERVICE_REGISTRY)
    .filter((service) => !IMPRESSO_SERVICES.has(service))
    .filter((service) => isServiceEnabled(settings, service))
    .filter((service) => tables.has(service));

  for (const service of parcelServices) {
    const table = tables.get(service);
    const manualCode = getManualRouteCode(table, manualRouteRow);
    const routeCode = manualCode || selectAvailableRouteCode(table.data?.routeCodes, preferredRouteCode);
    if (!routeCode) {
      diagnostics.push(`${SERVICE_REGISTRY[service].displayName}: nenhuma coluna de rota compatível.`);
      continue;
    }
    const cents = calculateImportedTableRate(table, weightGrams, routeCode);
    if (cents == null) {
      diagnostics.push(`${SERVICE_REGISTRY[service].displayName}: sem preço para ${weightGrams} g na coluna ${routeCode}.`);
      continue;
    }
    diagnostics.push(`${SERVICE_REGISTRY[service].displayName}: coluna ${routeCode}${manualCode ? " (substituição manual)" : ""}.`);
    const shippingRate = buildRate(service, cents, settings);
    if (shippingRate) responseRates.push(shippingRate);
  }

  if (!responseRates.length) diagnostics.push("Nenhum serviço aplicável foi encontrado para o carrinho e CEP informados.");
  responseRates.sort((a, b) => Number(a.total_price) - Number(b.total_price));
  return { rates: responseRates, diagnostics };
}
