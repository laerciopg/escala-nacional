import { useMemo, useState } from "react";
import { Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useSchedule } from "./schedule-provider";
import { buildPreview, guessMapping, importFields, isExcelFile, type ImportField } from "@/lib/employee-import";

const MAX=5000;
const two=(n:number)=>String(n).padStart(2,"0");
function cellText(c:unknown):string{
  if(c instanceof Date){const d=new Date(c.getTime()+60*60*1000);if(d.getFullYear()<1900)return `${two(c.getHours())}:${two(c.getMinutes())}`;return `${d.getFullYear()}-${two(d.getMonth()+1)}-${two(d.getDate())}`;}
  if(typeof c==="number"){if(c>0&&c<1){const m=Math.round(c*1440);return `${two(Math.floor(m/60))}:${two(m%60)}`;}return String(c);}
  return String(c??"").trim();
}
async function downloadTemplate(){try{const XLSX=await import("xlsx");const wb=XLSX.utils.book_new();
const ws=XLSX.utils.aoa_to_sheet([["Matrícula","Nome","Cargo","Setor","Jornada","Sexo","Nascimento","Admissão","Status"],["1001","Maria Silva","Atendente","Recepção","08:00 às 17:00","F","10/05/1990","01/02/2023","Ativo"],["1002","João Souza","Auxiliar","Operação","D40","M","23/11/1988","15/08/2022","Ativo"]]);
ws["!cols"]=Array(9).fill({wch:16});XLSX.utils.book_append_sheet(wb,ws,"Funcionários");
const ins=XLSX.utils.aoa_to_sheet([["Instruções"],["Preencha uma linha por funcionário. Matrícula e Nome são obrigatórios."],["Apague as linhas de exemplo antes de importar."],["Datas no formato DD/MM/AAAA. Jornada: código do turno cadastrado (ex.: D40) ou o horário, como 08:00 às 17:00."],["Sexo: F ou M. Status: Ativo ou Inativo."]]);ins["!cols"]=[{wch:90}];XLSX.utils.book_append_sheet(wb,ins,"Instruções");
const buf=XLSX.write(wb,{bookType:"xlsx",type:"array"});const url=URL.createObjectURL(new Blob([buf],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
const a=document.createElement("a");a.href=url;a.download="modelo-importacao-funcionarios.xlsx";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch{toast.error("Não foi possível gerar a planilha modelo.");}}
async function readGrid(file:File):Promise<string[][]>{
  if(!isExcelFile(file.name))throw new Error("Envie um arquivo Excel (.xlsx)");
  const XLSX=await import("xlsx");const wb=XLSX.read(await file.arrayBuffer(),{cellDates:true});const ws=wb.Sheets[wb.SheetNames[0]??""];if(!ws)throw new Error("Planilha vazia");
  // valores brutos: datas viram AAAA-MM-DD e horas viram HH:MM, independentemente do formato da célula
  return XLSX.utils.sheet_to_json<unknown[]>(ws,{header:1,raw:true,defval:""}).map(r=>r.map(cellText));
}
export function EmployeeImport({onClose}:{onClose:()=>void}){
  const {data,month,update,saving}=useSchedule();const [grid,setGrid]=useState<string[][]|null>(null);const [map,setMap]=useState<Partial<Record<ImportField,number>>>({});
  const rows=useMemo(()=>grid?buildPreview(grid,1,map,data.employees,data.shifts,month):[],[grid,map,data,month]);
  const valid=rows.filter(r=>r.employee);const newShifts=[...new Map(valid.filter(r=>r.newShift).map(r=>[r.newShift!.id,r.newShift!])).values()];const headers=grid?.[0]??[];
  const load=async(f?:File)=>{if(!f)return;try{const g=await readGrid(f);if(g.length<2)throw new Error("Nenhuma linha encontrada");if(g.length>MAX+1)throw new Error(`Limite de ${MAX} funcionários por arquivo`);setGrid(g);setMap(guessMapping(g[0]!));}catch(e){toast.error(`Não foi possível ler o arquivo: ${(e as Error).message}`);}};
  const confirm=async()=>{if(await update({...data,shifts:[...data.shifts,...newShifts],employees:[...data.employees,...valid.map(r=>r.employee!)]})){toast.success(`${valid.length} funcionários importados${newShifts.length?`, ${newShifts.length} jornadas novas criadas`:""}${rows.length-valid.length?`, ${rows.length-valid.length} ignorados`:""}.`);onClose();}};
  return <section className="panel mb-6 p-5 space-y-4"><div className="flex justify-between items-center"><h2 className="font-semibold">Importar planilha de funcionários</h2><Button variant="ghost" size="icon" aria-label="Fechar" onClick={onClose}><X/></Button></div>
  <p className="subtle text-sm">Envie um arquivo Excel (.xlsx) com a primeira linha de títulos. Colunas aceitas: Matrícula, Nome, Cargo, Setor, Jornada, Sexo, Nascimento, Admissão e Status. Matrícula e Nome são obrigatórios. <button type="button" className="underline font-medium" onClick={()=>void downloadTemplate()}>Baixar planilha modelo em Excel</button></p>
  <label className="flex items-center gap-2 text-sm"><Upload size={16}/><input aria-label="Arquivo da planilha" type="file" accept=".xlsx,.xls" onChange={e=>void load(e.target.files?.[0])}/></label>
  {grid&&<><div className="grid gap-3 sm:grid-cols-3">{importFields.map(f=><label key={f.key} className="text-xs flex flex-col gap-1">{f.label}{f.required?" *":""}<select value={map[f.key]??""} onChange={e=>setMap({...map,[f.key]:e.target.value===""?undefined:Number(e.target.value)})}><option value="">— não importar —</option>{headers.map((h,i)=><option key={i} value={i}>{h||`Coluna ${i+1}`}</option>)}</select></label>)}</div>
  <p className="text-sm"><strong>{rows.length}</strong> linhas · <span className="badge badge-good">{valid.length} prontas</span> <span className="badge badge-warning">{rows.length-valid.length} com problema</span></p>
  {newShifts.length>0&&<div className="notice text-xs"><strong>{newShifts.length} {newShifts.length===1?"jornada nova será criada":"jornadas novas serão criadas"}</strong> a partir dos horários da planilha (5x2, com o intervalo mínimo da CLT): {newShifts.map(s=>`${s.entry} às ${s.exit}`).join(" · ")}. Confira em Modelos de turno depois de importar.{newShifts.length>=4&&" Se os horários deveriam ser iguais, confira a planilha: o Excel pode ter aumentado as horas ao arrastar a célula."}</div>}
  <div className="table-scroll max-h-80"><table className="data-table"><thead><tr><th>Linha</th><th>Matrícula</th><th>Nome</th><th>Setor</th><th>Jornada</th><th>Situação</th></tr></thead><tbody>{rows.slice(0,200).map(r=><tr key={r.line}><td>{r.line}</td><td>{r.employee?.id??(grid[r.line-1]?.[map.id??-1]??"")}</td><td>{r.employee?.name??(grid[r.line-1]?.[map.name??-1]??"")}</td><td>{r.employee?.sector}</td><td>{r.employee?.model}{r.newShift&&<span className="badge ml-1">nova</span>}</td><td>{r.errors.length?<span className="text-destructive text-xs">{r.errors.join("; ")}</span>:<span className="badge badge-good">OK</span>}</td></tr>)}</tbody></table></div>
  {rows.length>200&&<p className="subtle text-xs">Mostrando 200 de {rows.length} linhas.</p>}
  <div className="flex gap-2 justify-end"><Button variant="outline" onClick={onClose}>Cancelar</Button><Button disabled={!valid.length||saving} onClick={()=>void confirm()}>Importar {valid.length} funcionários</Button></div></>}
  </section>;
}
