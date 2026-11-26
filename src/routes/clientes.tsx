import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Plus, Pencil, Ban, RotateCcw, Trash2, FolderOpen, Save, DatabaseBackup } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeading } from "@/components/app-shell";
import { useSchedule } from "@/components/schedule-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { api, type Company } from "@/lib/api";
import { pageHead } from "@/lib/page-head";

export const Route = createFileRoute("/clientes")({ head: () => pageHead("Empresas clientes", "Cadastre as empresas atendidas pelo escritório."), component: Clients });

const fmt = (s: string | null) => (s ? new Date(`${s.replace(" ", "T")}Z`).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
const maskCnpj = (v: string) => v.replace(/\D/g, "").slice(0, 14).replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");

function Clients() {
  const { user, companies, reloadCompanies, selectCompany } = useSchedule();
  const navigate = useNavigate();
  const [editing, setEditing] = useState<Partial<Company> | null>(null);
  const [removing, setRemoving] = useState<Company | null>(null);
  const [confirm, setConfirm] = useState("");
  if (!user?.office || user.role !== "admin") return <AppShell><main className="page"><PageHeading title="Empresas clientes" description="Disponível apenas para administradores do escritório." /></main></AppShell>;
  const patch = async (c: Company, body: object, ok: string) => { try { await api(`/companies/${c.id}`, { method: "PATCH", body }); toast.success(ok); await reloadCompanies(); } catch (e) { toast.error(e instanceof Error ? e.message : "Erro."); } };
  return (
    <AppShell><main className="page">
      <PageHeading title="Empresas clientes" description="Cada empresa tem escala, funcionários, turnos e parâmetros separados. Usuários do cliente só enxergam a própria empresa." action={<div className="flex gap-2 flex-wrap"><Button asChild variant="outline" title="Cópia completa de todas as empresas e usuários"><a href="/api/backup" download><DatabaseBackup />Baixar backup</a></Button><Button onClick={() => setEditing({ name: "", cnpj: "", client_manages_users: false })}><Plus />Nova empresa</Button></div>} />
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Empresa</th><th>CNPJ</th><th>Usuários</th><th>Cliente cadastra logins</th><th>Situação</th><th>Última alteração</th><th>Ações</th></tr></thead>
        <tbody>{companies.map((c) => <tr key={c.id}>
          <td className="font-medium">{c.name}</td><td>{c.cnpj || "—"}</td><td>{c.users}</td>
          <td><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={c.client_manages_users} onChange={(e) => void patch(c, { client_manages_users: e.target.checked }, e.target.checked ? "O administrador do cliente agora cadastra a própria equipe." : "Só o escritório cadastra logins desta empresa.")} />{c.client_manages_users ? "Sim" : "Não"}</label></td>
          <td><span className={`badge ${c.active ? "badge-good" : "badge-warning"}`}>{c.active ? "Ativa" : "Suspensa"}</span></td>
          <td className="text-muted-foreground">{fmt(c.updated_at)}</td>
          <td className="whitespace-nowrap">
            <Button variant="ghost" size="icon" title="Abrir escala" onClick={() => { selectCompany(c.id); void navigate({ to: "/dashboard" }); }}><FolderOpen size={14} /></Button>
            <Button variant="ghost" size="icon" title="Editar" onClick={() => setEditing(c)}><Pencil size={14} /></Button>
            <Button variant="ghost" size="icon" title={c.active ? "Suspender acesso dos usuários do cliente" : "Reativar"} onClick={() => void patch(c, { active: !c.active }, c.active ? "Empresa suspensa: os usuários dela não entram mais." : "Empresa reativada.")}>{c.active ? <Ban size={14} /> : <RotateCcw size={14} />}</Button>
            {!c.active && <Button variant="ghost" size="icon" title="Excluir empresa" onClick={() => { setRemoving(c); setConfirm(""); }}><Trash2 size={14} /></Button>}
          </td>
        </tr>)}
        {companies.length === 0 && <tr><td colSpan={7} className="text-center py-8 text-muted-foreground">Nenhuma empresa ainda. Clique em “Nova empresa”.</td></tr>}</tbody>
      </table></div>
      <div className="notice"><strong>Cliente cadastra logins</strong>: o usuário com perfil Administrador dessa empresa pode criar e desativar os acessos da própria equipe. Sem essa opção, só o escritório cria logins. <strong>Suspender</strong> bloqueia na hora todos os usuários do cliente; o escritório continua vendo os dados. <strong>Backup</strong>: o servidor guarda uma cópia por dia dos últimos 14 dias; “Baixar backup” gera uma cópia completa agora, para guardar fora do servidor.</div>
      {editing && <CompanyForm value={editing} onClose={() => setEditing(null)} onDone={reloadCompanies} />}
      {removing && <Dialog open onOpenChange={(o) => !o && setRemoving(null)}><DialogContent>
        <DialogTitle>Excluir {removing.name}?</DialogTitle><DialogDescription>Apaga a escala, os funcionários e os usuários desta empresa. Não há como desfazer. Digite o nome da empresa para confirmar.</DialogDescription>
        <Input aria-label="Nome da empresa" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={removing.name} />
        <div className="flex gap-2 justify-end"><Button variant="outline" onClick={() => setRemoving(null)}>Cancelar</Button><Button variant="destructive" disabled={confirm !== removing.name} onClick={async () => { try { await api(`/companies/${removing.id}`, { method: "DELETE", body: { confirm } }); toast.success("Empresa excluída."); setRemoving(null); await reloadCompanies(); } catch (e) { toast.error(e instanceof Error ? e.message : "Erro."); } }}>Excluir definitivamente</Button></div>
      </DialogContent></Dialog>}
    </main></AppShell>
  );
}

function CompanyForm({ value, onClose, onDone }: { value: Partial<Company>; onClose: () => void; onDone: () => Promise<void> }) {
  const [f, setF] = useState({ name: value.name ?? "", cnpj: value.cnpj ?? "", client_manages_users: !!value.client_manages_users });
  const [busy, setBusy] = useState(false);
  return <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent>
    <DialogTitle>{value.id ? "Editar empresa" : "Nova empresa"}</DialogTitle>
    <DialogDescription>{value.id ? "Altere os dados do cliente." : "A empresa começa com os modelos de turno e os feriados nacionais. Depois, cadastre os funcionários e os usuários."}</DialogDescription>
    <form className="auth-form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { if (value.id) await api(`/companies/${value.id}`, { method: "PATCH", body: f }); else await api("/companies", { method: "POST", body: f }); toast.success(value.id ? "Empresa atualizada." : "Empresa cadastrada."); await onDone(); onClose(); } catch (err) { toast.error(err instanceof Error ? err.message : "Erro."); } finally { setBusy(false); } }}>
      <div className="field"><label htmlFor="c-name">Razão social ou nome</label><Input id="c-name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
      <div className="field"><label htmlFor="c-cnpj">CNPJ (opcional)</label><Input id="c-cnpj" inputMode="numeric" value={f.cnpj} onChange={(e) => setF({ ...f, cnpj: maskCnpj(e.target.value) })} placeholder="00.000.000/0000-00" /></div>
      <label className="flex gap-2 items-start text-xs"><input type="checkbox" className="mt-0.5" checked={f.client_manages_users} onChange={(e) => setF({ ...f, client_manages_users: e.target.checked })} />O administrador do cliente pode cadastrar os logins da própria equipe</label>
      <Button disabled={busy}><Save />{value.id ? "Salvar" : "Cadastrar empresa"}</Button>
    </form>
  </DialogContent></Dialog>;
}
