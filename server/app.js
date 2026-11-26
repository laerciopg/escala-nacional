import express from "express";
import { openDatabase } from "./db.js";
import { hashPassword, verifyPassword, newToken, tokenHash, passwordProblem, createLimiter } from "./security.js";
import { backupTo } from "./backup.js";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const COOKIE = "escala_sid";
const SESSION_DAYS = 7;
const ROLES = ["admin", "gestor", "leitura"];
const emailOk = (e) => typeof e === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;
const clean = (s, max = 120) => (typeof s === "string" ? s.trim().slice(0, max) : "");

/**
 * setupToken: se definido, o primeiro acesso exige este código (evita que um estranho
 * crie o administrador antes de você quando o sistema está na internet).
 */
export function createApp({ dbPath, secureCookies = false, trustProxy = false, setupToken = "" } = {}) {
  const db = openDatabase(dbPath);
  const app = express();
  const limiter = createLimiter();
  if (trustProxy) app.set("trust proxy", 1);
  app.disable("x-powered-by");

  const q = {
    countUsers: db.prepare("SELECT COUNT(*) AS n FROM users"),
    userByEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
    userById: db.prepare("SELECT * FROM users WHERE id = ?"),
    insertUser: db.prepare("INSERT INTO users (email, name, password_hash, role, must_change_password, company_id) VALUES (?, ?, ?, ?, ?, ?)"),
    listAllUsers: db.prepare("SELECT u.id, u.email, u.name, u.role, u.active, u.company_id, c.name AS company_name, u.created_at, u.last_login_at FROM users u LEFT JOIN companies c ON c.id = u.company_id ORDER BY c.name IS NOT NULL, c.name, u.name"),
    listCompanyUsers: db.prepare("SELECT u.id, u.email, u.name, u.role, u.active, u.company_id, c.name AS company_name, u.created_at, u.last_login_at FROM users u JOIN companies c ON c.id = u.company_id WHERE u.company_id = ? ORDER BY u.name"),
    insertSession: db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)"),
    session: db.prepare("SELECT s.expires_at, u.*, c.name AS company_name, c.active AS company_active, c.client_manages_users FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN companies c ON c.id = u.company_id WHERE s.token_hash = ?"),
    deleteSession: db.prepare("DELETE FROM sessions WHERE token_hash = ?"),
    deleteUserSessions: db.prepare("DELETE FROM sessions WHERE user_id = ?"),
    deleteCompanySessions: db.prepare("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE company_id = ?)"),
    deleteOtherSessions: db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?"),
    purgeSessions: db.prepare("DELETE FROM sessions WHERE expires_at < ?"),
    touchLogin: db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?"),
    updateProfile: db.prepare("UPDATE users SET name = ?, avatar_url = ? WHERE id = ?"),
    updatePassword: db.prepare("UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?"),
    updateRole: db.prepare("UPDATE users SET role = ? WHERE id = ?"),
    updateActive: db.prepare("UPDATE users SET active = ? WHERE id = ?"),
    deleteUser: db.prepare("DELETE FROM users WHERE id = ?"),
    countOfficeAdmins: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND company_id IS NULL"),
    company: db.prepare("SELECT * FROM companies WHERE id = ?"),
    allCompanies: db.prepare("SELECT c.*, (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) AS users, s.updated_at, s.version FROM companies c LEFT JOIN company_schedule s ON s.company_id = c.id ORDER BY c.active DESC, c.name"),
    insertCompany: db.prepare("INSERT INTO companies (name, cnpj, client_manages_users) VALUES (?, ?, ?)"),
    updateCompany: db.prepare("UPDATE companies SET name = ?, cnpj = ?, client_manages_users = ?, active = ? WHERE id = ?"),
    deleteCompany: db.prepare("DELETE FROM companies WHERE id = ?"),
    insertSchedule: db.prepare("INSERT OR IGNORE INTO company_schedule (company_id, data, version) VALUES (?, NULL, 0)"),
    schedule: db.prepare("SELECT s.data, s.version, s.updated_at, u.name AS updated_by FROM company_schedule s LEFT JOIN users u ON u.id = s.updated_by WHERE s.company_id = ?"),
    saveSchedule: db.prepare("UPDATE company_schedule SET data = ?, version = version + 1, updated_at = datetime('now'), updated_by = ? WHERE company_id = ? AND version = ?"),
    branding: db.prepare("SELECT name, phone, whatsapp, email, logo FROM office_profile WHERE id = 1"),
    saveBranding: db.prepare("UPDATE office_profile SET name = ?, phone = ?, whatsapp = ?, email = ?, logo = ?, updated_at = datetime('now') WHERE id = 1"),
    audit: db.prepare("INSERT INTO audit_log (user_id, company_id, action, detail) VALUES (?, ?, ?, ?)"),
    auditList: db.prepare("SELECT a.at, a.action, a.detail, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.company_id = ? ORDER BY a.id DESC LIMIT 100"),
  };

  // ---------------- permissões ----------------
  const isOffice = (u) => u.company_id == null;
  /** pode gerenciar usuários? escritório: admin; cliente: admin, se o escritório liberou para a empresa */
  const managesUsers = (u) => (isOffice(u) ? u.role === "admin" : u.role === "admin" && !!u.client_manages_users);
  const canSeeCompany = (u, c) => !!c && (isOffice(u) || (u.company_id === c.id && !!c.active));
  const canEditCompany = (u, c) => canSeeCompany(u, c) && u.role !== "leitura" && (isOffice(u) || !!c.active);
  /** usuário alvo está no alcance de quem administra? */
  const inScope = (admin, target) => (isOffice(admin) ? true : target.company_id === admin.company_id);
  const publicUser = (u) => ({
    id: u.id, email: u.email, name: u.name, role: u.role, avatar_url: u.avatar_url, must_change_password: !!u.must_change_password,
    company_id: u.company_id ?? null, company_name: u.company_name ?? null, office: isOffice(u), manages_users: managesUsers(u),
  });
  const companiesFor = (u) => (isOffice(u) ? q.allCompanies.all() : q.allCompanies.all().filter((c) => c.id === u.company_id && c.active))
    .map((c) => ({ id: c.id, name: c.name, cnpj: c.cnpj, active: !!c.active, client_manages_users: !!c.client_manages_users, users: c.users, updated_at: c.updated_at }));
  const reloadUser = (id) => db.prepare("SELECT u.*, c.name AS company_name, c.active AS company_active, c.client_manages_users FROM users u LEFT JOIN companies c ON c.id = u.company_id WHERE u.id = ?").get(id);

  // --- cabeçalhos de segurança ---
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    next();
  });
  app.use("/api", express.json({ limit: "8mb" }));

  // --- proteção contra requisições de outros sites (CSRF) ---
  app.use("/api", (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const origin = req.get("origin");
    if (origin) {
      try { if (new URL(origin).host !== req.get("host")) return res.status(403).json({ error: "Origem não permitida." }); }
      catch { return res.status(403).json({ error: "Origem inválida." }); }
    }
    if (!req.is("application/json")) return res.status(415).json({ error: "Envie JSON." });
    next();
  });

  // --- sessão por cookie ---
  const readCookie = (req) => {
    const raw = req.get("cookie") ?? "";
    for (const part of raw.split(";")) { const [k, ...v] = part.trim().split("="); if (k === COOKIE) return decodeURIComponent(v.join("=")); }
    return null;
  };
  const setCookie = (req, res, token, maxAgeSec) => {
    const secure = secureCookies || req.secure;
    res.setHeader("Set-Cookie", `${COOKIE}=${token ? encodeURIComponent(token) : ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? "; Secure" : ""}`);
  };
  const startSession = (req, res, user) => {
    q.purgeSessions.run(Date.now());
    const token = newToken();
    q.insertSession.run(tokenHash(token), user.id, Date.now() + SESSION_DAYS * 86400000);
    q.touchLogin.run(user.id);
    setCookie(req, res, token, SESSION_DAYS * 86400);
  };
  app.use("/api", (req, _res, next) => {
    const token = readCookie(req);
    if (token) {
      const row = q.session.get(tokenHash(token));
      if (row && row.expires_at > Date.now() && row.active && (row.company_id == null || row.company_active)) { req.user = row; req.tokenHash = tokenHash(token); }
    }
    next();
  });
  const requireUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: "Entre com seu e-mail e senha." }));
    const requireOfficeAdmin = (req, res, next) => (req.user && isOffice(req.user) && req.user.role === "admin" ? next() : res.status(403).json({ error: "Apenas administradores do escritório." }));
  const requireUserManager = (req, res, next) => (req.user && managesUsers(req.user) ? next() : res.status(403).json({ error: "Você não pode gerenciar usuários." }));

  // --- rotas públicas ---
  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.get("/api/status", (req, res) => res.json({ setupRequired: q.countUsers.get().n === 0, setupTokenRequired: !!setupToken && q.countUsers.get().n === 0, user: req.user ? publicUser(req.user) : null, companies: req.user ? companiesFor(req.user) : [] }));

  app.post("/api/setup", (req, res) => {
    if (q.countUsers.get().n > 0) return res.status(409).json({ error: "O sistema já foi configurado." });
    if (setupToken) {
      const given = Buffer.from(String(req.body?.setupToken ?? "").trim()), expected = Buffer.from(setupToken);
      if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return res.status(403).json({ error: "Código de instalação incorreto. Veja a variável SETUP_TOKEN no painel do Render." });
    }
    const email = clean(req.body?.email, 200).toLowerCase(), name = clean(req.body?.name), password = req.body?.password;
    if (!emailOk(email) || !name) return res.status(400).json({ error: "Informe nome e e-mail válidos." });
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ error: problem });
    const info = q.insertUser.run(email, name, hashPassword(password), "admin", 0, null);
    const user = reloadUser(info.lastInsertRowid);
    q.audit.run(user.id, null, "setup", email);
    startSession(req, res, user);
    res.status(201).json({ user: publicUser(user), companies: companiesFor(user) });
  });

  app.post("/api/login", (req, res) => {
    const email = clean(req.body?.email, 200).toLowerCase(), password = String(req.body?.password ?? "");
    const key = `${email}|${req.ip}`;
    if (limiter.blocked(key)) return res.status(429).json({ error: "Muitas tentativas. Aguarde 15 minutos." });
    const found = q.userByEmail.get(email);
    if (!found || !found.active || !verifyPassword(password, found.password_hash)) {
      limiter.fail(key);
      return res.status(401).json({ error: "E-mail ou senha incorretos." });
    }
    limiter.reset(key);
    const user = reloadUser(found.id);
    if (user.company_id != null && !user.company_active) return res.status(403).json({ error: "O acesso desta empresa está suspenso. Fale com o escritório." });
    startSession(req, res, user);
    q.audit.run(user.id, user.company_id, "login", null);
    res.json({ user: publicUser(user), companies: companiesFor(user) });
  });

  app.post("/api/logout", (req, res) => {
    if (req.tokenHash) q.deleteSession.run(req.tokenHash);
    setCookie(req, res, "", 0);
    res.json({ ok: true });
  });

  // --- conta ---
  app.get("/api/me", requireUser, (req, res) => res.json({ user: publicUser(req.user) }));
  app.put("/api/me", requireUser, (req, res) => {
    const name = clean(req.body?.name);
    const avatar = typeof req.body?.avatar_url === "string" ? req.body.avatar_url : "";
    if (!name) return res.status(400).json({ error: "Informe seu nome." });
    if (avatar && (!avatar.startsWith("data:image/") || avatar.length > 400000)) return res.status(400).json({ error: "Foto inválida." });
    q.updateProfile.run(name, avatar, req.user.id);
    res.json({ user: publicUser(reloadUser(req.user.id)) });
  });
  app.post("/api/me/password", requireUser, (req, res) => {
    const { current, next } = req.body ?? {};
    if (!verifyPassword(String(current ?? ""), req.user.password_hash)) return res.status(400).json({ error: "Senha atual incorreta." });
    const problem = passwordProblem(next);
    if (problem) return res.status(400).json({ error: problem });
    q.updatePassword.run(hashPassword(next), 0, req.user.id);
    q.deleteOtherSessions.run(req.user.id, req.tokenHash);
    q.audit.run(req.user.id, req.user.company_id, "password", null);
    res.json({ ok: true });
  });

  // --- identidade do escritório (logo e contato), mostrada inclusive na tela de login ---
  const LOGO_TYPES = /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
  app.get("/api/branding", (_req, res) => { const b = q.branding.get(); res.json({ ...b, whatsapp: !!b.whatsapp }); });
  app.put("/api/branding", requireUser, requireOfficeAdmin, (req, res) => {
    const b = req.body ?? {};
    const logo = typeof b.logo === "string" ? b.logo : "";
    if (logo && (!LOGO_TYPES.test(logo) || logo.length > 700000)) return res.status(400).json({ error: "Logo inválida. Use PNG, JPG, WEBP ou SVG de até 500 KB." });
    const email = clean(b.email, 200);
    if (email && !emailOk(email)) return res.status(400).json({ error: "E-mail inválido." });
    q.saveBranding.run(clean(b.name), clean(b.phone, 30), b.whatsapp ? 1 : 0, email, logo);
    q.audit.run(req.user.id, null, "branding.update", null);
    const saved = q.branding.get();
    res.json({ ...saved, whatsapp: !!saved.whatsapp });
  });

  // --- cópia de segurança (administrador do escritório) ---
  app.get("/api/backup", requireUser, requireOfficeAdmin, (req, res) => {
    const file = path.join(os.tmpdir(), `escala-backup-${crypto.randomBytes(6).toString("hex")}.db`);
    backupTo(db, file);
    q.audit.run(req.user.id, null, "backup.download", null);
    res.download(file, `escala-backup-${new Date().toISOString().slice(0, 10)}.db`, () => fs.rm(file, () => {}));
  });

  // --- empresas (clientes do escritório) ---
  app.get("/api/companies", requireUser, (req, res) => res.json({ companies: companiesFor(req.user) }));
  app.post("/api/companies", requireUser, requireOfficeAdmin, (req, res) => {
    const name = clean(req.body?.name), cnpj = clean(req.body?.cnpj, 20);
    if (!name) return res.status(400).json({ error: "Informe o nome da empresa." });
    const id = Number(q.insertCompany.run(name, cnpj, req.body?.client_manages_users ? 1 : 0).lastInsertRowid);
    q.insertSchedule.run(id);
    q.audit.run(req.user.id, id, "company.create", name);
    res.status(201).json({ id });
  });
  app.patch("/api/companies/:id", requireUser, requireOfficeAdmin, (req, res) => {
    const c = q.company.get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: "Empresa não encontrada." });
    const b = req.body ?? {};
    const name = b.name !== undefined ? clean(b.name) : c.name;
    if (!name) return res.status(400).json({ error: "Informe o nome da empresa." });
    const active = b.active !== undefined ? (b.active ? 1 : 0) : c.active;
    q.updateCompany.run(name, b.cnpj !== undefined ? clean(b.cnpj, 20) : c.cnpj, b.client_manages_users !== undefined ? (b.client_manages_users ? 1 : 0) : c.client_manages_users, active, c.id);
    if (!active) q.deleteCompanySessions.run(c.id);
    q.audit.run(req.user.id, c.id, "company.update", name);
    res.json({ ok: true });
  });
  app.delete("/api/companies/:id", requireUser, requireOfficeAdmin, (req, res) => {
    const c = q.company.get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: "Empresa não encontrada." });
    if (c.active) return res.status(400).json({ error: "Suspenda a empresa antes de excluí-la." });
    if (clean(req.body?.confirm, 200) !== c.name) return res.status(400).json({ error: "Digite o nome da empresa para confirmar." });
    q.deleteCompany.run(c.id);
    q.audit.run(req.user.id, null, "company.delete", c.name);
    res.json({ ok: true });
  });

  // --- escala de cada empresa ---
  const companyParam = (req, res) => {
    const c = q.company.get(Number(req.params.id));
    if (!canSeeCompany(req.user, c)) { res.status(404).json({ error: "Empresa não encontrada." }); return null; }
    q.insertSchedule.run(c.id);
    return c;
  };
  app.get("/api/companies/:id/schedule", requireUser, (req, res) => {
    const c = companyParam(req, res); if (!c) return;
    const w = q.schedule.get(c.id);
    res.json({ data: w.data ? JSON.parse(w.data) : null, version: w.version, updatedAt: w.updated_at, updatedBy: w.updated_by, canEdit: canEditCompany(req.user, c) });
  });
  app.put("/api/companies/:id/schedule", requireUser, (req, res) => {
    const c = companyParam(req, res); if (!c) return;
    if (!canEditCompany(req.user, c)) return res.status(403).json({ error: "Seu acesso a esta empresa é somente consulta." });
    const { data, version } = req.body ?? {};
    const valid = data && typeof data === "object" && ["employees", "shifts", "overrides", "holidays"].every((k) => Array.isArray(data[k])) && data.settings && typeof data.settings === "object";
    if (!valid) return res.status(400).json({ error: "Dados da escala inválidos." });
    if (!Number.isInteger(version)) return res.status(400).json({ error: "Versão ausente." });
    const result = q.saveSchedule.run(JSON.stringify(data), req.user.id, c.id, version);
    if (result.changes === 0) {
      const w = q.schedule.get(c.id);
      return res.status(409).json({ error: `A escala foi alterada por ${w.updated_by ?? "outra pessoa"}. Recarregue para ver a versão mais nova.`, version: w.version });
    }
    q.audit.run(req.user.id, c.id, "schedule.save", null);
    res.json({ version: version + 1 });
  });
  app.get("/api/companies/:id/audit", requireUser, (req, res) => {
    const c = companyParam(req, res); if (!c) return;
    if (!isOffice(req.user) && !managesUsers(req.user)) return res.status(403).json({ error: "Sem permissão." });
    res.json({ entries: q.auditList.all(c.id) });
  });

  // --- usuários ---
  app.get("/api/users", requireUser, requireUserManager, (req, res) => {
    const rows = isOffice(req.user) ? q.listAllUsers.all() : q.listCompanyUsers.all(req.user.company_id);
    res.json({ users: rows.map((u) => ({ ...u, active: !!u.active })) });
  });
  app.post("/api/users", requireUser, requireUserManager, (req, res) => {
    const email = clean(req.body?.email, 200).toLowerCase(), name = clean(req.body?.name), role = req.body?.role, password = req.body?.password;
    let companyId = req.body?.company_id ?? null;
    if (!isOffice(req.user)) companyId = req.user.company_id; // cliente só cria na própria empresa
    if (companyId !== null) { companyId = Number(companyId); if (!q.company.get(companyId)) return res.status(400).json({ error: "Empresa inválida." }); }
    if (!emailOk(email) || !name) return res.status(400).json({ error: "Informe nome e e-mail válidos." });
    if (!ROLES.includes(role)) return res.status(400).json({ error: "Perfil inválido." });
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ error: problem });
    if (q.userByEmail.get(email)) return res.status(409).json({ error: "Já existe um usuário com este e-mail." });
    const info = q.insertUser.run(email, name, hashPassword(password), role, 1, companyId);
    q.audit.run(req.user.id, companyId, "user.create", email);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });
  const targetUser = (req, res) => {
    const t = q.userById.get(Number(req.params.id));
    if (!t || !inScope(req.user, t)) { res.status(404).json({ error: "Usuário não encontrado." }); return null; }
    return t;
  };
  const removesLastOfficeAdmin = (t, role, active) => t.company_id == null && t.role === "admin" && t.active && ((role && role !== "admin") || active === false) && q.countOfficeAdmins.get().n <= 1;
  app.patch("/api/users/:id", requireUser, requireUserManager, (req, res) => {
    const target = targetUser(req, res); if (!target) return;
    const { role, active, password } = req.body ?? {};
    if (removesLastOfficeAdmin(target, role, active)) return res.status(400).json({ error: "Mantenha pelo menos um administrador do escritório ativo." });
    if (target.id === req.user.id && (role !== undefined || active === false)) return res.status(400).json({ error: "Peça a outro administrador para mudar o seu perfil." });
    if (role !== undefined) { if (!ROLES.includes(role)) return res.status(400).json({ error: "Perfil inválido." }); q.updateRole.run(role, target.id); }
    if (active !== undefined) { q.updateActive.run(active ? 1 : 0, target.id); if (!active) q.deleteUserSessions.run(target.id); }
    if (password !== undefined) {
      const problem = passwordProblem(password);
      if (problem) return res.status(400).json({ error: problem });
      q.updatePassword.run(hashPassword(password), 1, target.id);
      q.deleteUserSessions.run(target.id);
    }
    q.audit.run(req.user.id, target.company_id, "user.update", target.email);
    res.json({ ok: true });
  });
  app.delete("/api/users/:id", requireUser, requireUserManager, (req, res) => {
    const target = targetUser(req, res); if (!target) return;
    if (target.id === req.user.id) return res.status(400).json({ error: "Você não pode excluir a própria conta." });
    if (removesLastOfficeAdmin(target, "x", false)) return res.status(400).json({ error: "Mantenha pelo menos um administrador do escritório ativo." });
    q.deleteUser.run(target.id);
    q.audit.run(req.user.id, target.company_id, "user.delete", target.email);
    res.json({ ok: true });
  });

  app.use("/api", (_req, res) => res.status(404).json({ error: "Rota não encontrada." }));
  // eslint-disable-next-line no-unused-vars
  app.use("/api", (err, _req, res, _next) => {
    console.error(err);
    res.status(err.type === "entity.too.large" ? 413 : 500).json({ error: err.type === "entity.too.large" ? "Arquivo grande demais." : "Erro interno." });
  });

  return { app, db };
}
