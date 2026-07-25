const ROUTE_DB_COLUMN = {
  SEDEX: "sedex_code",
  PAC: "pac_code",
  MINI_ENVIOS: "mini_code",
  SEDEX_10: "sedex10_code",
  SEDEX_12: "sedex12_code",
  SEDEX_PC: "sedex_pc_code",
  PAC_PC: "pac_pc_code",
};

export function cleanPostalCode(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length === 8 ? digits : null;
}

export function totalCartWeight(items = []) {
  return items.reduce((total, item) => {
    const grams = Number(item.grams || 0);
    const quantity = Number(item.quantity || 0);
    return total + Math.max(0, grams) * Math.max(0, quantity);
  }, 0);
}

export function calculateBillableWeight(realWeightGrams, settings = {}) {
  const real = Math.max(0, Number(realWeightGrams || 0));
  if (real <= 5_000) return Math.ceil(real);
  const length = Math.max(1, Number(settings.packageLengthCm || 20));
  const width = Math.max(1, Number(settings.packageWidthCm || 20));
  const height = Math.max(1, Number(settings.packageHeightCm || 5));
  const cubicKilograms = (length * width * height) / 6000;
  const cubicGramsRounded = Math.ceil(cubicKilograms) * 1000;
  return Math.ceil(Math.max(real, cubicGramsRounded));
}

function calculateWeightBands(data, weightGrams) {
  const band = data.bands.find(
    (item) => weightGrams >= item.minGrams && weightGrams <= item.maxGrams,
  );
  if (band) return band.priceCents;

  const lastBand = data.bands.at(-1);
  if (!lastBand || !data.extraKgCents || weightGrams <= lastBand.maxGrams) return null;
  const extraUnits = Math.ceil((weightGrams - lastBand.maxGrams) / 1000);
  return lastBand.priceCents + extraUnits * data.extraKgCents;
}

function calculateRouteMatrix(data, weightGrams, routeCode) {
  if (!routeCode) return null;
  const band = data.bands.find(
    (item) => weightGrams >= item.minGrams && weightGrams <= item.maxGrams,
  );
  if (band) return band.prices?.[routeCode] ?? null;

  const lastBand = data.bands.at(-1);
  const base = lastBand?.prices?.[routeCode];
  const extra = data.extraKg?.[routeCode];
  if (base == null || extra == null || weightGrams <= lastBand.maxGrams) return null;
  const extraUnits = Math.ceil((weightGrams - lastBand.maxGrams) / 1000);
  return base + extraUnits * extra;
}

export function getManualRouteCode(table, routeRow = null) {
  if (!routeRow) return null;
  const routeColumn = ROUTE_DB_COLUMN[table.service];
  return routeColumn ? routeRow?.[routeColumn] || null : null;
}

export function calculateImportedTableRate(table, weightGrams, routeInput = null) {
  const data = table.data;
  if (data.type === "WEIGHT_BANDS") return calculateWeightBands(data, weightGrams);
  if (data.type === "ROUTE_MATRIX") {
    const routeCode = typeof routeInput === "string"
      ? routeInput
      : getManualRouteCode(table, routeInput);
    return calculateRouteMatrix(data, weightGrams, routeCode);
  }
  return null;
}

export function isImpressoEligible(items, settings) {
  const mode = settings.impressoEligibility || "ALL";
  if (mode === "ALL") return true;
  if (mode === "SKU_PREFIX") {
    const prefixes = String(settings.impressoSkuPrefixes || "")
      .split(",")
      .map((item) => item.trim().toUpperCase())
      .filter(Boolean);
    if (!prefixes.length) return false;
    return items.every((item) => {
      const sku = String(item.sku || "").toUpperCase();
      return prefixes.some((prefix) => sku.startsWith(prefix));
    });
  }
  return false;
}

export function asShopifyRate({
  serviceName,
  serviceCode,
  priceCents,
  description,
  currency = "BRL",
  minDeliveryDate,
  maxDeliveryDate,
}) {
  const rate = {
    service_name: serviceName,
    service_code: serviceCode,
    total_price: String(Math.max(0, Math.round(priceCents))),
    description: description || "Frete calculado automaticamente",
    currency,
  };
  if (minDeliveryDate) rate.min_delivery_date = minDeliveryDate;
  if (maxDeliveryDate) rate.max_delivery_date = maxDeliveryDate;
  return rate;
}
