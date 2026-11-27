/* =========================================================================
 * Gerador automático de escala
 * Distribui dias de trabalho (T) e folgas (F) do mês para cada funcionário,
 * respeitando as regras do motor e a cobertura mínima pedida pela empresa.
 * O resultado vira "ajustes" (overrides) marcados como automáticos.
 * ========================================================================= */
import { addDays, format, getDaysInMonth, startOfWeek } from "date-fns";
import {
  calculateSchedule, dayWeeklyLimit, effectiveWeekdays, normalizeData, parseDate, restsPerWeek,
  type DayResult, type Employee, type Override, type ScheduleData, type Shift,
} from "./schedule-engine";

/** Pessoas necessárias em cada dia da semana (índice 0 = domingo … 6 = sábado). sector "" = todos os setores. */
export interface CoverageRow { sector: string; days: number[] }

export interface AutoResult {
  overrides: Override[];
  /** Dias em que não foi possível atingir a cobertura mínima. */
  gaps: { date: string; sector: string; need: number; have: number }[];
  /** Resumo por funcionário. */
  people: { id: string; name: string; worked: number; rests: number; restDays: string[] }[];
  /** Funcionários que não entraram (12x36, sem turno). */
  skipped: { id: string; name: string; reason: string }[];
}

const ymd = (d: Date) => format(d, "yyyy-MM-dd");
const minutesOf = (s: string) => { const [h, m] = s.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };
/** Horas líquidas de um dia do turno. */
export function shiftNetHours(s: Shift): number {
  const gross = (minutesOf(s.exit) - minutesOf(s.entry) + 1440) % 1440;
  const brk = s.paidBreak ? 0 : (minutesOf(s.breakEnd) - minutesOf(s.breakStart) + 1440) % 1440;
  return Math.max(0.5, (gross - brk) / 60);
}

export function generateSchedule(input: ScheduleData, month: string, coverage: CoverageRow[] = []): AutoResult {
  const data = normalizeData(input);
  const st = data.settings;
  const first = parseDate(`${month}-01`);
  const count = getDaysInMonth(first);
  const monthDays = Array.from({ length: count }, (_, i) => ymd(addDays(first, i)));
  const monthStart = monthDays[0]!, monthEnd = monthDays[count - 1]!;

  // base sem os ajustes deste mês (os de outros meses continuam valendo como histórico)
  const base: ScheduleData = { ...data, overrides: data.overrides.filter((o) => o.date < monthStart || o.date > monthEnd) };
  const rows = calculateSchedule(base, month, true);
  const byKey = new Map(rows.map((r) => [`${r.employee.id}|${r.date}`, r]));

  const shiftOf = (e: Employee) => data.shifts.find((s) => s.id === e.model);
  const planned: Employee[] = [];
  const skipped: AutoResult["skipped"] = [];
  for (const e of data.employees) {
    const s = shiftOf(e);
    if (!s) skipped.push({ id: e.id, name: e.name, reason: "sem modelo de turno" });
    else if (s.regime === "12x36") skipped.push({ id: e.id, name: e.name, reason: "12x36 segue a alternância própria" });
    else planned.push(e);
  }
  const plannedIds = new Set(planned.map((e) => e.id));

  // presença já conhecida (12x36 e dias fora do controle) para a cobertura
  const assigned = new Map<string, Set<string>>(); // data → ids trabalhando
  const work = (date: string, id: string) => { if (!assigned.has(date)) assigned.set(date, new Set()); assigned.get(date)!.add(id); };
  for (const r of rows) if (r.code === "T" && !plannedIds.has(r.employee.id) && r.date >= monthStart && r.date <= monthEnd) work(r.date, r.employee.id);

  const sectorOf = new Map(data.employees.map((e) => [e.id, e.sector]));
  const need = (date: string, row: CoverageRow) => row.days[parseDate(date).getDay()] ?? 0;
  const have = (date: string, row: CoverageRow) => [...(assigned.get(date) ?? [])].filter((id) => !row.sector || sectorOf.get(id) === row.sector).length;
  const deficitFor = (date: string, e: Employee) => coverage.filter((r) => !r.sector || r.sector === e.sector).reduce((s, r) => s + Math.max(0, need(date, r) - have(date, r)), 0);
  const preference = (date: string) => { const wd = parseDate(date).getDay(); return wd === 0 ? 0 : wd === 6 ? 3 : 10; };

  // funcionários com menos dias possíveis primeiro (menos flexíveis)
  const allowedDays = (e: Employee) => effectiveWeekdays(e, shiftOf(e)!) ?? [0, 1, 2, 3, 4, 5, 6];
  planned.sort((a, b) => allowedDays(a).length - allowedDays(b).length || a.name.localeCompare(b.name));

  const result: Override[] = [];
  const people: AutoResult["people"] = [];
  const weeks: string[] = [];
  for (let d = startOfWeek(first, { weekStartsOn: 1 }); ymd(d) <= monthEnd; d = addDays(d, 7)) weeks.push(ymd(d));
  const sundayLimit = st.activity === "comercio" ? 2 : 3; // domingos seguidos permitidos

  // estado de cada pessoa ao longo do mês
  interface State { e: Employee; s: Shift; allowed: Set<number>; net: number; codes: Map<string, "T" | "F">; sundayStreak: number; sundayMax: number }
  const fixedOf = (e: Employee, date: string): DayResult | undefined => byKey.get(`${e.id}|${date}`);
  const isFixedOff = (e: Employee, date: string) => { const c = fixedOf(e, date)?.code; return c === "FÉR" || c === "AF" || c === "FE"; };
  const states: State[] = planned.map((e) => {
    let sundayStreak = 0; // domingos trabalhados seguidos antes do mês
    for (let d = addDays(first, -1), n = 0; n < 60; d = addDays(d, -1), n++) {
      if (d.getDay() !== 0) continue;
      if (fixedOf(e, ymd(d))?.code === "T") sundayStreak++; else break;
    }
    const woman = e.sex === "Feminino" && st.womenSunday;
    return { e, s: shiftOf(e)!, allowed: new Set(allowedDays(e)), net: shiftNetHours(shiftOf(e)!), codes: new Map(), sundayStreak, sundayMax: Math.min(sundayLimit, woman ? 1 : 99) };
  });
  const workedOn = (p: State, date: string) => (date > monthEnd ? false /* o próximo mês ainda será planejado */ : date >= monthStart ? p.codes.get(date) === "T" : fixedOf(p.e, date)?.code === "T");
  const canWork = (p: State, d: string) => {
    if (isFixedOff(p.e, d) || !p.allowed.has(parseDate(d).getDay())) return false;
    if (parseDate(d).getDay() === 0 && p.sundayStreak >= p.sundayMax) return false;
    return true;
  };
  const breaksStreak = (p: State, d: string) => {
    const date = parseDate(d); p.codes.set(d, "T");
    let streak = 0, bad = false;
    for (let k = -6; k <= 6 && !bad; k++) { streak = workedOn(p, ymd(addDays(date, k))) ? streak + 1 : 0; if (streak > 6) bad = true; }
    p.codes.set(d, "F");
    return bad;
  };

  weeks.forEach((week, wi) => {
    const days = Array.from({ length: 7 }, (_, i) => ymd(addDays(parseDate(week), i)));
    const inMonth = days.filter((d) => d >= monthStart && d <= monthEnd);
    const before = days.filter((d) => d < monthStart);
    const required = Math.max(...days.map(restsPerWeek));
    const visible = before.length + inMonth.length;
    // quantos dias cada pessoa trabalha nesta semana
    const quota = new Map<State, number>();
    for (const p of states) {
      const restsBefore = before.filter((d) => fixedOf(p.e, d)?.code === "F").length;
      const workedBefore = before.filter((d) => fixedOf(p.e, d)?.code === "T").length;
      const restsNeeded = Math.max(0, Math.round((required * visible) / 7) - restsBefore);
      const limitH = days.reduce((sum, d) => sum + dayWeeklyLimit(d, st, p.s), 0) / 7;
      const maxByHours = Math.floor(limitH / p.net + 1e-9); // dias que cabem no limite semanal
      const open = inMonth.filter((d) => !isFixedOff(p.e, d)).length; // sem férias, afastamento ou feriado
      const candidates = inMonth.filter((d) => canWork(p, d)).length;
      quota.set(p, Math.max(0, Math.min(candidates, open - restsNeeded, maxByHours - workedBefore)));
      for (const d of inMonth) if (!isFixedOff(p.e, d)) p.codes.set(d, "F");
    }
    // rodada a rodada: cada pessoa escolhe 1 dia por vez; a ordem gira a cada semana para dividir os fins de semana
    const order = states.map((_, i) => states[(i + wi) % states.length]!);
    let progress = true;
    while (progress) {
      progress = false;
      for (const p of order) {
        const left = quota.get(p)!;
        if (left <= 0) continue;
        let best: string | null = null, bestScore = -Infinity;
        for (const d of inMonth) {
          if (p.codes.get(d) === "T" || !canWork(p, d) || breaksStreak(p, d)) continue;
          // dias com mais falta e menos gente disponível vêm primeiro; sem falta, prefere dia útil
          const supply = states.filter((q) => q !== p && quota.get(q)! > 0 && q.codes.get(d) !== "T" && canWork(q, d)).length;
          const deficit = deficitFor(d, p.e);
          const score = deficit > 0 ? 1000 + deficit * 100 + 100 / (1 + supply) : preference(d) - (assigned.get(d)?.size ?? 0) * 0.01;
          if (score > bestScore) { bestScore = score; best = d; }
        }
        if (!best) { quota.set(p, 0); continue; }
        p.codes.set(best, "T"); work(best, p.e.id); quota.set(p, left - 1); progress = true;
      }
    }
    const sunday = days[6]!;
    if (sunday >= monthStart && sunday <= monthEnd) for (const p of states) p.sundayStreak = p.codes.get(sunday) === "T" ? p.sundayStreak + 1 : 0;
  });

  for (const p of states) {
    for (const [date, code] of p.codes) result.push({ employee: p.e.id, date, code, auto: true });
    const restDays = monthDays.filter((d) => p.codes.get(d) === "F");
    people.push({ id: p.e.id, name: p.e.name, worked: monthDays.filter((d) => p.codes.get(d) === "T").length, rests: restDays.length, restDays });
  }

  const gaps: AutoResult["gaps"] = [];
  for (const d of monthDays) for (const r of coverage) { const n = need(d, r), h = have(d, r); if (n > h) gaps.push({ date: d, sector: r.sector, need: n, have: h }); }
  people.sort((a, b) => a.name.localeCompare(b.name));
  return { overrides: result, gaps, people, skipped };
}

/** Aplica o resultado: troca os ajustes do mês dos funcionários planejados pelos automáticos. */
export function applyGenerated(data: ScheduleData, month: string, r: AutoResult): ScheduleData {
  const ids = new Set(r.people.map((p) => p.id));
  const keep = data.overrides.filter((o) => !(o.date.startsWith(month) && ids.has(o.employee)));
  return { ...data, overrides: [...keep, ...r.overrides] };
}

/** Remove a escala automática do mês (volta ao padrão dos turnos). */
export function clearGenerated(data: ScheduleData, month: string): ScheduleData {
  return { ...data, overrides: data.overrides.filter((o) => !(o.auto && o.date.startsWith(month))) };
}
