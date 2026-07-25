import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const XLSX = require("xlsx");

const MATRIX_SHEETS = [
  {
    names: ["SEDEX"],
    services: [{ service: "SEDEX", displayName: "SEDEX", productCode: "03220" }],
  },
  {
    names: ["PAC"],
    services: [{ service: "PAC", displayName: "PAC", productCode: "03298" }],
  },
  {
    names: ["MINI ENVIOS"],
    services: [{ service: "MINI_ENVIOS", displayName: "Correios Mini Envios", productCode: "04227" }],
  },
  {
    names: ["SEDEX 10-12 E LOG+", "SEDEX 10 12 E LOG+"],
    services: [
      { service: "SEDEX_10", displayName: "SEDEX 10", productCode: "03158" },
      { service: "SEDEX_12", displayName: "SEDEX 12", productCode: "03140" },
    ],
  },
  {
    names: ["SEDEX PONTO DE COLETA"],
    services: [{ service: "SEDEX_PC", displayName: "SEDEX Ponto de Coleta", productCode: "04090" }],
  },
  {
    names: ["PAC PONTO DE COLETA"],
    services: [{ service: "PAC_PC", displayName: "PAC Ponto de Coleta", productCode: "04000" }],
  },
];

export function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9+]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

function cleanCep(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length ? Number(digits.padStart(8, "0")) : null;
}

function parseMoneyToCents(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value * 100);
  }
  const text = String(value ?? "").trim();
  if (!text) return null;
  const withoutCurrency = text.replace(/R\$/gi, "").replace(/\s/g, "");
  const decimalNormalized = withoutCurrency.includes(",")
    ? withoutCurrency.replace(/\./g, "").replace(",", ".")
    : withoutCurrency;
  const cleaned = decimalNormalized.replace(/[^0-9.-]/g, "");
  const number = Number(cleaned);
  return Number.isFinite(number) ? Math.round(number * 100) : null;
}

function parseWeightBand(label) {
  const normalized = normalizeText(label);
  if (!normalized) return null;
  if (normalized.includes("KG ADICIONAL") || normalized.includes("FRACAO ADICIONAL")) {
    return { type: "extra" };
  }

  const numbers = String(label)
    .replace(/\./g, "")
    .match(/\d+/g)
    ?.map(Number);
  if (!numbers?.length) return null;

  if (normalized.startsWith("ATE ")) {
    return { type: "band", minGrams: 0, maxGrams: numbers[0] };
  }
  if (normalized.startsWith("MAIS DE ") && numbers.length >= 2) {
    return { type: "band", minGrams: numbers[0] + 1, maxGrams: numbers[1] };
  }
  if (numbers.length >= 2) {
    return { type: "band", minGrams: numbers[0], maxGrams: numbers[1] };
  }
  return { type: "band", minGrams: 0, maxGrams: numbers[0] };
}

function rowsFromSheet(workbook, sheetName) {
  return XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
    header: 1,
    raw: true,
    defval: null,
  });
}

function findSheet(workbook, aliases) {
  const normalizedAliases = aliases.map(normalizeText);
  return workbook.SheetNames.find((name) => normalizedAliases.includes(normalizeText(name)));
}

function parseMatrixSheet(workbook, sheetName, fileName, serviceDefinition) {
  const rows = rowsFromSheet(workbook, sheetName);
  const headerRowIndex = rows.findIndex((row) =>
    row.some((cell) => normalizeText(cell) === "PESO G"),
  );
  if (headerRowIndex < 0) {
    throw new Error(`Não encontrei a linha "Peso (g)" na aba ${sheetName}.`);
  }

  const headerRow = rows[headerRowIndex];
  const weightColumn = headerRow.findIndex((cell) => normalizeText(cell) === "PESO G");
  const routeColumns = [];
  for (let column = weightColumn + 1; column < headerRow.length; column += 1) {
    const code = normalizeText(headerRow[column]).replace(/\s/g, "");
    if (/^[LENPI]\d$/.test(code)) routeColumns.push({ column, code });
  }
  if (!routeColumns.length) {
    throw new Error(`Não encontrei colunas L/E/N/P/I na aba ${sheetName}.`);
  }

  const bands = [];
  let extraKg = null;
  for (let rowIndex = headerRowIndex + 1; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const weight = parseWeightBand(row[weightColumn]);
    if (!weight) continue;

    const prices = {};
    for (const route of routeColumns) {
      const cents = parseMoneyToCents(row[route.column]);
      if (cents !== null) prices[route.code] = cents;
    }
    if (!Object.keys(prices).length) continue;

    if (weight.type === "extra") {
      extraKg = prices;
      break;
    }
    bands.push({
      minGrams: weight.minGrams,
      maxGrams: weight.maxGrams,
      prices,
    });
  }

  if (!bands.length) {
    throw new Error(`A aba ${sheetName} não contém faixas de peso utilizáveis.`);
  }

  return {
    service: serviceDefinition.service,
    displayName: serviceDefinition.displayName,
    sourceFile: fileName,
    sourceSheet: sheetName,
    currency: "BRL",
    data: {
      type: "ROUTE_MATRIX",
      productCode: serviceDefinition.productCode,
      routeCodes: routeColumns.map((route) => route.code),
      bands,
      extraKg,
    },
  };
}

function parseImpresso(workbook, sheetName, fileName) {
  const rows = rowsFromSheet(workbook, sheetName);
  const headerRowIndex = rows.findIndex((row) =>
    row.some((cell) => normalizeText(cell) === "PESO G"),
  );
  if (headerRowIndex < 0) {
    throw new Error("A aba IMPRESSO não possui a linha Peso (g).");
  }

  const headerRow = rows[headerRowIndex];
  const weightColumn = headerRow.findIndex((cell) => normalizeText(cell) === "PESO G");
  const serviceHeaderRow = rows[headerRowIndex + 1] || [];
  const definitions = [];

  for (let column = weightColumn + 1; column < serviceHeaderRow.length; column += 1) {
    const header = normalizeText(serviceHeaderRow[column]);
    if (!header) continue;
    if (header.includes("IMPRESSO NACIONAL")) {
      definitions.push({
        column,
        service: "IMPRESSO_NACIONAL",
        displayName: "Impresso Nacional",
        productCode: "20133",
      });
    } else if (header.includes("IMPRESSO REG") || header.includes("MODICO")) {
      definitions.push({
        column,
        service: "IMPRESSO_REG_MODICO",
        displayName: "Impresso Registrado Módico",
        productCode: "20192",
      });
    }
  }

  if (!definitions.length) {
    throw new Error("Não identifiquei as colunas de Impresso Nacional na planilha.");
  }

  return definitions.map((definition) => {
    const bands = [];
    let extraKgCents = null;
    for (let rowIndex = headerRowIndex + 2; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex];
      const weight = parseWeightBand(row[weightColumn]);
      if (!weight) continue;
      const cents = parseMoneyToCents(row[definition.column]);
      if (cents === null) continue;
      if (weight.type === "extra") {
        extraKgCents = cents;
        break;
      }
      bands.push({
        minGrams: weight.minGrams,
        maxGrams: weight.maxGrams,
        priceCents: cents,
      });
    }

    return {
      service: definition.service,
      displayName: definition.displayName,
      sourceFile: fileName,
      sourceSheet: sheetName,
      currency: "BRL",
      data: {
        type: "WEIGHT_BANDS",
        productCode: definition.productCode,
        bands,
        extraKgCents,
      },
    };
  });
}

export function parseCorreiosWorkbook(buffer, fileName = "tabela.xlsx") {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const tables = [];
  const warnings = [];

  const impressoSheet = findSheet(workbook, ["IMPRESSO"]);
  if (impressoSheet) {
    try {
      tables.push(...parseImpresso(workbook, impressoSheet, fileName));
    } catch (error) {
      warnings.push(error.message);
    }
  }

  for (const definition of MATRIX_SHEETS) {
    const sheetName = findSheet(workbook, definition.names);
    if (!sheetName) continue;
    for (const service of definition.services) {
      try {
        tables.push(parseMatrixSheet(workbook, sheetName, fileName, service));
      } catch (error) {
        warnings.push(error.message);
      }
    }
  }

  if (!tables.length) {
    warnings.push(
      "Nenhuma aba de frete compatível foi identificada. O app reconhece IMPRESSO, SEDEX, PAC, MINI ENVIOS, SEDEX 10/12 e Ponto de Coleta.",
    );
  }

  const ignored = workbook.SheetNames.filter((sheetName) => {
    const normalized = normalizeText(sheetName);
    if (normalized === "IMPRESSO") return false;
    return !MATRIX_SHEETS.some((definition) => definition.names.map(normalizeText).includes(normalized));
  });
  if (ignored.length) {
    warnings.push(
      `Abas administrativas ou não aplicáveis ao checkout foram ignoradas: ${ignored.join(", ")}.`,
    );
  }

  return { tables, warnings };
}

export function parseCepRoutes(buffer, fileName = "rotas.csv") {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const firstSheet = workbook.SheetNames[0];
  const rows = rowsFromSheet(workbook, firstSheet);
  if (!rows.length) throw new Error(`O arquivo ${fileName} está vazio.`);

  const headers = rows[0].map((header) => normalizeText(header).replace(/\s/g, "_"));
  const index = (aliases) => headers.findIndex((header) => aliases.includes(header));
  const columns = {
    cepStart: index(["CEP_INICIAL", "CEP_START", "CEP_DE"]),
    cepEnd: index(["CEP_FINAL", "CEP_END", "CEP_ATE"]),
    SEDEX: index(["SEDEX_COLUNA", "SEDEX"]),
    PAC: index(["PAC_COLUNA", "PAC"]),
    MINI_ENVIOS: index(["MINI_COLUNA", "MINI_ENVIOS", "MINI"]),
    SEDEX_10: index(["SEDEX10_COLUNA", "SEDEX_10_COLUNA", "SEDEX_10"]),
    SEDEX_12: index(["SEDEX12_COLUNA", "SEDEX_12_COLUNA", "SEDEX_12"]),
    SEDEX_PC: index(["SEDEX_PC_COLUNA", "SEDEX_PONTO_DE_COLETA"]),
    PAC_PC: index(["PAC_PC_COLUNA", "PAC_PONTO_DE_COLETA"]),
  };

  if (columns.cepStart < 0 || columns.cepEnd < 0) {
    throw new Error("A planilha de rotas precisa ter cep_inicial e cep_final.");
  }

  const routes = [];
  for (const row of rows.slice(1)) {
    const cepStart = cleanCep(row[columns.cepStart]);
    const cepEnd = cleanCep(row[columns.cepEnd]);
    if (cepStart === null || cepEnd === null) continue;
    if (cepEnd < cepStart) throw new Error(`Faixa de CEP invertida: ${cepStart}-${cepEnd}.`);

    const route = { cepStart, cepEnd };
    for (const service of ["SEDEX", "PAC", "MINI_ENVIOS", "SEDEX_10", "SEDEX_12", "SEDEX_PC", "PAC_PC"]) {
      const column = columns[service];
      if (column < 0) continue;
      const code = normalizeText(row[column]).replace(/\s/g, "");
      if (code && !/^[LENPI]\d$/.test(code)) {
        throw new Error(`Código de rota inválido para ${service}: ${row[column]}.`);
      }
      route[service] = code || null;
    }
    routes.push(route);
  }

  if (!routes.length) throw new Error("Nenhuma faixa de CEP válida foi encontrada.");
  return routes;
}
