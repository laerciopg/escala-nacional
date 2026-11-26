// Servidor do Escala Nacional: API com login e senha + páginas do sistema.
// Uso:  npm run dev   (desenvolvimento, recarrega sozinho)
//       npm run build && npm start   (produção)
import path from "node:path";
import fs from "node:fs";
import express from "express";
import { createApp } from "./app.js";
import { dailyBackup } from "./backup.js";

const root = path.resolve(import.meta.dirname, "..");
const dev = process.argv.includes("--dev");
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
const dataDir = process.env.DATA_DIR ?? path.join(root, "data");

const { app, db } = createApp({
  setupToken: process.env.SETUP_TOKEN ?? "",
  dbPath: path.join(dataDir, "escala.db"),
  secureCookies: process.env.COOKIE_SECURE === "true",
  trustProxy: process.env.TRUST_PROXY === "true",
});

if (dev) {
  const { createServer } = await import("vite");
  const vite = await createServer({ root, server: { middlewareMode: true }, appType: "spa" });
  app.use(vite.middlewares);
} else {
  const dist = path.join(root, "dist");
  if (!fs.existsSync(path.join(dist, "index.html"))) {
    console.error("Pasta dist não encontrada. Rode antes: npm run build");
    process.exit(1);
  }
  app.use(express.static(dist, { index: false, maxAge: "1h" }));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

// cópia diária do banco em DATA_DIR/backups (guarda 14 dias)
const runBackup = () => { try { console.log("Backup criado:", dailyBackup(db, dataDir)); } catch (e) { console.error("Falha no backup:", e); } };
if (!dev) { runBackup(); setInterval(runBackup, 24 * 60 * 60 * 1000).unref(); }

app.listen(port, host, () => {
  console.log(`Escala Nacional rodando em http://localhost:${port}${dev ? " (desenvolvimento)" : ""}`);
  console.log(`Banco de dados: ${path.join(dataDir, "escala.db")}`);
});
