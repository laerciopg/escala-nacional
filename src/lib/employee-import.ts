import type { Employee, Shift } from "./schedule-engine";

export type ImportField = keyof Omit<Employee, "indemnified" | "cycle">;
export const importFields: { key: ImportField; label: string; required?: boolean; aliases: string[] }[] = [
  { key: "id", label: "Matrícula", required: true, aliases: ["matricula", "id", "codigo", "registro"] },
  { key: "name", label: "Nome", required: true, aliases: ["nome", "funcionario", "colaborador", "nome completo"] },
  { key: "role", label: "Cargo", aliases: ["cargo", "funcao"] },
  { key: "sector", label: "Setor", aliases: ["setor", "departamento", "area"] },
  { key: "model", label: "Jornada", aliases: ["jornada", "modelo", "turno", "escala", "horario", "horario de trabalho", "jornada de trabalho"] },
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

/** Converte datas de planilha: 15/03/1990, 15/3/90, 15-03-1990, 15.03.1990, 1990-03-15 ou número de série do Excel. */
export function parseDateCell(v: string): string | null {
  const s = v.trim(); if (!s) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return valid(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})(?:\s.*)?$/.exec(s);
  if (m) { let y = +m[3]!; if (m[3]!.length === 2) y += y > (new Date().getFullYear() % 100) ? 1900 : 2000; return valid(y, +m[2]!, +m[1]!); }
  if (/^\d{4,5}(\.\d+)?$/.test(s)) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000); return d.toISOString().slice(0, 10); }
  return null;
}
function valid(y: number, mo: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || y < 1900 || y > 2100) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Sexo no formato usado pelas regras (domingo quinzenal da empregada). */
export function normalizeSex(v: string): string {
  const n = norm(v);
  if (!n) return "Não informado";
  if (n.startsWith("f") || n.startsWith("mulher")) return "Feminino";
  if (n.startsWith("m") || n.startsWith("homem")) return "Masculino";
  return v.trim();
}

const hhmm = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
/** Lê horários como "09 AS 18:00", "9h às 18h", "09:00-18:00", "08:00 a 17:48". */
export function parseTimeRange(v: string): { entry: string; exit: string } | null {
  const m = /(\d{1,2})(?:\s*[:h]\s*(\d{2}))?\s*h?\s*(?:as|a|ate|-|–|—|\/|x)\s*(\d{1,2})(?:\s*[:h]\s*(\d{2}))?\s*h?/.exec(norm(v));
  if (!m) return null;
  const [h1, m1, h2, m2] = [+m[1]!, +(m[2] ?? 0), +m[3]!, +(m[4] ?? 0)];
  if (h1 > 23 || h2 > 24 || m1 > 59 || m2 > 59) return null;
  return { entry: hhmm(h1, m1), exit: hhmm(h2 % 24, m2) };
}
const toMin = (s: string) => { const [h, m] = s.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };

/** Cria um modelo 5x2 a partir do horário, com o intervalo mínimo da CLT no meio da jornada. */
export function shiftFromRange(r: { entry: string; exit: string }): Shift {
  const gross = (toMin(r.exit) - toMin(r.entry) + 1440) % 1440;
  const brk = gross > 6 * 60 + 15 ? 60 : gross > 4 * 60 ? 15 : 0; // se com 15 min passaria de 6h, precisa de 1h (art. 71)
  const start = (toMin(r.entry) + Math.round((gross - brk) / 2 / 30) * 30) % 1440;
  const net = gross - brk;
  const id = `H${r.entry.replace(":", "")}-${r.exit.replace(":", "")}`;
  return {
    id, name: `${r.entry} às ${r.exit} · importado`, regime: "5x2", entry: r.entry,
    breakStart: brk ? hhmm(Math.floor(start / 60), start % 60) : r.entry, breakEnd: brk ? hhmm(Math.floor((start + brk) / 60) % 24, (start + brk) % 60) : r.entry,
    exit: r.exit, workDays: 5, restDays: 2, weekdays: [1, 2, 3, 4, 5], weekly: Math.round((net * 5) / 60), daily: Math.round(net / 60), paidBreak: false,
  };
}

/** Acha a jornada pelo código, pelo nome ou pelo horário; se não houver, propõe um modelo novo. */
export function resolveShift(text: string, shifts: Shift[]): { id: string; created?: Shift } | null {
  const t = norm(text);
  const byId = shifts.find((s) => norm(s.id) === t) ?? shifts.find((s) => norm(s.name) === t);
  if (byId) return { id: byId.id };
  const range = parseTimeRange(text);
  if (!range) return null;
  const same = shifts.find((s) => s.entry === range.entry && s.exit === range.exit);
  if (same) return { id: same.id };
  const created = shiftFromRange(range);
  return { id: created.id, created };
}

/** Escalas semanais (5x2, 6x1) começam na segunda-feira, para a folga cair no fim de semana; ciclos como 12x36 começam na admissão. */
export function cycleStart(admitted: string, shift?: Shift): string {
  if (!shift || (shift.workDays ?? 0) + (shift.restDays ?? 0) !== 7) return admitted;
  const d = new Date(`${admitted}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export interface ImportRow { line: number; employee?: Employee; errors: string[]; duplicate?: boolean; newShift?: Shift }
export function buildPreview(grid: string[][], headerLine: number, mapping: Partial<Record<ImportField, number>>, existing: Employee[], shiftList: Shift[] | string[], month: string): ImportRow[] {
  const shifts: Shift[] = (shiftList as (Shift | string)[]).map((s) => (typeof s === "string" ? ({ id: s, name: s, entry: "", exit: "" } as Shift) : s));
  const proposed = new Map<string, Shift>();
  const seen = new Set(existing.map(e => e.id));
  return grid.slice(1).map((cells, i) => ({ cells, line: headerLine + 1 + i })).filter(r => r.cells.some(c => c.trim())).map(({ cells, line }) => {
    const get = (k: ImportField) => { const idx = mapping[k]; return idx === undefined ? "" : (cells[idx] ?? "").trim(); };
    const errors: string[] = [];
    const id = get("id"), name = get("name");
    if (!id) errors.push("Matrícula vazia"); if (!name) errors.push("Nome vazio");
    let model = shifts[0]?.id ?? "D40";
    let newShift: Shift | undefined;
    if (get("model")) {
      const r = resolveShift(get("model"), [...shifts, ...proposed.values()]);
      if (!r) errors.push(`Jornada "${get("model")}" não reconhecida (use o código do turno ou um horário como 08:00 às 17:00)`);
      else { model = r.id; if (r.created) { proposed.set(r.id, r.created); newShift = r.created; } }
    }
    const birth = get("birth") ? parseDateCell(get("birth")) : "1990-01-01";
    const admitted = get("admitted") ? parseDateCell(get("admitted")) : `${month}-01`;
    if (!birth) errors.push("Nascimento inválido"); if (!admitted) errors.push("Admissão inválida");
    const duplicate = !!id && seen.has(id);
    if (duplicate) errors.push("Matrícula já existe");
    if (id) seen.add(id);
    if (errors.length) return { line, errors, duplicate };
    const isNew = newShift ?? proposed.get(model);
    return { line, errors, employee: { id, name, role: get("role"), sector: get("sector") || "Geral", model, sex: normalizeSex(get("sex")), birth: birth!, admitted: admitted!, status: get("status") || "Ativo", cycle: cycleStart(admitted!, isNew ?? shifts.find((x) => x.id === model)), indemnified: false }, newShift: isNew };
  });
}
