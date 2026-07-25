const cepCache = new Map();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const CAPITALS = {
  AC: "RIO BRANCO",
  AL: "MACEIO",
  AP: "MACAPA",
  AM: "MANAUS",
  BA: "SALVADOR",
  CE: "FORTALEZA",
  DF: "BRASILIA",
  ES: "VITORIA",
  GO: "GOIANIA",
  MA: "SAO LUIS",
  MT: "CUIABA",
  MS: "CAMPO GRANDE",
  MG: "BELO HORIZONTE",
  PA: "BELEM",
  PB: "JOAO PESSOA",
  PR: "CURITIBA",
  PE: "RECIFE",
  PI: "TERESINA",
  RJ: "RIO DE JANEIRO",
  RN: "NATAL",
  RS: "PORTO ALEGRE",
  RO: "PORTO VELHO",
  RR: "BOA VISTA",
  SC: "FLORIANOPOLIS",
  SP: "SAO PAULO",
  SE: "ARACAJU",
  TO: "PALMAS",
};

const UF_RANGES = [
  [1000000, 19999999, "SP"],
  [20000000, 28999999, "RJ"],
  [29000000, 29999999, "ES"],
  [30000000, 39999999, "MG"],
  [40000000, 48999999, "BA"],
  [49000000, 49999999, "SE"],
  [50000000, 56999999, "PE"],
  [57000000, 57999999, "AL"],
  [58000000, 58999999, "PB"],
  [59000000, 59999999, "RN"],
  [60000000, 63999999, "CE"],
  [64000000, 64999999, "PI"],
  [65000000, 65999999, "MA"],
  [66000000, 68899999, "PA"],
  [68900000, 68999999, "AP"],
  [69000000, 69299999, "AM"],
  [69300000, 69399999, "RR"],
  [69400000, 69899999, "AM"],
  [69900000, 69999999, "AC"],
  [70000000, 72799999, "DF"],
  [72800000, 72999999, "GO"],
  [73000000, 73699999, "DF"],
  [73700000, 76799999, "GO"],
  [77000000, 77999999, "TO"],
  [78000000, 78899999, "MT"],
  [78900000, 78999999, "RO"],
  [79000000, 79999999, "MS"],
  [80000000, 87999999, "PR"],
  [88000000, 89999999, "SC"],
  [90000000, 99999999, "RS"],
];

export function normalizePlace(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

export function normalizeUf(value) {
  const normalized = normalizePlace(value).replace(/\s/g, "");
  return /^[A-Z]{2}$/.test(normalized) ? normalized : "";
}

export function inferUfFromCep(cep) {
  const digits = String(cep ?? "").replace(/\D/g, "");
  if (digits.length !== 8) return "";
  const numeric = Number(digits);
  return UF_RANGES.find(([start, end]) => numeric >= start && numeric <= end)?.[2] || "";
}

export function isCapital(city, uf) {
  const normalizedUf = normalizeUf(uf);
  return Boolean(normalizedUf && normalizePlace(city) === CAPITALS[normalizedUf]);
}

export async function lookupCep(value) {
  const cep = String(value ?? "").replace(/\D/g, "");
  if (cep.length !== 8) return null;

  const cached = cepCache.get(cep);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  let address = null;
  try {
    const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`, {
      headers: { Accept: "application/json", "User-Agent": "VEX-Fretes-Shopify/1.1" },
      signal: AbortSignal.timeout(2_000),
    });
    const payload = await response.json();
    if (response.ok && !payload.erro) {
      address = {
        cep,
        city: normalizePlace(payload.localidade),
        state: normalizeUf(payload.uf),
      };
    }
  } catch {
    // O fallback abaixo mantém o cálculo funcionando mesmo se o ViaCEP estiver indisponível.
  }

  if (!address) {
    address = { cep, city: "", state: inferUfFromCep(cep) };
  }

  cepCache.set(cep, { value: address, expiresAt: Date.now() + CACHE_TTL_MS });
  return address;
}

export async function resolveAddress({ postalCode, city, state }) {
  const cep = String(postalCode ?? "").replace(/\D/g, "");
  const payloadAddress = {
    cep,
    city: normalizePlace(city),
    state: normalizeUf(state),
  };
  if (payloadAddress.city && payloadAddress.state) return payloadAddress;
  const lookedUp = await lookupCep(cep);
  return {
    cep,
    city: payloadAddress.city || lookedUp?.city || "",
    state: payloadAddress.state || lookedUp?.state || inferUfFromCep(cep),
  };
}

export function classifyRoute({ origin, destination, priorityCities = "" }) {
  const originState = normalizeUf(origin?.state);
  const destinationState = normalizeUf(destination?.state);
  const originCity = normalizePlace(origin?.city);
  const destinationCity = normalizePlace(destination?.city);

  if (originState && destinationState && originState === destinationState) {
    if (originCity && destinationCity && originCity === destinationCity) return "L";
    return "E";
  }

  const priority = String(priorityCities || "")
    .split(/[,;\n]/)
    .map(normalizePlace)
    .filter(Boolean);
  if (destinationCity && priority.includes(destinationCity)) return "P";
  if (destinationCity && destinationState && isCapital(destinationCity, destinationState)) return "N";
  return "I";
}

export function buildPreferredRouteCode({ origin, destination, settings = {} }) {
  const tier = Math.min(4, Math.max(1, Number(settings.routeTier || 4)));
  const group = classifyRoute({
    origin,
    destination,
    priorityCities: settings.priorityCities,
  });
  return `${group}${tier}`;
}

export function selectAvailableRouteCode(routeCodes = [], preferredCode = "I4") {
  const available = [...new Set(routeCodes.map((code) => String(code || "").toUpperCase()))]
    .filter((code) => /^[LENPI][1-4]$/.test(code));
  if (!available.length) return null;
  if (available.includes(preferredCode)) return preferredCode;

  const preferredGroup = preferredCode[0];
  const preferredTier = Number(preferredCode[1]) || 4;
  const fallbackGroups = {
    L: ["L", "E", "N", "P", "I"],
    E: ["E", "L", "N", "P", "I"],
    N: ["N", "P", "I", "E", "L"],
    P: ["P", "I", "N", "E", "L"],
    I: ["I", "P", "N", "E", "L"],
  }[preferredGroup] || ["I", "P", "N", "E", "L"];

  for (const group of fallbackGroups) {
    const candidates = available
      .filter((code) => code[0] === group)
      .sort((a, b) => {
        const distance = Math.abs(Number(a[1]) - preferredTier) - Math.abs(Number(b[1]) - preferredTier);
        if (distance !== 0) return distance;
        return Number(b[1]) - Number(a[1]);
      });
    if (candidates.length) return candidates[0];
  }
  return available[0];
}
