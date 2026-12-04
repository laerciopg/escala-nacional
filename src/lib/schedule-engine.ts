import { addDays, differenceInCalendarDays, format, getDaysInMonth, startOfWeek } from "date-fns";

/* =========================================================================
 * Motor de cálculo da escala
 * Base: CLT, EC nº 141/2026 e Portaria MTE nº 2.041, de 19/11/2026.
 * Todas as telas (calendário, totais, cobertura, alertas) usam este arquivo.
 * ========================================================================= */

export type WorkCode = "T" | "F" | "FE" | "FÉR" | "AF";
export type Activity = "comercio" | "geral";

export interface Employee {
  id: string; name: string; role: string; sector: string; model: string; sex: string;
  birth: string; admitted: string; status: string; cycle: string; indemnified: boolean;
  /** Férias por período (AAAA-MM-DD). Vazio = usa o status. */
  vacationStart?: string; vacationEnd?: string;
  /** Afastamento por período (AAAA-MM-DD). Vazio = usa o status. */
  leaveStart?: string; leaveEnd?: string;
  /** Art. 9º da Portaria: diploma superior + remuneração ≥ 2,5 × teto do RGPS, sem controle de jornada. */
  highEarner?: boolean;
  /** Salário mensal contratual (R$) para estimativas por hora. 0 = não calcular. */
  salary?: number;
  /** Dias da semana trabalhados por este funcionário (0 = domingo … 6 = sábado). Vazio = usa os do turno. */
  weekdays?: number[];
}
export interface Shift {
  id: string; name: string; regime: string; entry: string; breakStart: string; breakEnd: string; exit: string;
  workDays: number; restDays: number; weekly: number; daily: number; paidBreak: boolean;
  /** Turno ininterrupto de revezamento (art. 7º da Portaria): 6h salvo negociação coletiva. */
  rotating?: boolean;
  /** Dias da semana trabalhados (0 = domingo … 6 = sábado). Vazio = usa o ciclo trabalho/folga. */
  weekdays?: number[];
  /** Turno criado pela escala automática a partir do horário de funcionamento. */
  auto?: boolean;
}

export const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
/** Texto curto dos dias: "Seg a Sex", "Seg, Qua, Sex", "Ter a Sáb". */
export function weekdaysLabel(days?: number[]): string {
  if (!days?.length) return "";
  const order = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d));
  const idx = order.map((d) => (d + 6) % 7);
  const contiguous = idx.every((v, i) => i === 0 || v === idx[i - 1]! + 1);
  if (order.length === 7) return "Todos os dias";
  if (contiguous && order.length > 2) return `${WEEKDAY_SHORT[order[0]!]} a ${WEEKDAY_SHORT[order[order.length - 1]!]}`;
  return order.map((d) => WEEKDAY_SHORT[d]).join(", ");
}
/** Dias que valem para o funcionário: os dele, senão os do turno (12x36 sempre usa ciclo). */
export function effectiveWeekdays(person: Employee, shift: Shift): number[] | undefined {
  if (shift.regime === "12x36") return undefined;
  return person.weekdays?.length ? person.weekdays : shift.weekdays?.length ? shift.weekdays : undefined;
}
export interface Settings {
  /** Limite semanal próprio (ACT/CCT/contrato). O sistema usa o menor entre este e o limite legal da data. */
  weekly: number;
  daily: number;
  /** ACT/CCT que reduz o intervalo para 30 min (art. 611-A, III). */
  collective: boolean;
  /** ACT/CCT com regime compensatório de repousos (Portaria, art. 4º §3º). */
  collectiveRest: boolean;
  /** ACT/CCT que autoriza turno de revezamento acima de 6h (Portaria, art. 7º). */
  collectiveRotating: boolean;
  /** Atividade da empresa: comércio = domingo a cada 3 semanas (obrigatório); geral = a cada 4 (preferencial). */
  activity: Activity;
  nightPremium: number;
  overtimePremium: number;
  sundayWeeks: number;
  womenSunday: boolean;
  defaultBreak: number;
  /** Pessoas mínimas por dia da semana para a escala automática. */
  coverage?: { sector: string; days: number[] }[];
  /** Horário de funcionamento (0 = domingo … 6 = sábado) para a escala automática. */
  operatingHours?: { open: boolean; start: string; end: string; min: number }[];
  /** Setores que trabalham juntos: quando alguém de `when` trabalha, pelo menos 1 de `also` trabalha no mesmo dia. */
  sectorLinks?: { when: string; also: string }[];
}
export interface Holiday { date: string; name: string; }
export interface Override { employee: string; date: string; code: WorkCode; /** criado pela escala automática */ auto?: boolean; /** turno usado só neste dia (horário diferente do modelo) */ shift?: string }
export interface ScheduleData { employees: Employee[]; shifts: Shift[]; settings: Settings; holidays: Holiday[]; overrides: Override[]; }
export interface Alert { level: "danger" | "warning"; text: string; }
export interface DayResult {
  employee: Employee; date: string; code: WorkCode; gross: number; interval: number; net: number; night: number;
  reducedNight: number; legal: number; dailyExtra: number; weeklyExtra: number; monthlyExtra: number; extra: number;
  rest: number; start: number; end: number; breakStart: number; breakEnd: number; week: string;
  /** Limite semanal (min) aplicado à semana deste dia. */
  weekLimit: number;
  /** Divisor do salário-hora vigente na data (220, 210 ou 200). */
  divisor: number;
  /** Turno aplicado no dia (pode ser diferente do modelo do funcionário). */
  shiftId: string; shiftName: string; entry: string; exit: string;
  alerts: Alert[];
}

/* ---------------------------- marcos legais ---------------------------- */
/** 16/12/2026: 42h semanais e 2 dias de repouso (Portaria, art. 16, I). */
export const STAGE_42 = "2026-12-16";
/** 16/12/2027: 40h semanais (Portaria, art. 16, II). */
export const STAGE_40 = "2027-12-16";

/** Limite constitucional semanal vigente na data. */
export function legalWeeklyLimit(date: string): number { return date >= STAGE_40 ? 40 : date >= STAGE_42 ? 42 : 44; }
/** Divisor mínimo do salário-hora (Portaria, art. 10). */
export function hourDivisor(date: string): number { return date >= STAGE_40 ? 200 : date >= STAGE_42 ? 210 : 220; }
/** Repousos semanais exigidos na data. */
export function restsPerWeek(date: string): number { return date >= STAGE_42 ? 2 : 1; }
/**
 * Mínimo de repousos no mês quando há regime compensatório (art. 4º §4º): o dobro dos dias do mês
 * dividido por sete, arredondado para cima. Em meses de transição, cada dia pesa pela regra da sua data.
 */
export function monthlyRestMinimum(month: string): number {
  const first = parseDate(`${month}-01`);
  let sum = 0;
  for (let i = 0; i < getDaysInMonth(first); i++) sum += restsPerWeek(format(addDays(first, i), "yyyy-MM-dd"));
  return Math.ceil(sum / 7 - 1e-9);
}

/* ------------------------------- utilidades ------------------------------- */
export const parseDate = (s: string) => new Date(`${s}T00:00:00`);
export const minutes = (s: string) => { const [h, m] = (s || "0:0").split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };
export const hours = (n: number) => { const r = Math.round(n); return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`; };
export const money = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const ymd = (d: Date) => format(d, "yyyy-MM-dd");
const inRange = (d: string, a?: string, b?: string) => !!a && d >= a && (!b || d <= b);

export const defaultSettings: Settings = {
  weekly: 44, daily: 8, collective: false, collectiveRest: false, collectiveRotating: false, activity: "geral",
  nightPremium: 20, overtimePremium: 50, sundayWeeks: 4, womenSunday: true, defaultBreak: 60,
};

export const defaultShifts: Shift[] = [
  { id: "D40", name: "Comercial · 40h", regime: "5x2", entry: "08:00", breakStart: "12:00", breakEnd: "13:00", exit: "17:00", workDays: 5, restDays: 2, weekly: 40, daily: 8, paidBreak: false, weekdays: [1, 2, 3, 4, 5] },
  { id: "D42", name: "Operação · 42h (6x1 só com ACT/CCT)", regime: "6x1", entry: "07:00", breakStart: "11:00", breakEnd: "12:00", exit: "15:00", workDays: 6, restDays: 1, weekly: 42, daily: 7, paidBreak: false, weekdays: [1, 2, 3, 4, 5, 6] },
  { id: "S6", name: "Jornada de 6h · 5x2", regime: "5x2", entry: "07:00", breakStart: "10:00", breakEnd: "10:15", exit: "13:15", workDays: 5, restDays: 2, weekly: 30, daily: 6, paidBreak: false, weekdays: [1, 2, 3, 4, 5] },
  { id: "TR6", name: "Turno de revezamento · 6h", regime: "5x2", entry: "14:00", breakStart: "17:00", breakEnd: "17:15", exit: "20:15", workDays: 5, restDays: 2, weekly: 30, daily: 6, paidBreak: false, weekdays: [1, 2, 3, 4, 5], rotating: true },
  { id: "P12", name: "Plantão diurno · 1h", regime: "12x36", entry: "07:00", breakStart: "12:00", breakEnd: "13:00", exit: "19:00", workDays: 1, restDays: 1, weekly: 42, daily: 12, paidBreak: false },
  { id: "N12", name: "Plantão noturno · 1h", regime: "12x36", entry: "19:00", breakStart: "00:00", breakEnd: "01:00", exit: "07:00", workDays: 1, restDays: 1, weekly: 42, daily: 12, paidBreak: false },
  { id: "N12R", name: "Plantão noturno · 30min (ACT/CCT)", regime: "12x36", entry: "19:00", breakStart: "01:00", breakEnd: "01:30", exit: "07:00", workDays: 1, restDays: 1, weekly: 42, daily: 12, paidBreak: false },
  { id: "CUSTOM", name: "Personalizado", regime: "5x2", entry: "08:00", breakStart: "12:00", breakEnd: "13:00", exit: "16:00", workDays: 5, restDays: 2, weekly: 35, daily: 7, paidBreak: false, weekdays: [1, 2, 3, 4, 5] },
  { id: "ERRO", name: "Teste de infração", regime: "6x1", entry: "20:00", breakStart: "00:00", breakEnd: "00:15", exit: "08:00", workDays: 6, restDays: 1, weekly: 36, daily: 6, paidBreak: false, weekdays: [1, 2, 3, 4, 5, 6] },
];

export const nationalHolidays: Holiday[] = [
  ["2026-11-02", "Finados"], ["2026-11-15", "Proclamação da República"], ["2026-11-20", "Consciência Negra"], ["2026-12-25", "Natal"],
  ["2027-01-01", "Confraternização Universal"], ["2027-03-26", "Sexta-feira Santa"], ["2027-04-21", "Tiradentes"], ["2027-05-01", "Dia do Trabalho"],
  ["2027-09-07", "Independência"], ["2027-10-12", "N. Sra. Aparecida"], ["2027-11-02", "Finados"], ["2027-11-15", "Proclamação da República"],
  ["2027-11-20", "Consciência Negra"], ["2027-12-25", "Natal"],
].map(([date, name]) => ({ date: date!, name: name! }));

export function demoData(): ScheduleData {
  const names = ["Ana Ribeiro", "Bruno Almeida", "Carla Santos", "Diego Costa", "Eduardo Lima", "Fernanda Rocha", "Gabriel Martins", "Helena Souza", "Igor Pereira", "João Nunes"];
  const models = ["D40", "D42", "S6", "P12", "N12", "TR6", "CUSTOM", "D40", "D40", "ERRO"];
  const sectors = ["Administrativo", "Operações", "Atendimento", "Segurança", "Segurança", "Produção", "Manutenção", "Administrativo", "Operações", "Atendimento"];
  const roles = ["Analista", "Operador", "Atendente", "Vigilante", "Vigilante", "Operadora", "Técnico", "Assistente", "Operador", "Aprendiz · teste"];
  return {
    employees: names.map((name, i) => ({
      id: String(i + 1).padStart(3, "0"), name, role: roles[i] ?? "Assistente", sector: sectors[i] ?? "Operações", model: models[i] ?? "D40",
      sex: [0, 2, 5, 7].includes(i) ? "Feminino" : "Masculino", birth: i === 9 ? "2009-12-15" : "1992-04-12", admitted: "2022-01-10",
      status: i === 8 ? "Afastado" : "Ativo", cycle: i === 3 ? "2026-11-01" : i === 4 ? "2026-11-02" : "2026-10-26", indemnified: false,
      ...(i === 7 ? { vacationStart: "2026-12-10", vacationEnd: "2026-12-29" } : {}),
      ...(i === 0 ? { salary: 4200 } : i === 1 ? { salary: 2800 } : {}),
    })),
    shifts: defaultShifts.map((s) => ({ ...s })),
    settings: { ...defaultSettings },
    holidays: nationalHolidays.map((h) => ({ ...h })),
    overrides: [{ employee: "004", date: "2026-12-02", code: "T" }],
  };
}

/** Completa dados salvos em versões anteriores com os campos novos. */
export function normalizeData(d: ScheduleData): ScheduleData {
  const s = { ...defaultSettings, ...d.settings };
  if (!d.settings || !("activity" in d.settings)) s.activity = ((d.settings as Partial<Settings> | undefined)?.sundayWeeks ?? 4) <= 3 ? "comercio" : "geral";
  s.sundayWeeks = s.activity === "comercio" ? 3 : 4;
  return {
    employees: (d.employees ?? []).map((e) => ({ ...e, indemnified: !!e.indemnified })),
    // turnos semanais antigos (sem dias definidos) passam a trabalhar de segunda em diante
    shifts: (d.shifts ?? []).map((x) => ({ ...x, paidBreak: !!x.paidBreak, ...(!x.weekdays && (x.regime === "5x2" || x.regime === "6x1") && x.workDays + x.restDays === 7 ? { weekdays: [1, 2, 3, 4, 5, 6, 0].slice(0, x.workDays) } : {}) })),
    settings: s,
    holidays: d.holidays ?? [],
    overrides: d.overrides ?? [],
  };
}

/** Limite semanal (h) aplicável ao dia: menor entre o legal, o próprio da empresa e o do turno. */
export function dayWeeklyLimit(date: string, settings: Settings, shift: Shift): number {
  return Math.min(legalWeeklyLimit(date), settings.weekly || 44, shift.weekly || 44);
}

/** Código automático do dia, sem ajustes manuais. `ignoreVacation` serve para checar o art. 4º §5º. */
function baseCode(person: Employee, shift: Shift, key: string, holidays: Set<string>, ignoreVacation = false): { code: WorkCode; cycle: number; cycleDiff: number } {
  const len = Math.max(1, shift.workDays + shift.restDays);
  const cycleDiff = differenceInCalendarDays(parseDate(key), parseDate(person.cycle));
  const cycle = ((cycleDiff % len) + len) % len;
  const hasVacDates = !!person.vacationStart, hasLeaveDates = !!person.leaveStart;
  const onVacation = !ignoreVacation && (hasVacDates ? inRange(key, person.vacationStart, person.vacationEnd) : person.status === "Férias");
  const onLeave = hasLeaveDates ? inRange(key, person.leaveStart, person.leaveEnd) : person.status === "Afastado";
  const days = effectiveWeekdays(person, shift);
  const off = days ? !days.includes(parseDate(key).getDay()) : cycle >= shift.workDays;
  let code: WorkCode;
  if (onVacation) code = "FÉR";
  else if (onLeave || key < person.admitted || (!days && cycleDiff < 0)) code = "AF";
  else if (off) code = "F";
  else if (holidays.has(key) && shift.regime !== "12x36") code = "FE";
  else code = "T";
  return { code, cycle, cycleDiff };
}

export function calculateSchedule(input: ScheduleData, month: string, includeContext = false): DayResult[] {
  const data = normalizeData(input);
  const st = data.settings;
  const first = parseDate(`${month}-01`);
  const count = getDaysInMonth(first);
  const monthStart = ymd(first), monthEnd = ymd(addDays(first, count - 1));
  const context = Math.max(35, st.sundayWeeks * 7);
  const result: DayResult[] = [];
  const overrideMap = new Map(data.overrides.map((o) => [`${o.employee}|${o.date}`, o]));
  const shiftById = new Map(data.shifts.map((x) => [x.id, x]));
  const holidays = new Set(data.holidays.map((h) => h.date));
  const intersect = (a: number, b: number, c: number, d: number) => Math.max(0, Math.min(b, d) - Math.max(a, c));

  for (const person of data.employees) {
    const shift = data.shifts.find((s) => s.id === person.model);
    if (!shift) continue;
    const exempt = !!person.highEarner; // art. 9º: sem controle de jornada, mas com 2 repousos
    const is12x36 = shift.regime === "12x36";
    let previous: DayResult | undefined;
    let restDaysSincePrevious = 0;
    const personal: DayResult[] = [];
    const weekTotals = new Map<string, { legal: number; daily: number; additional: number }>();

    // começa numa segunda-feira para que todas as semanas sejam completas
    const startOffset = differenceInCalendarDays(startOfWeek(addDays(first, -context), { weekStartsOn: 1 }), first);
    for (let i = startOffset; i < count + 7; i++) {
      const date = addDays(first, i);
      const key = ymd(date);
      const { code: auto, cycle } = baseCode(person, shift, key, holidays);
      const ov = overrideMap.get(`${person.id}|${key}`);
      const code: WorkCode = ov?.code ?? auto;
      const sh = (ov?.shift && shiftById.get(ov.shift)) || shift; // horário do dia
      const worked = code === "T";
      const entry = minutes(sh.entry);
      const gross = worked ? (minutes(sh.exit) - entry + 1440) % 1440 : 0;
      const interval = worked ? (minutes(sh.breakEnd) - minutes(sh.breakStart) + 1440) % 1440 : 0;
      const indemnified = person.indemnified && is12x36;
      const observed = indemnified ? 0 : interval;
      const net = gross - (indemnified || sh.paidBreak ? 0 : interval);
      const dayBase = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 60000;
      const start = dayBase + entry, end = start + gross;
      const bstart = dayBase + minutes(sh.breakStart) + (minutes(sh.breakStart) < entry ? 1440 : 0), bend = bstart + interval;
      const nightWindow = (a: number, b: number) => intersect(a, b, dayBase, dayBase + 300) + intersect(a, b, dayBase + 1320, dayBase + 1740) + intersect(a, b, dayBase + 2760, dayBase + 3180);
      const night = worked ? nightWindow(start, end) - (observed ? nightWindow(bstart, bend) : 0) : 0;
      const reducedNight = night * 60 / 52.5;
      const legal = net + reducedNight - night;
      const week = ymd(startOfWeek(date, { weekStartsOn: 1 }));
      // limite da semana: média dos limites de cada dia da semana (transição de 16/12 no meio da semana)
      let weekLimitH = 0;
      for (let k = 0; k < 7; k++) weekLimitH += dayWeeklyLimit(ymd(addDays(parseDate(week), k)), st, shift);
      const weekLimit = (weekLimitH / 7) * 60;
      const normal = (is12x36 ? 12 : Math.min(sh.daily, st.daily)) * 60;
      const dailyExtra = exempt ? 0 : Math.max(0, legal - normal);
      const totals = weekTotals.get(week) ?? { legal: 0, daily: 0, additional: 0 };
      totals.legal += legal; totals.daily += dailyExtra;
      // 12x36: excesso apurado pela média do mês (art. 8º), não por semana
      const extraAdditional = exempt || is12x36 ? 0 : Math.max(0, totals.legal - weekLimit - totals.daily);
      const weeklyExtra = Math.max(0, extraAdditional - totals.additional);
      totals.additional = extraAdditional; weekTotals.set(week, totals);
      const rest = worked && previous ? start - previous.end : 99999;
      const birth = parseDate(person.birth);
      const age = date.getFullYear() - birth.getFullYear() - (format(date, "MMdd") < format(birth, "MMdd") ? 1 : 0);

      const day: DayResult = { employee: person, date: key, code, gross, interval: observed, net, night, reducedNight, legal, dailyExtra, weeklyExtra, monthlyExtra: 0, extra: dailyExtra + weeklyExtra, rest, start: worked ? start : 0, end: worked ? end : 0, breakStart: bstart, breakEnd: bend, week, weekLimit, divisor: hourDivisor(key), shiftId: sh.id, shiftName: sh.name, entry: sh.entry, exit: sh.exit, alerts: [] };
      const flag = (condition: boolean, text: string, level: Alert["level"] = "danger") => { if (condition) day.alerts.push({ level, text }); };
      const last7 = () => personal.filter((d) => d.date >= ymd(addDays(date, -6)));

      if (worked) {
        if (!exempt) {
          const minBreak = net > 360 ? (st.collective ? 30 : 60) : net > 240 ? 15 : 0;
          flag(!indemnified && observed < minBreak, "Intervalo insuficiente");
          flag(observed > 120, "Intervalo superior a 2h");
          flag(observed > 0 && (bstart < start || bend > end), "Intervalo fora do turno");
          flag(dailyExtra > 120 + 0.001, "Extras acima de 2h/dia");
          flag(rest < 660, "Descanso inferior a 11h");
          // art. 4º §2º: cada repouso de 24h soma-se às 11h de interjornada
          flag(restDaysSincePrevious > 0 && rest < restDaysSincePrevious * 1440 + 660, "Repouso de 24h + 11h entre jornadas não preservado");
          flag(sh.id === "S6" && net > 360, "Jornada de 6h excedida");
          flag(!!sh.rotating && net > 360 && !st.collectiveRotating, "Revezamento acima de 6h sem ACT/CCT (art. 7º)");
          flag(is12x36 && (gross !== 720 || rest < 2160 || cycle !== 0), "Alternância 12x36 irregular");
          flag(day.extra > 0.001, "Horas extras / banco a revisar", "warning");
          flag(indemnified, "Intervalo indenizado: conferir pagamento", "warning");
          flag(sh.paidBreak && !indemnified, "Intervalo computado: revisar fundamento", "warning");
        }
        flag(gross === 0, "Turno sem duração");
        flag(age < 18 && night > 0, "Menor em trabalho noturno");
        flag(age < 18 && day.extra > 0.001, "Menor com horas extras");
        flag(last7().filter((d) => d.code === "T").length >= 6, "Sete dias consecutivos");
        flag(holidays.has(key) && !is12x36, "Trabalho em feriado: pagar em dobro ou folga na semana (art. 5º §6º)", "warning");
        if (date.getDay() === 0) {
          const sundaysOff = (weeks: number) => personal.filter((d) => d.date >= ymd(addDays(date, -weeks * 7 + 1)) && parseDate(d.date).getDay() === 0 && d.code !== "T").length;
          if (st.activity === "comercio") flag(sundaysOff(3) === 0, "Sem domingo de folga em 3 semanas (comércio · art. 5º §4º)");
          else flag(sundaysOff(4) === 0, "Sem domingo de folga em 4 semanas (art. 5º §5º)", "warning");
          flag(person.sex === "Feminino" && st.womenSunday && sundaysOff(2) === 0, "Domingo quinzenal · art. 386");
        }
        previous = day; restDaysSincePrevious = 0;
      } else if (code === "F") restDaysSincePrevious++;

      // art. 4º §5º: férias não podem começar nos 2 dias que antecedem feriado ou repouso
      if (code === "FÉR" && person.vacationStart === key) {
        const next = [1, 2].map((k) => { const nk = ymd(addDays(date, k)); return holidays.has(nk) || baseCode(person, shift, nk, holidays, true).code === "F"; });
        flag(next.some(Boolean), "Férias iniciando nos 2 dias antes de feriado ou repouso (art. 4º §5º)");
      }
      personal.push(day);
    }

    // ---- repousos semanais (art. 4º): fecha cada semana no domingo ----
    const byWeek = new Map<string, DayResult[]>();
    for (const d of personal) byWeek.set(d.week, [...(byWeek.get(d.week) ?? []), d]);
    for (const [week, days] of byWeek) {
      if (days.length < 7) continue;
      if (days.some((d) => d.code === "FÉR" || d.code === "AF")) continue; // semana com férias/afastamento: proporcional
      const required = restsPerWeek(week);
      const transition = week < STAGE_42 && restsPerWeek(ymd(addDays(parseDate(week), 6))) === 2;
      const rests = days.filter((d) => d.code === "F").length;
      const sunday = days[6]!;
      if (st.collectiveRest && required === 2) continue; // conferido pela média mensal
      if (rests < required) sunday.alerts.push({ level: "danger", text: required === 2 ? "Menos de 2 repousos na semana (art. 4º)" : "Sem repouso semanal na semana" });
      else if (transition && rests < 2) sunday.alerts.push({ level: "warning", text: "Semana de 16/12: a partir desta data são 2 repousos" });
    }

    // ---- regime compensatório por ACT/CCT: média de 2 repousos no mês (art. 4º §3º e §4º) ----
    const inMonth = personal.filter((d) => d.date >= monthStart && d.date <= monthEnd);
    const lastDay = inMonth[inMonth.length - 1];
    const absent = inMonth.some((d) => d.code === "FÉR" || d.code === "AF");
    if (st.collectiveRest && lastDay && !absent && restsPerWeek(monthEnd) === 2) {
      const minimum = monthlyRestMinimum(month);
      const given = inMonth.filter((d) => d.code === "F").length;
      if (given < minimum) lastDay.alerts.push({ level: "danger", text: `Repousos no mês abaixo da média: ${given} de ${minimum} (art. 4º §4º)` });
    }

    // ---- média mensal (art. 3º); no 12x36 o excesso vira hora extra (art. 8º) ----
    if (lastDay && !exempt) {
      const monthLimit = inMonth.reduce((s, d) => s + dayWeeklyLimit(d.date, st, shift) * 60 / 7, 0);
      const monthLegal = inMonth.reduce((s, d) => s + d.legal, 0);
      if (is12x36 && monthLegal > monthLimit + 0.001) {
        const extra = monthLegal - monthLimit;
        const target = [...inMonth].reverse().find((d) => d.code === "T") ?? lastDay;
        target.monthlyExtra = extra; target.extra += extra;
        target.alerts.push({ level: "warning", text: `Média mensal do 12x36 acima do limite: ${hours(extra)} extras ou compensação (art. 8º)` });
      }
    }

    for (const d of personal) if (includeContext || (d.date >= monthStart && d.date <= monthEnd)) result.push(d);
  }
  return result;
}

export function employeeTotals(rows: DayResult[], employees: Employee[], settings: Settings = defaultSettings) {
  return employees.map((e) => {
    const ds = rows.filter((d) => d.employee.id === e.id);
    const sum = (f: (d: DayResult) => number) => ds.reduce((a, d) => a + f(d), 0);
    const days = ds.length || 1;
    const legal = sum((d) => d.legal);
    const salary = e.salary ?? 0;
    // valores por hora com o divisor vigente em cada data (Portaria, art. 10)
    const valued = (f: (d: DayResult) => number) => (salary ? sum((d) => (f(d) / 60) * (salary / d.divisor)) : 0);
    const overtimeValue = valued((d) => d.extra) * (1 + settings.overtimePremium / 100);
    const nightValue = valued((d) => d.reducedNight) * (settings.nightPremium / 100);
    const divisor = ds[ds.length - 1]?.divisor ?? 220;
    return {
      ...e,
      net: sum((d) => d.net), legal, extra: sum((d) => d.extra), night: sum((d) => d.reducedNight),
      /** média semanal no mês (art. 3º) e limite médio do mês, em minutos */
      weeklyAverage: (legal / days) * 7,
      weeklyLimitAverage: sum((d) => d.weekLimit) / days,
      worked: ds.filter((d) => d.code === "T").length,
      rests: ds.filter((d) => d.code === "F").length,
      sundays: ds.filter((d) => d.code === "T" && parseDate(d.date).getDay() === 0).length,
      danger: ds.filter((d) => d.alerts.some((a) => a.level === "danger")).length,
      warning: ds.filter((d) => d.alerts.some((a) => a.level === "warning")).length,
      divisor, hourlyRate: salary ? salary / divisor : 0,
      /** estimativas: hora extra com adicional, adicional noturno e reflexo de 1/6 no repouso (art. 11 §7º) */
      overtimeValue, nightValue, dsrReflex: overtimeValue / 6,
    };
  });
}

export function coverageAt(rows: DayResult[], date: string, hour: number) {
  const d = parseDate(date);
  const point = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 60000 + hour * 60;
  return rows.filter((r) => r.code === "T" && r.start <= point && point < r.end && !(r.interval > 0 && r.breakStart <= point && point < r.breakEnd)).length;
}
