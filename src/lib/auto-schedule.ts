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

/** Horário de funcionamento de um dia da semana e quantas pessoas no mínimo ao mesmo tempo. */
export interface DayHours { open: boolean; start: string; end: string; min: number }
/** Índice 0 = domingo … 6 = sábado. */
export type OperatingHours = DayHours[];
export const defaultHours = (): OperatingHours => [
  { open: false, start: "08:00", end: "12:00", min: 1 },
  ...[1, 2, 3, 4, 5].map(() => ({ open: true, start: "08:00", end: "18:00", min: 1 })),
  { open: false, start: "08:00", end: "12:00", min: 1 },
];

const hhmm = (m: number) => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, "0")}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`;
const round30 = (m: number) => Math.round(m / 30) * 30;
const SLOT = 30;

/** Turnos possíveis para cobrir o horário de um dia: janelas de até 9h (8h + 1h de almoço) com almoços alternados. */
export function buildTemplates(day: DayHours): Shift[] {
  const start = minutesOf(day.start), end = minutesOf(day.end) <= start ? minutesOf(day.end) + 1440 : minutesOf(day.end);
  const span = end - start;
  const mk = (a: number, b: number, bs: number, be: number): Shift => {
    const brk = be - bs, net = b - a - brk;
    return { id: `AUTO-${hhmm(a).replace(":", "")}-${hhmm(b).replace(":", "")}${brk ? `-${hhmm(bs).replace(":", "")}` : ""}`, name: `${hhmm(a)} às ${hhmm(b)}${brk ? ` · intervalo ${hhmm(bs)}–${hhmm(be)}` : ""}`,
      regime: "5x2", entry: hhmm(a), breakStart: brk ? hhmm(bs) : hhmm(a), breakEnd: brk ? hhmm(be) : hhmm(a), exit: hhmm(b),
      workDays: 5, restDays: 2, weekly: 44, daily: Math.round(net / 60 * 100) / 100, paidBreak: false, auto: true } as Shift;
  };
  const out: Shift[] = [];
  if (span <= 240) out.push(mk(start, end, start, start));
  else if (span <= 375) { const mid = start + round30((span - 15) / 2); out.push(mk(start, end, mid, mid + 15), mk(start, end, mid + 30, mid + 45)); }
  else {
    const windows = span <= 540 ? [[start, end]] : (() => {
      const k = Math.ceil(span / 540), w: number[][] = [];
      for (let i = 0; i < k; i++) { const a = start + round30(((span - 540) * i) / Math.max(1, k - 1)); w.push([a, a + 540]); }
      return w;
    })();
    for (const [a, b] of windows) {
      const len = b! - a!, mid = a! + round30((len - 60) / 2);
      for (const off of [-60, 0, 60]) { const bs = mid + off; if (bs - a! >= 120 && b! - (bs + 60) >= 120) out.push(mk(a!, b!, bs, bs + 60)); }
    }
  }
  return [...new Map(out.map((t) => [t.id, t])).values()];
}
const presence = (t: Shift) => { const a = minutesOf(t.entry), b0 = minutesOf(t.exit), b = b0 <= a ? b0 + 1440 : b0; let bs = minutesOf(t.breakStart), be = minutesOf(t.breakEnd); if (bs < a) { bs += 1440; be += 1440; } return { a, b, bs, be }; };
/** Distribui turnos entre as pessoas do dia para ter o mínimo em cada meia hora. Devolve o turno de cada pessoa e os horários descobertos. */
export function assignTemplates(day: DayHours, people: string[], prevEnd: Map<string, number> = new Map()): { pick: Map<string, Shift>; gaps: string[] } {
  const templates = buildTemplates(day);
  const start = minutesOf(day.start), end0 = minutesOf(day.end), end = end0 <= start ? end0 + 1440 : end0;
  const slots: number[] = []; for (let t = start; t < end; t += SLOT) slots.push(t);
  const cover = new Map(slots.map((t) => [t, 0]));
  const used = new Map<string, number>();
  const pick = new Map<string, Shift>();
  const covers = (tp: Shift, t: number) => { const p = presence(tp); return t >= p.a && t < p.b && !(t >= p.bs && t < p.be); };
  for (const id of people) {
    let best: Shift | null = null, bestScore = -Infinity;
    for (const tp of templates) {
      const last = prevEnd.get(id);
      if (last !== undefined && presence(tp).a + 1440 - last < 660) continue; // 11h entre jornadas
      // nivela a cobertura: meia hora mais vazia vale mais (assim, com pouca gente, ninguém deixa a abertura ou o fechamento sozinhos)
      const gain = slots.reduce((g, t) => (covers(tp, t) && cover.get(t)! < day.min ? g + (day.min - cover.get(t)!) ** 2 : g), 0);
      const score = gain * 10 - (used.get(tp.id) ?? 0);
      if (score > bestScore) { bestScore = score; best = tp; }
    }
    if (!best) continue;
    pick.set(id, best); used.set(best.id, (used.get(best.id) ?? 0) + 1);
    for (const t of slots) if (covers(best, t)) cover.set(t, cover.get(t)! + 1);
  }
  const gaps: string[] = [];
  let run: number | null = null;
  for (const t of [...slots, end]) {
    const short = t < end && cover.get(t)! < day.min;
    if (short && run === null) run = t;
    if (!short && run !== null) { gaps.push(`${hhmm(run)}–${hhmm(t)}`); run = null; }
  }
  return { pick, gaps };
}
/** Menor número de pessoas que cobre o dia inteiro com o mínimo pedido. */
export function peopleNeeded(day: DayHours): number {
  if (!day.open || day.min <= 0) return 0;
  for (let n = 1; n <= 60; n++) if (!assignTemplates(day, Array.from({ length: n }, (_, i) => `p${i}`)).gaps.length) return n;
  return 60;
}
/** Turno-base dos funcionários escalados pelo horário de funcionamento (8h por dia, até 44h). */
export const HOURS_BASE: Shift = { id: "AUTO-BASE", name: "Escala pelo horário de funcionamento", regime: "5x2", entry: "08:00", breakStart: "12:00", breakEnd: "13:00", exit: "17:00", workDays: 5, restDays: 2, weekly: 44, daily: 8, paidBreak: false };

export interface AutoResult {
  overrides: Override[];
  /** Dias em que não foi possível atingir a cobertura mínima. */
  gaps: { date: string; sector: string; need: number; have: number }[];
  /** Resumo por funcionário. */
  people: { id: string; name: string; worked: number; rests: number; restDays: string[] }[];
  /** Funcionários que não entraram (12x36, sem turno). */
  skipped: { id: string; name: string; reason: string }[];
  /** Modo horário de funcionamento: turnos criados e horários descobertos. */
  shifts?: Shift[];
  hourGaps?: { date: string; ranges: string[] }[];
  /** Dias em que um setor trabalhou sem o setor que depende dele. */
  linkGaps?: { date: string; when: string; also: string }[];
  /** Turno de cada pessoa em cada dia (modo horário). */
  timetable?: Map<string, Map<string, Shift>>;
}

const ymd = (d: Date) => format(d, "yyyy-MM-dd");
const minutesOf = (s: string) => { const [h, m] = s.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };
/** Horas líquidas de um dia do turno. */
export function shiftNetHours(s: Shift): number {
  const gross = (minutesOf(s.exit) - minutesOf(s.entry) + 1440) % 1440;
  const brk = s.paidBreak ? 0 : (minutesOf(s.breakEnd) - minutesOf(s.breakStart) + 1440) % 1440;
  return Math.max(0.5, (gross - brk) / 60);
}

export function generateSchedule(input: ScheduleData, month: string, coverage: CoverageRow[] = [], hours?: OperatingHours): AutoResult {
  const norm = normalizeData(input);
  // no modo horário, todos (menos 12x36) passam a usar o turno-base de 8h; os horários do dia vêm dos turnos criados
  const data: ScheduleData = hours ? { ...norm, shifts: [...norm.shifts.filter((x) => x.id !== HOURS_BASE.id), { ...HOURS_BASE, weekdays: [0, 1, 2, 3, 4, 5, 6].filter((d) => hours[d]?.open) }], employees: norm.employees.map((e) => { const sh = norm.shifts.find((x) => x.id === e.model); return sh?.regime === "12x36" ? e : { ...e, model: HOURS_BASE.id, weekdays: e.weekdays?.length ? e.weekdays : undefined }; }) } : norm;
  if (hours) coverage = [{ sector: "", days: hours.map((h) => peopleNeeded(h)) }];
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
  const fillGap = (date: string, e: Employee) => Math.max(0, ...coverage.filter((r) => !r.sector || r.sector === e.sector).map((r) => { const n = need(date, r); return n > 0 ? 1 - Math.min(1, have(date, r) / n) : 0; }));
  const preference = (date: string) => { const wd = parseDate(date).getDay(); return wd === 0 ? 0 : wd === 6 ? 3 : 10; };

  // funcionários com menos dias possíveis primeiro (menos flexíveis)
  const allowedDays = (e: Employee) => (effectiveWeekdays(e, shiftOf(e)!) ?? [0, 1, 2, 3, 4, 5, 6]).filter((d) => !hours || hours[d]?.open);
  // setores que trabalham juntos: nos dias em que o setor A pode trabalhar, o setor B precisa de pelo menos 1 pessoa
  const links = (st.sectorLinks ?? []).filter((l) => l.when && l.also && l.when !== l.also);
  for (const l of links) {
    const aDays = new Set(planned.filter((e) => e.sector === l.when).flatMap(allowedDays));
    if (aDays.size) coverage = [...coverage, { sector: l.also, days: [0, 1, 2, 3, 4, 5, 6].map((d) => (aDays.has(d) ? 1 : 0)) }];
  }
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
    return { e, s: shiftOf(e)!, allowed: new Set(allowedDays(e)), net: hours ? 8 : shiftNetHours(shiftOf(e)!), codes: new Map(), sundayStreak, sundayMax: Math.min(sundayLimit, woman ? 1 : 99) };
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
          // falta repartida por igual: o dia proporcionalmente mais vazio vem primeiro (domingo com 0 de 3 antes de segunda com 5 de 10)
          const score = deficit > 0 ? 1000 + 1000 * fillGap(d, p.e) + deficit + 10 / (1 + supply) : preference(d) - (assigned.get(d)?.size ?? 0) * 0.01;
          if (score > bestScore) { bestScore = score; best = d; }
        }
        if (!best) { quota.set(p, 0); continue; }
        p.codes.set(best, "T"); work(best, p.e.id); quota.set(p, left - 1); progress = true;
      }
    }
    const sunday = days[6]!;
    if (sunday >= monthStart && sunday <= monthEnd) for (const p of states) p.sundayStreak = p.codes.get(sunday) === "T" ? p.sundayStreak + 1 : 0;
  });

  // modo horário: escolhe o turno (entrada, saída e intervalo) de cada pessoa em cada dia trabalhado
  const timetable = new Map<string, Map<string, Shift>>();
  const created = new Map<string, Shift>();
  const hourGaps: { date: string; ranges: string[] }[] = [];
  if (hours) {
    const prevEnd = new Map<string, number>();
    monthDays.forEach((date, di) => {
      const h = hours[parseDate(date).getDay()]!;
      const working = states.filter((p) => p.codes.get(date) === "T").map((p) => p.e.id);
      // alterna a ordem a cada dia para revezar quem abre e quem fecha
      const order = working.map((_, i) => working[(i + di) % working.length]!);
      const { pick, gaps } = h.open && !data.holidays.some((x) => x.date === date) ? assignTemplates(h, order, prevEnd) : { pick: new Map<string, Shift>(), gaps: [] as string[] };
      const ends = new Map<string, number>();
      for (const [id, tp] of pick) { if (!timetable.has(id)) timetable.set(id, new Map()); timetable.get(id)!.set(date, tp); created.set(tp.id, tp); const pr = presence(tp); ends.set(id, pr.b); }
      prevEnd.clear(); for (const [k, v] of ends) prevEnd.set(k, v);
      if (gaps.length) hourGaps.push({ date, ranges: gaps });
    });
  }

  for (const p of states) {
    for (const [date, code] of p.codes) result.push({ employee: p.e.id, date, code, auto: true, ...(hours && code === "T" && timetable.get(p.e.id)?.get(date) ? { shift: timetable.get(p.e.id)!.get(date)!.id } : {}) });
    const restDays = monthDays.filter((d) => p.codes.get(d) === "F");
    people.push({ id: p.e.id, name: p.e.name, worked: monthDays.filter((d) => p.codes.get(d) === "T").length, rests: restDays.length, restDays });
  }

  const gaps: AutoResult["gaps"] = [];
  for (const d of monthDays) for (const r of coverage) { const n = need(d, r), h = have(d, r); if (n > h) gaps.push({ date: d, sector: r.sector, need: n, have: h }); }
  people.sort((a, b) => a.name.localeCompare(b.name));
  const linkGaps: NonNullable<AutoResult["linkGaps"]> = [];
  for (const d of monthDays) for (const l of links) {
    const ids = [...(assigned.get(d) ?? [])];
    if (ids.some((id) => sectorOf.get(id) === l.when) && !ids.some((id) => sectorOf.get(id) === l.also)) linkGaps.push({ date: d, when: l.when, also: l.also });
  }
  return hours ? { overrides: result, gaps: [], people, skipped, shifts: [...created.values()], hourGaps, timetable, linkGaps } : { overrides: result, gaps, people, skipped, linkGaps };
}

/** Aplica o resultado: troca os ajustes do mês dos funcionários planejados pelos automáticos. */
export function applyGenerated(data: ScheduleData, month: string, r: AutoResult, hours?: OperatingHours): ScheduleData {
  const ids = new Set(r.people.map((p) => p.id));
  const keep = data.overrides.filter((o) => !(o.date.startsWith(month) && ids.has(o.employee)));
  if (!r.shifts) return { ...data, overrides: [...keep, ...r.overrides] };
  // modo horário: grava os turnos criados e o turno-base dos funcionários escalados
  const have = new Set(data.shifts.map((x) => x.id));
  const base = { ...HOURS_BASE, weekdays: hours ? [0, 1, 2, 3, 4, 5, 6].filter((d) => hours[d]?.open) : [1, 2, 3, 4, 5] };
  const shifts = [...data.shifts.filter((x) => x.id !== HOURS_BASE.id), base, ...r.shifts.filter((x) => !have.has(x.id))];
  const employees = data.employees.map((e) => (ids.has(e.id) ? { ...e, model: HOURS_BASE.id } : e));
  return { ...data, shifts, employees, overrides: [...keep, ...r.overrides] };
}

/** Remove a escala automática do mês (volta ao padrão dos turnos). */
export function clearGenerated(data: ScheduleData, month: string): ScheduleData {
  return { ...data, overrides: data.overrides.filter((o) => !(o.auto && o.date.startsWith(month))) };
}

/** Confere, antes de gerar, se a equipe dá conta do horário pedido (por semana e por dia da semana). */
export function capacityCheck(input: ScheduleData, hours: OperatingHours) {
  const data = normalizeData(input);
  const team = data.employees.filter((e) => data.shifts.find((s) => s.id === e.model)?.regime !== "12x36" && e.status !== "Desligado");
  const base = { ...HOURS_BASE, weekdays: [0, 1, 2, 3, 4, 5, 6].filter((d) => hours[d]?.open) };
  const allowed = (e: Employee) => (effectiveWeekdays(e, base) ?? [0, 1, 2, 3, 4, 5, 6]).filter((d) => hours[d]?.open);
  const perDay = [0, 1, 2, 3, 4, 5, 6].map((wd) => {
    const need = peopleNeeded(hours[wd]!);
    const who = team.filter((e) => allowed(e).includes(wd));
    // mulheres folgam domingo sim, domingo não (art. 386 da CLT)
    const avail = wd === 0 ? who.reduce((s, e) => s + (e.sex === "Feminino" && data.settings.womenSunday ? 0.5 : 1), 0) : who.length;
    return { wd, need, avail, names: who.map((e) => e.name.split(" ")[0]!) };
  });
  const demand = perDay.reduce((s, d) => s + d.need, 0);
  const capacity = team.reduce((s, e) => s + Math.min(5, allowed(e).length), 0); // 2 folgas e até 44h (5 dias de 8h)
  return { team: team.length, demand, capacity, perDay, ok: demand <= capacity && perDay.every((d) => d.need <= d.avail) };
}

/**
 * Sugere o "mínimo de pessoas ao mesmo tempo" de cada dia aberto: o maior número que a equipe consegue cobrir,
 * subindo todos os dias por igual (dias úteis primeiro). Devolve null se nem 1 pessoa por vez cabe.
 */
export function suggestMinimums(data: ScheduleData, hours: OperatingHours): OperatingHours | null {
  let cur = hours.map((h) => ({ ...h, min: 1 }));
  if (!capacityCheck(data, cur).ok) return null;
  const order = [1, 2, 3, 4, 5, 6, 0].filter((d) => cur[d]!.open);
  const stuck = new Set<number>();
  for (let round = 0; round < 20 && stuck.size < order.length; round++) {
    for (const d of order) {
      if (stuck.has(d)) continue;
      const next = cur.map((h, i) => (i === d ? { ...h, min: h.min + 1 } : h));
      // deixa folga de ~15% para férias, faltas e para o rodízio de folgas encaixar sem buraco
      const c = capacityCheck(data, next);
      // e, em cada dia, cerca de 2/7 da equipe está de folga: não pede mais gente do que sobra
      const dayOk = c.perDay.every((p) => p.need <= Math.max(1, Math.floor((p.avail * 5) / 7 + 1e-9)));
      if (c.ok && dayOk && c.demand <= Math.floor(c.capacity * 0.85)) cur = next; else stuck.add(d);
    }
  }
  return cur;
}
