import crypto from "node:crypto";

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

/** Gera hash de senha com scrypt e sal aleatório. Formato: scrypt$N$r$p$sal$hash */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64"), hash.toString("base64")].join("$");
}

export function verifyPassword(password, stored) {
  try {
    const [alg, N, r, p, salt, hash] = String(stored).split("$");
    if (alg !== "scrypt") return false;
    const expected = Buffer.from(hash, "base64");
    const actual = crypto.scryptSync(password, Buffer.from(salt, "base64"), expected.length, { N: Number(N), r: Number(r), p: Number(p) });
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export const newToken = () => crypto.randomBytes(32).toString("base64url");
export const tokenHash = (t) => crypto.createHash("sha256").update(t).digest("hex");

/** Regras mínimas de senha. Retorna mensagem de erro ou null. */
export function passwordProblem(pw) {
  if (typeof pw !== "string" || pw.length < 8) return "A senha precisa ter pelo menos 8 caracteres.";
  if (pw.length > 200) return "Senha longa demais.";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Use letras e números na senha.";
  return null;
}

/** Limita tentativas de login por e-mail + IP (memória do processo). */
export function createLimiter({ max = 8, windowMs = 15 * 60 * 1000 } = {}) {
  const hits = new Map();
  return {
    blocked(key) {
      const h = hits.get(key);
      if (!h) return false;
      if (Date.now() - h.first > windowMs) { hits.delete(key); return false; }
      return h.count >= max;
    },
    fail(key) {
      const h = hits.get(key);
      if (!h || Date.now() - h.first > windowMs) hits.set(key, { count: 1, first: Date.now() });
      else h.count++;
    },
    reset(key) { hits.delete(key); },
  };
}
