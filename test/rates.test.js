import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateBillableWeight,
  calculateImportedTableRate,
  cleanPostalCode,
  isImpressoEligible,
  totalCartWeight,
} from "../src/rates.js";

test("soma peso por quantidade", () => {
  assert.equal(totalCartWeight([{ grams: 250, quantity: 2 }, { grams: 100, quantity: 3 }]), 800);
});

test("valida CEP brasileiro", () => {
  assert.equal(cleanPostalCode("01.310-100"), "01310100");
  assert.equal(cleanPostalCode("1310100"), null);
});

test("calcula faixa de peso e quilo adicional", () => {
  const table = {
    service: "IMPRESSO_NACIONAL",
    data: {
      type: "WEIGHT_BANDS",
      bands: [
        { minGrams: 0, maxGrams: 500, priceCents: 900 },
        { minGrams: 501, maxGrams: 1000, priceCents: 1500 },
      ],
      extraKgCents: 600,
    },
  };
  assert.equal(calculateImportedTableRate(table, 700), 1500);
  assert.equal(calculateImportedTableRate(table, 1001), 2100);
  assert.equal(calculateImportedTableRate(table, 2001), 2700);
});

test("calcula peso tarifável com regra cúbica acima de 5 kg", () => {
  assert.equal(calculateBillableWeight(4000, { packageLengthCm: 100, packageWidthCm: 100, packageHeightCm: 100 }), 4000);
  assert.equal(calculateBillableWeight(6000, { packageLengthCm: 60, packageWidthCm: 60, packageHeightCm: 60 }), 36000);
});

test("calcula matriz por coluna de rota", () => {
  const table = {
    service: "SEDEX",
    data: {
      type: "ROUTE_MATRIX",
      bands: [{ minGrams: 0, maxGrams: 300, prices: { L1: 1200, E1: 1800 } }],
      extraKg: null,
    },
  };
  assert.equal(calculateImportedTableRate(table, 250, "E1"), 1800);
  assert.equal(calculateImportedTableRate(table, 250, { sedex_code: "E1" }), 1800);
});

test("restringe Impresso por prefixo de SKU", () => {
  const settings = { impressoEligibility: "SKU_PREFIX", impressoSkuPrefixes: "LIVRO, BOOK" };
  assert.equal(isImpressoEligible([{ sku: "LIVRO-001" }, { sku: "BOOK-002" }], settings), true);
  assert.equal(isImpressoEligible([{ sku: "LIVRO-001" }, { sku: "CAMISETA-1" }], settings), false);
});
