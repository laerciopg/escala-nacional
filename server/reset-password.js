// Redefine a senha de um usuário pelo terminal (útil se o administrador esquecer a senha).
// Uso: npm run redefinir-senha -- email@empresa.com NovaSenha123
import path from "node:path";
import { openDatabase } from "./db.js";
import { hashPassword, passwordProblem } from "./security.js";

const [email, password] = process.argv.slice(2);
if (!email || !password) {
  console.log("Uso: npm run redefinir-senha -- email@empresa.com NovaSenha123");
  process.exit(1);
}
const problem = passwordProblem(password);
if (problem) { console.error(problem); process.exit(1); }
const dataDir = process.env.DATA_DIR ?? path.join(import.meta.dirname, "..", "data");
const db = openDatabase(path.join(dataDir, "escala.db"));
const user = db.prepare("SELECT id FROM users WHERE email = ? COLLATE NOCASE").get(email);
if (!user) { console.error("Usuário não encontrado."); process.exit(1); }
db.prepare("UPDATE users SET password_hash = ?, active = 1, must_change_password = 0 WHERE id = ?").run(hashPassword(password), user.id);
db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
console.log(`Senha de ${email} redefinida.`);
