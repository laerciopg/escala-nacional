import type { Employee } from "./schedule-engine";

export type ImportField = keyof Omit<Employee, "indemnified" | "cycle">;
export const importFields: { key: ImportField; label: string; required?: boolean; aliases: string[] }[] = [
  { key: "id", label: "Matrícula", required: true, aliases: ["matricula", "id", "codigo", "registro"] },
  { key: "name", label: "Nome", required: true, aliases: ["nome", "funcionario", "colaborador", "nome completo"] },
  { key: "role", label: "Cargo", aliases: ["cargo", "funcao"] },
  { key: "sector", label: "Setor", aliases: ["setor", "departamento", "area"] },
  { key: "model", label: "Jornada", aliases: ["jornada", "modelo", "turno", "escala"] },
  { key: "sex", label: "Sexo", aliases: ["sexo", "genero"] },
  { key: "birth", label: "Nascimento", aliases: ["nascimento", "data de nascimento", "data nascimento"] },
  { key: "admitted", label: "Admissão", aliases: ["admissao", "data de admissao", "data admissao"] },
  { key: "status", label: "Status", aliases: ["status", "situacao"] },
];
export const IMPORT_ACCEPT = ".xlsx,.xls";
export function isExcelFile(name: string): boolean { return /\.(xlsx|xls)$/i.test(name.trim()); }

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function guessMapping(headers: string[]): Partial<Record<ImportField, number>> {
  const map: Partial<Record<ImportField, number>> = {};
  headers.forEach((h, i) => { const f = importFields.find(f => f.aliases.includes(norm(h))); if (f && map[f.key] === undefined) map[f.key] = i; });
  return map;
}

export function parseDateCell(v: string): string | null {
  const s = v.trim(); if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s); if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  if (/^\d{4,5}$/.test(s)) { const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000); return d.toISOString().slice(0, 10); }
  return null;
}

export interface ImportRow { line: number; employee?: Employee; errors: string[]; duplicate?: boolean }
export function buildPreview(grid: string[][], headerLine: number, mapping: Partial<Record<ImportField, number>>, existing: Employee[], shiftIds: string[], month: string): ImportRow[] {
  const seen = new Set(existing.map(e => e.id));
  return grid.slice(1).map((cells, i) => ({ cells, line: headerLine + 1 + i })).filter(r => r.cells.some(c => c.trim())).map(({ cells, line }) => {
    const get = (k: ImportField) => { const idx = mapping[k]; return idx === undefined ? "" : (cells[idx] ?? "").trim(); };
    const errors: string[] = [];
    const id = get("id"), name = get("name");
    if (!id) errors.push("Matrícula vazia"); if (!name) errors.push("Nome vazio");
    let model = get("model") || shiftIds[0] || "D40";
    if (get("model") && !shiftIds.includes(model)) errors.push(`Jornada "${model}" não cadastrada`);
    const birth = get("birth") ? parseDateCell(get("birth")) : "1990-01-01";
    const admitted = get("admitted") ? parseDateCell(get("admitted")) : `${month}-01`;
    if (!birth) errors.push("Nascimento inválido"); if (!admitted) errors.push("Admissão inválida");
    const duplicate = !!id && seen.has(id);
    if (duplicate) errors.push("Matrícula já existe");
    if (id) seen.add(id);
    if (errors.length) return { line, errors, duplicate };
    return { line, errors, employee: { id, name, role: get("role"), sector: get("sector") || "Geral", model, sex: get("sex") || "Não informado", birth: birth!, admitted: admitted!, status: get("status") || "Ativo", cycle: admitted!, indemnified: false } };
  });
}
