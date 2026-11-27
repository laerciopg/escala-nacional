import { describe, it, expect } from "vitest";
import { calculateSchedule, demoData, coverageAt, legalWeeklyLimit, hourDivisor, monthlyRestMinimum, employeeTotals, type ScheduleData } from "@/lib/schedule-engine";

const scenario = (id: string) => { const data = demoData(); data.employees = data.employees.filter((e) => e.model === id).slice(0, 1); data.overrides = []; return data; };
const run = (data: ScheduleData, month = "2026-11", ctx = false) => calculateSchedule(data, month, ctx);
const firstWorked = (data: ScheduleData, month = "2026-11") => run(data, month).find((d) => d.code === "T");
const has = (data: ScheduleData, text: string, month = "2026-11") => run(data, month).some((d) => d.alerts.some((a) => a.text.startsWith(text)));
const shift = (data: ScheduleData, id: string) => data.shifts.find((s) => s.id === id)!;

describe("Regras de jornada (CLT)", () => {
  it("6h exclui intervalo de 15min: 07–13:15 = 360min", () => { const d = firstWorked(scenario("S6")); expect(d?.gross).toBe(375); expect(d?.interval).toBe(15); expect(d?.net).toBe(360); });
  it("12x36 observado: 12h menos 1h = 11h", () => expect(firstWorked(scenario("P12"))?.net).toBe(660));
  it("12x36 indenizado não desconta intervalo", () => { const data = scenario("N12"); data.employees[0]!.indemnified = true; expect(firstWorked(data)?.net).toBe(720); });
  it("noturno atravessa a meia-noite e usa 52min30s", () => { const d = firstWorked(scenario("N12")); expect(d?.night).toBe(360); expect(d?.reducedNight).toBeCloseTo((360 * 60) / 52.5); });
  it("pausa de 30min em jornada > 6h exige ACT/CCT", () => { const data = scenario("D40"); shift(data, "D40").breakEnd = "12:30"; expect(has(data, "Intervalo insuficiente")).toBe(true); data.settings.collective = true; expect(has(data, "Intervalo insuficiente")).toBe(false); });
  it("mais de 2h extras por dia gera alerta", () => { const data = scenario("D40"); shift(data, "D40").exit = "20:00"; expect(has(data, "Extras acima de 2h/dia")).toBe(true); });
  it("descanso menor que 11h é irregular", () => { const data = scenario("D40"); shift(data, "D40").exit = "23:00"; expect(has(data, "Descanso inferior a 11h")).toBe(true); });
  it("plantões seguidos quebram o 12x36", () => { const data = scenario("P12"); data.overrides = [{ employee: data.employees[0]!.id, date: "2026-11-02", code: "T" }]; expect(run(data).find((d) => d.date === "2026-11-02")?.alerts.some((a) => a.text === "Alternância 12x36 irregular")).toBe(true); });
  it("menor de 18 não pode noturno nem extras", () => { const d = firstWorked(scenario("ERRO")); expect(d?.alerts.some((a) => a.text === "Menor em trabalho noturno")).toBe(true); expect(d?.alerts.some((a) => a.text === "Menor com horas extras")).toBe(true); });
  it("excesso semanal não duplica a extra diária (44h em nov/2026)", () => { const data = scenario("D42"); const s = shift(data, "D42"); s.exit = "16:00"; s.daily = 8; s.weekly = 44; const rows = run(data).filter((d) => d.week === "2026-11-23"); expect(rows.reduce((n, d) => n + d.extra, 0)).toBeCloseTo(240); });
  it("ajuste manual prevalece e fevereiro tem 28 dias", () => { const data = scenario("D40"); data.overrides = [{ employee: data.employees[0]!.id, date: "2026-11-03", code: "AF" }]; expect(run(data).find((d) => d.date === "2026-11-03")?.code).toBe("AF"); expect(new Set(run(data, "2027-02").map((d) => d.date)).size).toBe(28); });
  it("cobertura noturna considera o dia anterior e exclui a pausa", () => { const rows = run(scenario("N12"), "2026-11", true); expect(coverageAt(rows, "2026-11-03", 2)).toBe(1); expect(coverageAt(rows, "2026-11-03", 0)).toBe(0); });
  it("sete dias seguidos gera alerta", () => { const data = scenario("D40"); const s = shift(data, "D40"); s.workDays = 7; s.restDays = 0; s.weekdays = [0, 1, 2, 3, 4, 5, 6]; data.holidays = []; expect(has(data, "Sete dias consecutivos")).toBe(true); });
});

describe("Portaria MTE nº 2.041/2026", () => {
  it("limite semanal e divisor mudam nas datas do art. 16 e art. 10", () => {
    expect([legalWeeklyLimit("2026-12-15"), legalWeeklyLimit("2026-12-16"), legalWeeklyLimit("2027-12-15"), legalWeeklyLimit("2027-12-16")]).toEqual([44, 42, 42, 40]);
    expect([hourDivisor("2026-12-01"), hourDivisor("2027-01-10"), hourDivisor("2028-01-10")]).toEqual([220, 210, 200]);
  });
  it("44h semanais deixam de valer depois de 16/12/2026", () => {
    const data = scenario("D42"); const s = shift(data, "D42"); s.exit = "16:20"; s.weekly = 44; s.daily = 8; data.settings.weekly = 44;
    const week = (w: string, m: string) => run(data, m).filter((d) => d.week === w).reduce((n, d) => n + d.weeklyExtra, 0);
    expect(week("2026-11-16", "2026-11")).toBe(0);
    expect(week("2027-01-11", "2027-01")).toBeGreaterThan(0);
  });
  it("6x1 sem ACT/CCT: menos de 2 repousos na semana", () => { const data = scenario("D42"); expect(has(data, "Menos de 2 repousos", "2027-01")).toBe(true); expect(has(data, "Menos de 2 repousos", "2026-11")).toBe(false); });
  it("5x2 cumpre 2 repousos", () => expect(has(scenario("D40"), "Menos de 2 repousos", "2027-01")).toBe(false));
  it("com ACT/CCT vale a média mensal: ⌈2 × dias ÷ 7⌉", () => {
    expect(monthlyRestMinimum("2027-01")).toBe(9);
    expect(monthlyRestMinimum("2027-02")).toBe(8);
    const data = scenario("D42"); data.settings.collectiveRest = true;
    expect(has(data, "Menos de 2 repousos", "2027-01")).toBe(false);
    expect(has(data, "Repousos no mês abaixo da média", "2027-01")).toBe(true);
    const ok = scenario("D40"); ok.settings.collectiveRest = true;
    expect(has(ok, "Repousos no mês abaixo da média", "2027-01")).toBe(false);
  });
  it("repouso de 24h soma-se às 11h de interjornada (art. 4º §2º)", () => {
    const data = scenario("D42"); const s = shift(data, "D42");
    s.entry = "23:30"; s.breakStart = "03:00"; s.breakEnd = "04:00"; s.exit = "13:00"; // domingo 13h → segunda 23h30 = 34h30
    expect(has(data, "Repouso de 24h + 11h")).toBe(true);
    s.exit = "12:00"; // 35h30
    expect(has(data, "Repouso de 24h + 11h")).toBe(false);
  });
  it("comércio exige domingo a cada 3 semanas; atividade geral só alerta em 4", () => {
    const data = scenario("D40"); const s = shift(data, "D40"); s.workDays = 7; s.restDays = 0; s.weekdays = [0, 1, 2, 3, 4, 5, 6]; data.holidays = [];
    data.settings.activity = "comercio";
    expect(run(data).some((d) => d.alerts.some((a) => a.level === "danger" && a.text.startsWith("Sem domingo de folga em 3")))).toBe(true);
    data.settings.activity = "geral";
    expect(run(data).some((d) => d.alerts.some((a) => a.level === "warning" && a.text.startsWith("Sem domingo de folga em 4")))).toBe(true);
  });
  it("férias não podem começar nos 2 dias antes do repouso (art. 4º §5º)", () => {
    const data = scenario("D40"); const e = data.employees[0]!;
    e.vacationStart = "2027-01-08"; e.vacationEnd = "2027-01-20"; // sexta → sábado é repouso
    expect(has(data, "Férias iniciando", "2027-01")).toBe(true);
    e.vacationStart = "2027-01-11"; // segunda
    expect(has(data, "Férias iniciando", "2027-01")).toBe(false);
  });
  it("turno de revezamento acima de 6h exige ACT/CCT (art. 7º)", () => {
    const data = scenario("TR6"); shift(data, "TR6").exit = "21:15";
    expect(has(data, "Revezamento acima de 6h")).toBe(true);
    data.settings.collectiveRotating = true;
    expect(has(data, "Revezamento acima de 6h")).toBe(false);
  });
  it("12x36 com intervalo indenizado passa da média de 42h no mês (art. 8º)", () => {
    const data = scenario("P12"); data.employees[0]!.indemnified = true; data.employees[0]!.cycle = "2027-01-01"; // 16 plantões de 12h = 192h > 186h
    const rows = run(data, "2027-01"); const extra = rows.reduce((n, d) => n + d.monthlyExtra, 0);
    expect(extra).toBeGreaterThan(0);
    expect(rows.some((d) => d.alerts.some((a) => a.text.startsWith("Média mensal do 12x36")))).toBe(true);
  });
  it("hipersuficiente não tem controle de jornada, mas mantém 2 repousos (art. 9º)", () => {
    const data = scenario("D42"); data.employees[0]!.highEarner = true; shift(data, "D42").exit = "20:00";
    const rows = run(data, "2027-01");
    expect(rows.reduce((n, d) => n + d.extra, 0)).toBe(0);
    expect(rows.some((d) => d.alerts.some((a) => a.text.startsWith("Menos de 2 repousos")))).toBe(true);
  });
  it("estimativa por hora usa o divisor de cada data", () => {
    const data = scenario("D40"); data.employees[0]!.salary = 4200;
    const t = employeeTotals(run(data, "2027-01"), data.employees, data.settings)[0]!;
    expect(t.divisor).toBe(210); expect(t.hourlyRate).toBeCloseTo(20);
  });
  it("feriado trabalhado pede pagamento em dobro ou folga", () => {
    const data = scenario("D40"); data.overrides = [{ employee: data.employees[0]!.id, date: "2026-11-20", code: "T" }];
    expect(has(data, "Trabalho em feriado")).toBe(true);
  });
});

describe("Dias da semana trabalhados", () => {
  it("turno de terça a sábado folga domingo e segunda", () => {
    const data = scenario("D40"); shift(data, "D40").weekdays = [2, 3, 4, 5, 6]; data.holidays = [];
    const rows = run(data, "2027-01");
    const byDay = (d: string) => rows.find((r) => r.date === d)!.code;
    expect([byDay("2027-01-04"), byDay("2027-01-05"), byDay("2027-01-09"), byDay("2027-01-10")]).toEqual(["F", "T", "T", "F"]); // seg, ter, sáb, dom
  });
  it("funcionário com dias próprios sobrepõe os do turno, sem depender do início do ciclo", () => {
    const data = scenario("D40"); data.holidays = []; const e = data.employees[0]!;
    e.weekdays = [0, 1, 2, 3, 4]; e.cycle = "2030-01-01"; // ciclo no futuro não importa
    const rows = run(data, "2027-01");
    expect(rows.find((r) => r.date === "2027-01-10")!.code).toBe("T"); // domingo
    expect(rows.find((r) => r.date === "2027-01-08")!.code).toBe("F"); // sexta
  });
  it("turnos 5x2 antigos sem dias marcados passam a ser de segunda a sexta", async () => {
    const { normalizeData } = await import("@/lib/schedule-engine");
    const data = scenario("D40"); delete shift(data, "D40").weekdays;
    expect(normalizeData(data).shifts.find((s) => s.id === "D40")!.weekdays).toEqual([1, 2, 3, 4, 5]);
  });
});
