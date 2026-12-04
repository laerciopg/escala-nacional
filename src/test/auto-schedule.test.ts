import { describe, it, expect } from "vitest";
import { generateSchedule, applyGenerated, clearGenerated } from "@/lib/auto-schedule";
import { calculateSchedule, defaultShifts, defaultSettings, type ScheduleData, type Employee } from "@/lib/schedule-engine";

const person = (id: string, extra: Partial<Employee> = {}): Employee => ({ id, name: `Pessoa ${id}`, role: "", sector: "Loja", model: "H0900", sex: "Feminino", birth: "1990-01-01", admitted: "2020-01-01", status: "Ativo", cycle: "2020-01-06", indemnified: false, ...extra });
const base = (employees: Employee[]): ScheduleData => ({
  employees,
  shifts: [...defaultShifts, { id: "H0900", name: "09 às 18", regime: "5x2", entry: "09:00", breakStart: "13:00", breakEnd: "14:00", exit: "18:00", workDays: 5, restDays: 2, weekly: 40, daily: 8, paidBreak: false, weekdays: [0, 1, 2, 3, 4, 5, 6] }],
  settings: { ...defaultSettings }, holidays: [{ date: "2027-01-01", name: "Confraternização" }], overrides: [],
});
const dangers = (d: ScheduleData, m: string) => calculateSchedule(d, m).filter((r) => r.alerts.some((a) => a.level === "danger"));

describe("Escala automática", () => {
  it("equipe marcada para trabalhar todos os dias fica sem infrações, com folga no fim de semana", () => {
    const data = base([person("1"), person("2"), person("3")]);
    expect(dangers(data, "2027-02").length).toBeGreaterThan(0); // antes: 7 dias por semana
    const r = generateSchedule(data, "2027-02");
    const after = applyGenerated(data, "2027-02", r);
    expect(dangers(after, "2027-02")).toHaveLength(0);
    const weekend = calculateSchedule(after, "2027-02").filter((x) => x.date === "2027-02-13" || x.date === "2027-02-14");
    expect(weekend.every((x) => x.code === "F")).toBe(true);
  });
  it("com cobertura mínima no sábado e domingo, faz rodízio sem infrações", () => {
    const data = base([1, 2, 3, 4, 5, 6].map((i) => person(String(i))));
    const cov = [{ sector: "", days: [2, 4, 4, 4, 4, 4, 2] }];
    const feb = applyGenerated(data, "2027-02", generateSchedule(data, "2027-02", cov)); // mês anterior também planejado
    const r = generateSchedule(feb, "2027-03", cov);
    const after = applyGenerated(feb, "2027-03", r);
    expect(dangers(after, "2027-03")).toHaveLength(0);
    expect(r.gaps).toHaveLength(0);
    const rows = calculateSchedule(after, "2027-03");
    for (const day of ["2027-03-06", "2027-03-07", "2027-03-13", "2027-03-14"]) expect(rows.filter((x) => x.date === day && x.code === "T").length).toBeGreaterThanOrEqual(2);
  });
  it("avisa quando não há gente suficiente", () => {
    const data = base([person("1"), person("2")]);
    const r = generateSchedule(data, "2027-03", [{ sector: "", days: [0, 3, 3, 3, 3, 3, 0] }]);
    expect(r.gaps.length).toBeGreaterThan(0);
    expect(dangers(applyGenerated(data, "2027-03", r), "2027-03")).toHaveLength(0);
  });
  it("respeita férias, feriado e dias que a pessoa pode trabalhar", () => {
    const data = base([person("1", { vacationStart: "2027-01-11", vacationEnd: "2027-01-20" }), person("2", { weekdays: [2, 3, 4, 5, 6] })]);
    const after = applyGenerated(data, "2027-01", generateSchedule(data, "2027-01"));
    const rows = calculateSchedule(after, "2027-01");
    expect(rows.find((x) => x.employee.id === "1" && x.date === "2027-01-12")!.code).toBe("FÉR");
    expect(rows.find((x) => x.employee.id === "1" && x.date === "2027-01-01")!.code).toBe("FE");
    expect(rows.filter((x) => x.employee.id === "2" && x.code === "T").every((x) => ![0, 1].includes(new Date(`${x.date}T12:00`).getDay()))).toBe(true);
    expect(dangers(after, "2027-01")).toHaveLength(0);
  });
  it("12x36 não é mexido e desfazer volta ao padrão", () => {
    const data = base([person("1"), person("2", { model: "P12", cycle: "2027-01-01" })]);
    const r = generateSchedule(data, "2027-01");
    expect(r.skipped.map((s) => s.id)).toEqual(["2"]);
    const after = applyGenerated(data, "2027-01", r);
    expect(clearGenerated(after, "2027-01").overrides).toHaveLength(0);
  });
  it("domingo trabalhado no comércio respeita o rodízio (folga a cada 3 semanas)", () => {
    const data = base([1, 2, 3].map((i) => person(String(i), { sex: "Masculino" })));
    data.settings.activity = "comercio";
    const after = applyGenerated(data, "2027-03", generateSchedule(data, "2027-03", [{ sector: "", days: [2, 1, 1, 1, 1, 1, 1] }]));
    expect(dangers(after, "2027-03")).toHaveLength(0);
  });
});

import { buildTemplates, peopleNeeded, assignTemplates, defaultHours, capacityCheck, suggestMinimums } from "@/lib/auto-schedule";
import { coverageAt } from "@/lib/schedule-engine";
describe("Escala pelo horário de funcionamento", () => {
  it("cria turnos de 8h com 1h de almoço para cobrir 08h às 18h", () => {
    const t = buildTemplates({ open: true, start: "08:00", end: "18:00", min: 1 });
    expect(t.some((x) => x.entry === "08:00" && x.exit === "17:00")).toBe(true);
    expect(t.some((x) => x.entry === "09:00" && x.exit === "18:00")).toBe(true);
    expect(t.every((x) => x.daily <= 8)).toBe(true);
    expect(peopleNeeded({ open: true, start: "08:00", end: "18:00", min: 1 })).toBe(2);
    expect(peopleNeeded({ open: true, start: "08:00", end: "12:00", min: 1 })).toBe(1);
  });
  it("almoços alternados mantêm gente na empresa o dia todo", () => {
    const r = assignTemplates({ open: true, start: "08:00", end: "18:00", min: 1 }, ["a", "b", "c"]);
    expect(r.gaps).toEqual([]);
  });
  it("6 pessoas, seg a sex 08h–18h e sábado 08h–12h: escala sem infrações e empresa sempre coberta", () => {
    const hours = defaultHours(); hours[6] = { open: true, start: "08:00", end: "12:00", min: 1 };
    const data = base([1, 2, 3, 4, 5, 6].map((i) => person(String(i), { weekdays: undefined })));
    const r = generateSchedule(data, "2027-03", [], hours);
    const after = applyGenerated(data, "2027-03", r, hours);
    expect(dangers(after, "2027-03")).toHaveLength(0);
    expect(r.hourGaps).toEqual([]);
    const rows = calculateSchedule(after, "2027-03", true);
    for (const day of ["2027-03-01", "2027-03-10", "2027-03-19"]) for (const h of [8, 10, 12, 13, 15, 17]) expect(coverageAt(rows, day, h + 0.25)).toBeGreaterThanOrEqual(1);
    expect(coverageAt(rows, "2027-03-06", 9)).toBeGreaterThanOrEqual(1); // sábado de manhã
    expect(coverageAt(rows, "2027-03-07", 9)).toBe(0); // domingo fechado
    expect(after.employees.every((e) => e.model === "AUTO-BASE")).toBe(true);
  });
  it("horário maior que a equipe: avisa antes e reparte a falta, sem deixar domingo aberto vazio", () => {
    const H = (start: string, end: string, min: number) => ({ open: true, start, end, min });
    const hours = [H("08:00", "12:00", 3), ...[1, 2, 3, 4, 5].map(() => H("08:00", "18:00", 5)), H("08:00", "18:00", 3)];
    const data = base([1, 2, 3, 4, 5, 6].map((i) => person(String(i), { sex: "Feminino", weekdays: i <= 2 ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6] })));
    const cap = capacityCheck(data, hours);
    expect(cap.ok).toBe(false);
    expect(cap.demand).toBeGreaterThan(cap.capacity);
    expect(cap.perDay[0]!.need).toBeGreaterThan(cap.perDay[0]!.avail); // domingo: só 2 podem
    const r = generateSchedule(data, "2027-03", [], hours);
    const after = applyGenerated(data, "2027-03", r, hours);
    expect(dangers(after, "2027-03")).toHaveLength(0);
    const rows = calculateSchedule(after, "2027-03", true);
    const sundays = ["2027-03-07", "2027-03-14", "2027-03-21", "2027-03-28"];
    const worked = sundays.map((d) => rows.filter((x) => x.date === d && x.code === "T").length);
    expect(worked.filter((n) => n > 0).length).toBeGreaterThanOrEqual(2); // domingos recebem gente
    for (const sat of ["2027-03-06", "2027-03-13", "2027-03-20", "2027-03-27"]) expect(rows.filter((x) => x.date === sat && x.code === "T").length).toBeGreaterThanOrEqual(2);
  });
  it("horário que cabe na equipe passa na conferência", () => {
    const hours = defaultHours();
    const data = base([1, 2, 3].map((i) => person(String(i), { weekdays: undefined })));
    expect(capacityCheck(data, hours).ok).toBe(true);
  });
  it("sugere o mínimo de pessoas pelo tamanho da equipe, e a escala sugerida não tem falta", () => {
    const hours = defaultHours(); hours[6] = { open: true, start: "08:00", end: "12:00", min: 9 };
    const data = base([1, 2, 3, 4, 5, 6].map((i) => person(String(i), { weekdays: undefined })));
    const sug = suggestMinimums(data, hours)!;
    expect(sug).not.toBeNull();
    expect(capacityCheck(data, sug).ok).toBe(true);
    expect(sug[1]!.min).toBeGreaterThanOrEqual(2);
    expect(sug[0]!.open).toBe(false);
    const r = generateSchedule(data, "2027-03", [], sug);
    expect(dangers(applyGenerated(data, "2027-03", r, sug), "2027-03")).toHaveLength(0);
    expect(r.hourGaps).toEqual([]);
  });
  it("sem gente nem para 1 por vez, não sugere", () => {
    const hours = [0, 1, 2, 3, 4, 5, 6].map(() => ({ open: true, start: "06:00", end: "23:00", min: 1 }));
    expect(suggestMinimums(base([person("1", { weekdays: undefined })]), hours)).toBeNull();
  });
  it("setores que trabalham juntos: todo dia com Administrativo tem Financeiro", () => {
    const hours = defaultHours(); hours[6] = { open: true, start: "08:00", end: "12:00", min: 1 };
    const emps = [1, 2, 3, 4].map((i) => person(`a${i}`, { sector: "Administrativo", weekdays: undefined })).concat([1, 2].map((i) => person(`f${i}`, { sector: "Financeiro", weekdays: undefined })));
    const data = { ...base(emps), settings: { ...defaultSettings, sectorLinks: [{ when: "Administrativo", also: "Financeiro" }] } };
    const r = generateSchedule(data, "2027-03", [], hours);
    expect(r.linkGaps).toEqual([]);
    const after = applyGenerated(data, "2027-03", r, hours);
    expect(dangers(after, "2027-03")).toHaveLength(0);
    const rows = calculateSchedule(after, "2027-03");
    for (const d of [...new Set(rows.map((x) => x.date))]) {
      const w = rows.filter((x) => x.date === d && x.code === "T");
      if (w.some((x) => x.employee.sector === "Administrativo")) expect(w.some((x) => x.employee.sector === "Financeiro"), d).toBe(true);
    }
    // sem a regra, o Financeiro às vezes fica de fora
    const free = generateSchedule(base(emps), "2027-03", [], hours);
    expect(free.linkGaps).toEqual([]);
  });
  it("setor dependente com 1 pessoa só e 6 dias abertos: avisa os dias sem o par", () => {
    const hours = defaultHours(); hours[6] = { open: true, start: "08:00", end: "12:00", min: 1 };
    const emps = [1, 2, 3].map((i) => person(`a${i}`, { sector: "Administrativo", weekdays: undefined })).concat([person("f1", { sector: "Financeiro", weekdays: undefined })]);
    const data = { ...base(emps), settings: { ...defaultSettings, sectorLinks: [{ when: "Administrativo", also: "Financeiro" }] } };
    const r = generateSchedule(data, "2027-03", [], hours);
    expect(r.linkGaps!.length).toBeGreaterThan(0);
    expect(r.linkGaps![0]).toMatchObject({ when: "Administrativo", also: "Financeiro" });
  });
});
