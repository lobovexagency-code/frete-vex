import crypto from "node:crypto";

function encryptionKey() {
  const raw = process.env.APP_ENCRYPTION_KEY || "";
  if (!raw) throw new Error("APP_ENCRYPTION_KEY não configurada.");
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, "hex");

  try {
    const base64Key = Buffer.from(raw, "base64");
    if (base64Key.length === 32) return base64Key;
  } catch {
    // Usa o hash abaixo para segredos em texto.
  }
  if (raw.length < 24) {
    throw new Error("APP_ENCRYPTION_KEY precisa ser uma chave longa e aleatória.");
  }
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

export function encryptText(value) {
  if (value === null || value === undefined || value === "") return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(String(value), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((part) => part.toString("base64url")).join(".");
}

export function decryptText(payload) {
  if (!payload) return null;
  const [ivText, tagText, encryptedText] = String(payload).split(".");
  if (!ivText || !tagText || !encryptedText) {
    throw new Error("Conteúdo criptografado inválido.");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivText, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function timingSafeEqualText(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}
