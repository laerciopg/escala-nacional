import { useMemo, useState } from "react";
import { Sparkles, Check, TriangleAlert, Store, Wand2, Link2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useSchedule } from "./schedule-provider";
import { monthLabel } from "./app-shell";
import { applyGenerated, capacityCheck, defaultHours, suggestMinimums, generateSchedule, type AutoResult, type OperatingHours } from "@/lib/auto-schedule";
import { calculateSchedule, parseDate, WEEKDAY_SHORT } from "@/lib/schedule-engine";

const ORDER = [1, 2, 3, 4, 5, 6, 0];
const DAY_FULL = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const fmtDay = (d: string) => `${WEEKDAY_SHORT[parseDate(d).getDay()]} ${d.slice(8)}`;

/** Escala automática: horário de funcionamento → prévia → aplicar. */
export function AutoScheduleDialog({ onClose }: { onClose: () => void }) {
  const { data, month, update, saving } = useSchedule();
  // primeira vez: já abre com a sugestão do sistema para o tamanho da equipe
  const [hours, setHours] = useState<OperatingHours>(() => data.settings.operatingHours?.length === 7 ? data.settings.operatingHours : suggestMinimums(data, defaultHours()) ?? defaultHours());
  const suggest = () => {
    const s = suggestMinimums(data, hours);
    setResult(null);
    if (!s) { toast.error("Nem com 1 pessoa por vez a equipe cobre esse horário. Feche algum dia ou diminua o horário."); return; }
    setHours(s);
    toast.success("Pronto: o sistema colocou o máximo que a sua equipe consegue cobrir em cada dia.");
  };
  const [result, setResult] = useState<AutoResult | null>(null);
  type Link = { when: string; also: string };
  const [links, setLinks] = useState<Link[]>(() => data.settings.sectorLinks ?? []);
  const sectors = useMemo(() => [...new Set(data.employees.map((e) => e.sector?.trim()).filter(Boolean) as string[])].sort(), [data.employees]);
  const withLinks = useMemo(() => ({ ...data, settings: { ...data.settings, sectorLinks: links.filter((l) => l.when && l.also && l.when !== l.also) } }), [data, links]);
  const setLink = (i: number, patch: Partial<Link>) => { setResult(null); setLinks(links.map((l, j) => (j === i ? { ...l, ...patch } : l))); };
  const setDay = (d: number, patch: Partial<OperatingHours[number]>) => { setResult(null); setHours(hours.map((h, i) => (i === d ? { ...h, ...patch } : h))); };
  const cap = useMemo(() => capacityCheck(data, hours), [data, hours]);

  const preview = useMemo(() => {
    if (!result) return null;
    const next = applyGenerated(withLinks, month, result, hours);
    const calc = calculateSchedule(next, month);
    const reasons = new Map<string, Set<string>>();
    for (const r of calc) for (const a of r.alerts) if (a.level === "danger") { if (!reasons.has(a.text)) reasons.set(a.text, new Set()); reasons.get(a.text)!.add(r.employee.name.split(" ")[0]!); }
    // primeira semana completa do mês, para mostrar os horários
    const firstMonday = calc.find((r) => parseDate(r.date).getDay() === 1)?.date;
    const week = firstMonday ? [...new Set(calc.map((r) => r.date))].filter((d) => d >= firstMonday).slice(0, 7) : [];
    return { next, calc, week, reasons: [...reasons].map(([text, names]) => ({ text, names: [...names] })), danger: calc.filter((r) => r.alerts.some((a) => a.level === "danger")).length };
  }, [result, withLinks, month, hours]);

  const apply = async () => {
    if (!preview) return;
    if (await update({ ...preview.next, settings: { ...preview.next.settings, operatingHours: hours, sectorLinks: withLinks.settings.sectorLinks } })) { toast.success(`Escala de ${monthLabel(month)} gerada.`); onClose(); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogTitle className="flex items-center gap-2"><Sparkles size={18} className="text-[var(--gold)]" />Gerar escala automática · {monthLabel(month)}</DialogTitle>
        <DialogDescription>Informe o horário de funcionamento. O sistema cria os horários de entrada, saída e almoço e distribui dias e folgas de cada pessoa dentro da lei.</DialogDescription>

        {!result && <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-sm flex items-center gap-2"><Store size={16} className="text-[var(--gold)]" />Horário de funcionamento</div>
            <Button type="button" variant="outline" size="sm" onClick={suggest}><Wand2 />Sugerir para a minha equipe</Button>
          </div>
          <p className="subtle text-xs !mt-0">Marque os dias em que a empresa abre e o horário. Não sabe quantas pessoas pôr? Clique em <strong>Sugerir para a minha equipe</strong> e o sistema calcula pelo número de funcionários.</p>
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Dia</th><th>Abre?</th><th>Abre às</th><th>Fecha às</th><th>Mínimo de pessoas ao mesmo tempo</th><th>Pessoas no dia</th></tr></thead>
            <tbody>{ORDER.map((d) => { const h = hours[d]!; return <tr key={d} className={h.open ? "" : "opacity-60"}>
              <td className="font-medium">{DAY_FULL[d]}</td>
              <td><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={h.open} onChange={(e) => setDay(d, { open: e.target.checked })} />{h.open ? "Aberto" : "Fechado"}</label></td>
              <td><input type="time" aria-label={`${DAY_FULL[d]} abre`} disabled={!h.open} value={h.start} onChange={(e) => setDay(d, { start: e.target.value })} className="border rounded-md px-2 py-1.5" /></td>
              <td><input type="time" aria-label={`${DAY_FULL[d]} fecha`} disabled={!h.open} value={h.end} onChange={(e) => setDay(d, { end: e.target.value })} className="border rounded-md px-2 py-1.5" /></td>
              <td><input type="number" min={1} max={99} aria-label={`${DAY_FULL[d]} mínimo`} disabled={!h.open} value={h.min} onChange={(e) => setDay(d, { min: Math.max(1, Number(e.target.value)) })} className="w-16 text-center border rounded-md py-1.5" /></td>
              <td className="text-xs">{h.open ? (() => { const c = cap.perDay[d]!; const short = c.need > c.avail; return <span className={short ? "badge badge-danger" : ""}>{c.need} {short ? `· só ${String(c.avail).replace(".5", ",5")} disponíveis` : `de ${cap.team}`}</span>; })() : "—"}</td>
            </tr>; })}</tbody>
          </table></div>
          {cap.ok ? <div className="notice !mt-0" style={{ borderLeftColor: "var(--success, #2f7d4f)" }}>A equipe dá conta: o horário pede {cap.demand} dias de trabalho por semana e as {cap.team} pessoas somam até {cap.capacity}.</div>
          : <div className="notice !mt-0" style={{ borderLeftColor: "var(--destructive)", background: "var(--danger-soft)", color: "var(--destructive)" }}>
            <strong>A equipe não dá conta desse horário.</strong>
            <ul className="list-disc pl-5 mt-1 space-y-0.5">
              {cap.demand > cap.capacity && <li>O horário pede <strong>{cap.demand} dias de trabalho por semana</strong>, mas {cap.team} pessoas com 2 folgas e no máximo 44h somam <strong>{cap.capacity}</strong>. Faltam {cap.demand - cap.capacity}.</li>}
              {[...cap.perDay.filter((c) => c.need > c.avail).reduce((m, c) => { const k = `${c.need}|${c.names}|${c.wd === 0}`; m.set(k, [...(m.get(k) ?? []), c]); return m; }, new Map<string, typeof cap.perDay>()).values()].map((g) => ({ ...g[0]!, label: g.length > 1 ? `${DAY_FULL[g[0]!.wd]} a ${DAY_FULL[g[g.length - 1]!.wd]!.toLowerCase()}` : DAY_FULL[g[0]!.wd] })).map((c) => <li key={c.wd}>{c.label}: precisa de {c.need} pessoas e só {c.names.length ? `${c.names.join(", ")} podem trabalhar` : "ninguém pode trabalhar"} nesse dia{c.wd === 0 && c.names.length ? " (mulheres folgam domingo sim, domingo não)" : ""}.</li>)}
            </ul>
            <div className="mt-1">Lembre: "mínimo ao mesmo tempo" conta a cada momento. Mínimo 5 das 08h às 18h exige 10 pessoas no dia, porque cada uma faz 8h + 1h de almoço. Diminua o mínimo, o horário ou libere mais dias no cadastro dos funcionários. Se gerar assim mesmo, o sistema reparte a falta por igual entre os dias.</div>
          </div>}
          <div className="rounded-lg border p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-sm flex items-center gap-2"><Link2 size={16} className="text-[var(--gold)]" />Setores que trabalham juntos</div>
              {sectors.length >= 2 && <Button type="button" variant="outline" size="sm" onClick={() => { setResult(null); setLinks([...links, { when: sectors[0]!, also: sectors[1]! }]); }}><Plus />Adicionar regra</Button>}
            </div>
            {sectors.length < 2 ? <p className="subtle text-xs !mt-0">Para usar, informe o setor de cada pessoa no cadastro de funcionários (por exemplo: Administrativo, Financeiro).</p>
            : links.length === 0 ? <p className="subtle text-xs !mt-0">Exemplo: quando o Administrativo trabalhar, o Financeiro também precisa ter alguém. Clique em <strong>Adicionar regra</strong>.</p>
            : links.map((l, i) => <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                <span>Quando</span>
                <select aria-label="Setor que trabalha" value={l.when} onChange={(e) => setLink(i, { when: e.target.value })} className="border rounded-md px-2 py-1.5">{sectors.map((x) => <option key={x}>{x}</option>)}</select>
                <span>trabalhar,</span>
                <select aria-label="Setor que acompanha" value={l.also} onChange={(e) => setLink(i, { also: e.target.value })} className="border rounded-md px-2 py-1.5">{sectors.map((x) => <option key={x}>{x}</option>)}</select>
                <span>também trabalha (pelo menos 1 pessoa no dia).</span>
                {l.when === l.also && <span className="badge badge-warning">escolha setores diferentes</span>}
                <button type="button" aria-label="Remover regra" className="subtle hover:text-[var(--destructive)]" onClick={() => { setResult(null); setLinks(links.filter((_, j) => j !== i)); }}><X size={16} /></button>
              </div>)}
          </div>
          <p className="subtle text-xs">"Pessoas no dia" é o mínimo para cobrir o horário inteiro, contando os almoços alternados. As demais pessoas também trabalham, distribuídas nos horários, respeitando 2 folgas por semana, no máximo 8h por dia, 11h entre jornadas e o rodízio de domingos.</p>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancelar</Button><Button onClick={() => setResult(generateSchedule(withLinks, month, [], hours))}><Sparkles />Gerar prévia</Button></div>
        </div>}

        {result && preview && <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {preview.danger === 0 ? <span className="badge badge-good"><Check size={12} />Nenhuma infração</span> : <span className="badge badge-danger"><TriangleAlert size={12} />{preview.danger} dias com infração</span>}
            {!!links.length && (result.linkGaps?.length ? <span className="badge badge-warning">{result.linkGaps.length} dias com setor sem o par</span> : <span className="badge badge-good">Setores juntos respeitados</span>)}
            {result.hourGaps?.length ? <span className="badge badge-warning">{result.hourGaps.length} dias com horário descoberto</span> : <span className="badge badge-good">Horário de funcionamento coberto</span>}
          </div>
          {preview.reasons.length > 0 && <div className="notice !mt-0" style={{ borderLeftColor: "var(--destructive)", background: "var(--danger-soft)", color: "var(--destructive)" }}><strong>O que causa as infrações:</strong><ul className="list-disc pl-5 mt-1">{preview.reasons.map((r) => <li key={r.text}>{r.text}: {r.names.join(", ")}</li>)}</ul></div>}
          {!!result.linkGaps?.length && <div className="notice !mt-0">Não deu para cumprir "setores juntos" em: {result.linkGaps.slice(0, 10).map((g) => `${fmtDay(g.date)} (${g.when} sem ${g.also})`).join(" · ")}{result.linkGaps.length > 10 ? " …" : ""}. O setor {result.linkGaps[0]!.also} não tem gente suficiente para todos os dias, por causa das folgas. Coloque mais uma pessoa nele ou ajuste o dia à mão.</div>}
          {!!result.hourGaps?.length && <div className="notice !mt-0">Faltou gente em: {result.hourGaps.slice(0, 10).map((g) => `${fmtDay(g.date)} (${g.ranges.join(", ")})`).join(" · ")}{result.hourGaps.length > 10 ? " …" : ""}. Com a equipe atual e as folgas obrigatórias, não há gente suficiente. Reduza o mínimo, o horário ou contrate.</div>}

          <div className="font-semibold text-sm">Horários da primeira semana</div>
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Funcionário</th>{preview.week.map((d) => <th key={d} className="text-center">{fmtDay(d)}</th>)}</tr></thead>
            <tbody>{data.employees.map((e) => <tr key={e.id}><td className="font-medium">{e.name}</td>{preview.week.map((d) => { const r = preview.calc.find((x) => x.employee.id === e.id && x.date === d); return <td key={d} className="text-center text-xs">{r?.code === "T" ? <span className="badge badge-good">{r.entry}–{r.exit}</span> : <span className="subtle">{r?.code === "F" ? "Folga" : r?.code ?? "—"}</span>}</td>; })}</tr>)}</tbody>
          </table></div>

          <div className="table-scroll max-h-56"><table className="data-table">
            <thead><tr><th>Funcionário</th><th>Dias de trabalho no mês</th><th>Folgas</th><th>Dias de folga</th></tr></thead>
            <tbody>{result.people.map((p) => <tr key={p.id}><td className="font-medium">{p.name}</td><td>{p.worked}</td><td>{p.rests}</td><td className="text-xs whitespace-normal">{p.restDays.map(fmtDay).join(", ")}</td></tr>)}
              {result.skipped.map((p) => <tr key={p.id}><td className="font-medium">{p.name}</td><td colSpan={3} className="subtle text-xs">Mantido: {p.reason}</td></tr>)}</tbody>
          </table></div>
          <p className="subtle text-xs">Ao aplicar, os funcionários passam a seguir os horários gerados (o turno antigo deles deixa de valer neste modo). Depois, você pode mudar qualquer dia clicando nele.</p>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setResult(null)}>Voltar</Button><Button disabled={saving} onClick={() => void apply()}><Check />Aplicar escala</Button></div>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
