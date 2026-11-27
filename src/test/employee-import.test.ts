import { describe, it, expect } from "vitest";
import { buildPreview, guessMapping, isExcelFile, parseDateCell } from "@/lib/employee-import";
const grid=[["Matrícula","Nome","Setor","Admissão"],["10","Ana","Caixa","05/03/2024"],["10","Bia","Caixa",""],["","Caio","",""],["1","Dani","","2024-01-01"]];
describe("importação de funcionários",()=>{
 it("reconhece cabeçalhos em português",()=>{expect(guessMapping(grid[0]!)).toEqual({id:0,name:1,sector:2,admitted:3});});
 it("converte data brasileira",()=>{expect(parseDateCell("5/3/2024")).toBe("2024-03-05");});
 it("rejeita matrícula repetida na planilha, vazia ou já cadastrada",()=>{const r=buildPreview(grid,1,guessMapping(grid[0]!),[{id:"1"} as never],["D40"],"2026-11");expect(r.map(x=>!!x.employee)).toEqual([true,false,false,false]);expect(r[0]!.employee?.admitted).toBe("2024-03-05");expect(r[1]!.line).toBe(3);});
 it("aceita somente arquivos Excel",()=>{expect(isExcelFile("funcionarios.xlsx")).toBe(true);expect(isExcelFile("Modelo.XLS")).toBe(true);expect(isExcelFile("funcionarios.csv")).toBe(false);expect(isExcelFile("lista.txt")).toBe(false);});
});

import { parseTimeRange, resolveShift, normalizeSex } from "@/lib/employee-import";
import { defaultShifts } from "@/lib/schedule-engine";
describe("importação: datas e jornadas como as planilhas reais", () => {
  it("aceita datas brasileiras com ano de 2 ou 4 dígitos, hífen, ponto e número do Excel", () => {
    expect(parseDateCell("15/03/1990")).toBe("1990-03-15");
    expect(parseDateCell("15/3/90")).toBe("1990-03-15");
    expect(parseDateCell("01/02/23")).toBe("2023-02-01");
    expect(parseDateCell("15-03-1990")).toBe("1990-03-15");
    expect(parseDateCell("15.03.1990")).toBe("1990-03-15");
    expect(parseDateCell("32857")).toBe("1989-12-15");
    expect(parseDateCell("32857.5")).toBe("1989-12-15");
    expect(parseDateCell("31/02/2020")).toBeNull();
  });
  it("lê horários escritos de vários jeitos", () => {
    expect(parseTimeRange("09 AS 18:00")).toEqual({ entry: "09:00", exit: "18:00" });
    expect(parseTimeRange("9h às 18h")).toEqual({ entry: "09:00", exit: "18:00" });
    expect(parseTimeRange("08:00-17:48")).toEqual({ entry: "08:00", exit: "17:48" });
    expect(parseTimeRange("19:00 a 07:00")).toEqual({ entry: "19:00", exit: "07:00" });
  });
  it("usa o turno existente com o mesmo horário ou cria um novo com intervalo da CLT", () => {
    expect(resolveShift("08:00 às 17:00", defaultShifts)?.id).toBe("D40");
    expect(resolveShift("d40", defaultShifts)?.id).toBe("D40");
    const r = resolveShift("09 AS 18:00", defaultShifts)!;
    expect(r.created).toMatchObject({ entry: "09:00", exit: "18:00", breakStart: "13:00", breakEnd: "14:00", weekly: 40, daily: 8, regime: "5x2" });
    expect(resolveShift("13 AS 18:00", defaultShifts)!.created).toMatchObject({ breakStart: "15:30", breakEnd: "15:45" });
    expect(resolveShift("11 AS 18:00", defaultShifts)!.created).toMatchObject({ breakStart: "14:00", breakEnd: "15:00", daily: 6 }); // 7h: 15 min daria 6h45, então 1h
    expect(resolveShift("comercial", defaultShifts)).toBeNull();
  });
  it("planilha com 'Jornada 09 AS 18:00' e datas importa e cria a jornada uma vez só", () => {
    const g = [["Matrícula", "Nome", "Jornada", "Sexo", "Nascimento", "Admissão"], ["17", "Sarah", "09 AS 18:00", "F", "15/3/90", "2024-02-01"], ["18", "Bárbara", "09 AS 18:00", "Feminino", "1990-01-05", "01/02/2024"]];
    const r = buildPreview(g, 1, guessMapping(g[0]!), [], defaultShifts, "2026-11");
    expect(r.every((x) => x.employee)).toBe(true);
    expect(r[0]!.employee).toMatchObject({ model: "H0900-1800", sex: "Feminino", birth: "1990-03-15" });
    expect(new Set(r.map((x) => x.newShift?.id)).size).toBe(1);
    expect(normalizeSex("M")).toBe("Masculino");
  });
});
describe("importação: início do ciclo", () => {
  it("5x2 importado trabalha de segunda a sexta, mesmo com admissão numa quarta", async () => {
    const { cycleStart } = await import("@/lib/employee-import");
    const d40 = defaultShifts.find((s) => s.id === "D40")!;
    expect(cycleStart("2023-02-01", d40)).toBe("2023-01-30");
    expect(cycleStart("2023-02-01", defaultShifts.find((s) => s.id === "P12"))).toBe("2023-02-01");
  });
});
