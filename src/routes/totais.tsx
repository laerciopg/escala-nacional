import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Download, Printer } from "lucide-react";
import { AppShell, PageHeading } from "@/components/app-shell";
import { useSchedule } from "@/components/schedule-provider";
import { calculateSchedule, employeeTotals, hours, money, monthlyRestMinimum } from "@/lib/schedule-engine";
import { Button } from "@/components/ui/button";
import { pageHead } from "@/lib/page-head";

export const Route = createFileRoute("/totais")({ head: () => pageHead("Totais e relatórios", "Horas mensais, semanais, extras, noturnas, repousos e estimativas por funcionário e setor."), component: Totals });

function Totals() {
  const { data, month } = useSchedule();
  const [mode, setMode] = useState("pessoas");
  const rows = useMemo(() => calculateSchedule(data, month), [data, month]);
  const contextRows = useMemo(() => calculateSchedule(data, month, true), [data, month]);
  const totals = employeeTotals(rows, data.employees, data.settings);
  const minRests = monthlyRestMinimum(month);
  const sectors = [...new Set(data.employees.map((e) => e.sector))].map((sector) => {
    const ts = totals.filter((e) => e.sector === sector);
    const sum = (k: "net" | "extra" | "night" | "overtimeValue") => ts.reduce((s, t) => s + t[k], 0);
    return { name: sector, people: ts.length, net: sum("net"), extra: sum("extra"), night: sum("night"), value: sum("overtimeValue") };
  });
  const weeks = [...new Set(rows.map((d) => d.week))].sort();
  const anySalary = totals.some((t) => (t.salary ?? 0) > 0);
  const exportCsv = () => {
    const values = [["Matrícula", "Nome", "Setor", "Líquidas", "Jornada legal", "Média semanal", "Limite médio", "Extras", "Noturnas", "Domingos", "Repousos", "Salário-hora", "Valor extras (est.)", "Reflexo repouso (est.)", "Adicional noturno (est.)"],
      ...totals.map((t) => [t.id, t.name, t.sector, hours(t.net), hours(t.legal), hours(t.weeklyAverage), hours(t.weeklyLimitAverage), hours(t.extra), hours(t.night), t.sundays, t.rests, t.hourlyRate ? t.hourlyRate.toFixed(2).replace(".", ",") : "", t.overtimeValue ? t.overtimeValue.toFixed(2).replace(".", ",") : "", t.dsrReflex ? t.dsrReflex.toFixed(2).replace(".", ",") : "", t.nightValue ? t.nightValue.toFixed(2).replace(".", ",") : ""])];
    const csv = "﻿" + values.map((r) => r.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `totais-${month}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  return (
    <AppShell><main className="page">
      <PageHeading title="Totais e relatórios" description="Horas consolidadas, sem duplicar excessos diários e semanais." action={<div className="flex gap-2 no-print"><Button variant="outline" onClick={() => window.print()}><Printer />Imprimir</Button><Button onClick={exportCsv}><Download />Exportar CSV</Button></div>} />
      <div className="toolbar">{[["pessoas", "Por funcionário"], ["setores", "Por setor"], ["semanas", "Semanas"], ...(anySalary ? [["valores", "Estimativas em R$"]] : [])].map(([id, label]) => <Button key={id} variant={mode === id ? "default" : "outline"} size="sm" onClick={() => setMode(id ?? "pessoas")}>{label}</Button>)}</div>
      <div className="table-scroll"><table className="data-table">
        {mode === "pessoas" ? <>
          <thead><tr><th>Funcionário</th><th>Setor</th><th>Líquidas</th><th>Jornada legal</th><th title="Portaria, art. 3º">Média semanal no mês</th><th>Extras</th><th>Noturnas</th><th>Domingos</th><th title={`Mínimo pela média: ${minRests}`}>Repousos</th></tr></thead>
          <tbody>{totals.map((t) => <tr key={t.id}><td className="font-medium">{t.name}{t.highEarner && <span className="badge ml-2">art. 9º</span>}</td><td>{t.sector}</td><td>{hours(t.net)}</td><td>{hours(t.legal)}</td><td><span className={`badge ${t.weeklyAverage > t.weeklyLimitAverage + 0.5 && !t.highEarner ? "badge-warning" : ""}`}>{hours(t.weeklyAverage)} / {hours(t.weeklyLimitAverage)}</span></td><td className={t.extra > 0 ? "text-warning" : ""}>{hours(t.extra)}</td><td>{hours(t.night)}</td><td>{t.sundays}</td><td>{t.rests}</td></tr>)}</tbody>
        </> : mode === "setores" ? <>
          <thead><tr><th>Setor</th><th>Pessoas</th><th>Líquidas</th><th>Extras</th><th>Noturnas reduzidas</th>{anySalary && <th>Extras em R$ (est.)</th>}</tr></thead>
          <tbody>{sectors.map((s) => <tr key={s.name}><td className="font-medium">{s.name}</td><td>{s.people}</td><td>{hours(s.net)}</td><td>{hours(s.extra)}</td><td>{hours(s.night)}</td>{anySalary && <td>{s.value ? money(s.value) : "—"}</td>}</tr>)}</tbody>
        </> : mode === "semanas" ? <>
          <thead><tr><th>Funcionário</th>{weeks.map((w) => <th key={w}>Semana {w.slice(8)}/{w.slice(5, 7)}</th>)}</tr></thead>
          <tbody>{data.employees.map((e) => <tr key={e.id}><td className="font-medium">{e.name}</td>{weeks.map((w) => {
            const ds = contextRows.filter((r) => r.employee.id === e.id && r.week === w);
            const total = ds.reduce((s, d) => s + d.legal, 0); const limit = ds[0]?.weekLimit ?? 0; const rests = ds.filter((d) => d.code === "F").length;
            return <td key={w}><span className={`badge ${total > limit + 0.5 ? "badge-warning" : ""}`}>{hours(total)}</span><div className="text-[10px] text-muted-foreground mt-1">limite {hours(limit)} · {rests} rep.</div></td>;
          })}</tr>)}</tbody>
        </> : <>
          <thead><tr><th>Funcionário</th><th>Salário</th><th>Divisor</th><th>Salário-hora</th><th>Extras (h)</th><th>Extras em R$</th><th title="1/6 das extras · art. 11 §7º">Reflexo no repouso</th><th>Adicional noturno</th></tr></thead>
          <tbody>{totals.filter((t) => (t.salary ?? 0) > 0).map((t) => <tr key={t.id}><td className="font-medium">{t.name}</td><td>{money(t.salary ?? 0)}</td><td>{t.divisor}</td><td>{money(t.hourlyRate)}</td><td>{hours(t.extra)}</td><td>{money(t.overtimeValue)}</td><td>{money(t.dsrReflex)}</td><td>{money(t.nightValue)}</td></tr>)}</tbody>
        </>}
      </table></div>
      <div className="notice">Horas atribuídas à data de início do turno. Semanas vão de segunda a domingo (Portaria, art. 12 §4º) e incluem dias dos meses vizinhos. O limite semanal acompanha a data: 44h até 15/12/2026, 42h até 15/12/2027 e 40h depois; na semana da mudança vale a média dos dias. A média semanal do mês segue o art. 3º. Valores em R$ são estimativas com o divisor de cada data (220, 210 ou 200), sem DSR sobre outras parcelas, encargos ou reflexos em férias e 13º.</div>
    </main></AppShell>
  );
}
