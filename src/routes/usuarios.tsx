import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, KeyRound, UserX, UserCheck, Trash2, Save } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeading } from "@/components/app-shell";
import { useSchedule } from "@/components/schedule-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { api, roleLabel, roleHelp, type Role } from "@/lib/api";
import { pageHead } from "@/lib/page-head";

export const Route = createFileRoute("/usuarios")({ head: () => pageHead("Usuários e acessos", "Quem pode entrar no sistema e o que cada pessoa pode fazer."), component: Users });

interface Row { id: number; email: string; name: string; role: Role; active: boolean; company_id: number | null; company_name: string | null; created_at: string; last_login_at: string | null }
const fmt = (s: string | null) => (s ? new Date(`${s.replace(" ", "T")}Z`).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
const roles = Object.keys(roleLabel) as Role[];

function Users() {
  const { user, companies } = useSchedule();
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<string>("todos");
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<Row | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const load = useCallback(async () => { try { setRows((await api<{ users: Row[] }>("/users")).users); } catch (e) { toast.error(e instanceof Error ? e.message : "Erro ao carregar."); } }, []);
  useEffect(() => { if (user?.manages_users) void load(); }, [user, load]);
  const shown = useMemo(() => rows.filter((r) => filter === "todos" || (filter === "escritorio" ? r.company_id === null : String(r.company_id) === filter)), [rows, filter]);
  const patch = async (r: Row, body: object, ok: string) => { try { await api(`/users/${r.id}`, { method: "PATCH", body }); toast.success(ok); await load(); } catch (e) { toast.error(e instanceof Error ? e.message : "Erro."); } };
  if (!user?.manages_users) return <AppShell><main className="page"><PageHeading title="Usuários e acessos" description="Você não tem permissão para gerenciar usuários." /></main></AppShell>;
  const office = user.office;
  return (
    <AppShell><main className="page">
      <PageHeading title="Usuários e acessos" description={office ? "Equipe do escritório e usuários de cada cliente. O cliente só enxerga a própria empresa." : `Equipe de ${user.company_name} com acesso ao sistema.`} action={<Button onClick={() => setCreating(true)}><Plus />Novo usuário</Button>} />
      {office && <div className="toolbar"><select aria-label="Filtrar por empresa" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="todos">Todos os usuários</option><option value="escritorio">Equipe do escritório</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select><span className="subtle text-xs">{shown.length} usuários</span></div>}
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Nome</th><th>E-mail</th>{office && <th>Empresa</th>}<th>Pode</th><th>Situação</th><th>Último acesso</th><th>Ações</th></tr></thead>
        <tbody>{shown.map((r) => <tr key={r.id}>
          <td className="font-medium">{r.name}{r.id === user.id && <span className="subtle"> (você)</span>}</td>
          <td>{r.email}</td>
          {office && <td>{r.company_name ?? <span className="badge">Escritório</span>}</td>}
          <td><select aria-label={`Permissão de ${r.name}`} disabled={r.id === user.id} value={r.role} onChange={(e) => void patch(r, { role: e.target.value }, "Permissão alterada.")}>{roles.map((k) => <option key={k} value={k}>{roleLabel[k]}</option>)}</select></td>
          <td><span className={`badge ${r.active ? "badge-good" : "badge-warning"}`}>{r.active ? "Ativo" : "Desativado"}</span></td>
          <td className="text-muted-foreground">{fmt(r.last_login_at)}</td>
          <td className="whitespace-nowrap">
            <Button variant="ghost" size="icon" title="Redefinir senha" onClick={() => setResetting(r)}><KeyRound size={14} /></Button>
            {r.id !== user.id && <Button variant="ghost" size="icon" title={r.active ? "Desativar acesso" : "Reativar acesso"} onClick={() => void patch(r, { active: !r.active }, r.active ? "Acesso desativado." : "Acesso reativado.")}>{r.active ? <UserX size={14} /> : <UserCheck size={14} />}</Button>}
            {r.id !== user.id && <Button variant="ghost" size="icon" title="Excluir usuário" onClick={() => setRemoving(r)}><Trash2 size={14} /></Button>}
          </td>
        </tr>)}</tbody>
      </table></div>
      <div className="notice">{roles.map((k) => <span key={k}><strong>{roleLabel[k]}</strong>: {roleHelp[k]}. </span>)}{office ? "Na equipe do escritório, quem é Administrador cadastra empresas e usuários de todos os clientes. " : ""}As senhas ficam guardadas com criptografia e ninguém consegue lê-las.</div>
      {creating && <CreateUser office={office} defaultCompany={filter !== "todos" && filter !== "escritorio" ? filter : ""} onClose={() => setCreating(false)} onDone={load} />}
      {resetting && <ResetPassword row={resetting} onClose={() => setResetting(null)} onDone={load} />}
      {removing && <Dialog open onOpenChange={(o) => !o && setRemoving(null)}><DialogContent><DialogTitle>Excluir {removing.name}?</DialogTitle><DialogDescription>A pessoa perde o acesso na hora. Para só bloquear, use “Desativar”.</DialogDescription><div className="flex gap-2 justify-end"><Button variant="outline" onClick={() => setRemoving(null)}>Cancelar</Button><Button variant="destructive" onClick={async () => { try { await api(`/users/${removing.id}`, { method: "DELETE" }); toast.success("Usuário excluído."); setRemoving(null); await load(); } catch (e) { toast.error(e instanceof Error ? e.message : "Erro."); } }}>Excluir</Button></div></DialogContent></Dialog>}
    </main></AppShell>
  );
}

function CreateUser({ office, defaultCompany, onClose, onDone }: { office: boolean; defaultCompany: string; onClose: () => void; onDone: () => Promise<void> }) {
  const { companies } = useSchedule();
  const [f, setF] = useState({ name: "", email: "", password: "", role: "gestor" as Role, where: defaultCompany || (office ? String(companies[0]?.id ?? "escritorio") : "") });
  const [busy, setBusy] = useState(false);
  return <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent>
    <DialogTitle>Novo usuário</DialogTitle><DialogDescription>Passe o e-mail e a senha inicial para a pessoa. No primeiro acesso, o sistema pede para ela trocar a senha.</DialogDescription>
    <form className="auth-form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api("/users", { method: "POST", body: { name: f.name, email: f.email, password: f.password, role: f.role, company_id: office ? (f.where === "escritorio" ? null : Number(f.where)) : undefined } }); toast.success("Usuário criado."); await onDone(); onClose(); } catch (err) { toast.error(err instanceof Error ? err.message : "Erro."); } finally { setBusy(false); } }}>
      {office && <div className="field"><label htmlFor="u-where">Acessa</label><select id="u-where" value={f.where} onChange={(e) => setF({ ...f, where: e.target.value })}>{companies.map((c) => <option key={c.id} value={c.id}>Empresa: {c.name}</option>)}<option value="escritorio">Equipe do escritório (todas as empresas)</option></select></div>}
      <div className="field"><label htmlFor="u-name">Nome</label><Input id="u-name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
      <div className="field"><label htmlFor="u-email">E-mail</label><Input id="u-email" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
      <div className="field"><label htmlFor="u-pass">Senha inicial</label><Input id="u-pass" type="text" required minLength={8} autoComplete="off" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /><span className="subtle text-[11px]">Mínimo de 8 caracteres, com letras e números.</span></div>
      <div className="field"><label htmlFor="u-role">O que pode fazer</label><select id="u-role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{roles.map((k) => <option key={k} value={k}>{roleLabel[k]} · {roleHelp[k]}</option>)}</select></div>
      <Button disabled={busy}><Save />Criar usuário</Button>
    </form>
  </DialogContent></Dialog>;
}

function ResetPassword({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  return <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent>
    <DialogTitle>Redefinir senha</DialogTitle><DialogDescription>Nova senha para {row.name}. As sessões abertas dessa pessoa serão encerradas.</DialogDescription>
    <form className="auth-form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api(`/users/${row.id}`, { method: "PATCH", body: { password } }); toast.success("Senha redefinida."); await onDone(); onClose(); } catch (err) { toast.error(err instanceof Error ? err.message : "Erro."); } finally { setBusy(false); } }}>
      <div className="field"><label htmlFor="r-pass">Nova senha</label><Input id="r-pass" type="text" required minLength={8} autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
      <Button disabled={busy}><KeyRound />Redefinir</Button>
    </form>
  </DialogContent></Dialog>;
}
