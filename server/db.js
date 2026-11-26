// Banco de dados SQLite embutido no Node (node:sqlite). Nenhuma instalação extra.
// Cada cliente do escritório é uma empresa com escala própria.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export function openDatabase(file) {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      cnpj TEXT NOT NULL DEFAULT '',
      client_manages_users INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'gestor' CHECK (role IN ('admin','gestor','leitura')),
      active INTEGER NOT NULL DEFAULT 1,
      avatar_url TEXT NOT NULL DEFAULT '',
      must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS company_schedule (
      company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
      data TEXT,
      version INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS office_profile (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      whatsapp INTEGER NOT NULL DEFAULT 0,
      email TEXT NOT NULL DEFAULT '',
      logo TEXT NOT NULL DEFAULT '',
      updated_at TEXT
    );
    INSERT OR IGNORE INTO office_profile (id) VALUES (1);
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      company_id INTEGER,
      action TEXT NOT NULL,
      detail TEXT,
      at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  const columns = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  // usuários: escritório (company_id nulo) ou cliente (company_id preenchido)
  if (!columns("users").includes("company_id")) db.exec("ALTER TABLE users ADD COLUMN company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE");
  if (!columns("audit_log").includes("company_id")) db.exec("ALTER TABLE audit_log ADD COLUMN company_id INTEGER");

  // migração da versão 2 (uma escala única na tabela "workspace")
  const hasOld = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='workspace'").get();
  if (hasOld) {
    const old = db.prepare("SELECT data, version, updated_at, updated_by FROM workspace WHERE id = 1").get();
    if (old?.data && db.prepare("SELECT COUNT(*) AS n FROM companies").get().n === 0) {
      const id = db.prepare("INSERT INTO companies (name) VALUES ('Minha empresa')").run().lastInsertRowid;
      db.prepare("INSERT INTO company_schedule (company_id, data, version, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)").run(id, old.data, old.version, old.updated_at, old.updated_by);
    }
    db.exec("DROP TABLE workspace");
  }
  return db;
}
