import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Save, Plus, Trash2, Scale } from "lucide-react";
import { AppShell, PageHeading } from "@/components/app-shell";
import { useSchedule } from "@/components/schedule-provider";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { pageHead } from "@/lib/page-head";
import { legalWeeklyLimit, hourDivisor, restsPerWeek, nationalHolidays, type Settings } from "@/lib/schedule-engine";
import { toast } from "sonner";

export const Route = createFileRoute("/parametros")({ head: () => pageHead("Parâmetros", "Limites de jornada, repousos, negociação coletiva, adicionais e feriados."), component: Parameters });

function Parameters() {
  const { data, month, canEdit, update, saving } = useSchedule();
  const [draft, setDraft] = useState<Settings | null>(null);
  const settings = draft ?? data.settings;
  const [holiday, setHoliday] = useState({ date: "", name: "" });
  const field = <K extends keyof Settings>(key: K, val: Settings[K]) => setDraft({ ...settings, [key]: val });
  const today = new Date().toISOString().slice(0, 10);
  const monthEnd = `${month}-28`;
  const num = (key: "weekly" | "daily" | "defaultBreak" | "nightPremium" | "overtimePremium", label: string, min: number, max: number, hint?: string) => (
    <div className="field" key={key}><label htmlFor={key}>{label}</label><Input type="number" min={min} max={max} id={key} value={settings[key]} disabled={!canEdit} onChange={(e) => field(key, Math.max(min, Math.min(max, Number(e.target.value))))} />{hint && <span className="subtle text-[11px]">{hint}</span>}</div>
  );
  const check = (key: "collective" | "collectiveRest" | "collectiveRotating" | "womenSunday", label: string) => (
    <label className="flex gap-2 items-start text-xs col-span-full" key={key}><input type="checkbox" className="mt-0.5" disabled={!canEdit} checked={settings[key]} onChange={(e) => field(key, e.target.checked)} />{label}</label>
  );
  const missing = nationalHolidays.filter((h) => !data.holidays.some((x) => x.date === h.date));
  return (
    <AppShell><main className="page">
      <PageHeading title="Parâmetros" description="Regras gerais da escala. Nenhuma convenção coletiva é presumida." action={canEdit ? <Button disabled={saving || !draft} onClick={async () => { if (await update({ ...data, settings: { ...settings, sundayWeeks: settings.activity === "comercio" ? 3 : 4 } })) { setDraft(null); toast.success("Parâmetros salvos."); } }}><Save />Salvar alterações</Button> : <span className="badge">Somente leitura</span>} />

      <section className="settings-section"><div><h2>Regra legal vigente</h2><p className="subtle">EC 141/2026 e Portaria MTE nº 2.041/2026, aplicadas automaticamente pela data de cada dia.</p></div>
        <div className="legal-stages">
          {[{ from: "até 15/12/2026", d: "2026-12-15" }, { from: "16/12/2026 a 15/12/2027", d: "2026-12-16" }, { from: "a partir de 16/12/2027", d: "2027-12-16" }].map((s, i) => {
            const active = i === (today < "2026-12-16" ? 0 : today < "2027-12-16" ? 1 : 2);
            return <div key={s.d} className={`legal-stage ${active ? "active" : ""}`}><div className="subtle text-[11px]">{s.from}</div><div className="text-lg font-semibold">{legalWeeklyLimit(s.d)}h semanais</div><div className="text-xs">{restsPerWeek(s.d)} {restsPerWeek(s.d) === 1 ? "repouso" : "repousos"} por semana · divisor {hourDivisor(s.d)}</div>{active && <span className="badge badge-good mt-2">Vigente hoje</span>}</div>;
          })}
          <p className="subtle text-xs col-span-full flex gap-2 items-center"><Scale size={14} />No mês exibido, o limite usado vai de {legalWeeklyLimit(`${month}-01`)}h a {legalWeeklyLimit(monthEnd)}h. Se a empresa adota limite menor por ACT/CCT ou contrato, informe abaixo.</p>
        </div>
      </section>

      <section className="settings-section"><div><h2>Jornada e intervalos</h2><p className="subtle">Limites próprios da empresa.</p></div>
        <div className="form-grid settings-form">
          {num("weekly", "Limite semanal próprio (h)", 1, 44, "O sistema usa o menor entre este e o legal.")}
          {num("daily", "Limite diário (h)", 1, 12)}
          {num("defaultBreak", "Intervalo padrão (min)", 0, 120)}
          <div className="field"><label>Atividade da empresa</label><select aria-label="Atividade da empresa" disabled={!canEdit} value={settings.activity} onChange={(e) => field("activity", e.target.value as Settings["activity"])}><option value="geral">Atividades em geral (domingo a cada 4 semanas, preferencial)</option><option value="comercio">Comércio (domingo a cada 3 semanas, obrigatório)</option></select></div>
          {check("womenSunday", "Domingo quinzenal para empregadas · art. 386 da CLT e art. 5º §3º da Portaria")}
        </div>
      </section>

      <section className="settings-section"><div><h2>Negociação coletiva (ACT/CCT)</h2><p className="subtle">Marque só o que estiver previsto no instrumento coletivo vigente.</p></div>
        <div className="form-grid settings-form">
          {check("collective", "Reduz o intervalo para 30 minutos em jornadas acima de 6h (art. 611-A, III, da CLT)")}
          {check("collectiveRest", "Regime compensatório de repousos: média de 2 por semana no mês, com no máximo 6 dias seguidos de trabalho (Portaria, art. 4º §3º e §4º). Permite a 6x1.")}
          {check("collectiveRotating", "Autoriza turno ininterrupto de revezamento acima de 6h (Portaria, art. 7º)")}
        </div>
      </section>

      <section className="settings-section"><div><h2>Adicionais para estimativas</h2><p className="subtle">Usados nos valores estimados dos Totais, para quem tem salário cadastrado.</p></div>
        <div className="form-grid settings-form">
          {num("overtimePremium", "Adicional de hora extra (%)", 50, 200, "Mínimo constitucional de 50%.")}
          {num("nightPremium", "Adicional noturno (%)", 20, 100, "Mínimo de 20% (urbano).")}
        </div>
      </section>

      <section className="settings-section"><div><h2>Feriados</h2><p className="subtle">Nacionais, estaduais e municipais.</p>{canEdit && missing.length > 0 && <Button variant="outline" size="sm" className="mt-3" disabled={saving} onClick={async () => { if (await update({ ...data, holidays: [...data.holidays, ...missing].sort((a, b) => a.date.localeCompare(b.date)) })) toast.success(`${missing.length} feriados nacionais incluídos.`); }}><Plus />Incluir feriados nacionais</Button>}</div>
        <div><div className="table-scroll max-h-96"><table className="data-table"><thead><tr><th>Data</th><th>Feriado</th><th></th></tr></thead><tbody>{[...data.holidays].sort((a, b) => a.date.localeCompare(b.date)).map((h) => <tr key={h.date}><td>{h.date.split("-").reverse().join("/")}</td><td>{h.name}</td><td>{canEdit && <Button size="icon" variant="ghost" title="Excluir feriado" disabled={saving} onClick={() => void update({ ...data, holidays: data.holidays.filter((a) => a.date !== h.date) })}><Trash2 /></Button>}</td></tr>)}</tbody></table></div>
          {canEdit && <form className="flex flex-wrap gap-2 mt-4" onSubmit={async (e) => { e.preventDefault(); if (data.holidays.some((h) => h.date === holiday.date)) { toast.error("Data já cadastrada."); return; } if (await update({ ...data, holidays: [...data.holidays, holiday] })) { setHoliday({ date: "", name: "" }); toast.success("Feriado incluído."); } }}><Input type="date" aria-label="Data do feriado" className="w-40" required value={holiday.date} onChange={(e) => setHoliday({ ...holiday, date: e.target.value })} /><Input placeholder="Nome do feriado" aria-label="Nome do feriado" className="flex-1 min-w-40" required value={holiday.name} onChange={(e) => setHoliday({ ...holiday, name: e.target.value })} /><Button disabled={saving}><Plus />Adicionar</Button></form>}
        </div>
      </section>
      <div className="notice">Acima de 6h: intervalo mínimo de 1h, ou 30 min com ACT/CCT. De 4h a 6h: 15 min. Extras: até 2h por dia. Entre jornadas: 11h, e cada repouso semanal de 24h soma-se a elas (Portaria, art. 4º §2º).</div>
    </main></AppShell>
  );
}
