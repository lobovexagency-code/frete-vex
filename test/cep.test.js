import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPreferredRouteCode,
  classifyRoute,
  inferUfFromCep,
  selectAvailableRouteCode,
} from "../src/cep.js";

test("infere UF pelo CEP quando o serviço de CEP estiver indisponível", () => {
  assert.equal(inferUfFromCep("01310100"), "SP");
  assert.equal(inferUfFromCep("20040002"), "RJ");
  assert.equal(inferUfFromCep("70040900"), "DF");
});

test("classifica trechos local, estadual, capital e interior", () => {
  const origin = { city: "São Paulo", state: "SP" };
  assert.equal(classifyRoute({ origin, destination: { city: "São Paulo", state: "SP" } }), "L");
  assert.equal(classifyRoute({ origin, destination: { city: "Campinas", state: "SP" } }), "E");
  assert.equal(classifyRoute({ origin, destination: { city: "Rio de Janeiro", state: "RJ" } }), "N");
  assert.equal(classifyRoute({ origin, destination: { city: "Niterói", state: "RJ" } }), "I");
});

test("usa cidade prioritária antes da regra de interior", () => {
  assert.equal(classifyRoute({
    origin: { city: "São Paulo", state: "SP" },
    destination: { city: "Niterói", state: "RJ" },
    priorityCities: "Niterói, Campinas",
  }), "P");
});

test("gera rota no nível configurado e encontra fallback disponível", () => {
  assert.equal(buildPreferredRouteCode({
    origin: { city: "São Paulo", state: "SP" },
    destination: { city: "Campinas", state: "SP" },
    settings: { routeTier: 4 },
  }), "E4");
  assert.equal(selectAvailableRouteCode(["E1", "E2", "E3", "E4"], "L4"), "E4");
  assert.equal(selectAvailableRouteCode(["N1", "N2", "I1", "I4"], "I4"), "I4");
});
