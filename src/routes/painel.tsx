import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { FolderOpen, TriangleAlert, Check } from "lucide-react";
import { AppShell, PageHeading, monthLabel } from "@/components/app-shell";
import { useSchedule } from "@/components/schedule-provider";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { calculateSchedule, hours, normalizeData, type ScheduleData } from "@/lib/schedule-engine";
import { pageHead } from "@/lib/page-head";

export const Route = createFileRoute("/painel")({ head: () => pageHead("Painel do escritório", "Situação das escalas de todos os clientes no mês."), component: OfficePanel });

interface Line { id: number; name: string; active: boolean; employees: number; dangerDays: number; warningDays: number; extra: number; top: string; updatedAt: string | null; updatedBy: string | null; error?: string }
const fmt = (s: string | null) => (s ? new Date(`${s.replace(" ", "T")}Z`).toLocaleDateString("pt-BR") : "—");

function OfficePanel() {
  const { user, companies, month, selectCompany } = useSchedule();
  const navigate = useNavigate();
  const [lines, setLines] = useState<Line[] | null>(null);
  useEffect(() => {
    let alive = true;
    setLines(null);
    Promise.all(companies.map(async (c): Promise<Line> => {
      try {
        const w = await api<{ data: ScheduleData | null; updatedAt: string | null; updatedBy: string | null }>(`/companies/${c.id}/schedule`);
        const rows = w.data ? calculateSchedule(normalizeData(w.data), month) : [];
        const counts = new Map<string, number>();
        for (const r of rows) for (const a of r.alerts) if (a.level === "danger") counts.set(a.text, (counts.get(a.text) ?? 0) + 1);
        const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
        return { id: c.id, name: c.name, active: c.active, employees: w.data?.employees.length ?? 0, dangerDays: rows.filter((r) => r.alerts.some((a) => a.level === "danger")).length, warningDays: rows.filter((r) => r.alerts.some((a) => a.level === "warning")).length, extra: rows.reduce((s, r) => s + r.extra, 0), top: top ? `${top[0]} (${top[1]})` : "", updatedAt: w.updatedAt, updatedBy: w.updatedBy };
      } catch (e) { return { id: c.id, name: c.name, active: c.active, employees: 0, dangerDays: 0, warningDays: 0, extra: 0, top: "", updatedAt: null, updatedBy: null, error: e instanceof Error ? e.message : "Erro" }; }
    })).then((r) => { if (alive) setLines(r.sort((a, b) => b.dangerDays - a.dangerDays || a.name.localeCompare(b.name))); });
    return () => { alive = false; };
  }, [companies, month]);
  if (!user?.office) return <AppShell><main className="page"><PageHeading title="Painel do escritório" description="Disponível apenas para a equipe do escritório." /></main></AppShell>;
  const open = (id: number, to: "/alertas" | "/dashboard") => { selectCompany(id); void navigate({ to }); };
  const total = (k: "employees" | "dangerDays") => (lines ?? []).reduce((s, l) => s + l[k], 0);
  return (
    <AppShell><main className="page">
      <PageHeading title="Painel do escritório" description={`Todos os clientes em ${monthLabel(month)}, com as empresas mais irregulares no topo.`} />
      <div className="metric-grid">
        <div className="metric"><div className="metric-label">Empresas</div><div className="metric-value">{companies.filter((c) => c.active).length}</div><div className="metric-note">{companies.filter((c) => !c.active).length} suspensas</div></div>
        <div className="metric"><div className="metric-label">Funcionários</div><div className="metric-value">{lines ? total("employees") : "…"}</div><div className="metric-note">Somando todos os clientes</div></div>
        <div className="metric"><div className="metric-label">Empresas com infração</div><div className="metric-value text-destructive">{lines ? lines.filter((l) => l.dangerDays > 0).length : "…"}</div><div className="metric-note">No mês exibido</div></div>
        <div className="metric"><div className="metric-label">Dias com infração</div><div className="metric-value text-destructive">{lines ? total("dangerDays") : "…"}</div><div className="metric-note">Pessoa × dia</div></div>
      </div>
      <div className="table-scroll mt-6"><table className="data-table">
        <thead><tr><th>Empresa</th><th>Funcionários</th><th>Dias com infração</th><th>Dias para revisar</th><th>Horas extras</th><th>Ocorrência mais comum</th><th>Última alteração</th><th></th></tr></thead>
        <tbody>
          {!lines && <tr><td colSpan={8} className="text-center py-8 text-muted-foreground">Calculando as escalas…</td></tr>}
          {lines?.map((l) => <tr key={l.id}>
            <td className="font-medium">{l.name}{!l.active && <span className="badge badge-warning ml-2">suspensa</span>}</td>
            <td>{l.employees}</td>
            <td>{l.dangerDays > 0 ? <span className="badge badge-danger"><TriangleAlert size={11} />{l.dangerDays}</span> : <span className="badge badge-good"><Check size={11} />0</span>}</td>
            <td>{l.warningDays}</td><td className={l.extra > 0 ? "text-warning" : ""}>{hours(l.extra)}</td>
            <td className="text-xs">{l.error ?? (l.top || (l.employees ? "—" : "Sem funcionários"))}</td>
            <td className="text-muted-foreground text-xs">{fmt(l.updatedAt)}{l.updatedBy ? ` · ${l.updatedBy}` : ""}</td>
            <td className="whitespace-nowrap"><Button size="sm" variant="outline" onClick={() => open(l.id, l.dangerDays ? "/alertas" : "/dashboard")}><FolderOpen size={14} />{l.dangerDays ? "Ver alertas" : "Abrir"}</Button></td>
          </tr>)}
          {lines?.length === 0 && <tr><td colSpan={8} className="text-center py-8 text-muted-foreground">Nenhuma empresa cadastrada.</td></tr>}
        </tbody>
      </table></div>
    </main></AppShell>
  );
}
