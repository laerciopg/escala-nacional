// Cópias de segurança do banco SQLite.
// VACUUM INTO gera um arquivo consistente mesmo com o sistema em uso.
import fs from "node:fs";
import path from "node:path";

/** Grava uma cópia consistente do banco em `file`. */
export function backupTo(db, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.rmSync(file);
  db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  return file;
}

/** Cópia diária em <pasta>/backups, guardando as últimas `keep`. */
export function dailyBackup(db, dataDir, keep = 14) {
  const dir = path.join(dataDir, "backups");
  const file = path.join(dir, `escala-${new Date().toISOString().slice(0, 10)}.db`);
  backupTo(db, file);
  const old = fs.readdirSync(dir).filter((f) => /^escala-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -keep);
  for (const f of old) fs.rmSync(path.join(dir, f));
  return file;
}
