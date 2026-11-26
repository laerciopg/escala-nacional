import { describe, it, expect } from "vitest";
import { buildPreview, guessMapping, isExcelFile, parseDateCell } from "@/lib/employee-import";
const grid=[["Matrícula","Nome","Setor","Admissão"],["10","Ana","Caixa","05/03/2024"],["10","Bia","Caixa",""],["","Caio","",""],["1","Dani","","2024-01-01"]];
describe("importação de funcionários",()=>{
 it("reconhece cabeçalhos em português",()=>{expect(guessMapping(grid[0]!)).toEqual({id:0,name:1,sector:2,admitted:3});});
 it("converte data brasileira",()=>{expect(parseDateCell("5/3/2024")).toBe("2024-03-05");});
 it("rejeita matrícula repetida na planilha, vazia ou já cadastrada",()=>{const r=buildPreview(grid,1,guessMapping(grid[0]!),[{id:"1"} as never],["D40"],"2026-11");expect(r.map(x=>!!x.employee)).toEqual([true,false,false,false]);expect(r[0]!.employee?.admitted).toBe("2024-03-05");expect(r[1]!.line).toBe(3);});
 it("aceita somente arquivos Excel",()=>{expect(isExcelFile("funcionarios.xlsx")).toBe(true);expect(isExcelFile("Modelo.XLS")).toBe(true);expect(isExcelFile("funcionarios.csv")).toBe(false);expect(isExcelFile("lista.txt")).toBe(false);});
});
