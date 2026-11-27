import { useMemo, useState } from "react";
import { Sparkles, Check, TriangleAlert, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useSchedule } from "./schedule-provider";
import { monthLabel } from "./app-shell";
import { applyGenerated, generateSchedule, type AutoResult, type CoverageRow } from "@/lib/auto-schedule";
import { calculateSchedule, parseDate, WEEKDAY_SHORT } from "@/lib/schedule-engine";

const ORDER = [1, 2, 3, 4, 5, 6, 0];
const fmtDay = (d: string) => `${WEEKDAY_SHORT[parseDate(d).getDay()]} ${d.slice(8)}`;

/** Janela da escala automática: cobertura mínima → prévia → aplicar. */
export function AutoScheduleDialog({ onClose }: { onClose: () => void }) {
  const { data, month, update, saving } = useSchedule();
  const sectors = useMemo(() => [...new Set(data.employees.map((e) => e.sector).filter(Boolean))], [data.employees]);
  const [rows, setRows] = useState<CoverageRow[]>(() => data.settings.coverage?.length ? data.settings.coverage : [{ sector: "", days: [0, 0, 0, 0, 0, 0, 0] }]);
  const [result, setResult] = useState<AutoResult | null>(null);
  const preview = useMemo(() => {
    if (!result) return null;
    const next = applyGenerated(data, month, result);
    const calc = calculateSchedule(next, month);
    const reasons = new Map<string, Set<string>>();
    for (const r of calc) for (const a of r.alerts) if (a.level === "danger") { if (!reasons.has(a.text)) reasons.set(a.text, new Set()); reasons.get(a.text)!.add(r.employee.name.split(" ")[0]!); }
    return { next, reasons: [...reasons].map(([text, names]) => ({ text, names: [...names] })), danger: calc.filter((r) => r.alerts.some((a) => a.level === "danger")).length, warning: calc.filter((r) => r.alerts.some((a) => a.level === "warning")).length };
  }, [result, data, month]);

  const setCell = (ri: number, wd: number, v: number) => { setResult(null); setRows(rows.map((r, i) => (i === ri ? { ...r, days: r.days.map((x, j) => (j === wd ? Math.max(0, v) : x)) } : r))); };
  const apply = async () => {
    if (!preview) return;
    if (await update({ ...preview.next, settings: { ...preview.next.settings, coverage: rows } })) { toast.success(`Escala de ${monthLabel(month)} gerada.`); onClose(); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogTitle className="flex items-center gap-2"><Sparkles size={18} className="text-[var(--gold)]" />Gerar escala automática · {monthLabel(month)}</DialogTitle>
        <DialogDescription>O sistema distribui os dias de trabalho e as folgas de cada pessoa dentro da lei: 2 folgas por semana, rodízio de domingos, no máximo 6 dias seguidos, férias e feriados. A 12x36 continua com a alternância própria.</DialogDescription>

        <div className="space-y-3">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <div><div className="font-semibold text-sm">Quantas pessoas vocês precisam trabalhando por dia?</div><div className="subtle text-xs">Deixe 0 onde não há mínimo. Sem mínimo, as folgas caem no sábado e no domingo.</div></div>
            {sectors.length > 1 && <Button variant="outline" size="sm" onClick={() => setRows([...rows, { sector: sectors.find((s) => !rows.some((r) => r.sector === s)) ?? sectors[0]!, days: [0, 0, 0, 0, 0, 0, 0] }])}><Plus />Mínimo por setor</Button>}
          </div>
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Quem</th>{ORDER.map((d) => <th key={d} className="text-center">{WEEKDAY_SHORT[d]}</th>)}<th /></tr></thead>
            <tbody>{rows.map((r, ri) => <tr key={ri}>
              <td>{ri === 0 && !r.sector ? <span className="font-medium">Toda a equipe</span> : <select aria-label="Setor" value={r.sector} onChange={(e) => { setResult(null); setRows(rows.map((x, i) => (i === ri ? { ...x, sector: e.target.value } : x))); }}><option value="">Toda a equipe</option>{sectors.map((s) => <option key={s}>{s}</option>)}</select>}</td>
              {ORDER.map((d) => <td key={d} className="text-center"><input aria-label={`${r.sector || "Equipe"} ${WEEKDAY_SHORT[d]}`} type="number" min={0} max={999} value={r.days[d] ?? 0} onChange={(e) => setCell(ri, d, Number(e.target.value))} className="w-14 text-center border rounded-md py-1.5" /></td>)}
              <td>{ri > 0 && <Button variant="ghost" size="icon" title="Remover" onClick={() => { setResult(null); setRows(rows.filter((_, i) => i !== ri)); }}><Trash2 size={14} /></Button>}</td>
            </tr>)}</tbody>
          </table></div>
        </div>

        {!result && <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancelar</Button><Button onClick={() => setResult(generateSchedule(data, month, rows.filter((r) => r.days.some((x) => x > 0))))}><Sparkles />Gerar prévia</Button></div>}

        {result && preview && <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {preview.danger === 0 ? <span className="badge badge-good"><Check size={12} />Nenhuma infração</span> : <span className="badge badge-danger"><TriangleAlert size={12} />{preview.danger} dias com infração</span>}
            {preview.warning > 0 && <span className="badge badge-warning">{preview.warning} dias para revisar</span>}
            {result.gaps.length > 0 ? <span className="badge badge-warning">{result.gaps.length} dias abaixo do mínimo</span> : rows.some((r) => r.days.some((x) => x > 0)) && <span className="badge badge-good">Cobertura atendida</span>}
          </div>
          {preview.reasons.length > 0 && <div className="notice !mt-0" style={{ borderLeftColor: "var(--destructive)", background: "var(--danger-soft)", color: "var(--destructive)" }}>
            <strong>O que causa as infrações</strong> (não depende da distribuição de folgas, e sim do cadastro):
            <ul className="list-disc pl-5 mt-1">{preview.reasons.map((r) => <li key={r.text}>{r.text}: {r.names.join(", ")}{r.text === "Intervalo insuficiente" ? " — o turno tem mais de 6h e intervalo menor que 1h. Corrija o horário em Modelos de turno." : ""}</li>)}</ul>
          </div>}
          {result.gaps.length > 0 && <div className="notice !mt-0">Faltou gente em: {result.gaps.slice(0, 12).map((g) => `${fmtDay(g.date)}${g.sector ? ` (${g.sector})` : ""}: ${g.have} de ${g.need}`).join(" · ")}{result.gaps.length > 12 ? " …" : ""}. Isso acontece quando poucas pessoas podem trabalhar nesse dia (veja os dias marcados no cadastro de cada uma), quando a lei impede (mulheres não podem trabalhar 2 domingos seguidos; 2 folgas por semana) ou em feriados. Para cobrir, libere mais pessoas para esses dias ou reduza o mínimo.</div>}
          <div className="table-scroll max-h-72"><table className="data-table">
            <thead><tr><th>Funcionário</th><th>Dias de trabalho</th><th>Folgas</th><th>Dias de folga</th></tr></thead>
            <tbody>{result.people.map((p) => <tr key={p.id}><td className="font-medium">{p.name}</td><td>{p.worked}</td><td>{p.rests}</td><td className="text-xs whitespace-normal">{p.restDays.map(fmtDay).join(", ")}</td></tr>)}
              {result.skipped.map((p) => <tr key={p.id}><td className="font-medium">{p.name}</td><td colSpan={3} className="subtle text-xs">Mantido: {p.reason}</td></tr>)}</tbody>
          </table></div>
          <p className="subtle text-xs">Ajustes manuais deste mês das pessoas acima serão substituídos. Depois de aplicar, você ainda pode mudar qualquer dia clicando nele.</p>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setResult(null)}>Voltar</Button><Button disabled={saving} onClick={() => void apply()}><Check />Aplicar escala</Button></div>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
