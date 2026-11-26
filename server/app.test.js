// @vitest-environment node
import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "./app.js";
import { openDatabase } from "./db.js";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const data = (n = 0) => ({ employees: Array.from({ length: n }, (_, i) => ({ id: String(i) })), shifts: [], settings: {}, holidays: [], overrides: [] });
let app;
beforeEach(() => { app = createApp({ dbPath: ":memory:" }).app; });

async function office() {
  const agent = request.agent(app);
  await agent.post("/api/setup").send({ name: "Contador", email: "admin@escritorio.com", password: "Senha1234" }).expect(201);
  return agent;
}
async function company(admin, name, manages = false) {
  return (await admin.post("/api/companies").send({ name, cnpj: "00.000.000/0001-00", client_manages_users: manages }).expect(201)).body.id;
}
async function user(admin, email, role, company_id) {
  await admin.post("/api/users").send({ name: email, email, password: "Senha1234", role, company_id }).expect(201);
  const agent = request.agent(app);
  await agent.post("/api/login").send({ email, password: "Senha1234" }).expect(200);
  return agent;
}

describe("Login e senha", () => {
  it("primeiro acesso cria o administrador do escritório e depois fecha o cadastro", async () => {
    expect((await request(app).get("/api/status")).body.setupRequired).toBe(true);
    const a = await office();
    const st = (await a.get("/api/status")).body;
    expect(st.setupRequired).toBe(false);
    expect(st.user.office).toBe(true);
    await request(app).post("/api/setup").send({ name: "X", email: "x@x.com", password: "Senha1234" }).expect(409);
  });
  it("senha errada é recusada, certa entra, e há bloqueio após 8 erros", async () => {
    await office();
    await request(app).post("/api/login").send({ email: "admin@escritorio.com", password: "errada123" }).expect(401);
    const ok = await request(app).post("/api/login").send({ email: "ADMIN@escritorio.com", password: "Senha1234" }).expect(200);
    expect(ok.headers["set-cookie"][0]).toMatch(/HttpOnly/);
    for (let i = 0; i < 8; i++) await request(app).post("/api/login").send({ email: "admin@escritorio.com", password: "errada123" });
    await request(app).post("/api/login").send({ email: "admin@escritorio.com", password: "Senha1234" }).expect(429);
  });
  it("senha fraca, sair e requisição de outro site", async () => {
    await request(app).post("/api/setup").send({ name: "A", email: "a@a.com", password: "12345678" }).expect(400);
    const a = await office();
    const id = await company(a, "Padaria");
    await a.put(`/api/companies/${id}/schedule`).set("Origin", "https://malicioso.com").send({ data: data(), version: 0 }).expect(403);
    await a.post("/api/logout").send({}).expect(200);
    await a.get("/api/me").expect(401);
  });
  it("troca de senha exige a senha atual", async () => {
    const a = await office();
    await a.post("/api/me/password").send({ current: "errada", next: "NovaSenha1" }).expect(400);
    await a.post("/api/me/password").send({ current: "Senha1234", next: "NovaSenha1" }).expect(200);
    await request(app).post("/api/login").send({ email: "admin@escritorio.com", password: "NovaSenha1" }).expect(200);
  });
});

describe("Várias empresas", () => {
  it("cliente só vê e só acessa a própria empresa", async () => {
    const a = await office();
    const padaria = await company(a, "Padaria"), farmacia = await company(a, "Farmácia");
    await a.put(`/api/companies/${farmacia}/schedule`).send({ data: data(5), version: 0 }).expect(200);
    const cli = await user(a, "dono@padaria.com", "gestor", padaria);
    const st = (await cli.get("/api/status")).body;
    expect(st.companies.map((c) => c.name)).toEqual(["Padaria"]);
    expect(st.user.office).toBe(false);
    await cli.get(`/api/companies/${farmacia}/schedule`).expect(404);
    await cli.put(`/api/companies/${farmacia}/schedule`).send({ data: data(), version: 1 }).expect(404);
    await cli.put(`/api/companies/${padaria}/schedule`).send({ data: data(2), version: 0 }).expect(200);
    expect((await a.get(`/api/companies/${farmacia}/schedule`)).body.data.employees).toHaveLength(5);
  });
  it("escritório vê todas as empresas", async () => {
    const a = await office();
    await company(a, "Padaria"); await company(a, "Farmácia");
    expect((await a.get("/api/companies")).body.companies).toHaveLength(2);
  });
  it("usuário de consulta do cliente não altera; o editor altera", async () => {
    const a = await office();
    const id = await company(a, "Padaria");
    const leitor = await user(a, "leitor@padaria.com", "leitura", id);
    const r = await leitor.get(`/api/companies/${id}/schedule`).expect(200);
    expect(r.body.canEdit).toBe(false);
    await leitor.put(`/api/companies/${id}/schedule`).send({ data: data(), version: 0 }).expect(403);
  });
  it("empresa suspensa perde o acesso dos clientes, mas o escritório continua vendo", async () => {
    const a = await office();
    const id = await company(a, "Padaria");
    const cli = await user(a, "dono@padaria.com", "gestor", id);
    await a.patch(`/api/companies/${id}`).send({ active: false }).expect(200);
    await cli.get("/api/me").expect(401);
    await request(app).post("/api/login").send({ email: "dono@padaria.com", password: "Senha1234" }).expect(403);
    await a.get(`/api/companies/${id}/schedule`).expect(200);
  });
  it("excluir empresa exige suspender e confirmar o nome", async () => {
    const a = await office();
    const id = await company(a, "Padaria");
    await a.delete(`/api/companies/${id}`).send({ confirm: "Padaria" }).expect(400);
    await a.patch(`/api/companies/${id}`).send({ active: false }).expect(200);
    await a.delete(`/api/companies/${id}`).send({ confirm: "errado" }).expect(400);
    await a.delete(`/api/companies/${id}`).send({ confirm: "Padaria" }).expect(200);
  });
  it("conflito de versão não sobrescreve a escala", async () => {
    const a = await office();
    const id = await company(a, "Padaria");
    await a.put(`/api/companies/${id}/schedule`).send({ data: data(), version: 0 }).expect(200);
    await a.put(`/api/companies/${id}/schedule`).send({ data: data(), version: 0 }).expect(409);
    await a.put(`/api/companies/${id}/schedule`).send({ data: { employees: "x" }, version: 1 }).expect(400);
  });
});

describe("Quem gerencia usuários", () => {
  it("cliente só cria logins se o escritório liberar para a empresa", async () => {
    const a = await office();
    const fechada = await company(a, "Padaria", false), aberta = await company(a, "Farmácia", true);
    const admPadaria = await user(a, "adm@padaria.com", "admin", fechada);
    await admPadaria.get("/api/users").expect(403);
    const admFarmacia = await user(a, "adm@farmacia.com", "admin", aberta);
    await admFarmacia.post("/api/users").send({ name: "Caixa", email: "caixa@farmacia.com", password: "Senha1234", role: "leitura", company_id: fechada }).expect(201);
    const list = (await admFarmacia.get("/api/users")).body.users;
    expect(list.map((u) => u.email).sort()).toEqual(["adm@farmacia.com", "caixa@farmacia.com"]); // criado na própria empresa, nunca na outra
    const outro = (await a.get("/api/users")).body.users.find((u) => u.email === "adm@padaria.com");
    await admFarmacia.patch(`/api/users/${outro.id}`).send({ password: "Hack12345" }).expect(404);
    // escritório tira a permissão
    await a.patch(`/api/companies/${aberta}`).send({ client_manages_users: false }).expect(200);
    await admFarmacia.get("/api/users").expect(403);
  });
  it("gestor do escritório não gerencia usuários; não remove o último administrador", async () => {
    const a = await office();
    const g = await user(a, "g@escritorio.com", "gestor", null);
    await g.get("/api/users").expect(403);
    await g.post("/api/companies").send({ name: "X" }).expect(403);
    const me = (await a.get("/api/me")).body.user;
    await a.patch(`/api/users/${me.id}`).send({ role: "gestor" }).expect(400);
  });
  it("usuário desativado perde o acesso", async () => {
    const a = await office();
    const id = await company(a, "Padaria");
    const cli = await user(a, "dono@padaria.com", "gestor", id);
    const u = (await a.get("/api/users")).body.users.find((x) => x.email === "dono@padaria.com");
    await a.patch(`/api/users/${u.id}`).send({ active: false }).expect(200);
    await cli.get("/api/me").expect(401);
  });
});

describe("Atualização da versão anterior", () => {
  it("a escala única vira a empresa 'Minha empresa'", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "esc-")), "escala.db");
    const old = new DatabaseSync(file);
    old.exec("CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'gestor', active INTEGER NOT NULL DEFAULT 1, avatar_url TEXT NOT NULL DEFAULT '', must_change_password INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')), last_login_at TEXT); CREATE TABLE workspace (id INTEGER PRIMARY KEY, data TEXT, version INTEGER NOT NULL DEFAULT 0, updated_at TEXT, updated_by INTEGER); INSERT INTO workspace VALUES (1, '{\"employees\":[1,2,3]}', 7, NULL, NULL); INSERT INTO users (email, password_hash, role) VALUES ('a@a.com','x','admin');");
    old.close();
    const db = openDatabase(file);
    expect(db.prepare("SELECT name FROM companies").all().map((r) => r.name)).toEqual(["Minha empresa"]);
    expect(JSON.parse(db.prepare("SELECT data FROM company_schedule").get().data).employees).toHaveLength(3);
    expect(db.prepare("SELECT company_id FROM users").get().company_id).toBeNull();
  });
});

describe("Publicação na internet", () => {
  it("com código de instalação, o primeiro acesso exige o código certo", async () => {
    const { app: a } = createApp({ dbPath: ":memory:", setupToken: "codigo-secreto" });
    expect((await request(a).get("/api/status")).body.setupTokenRequired).toBe(true);
    await request(a).post("/api/setup").send({ name: "X", email: "x@x.com", password: "Senha1234" }).expect(403);
    await request(a).post("/api/setup").send({ name: "X", email: "x@x.com", password: "Senha1234", setupToken: "errado" }).expect(403);
    await request(a).post("/api/setup").send({ name: "X", email: "x@x.com", password: "Senha1234", setupToken: "codigo-secreto" }).expect(201);
    expect((await request(a).get("/api/status")).body.setupTokenRequired).toBe(false);
  });
  it("health check responde sem login", async () => {
    await request(app).get("/api/health").expect(200);
  });
  it("backup: só o administrador do escritório baixa, e o arquivo é um banco válido", async () => {
    const a = await office();
    const id = await company(a, "Padaria");
    await a.put(`/api/companies/${id}/schedule`).send({ data: data(3), version: 0 }).expect(200);
    const cli = await user(a, "dono@padaria.com", "admin", id);
    await cli.get("/api/backup").expect(403);
    const res = await a.get("/api/backup").buffer(true).parse((r, cb) => { const chunks = []; r.on("data", (c) => chunks.push(c)); r.on("end", () => cb(null, Buffer.concat(chunks))); }).expect(200);
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bk-")), "b.db");
    fs.writeFileSync(file, res.body);
    const copy = new DatabaseSync(file);
    expect(copy.prepare("SELECT name FROM companies").get().name).toBe("Padaria");
    expect(JSON.parse(copy.prepare("SELECT data FROM company_schedule").get().data).employees).toHaveLength(3);
  });
  it("backup diário guarda só os últimos 14", async () => {
    const { dailyBackup } = await import("./backup.js");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daily-"));
    fs.mkdirSync(path.join(dir, "backups"));
    for (let d = 1; d <= 20; d++) fs.writeFileSync(path.join(dir, "backups", `escala-2026-01-${String(d).padStart(2, "0")}.db`), "x");
    const db = openDatabase(":memory:");
    dailyBackup(db, dir);
    expect(fs.readdirSync(path.join(dir, "backups"))).toHaveLength(14);
  });
});

describe("Identidade do escritório", () => {
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  it("logo e telefone aparecem para todos, inclusive antes do login", async () => {
    const a = await office();
    await a.put("/api/branding").send({ name: "Contábil Silva", phone: "(11) 98888-7777", whatsapp: true, email: "contato@silva.com.br", logo: png }).expect(200);
    const b = (await request(app).get("/api/branding").expect(200)).body;
    expect(b).toMatchObject({ name: "Contábil Silva", phone: "(11) 98888-7777", whatsapp: true, logo: png });
  });
  it("só o administrador do escritório altera, e só aceita imagem", async () => {
    const a = await office();
    const id = await company(a, "Padaria");
    const cli = await user(a, "adm@padaria.com", "admin", id);
    await cli.put("/api/branding").send({ name: "Hack" }).expect(403);
    await a.put("/api/branding").send({ name: "X", logo: "data:text/html;base64,PHNjcmlwdD4=" }).expect(400);
    await a.put("/api/branding").send({ name: "X", logo: "javascript:alert(1)" }).expect(400);
  });
});
