import test from "node:test";
import assert from "node:assert/strict";
import { decryptText, encryptText, timingSafeEqualText } from "../src/crypto.js";

process.env.APP_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

test("criptografa e descriptografa dados sensíveis", () => {
  const encrypted = encryptText("segredo-shopify");
  assert.notEqual(encrypted, "segredo-shopify");
  assert.equal(decryptText(encrypted), "segredo-shopify");
});

test("comparação segura trata comprimentos diferentes", () => {
  assert.equal(timingSafeEqualText("abc", "abc"), true);
  assert.equal(timingSafeEqualText("abc", "abcd"), false);
});
