import { Link, useLocation } from "@tanstack/react-router";
import { CalendarDays, LayoutDashboard, Users, Clock3, ShieldCheck, SlidersHorizontal, ChartNoAxesCombined, CircleHelp, ChevronLeft, ChevronRight, LogOut, Leaf, UserRound, KeyRound, Building2, BriefcaseBusiness, Plus, Contact } from "lucide-react";
import { addMonths, format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { useSchedule } from "./schedule-provider";
import { parseDate } from "@/lib/schedule-engine";
import { userLabel, type User } from "@/lib/api";
import type { ReactNode } from "react";
import { OfficeContact, OfficeLogo } from "./office-contact";

type Nav = { to: string; label: string; icon: typeof Users; show?: (u: User) => boolean };
const companyNav: Nav[] = [
  { to: "/dashboard", label: "Visão geral", icon: LayoutDashboard },
  { to: "/escala", label: "Escala mensal", icon: CalendarDays },
  { to: "/funcionarios", label: "Funcionários", icon: Users },
  { to: "/turnos", label: "Modelos de turno", icon: Clock3 },
  { to: "/cobertura", label: "Cobertura", icon: Users },
  { to: "/alertas", label: "Alertas e validações", icon: ShieldCheck },
  { to: "/totais", label: "Totais e relatórios", icon: ChartNoAxesCombined },
  { to: "/parametros", label: "Parâmetros", icon: SlidersHorizontal },
];
const officeNav: Nav[] = [
  { to: "/painel", label: "Painel do escritório", icon: BriefcaseBusiness, show: (u) => u.office },
  { to: "/clientes", label: "Empresas clientes", icon: Building2, show: (u) => u.office && u.role === "admin" },
  { to: "/escritorio", label: "Logo e contato", icon: Contact, show: (u) => u.office && u.role === "admin" },
  { to: "/usuarios", label: "Usuários e acessos", icon: KeyRound, show: (u) => u.manages_users },
];
/** páginas que funcionam sem uma empresa aberta */
const companyFree = ["/painel", "/clientes", "/usuarios", "/perfil", "/ajuda", "/escritorio"];

export function AppShell({ children }: { children: ReactNode }) {
  const { month, setMonth, user, profile, loading, saving, signOut, updatedBy, companies, company, selectCompany, canEdit, branding } = useSchedule();
  const path = useLocation().pathname;
  const link = (n: Nav) => <Link key={n.to} to={n.to} className={`nav-link ${path === n.to || (n.to === "/dashboard" && path === "/") ? "active" : ""}`}><n.icon />{n.label}</Link>;
  const extra = user ? officeNav.filter((n) => n.show?.(user)) : [];
  const needsCompany = !company && !companyFree.includes(path);
  return (
    <div>
      <aside className="app-sidebar">
        {branding.logo ? <Link to="/" className="brand-office"><OfficeLogo /><span className="brand-product">Escala de trabalho</span></Link> : <Link to="/" className="brand"><span className="brand-mark"><CalendarDays size={23} /></span><span>Escala<span className="font-normal opacity-65"> Nacional</span></span></Link>}
        {user?.office && extra.length > 0 && <><div className="nav-label">Escritório</div><nav>{extra.map(link)}</nav></>}
        <div className="nav-label">{company ? company.name : "Gestão de jornadas"}</div>
        <nav>{companyNav.map(link)}</nav>
        {!user?.office && extra.length > 0 && <><div className="nav-label">Sua empresa</div><nav>{extra.map(link)}</nav></>}
        <div className="sidebar-bottom">{branding.name || branding.logo || branding.phone ? <div className="sidebar-office">{branding.name && <div className="font-medium">{branding.name}</div>}<OfficeContact compact /></div> : <><div className="flex items-center gap-2 mb-2"><Leaf size={15} /> Planejamento com equilíbrio</div><span className="opacity-50">CLT · Portaria MTE 2.041/2026</span></>}</div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="flex items-center gap-3 flex-wrap">
            {user?.office ? (
              companies.length > 0 && <label className="company-picker"><Building2 size={16} /><span className="sr-only">Empresa</span>
                <select aria-label="Empresa" value={company?.id ?? ""} onChange={(e) => selectCompany(Number(e.target.value))}>
                  {companies.map((c) => <option key={c.id} value={c.id}>{c.name}{c.active ? "" : " (suspensa)"}</option>)}
                </select></label>
            ) : company && <span className="company-picker"><Building2 size={16} />{company.name}</span>}
            <Button variant="ghost" size="icon" title="Mês anterior" aria-label="Mês anterior" onClick={() => setMonth(format(addMonths(parseDate(`${month}-01`), -1), "yyyy-MM"))}><ChevronLeft /></Button>
            <input aria-label="Mês da escala" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="bg-transparent text-sm font-medium w-37 border-0" />
            <Button variant="ghost" size="icon" title="Próximo mês" aria-label="Próximo mês" onClick={() => setMonth(format(addMonths(parseDate(`${month}-01`), 1), "yyyy-MM"))}><ChevronRight /></Button>
          </div>
          <div className="flex items-center gap-4">
            <span className="badge hide-mobile" title={updatedBy ? `Última alteração por ${updatedBy}` : undefined}>{saving ? "Salvando…" : loading ? "Carregando…" : user ? (company && !canEdit ? "Só consulta" : userLabel(user)) : ""}</span>
            {user && <><Link to="/perfil" className="flex items-center gap-2 text-xs">{profile.avatar_url ? <img src={profile.avatar_url} className="w-8 h-8 rounded-full object-cover" alt="Sua foto" /> : <span className="avatar"><UserRound size={15} /></span>}<span className="hide-mobile">{profile.name || "Meu perfil"}</span></Link>
              <Button size="icon" variant="ghost" title="Sair" aria-label="Sair" onClick={() => void signOut()}><LogOut /></Button></>}
          </div>
        </header>
        {user?.must_change_password && path !== "/perfil" && <div className="notice mx-9 mt-4">Você está usando uma senha inicial criada pelo administrador. <Link to="/perfil" className="underline font-medium">Troque sua senha</Link>.</div>}
        {loading ? <main className="page"><div className="animate-pulse space-y-6" aria-label="Carregando"><div className="h-8 w-48 bg-muted rounded" /><div className="metric-grid">{[1, 2, 3, 4].map((i) => <div className="metric h-36 bg-muted" key={i} />)}</div><div className="h-72 bg-muted rounded-lg" /></div></main>
          : needsCompany ? <NoCompany /> : children}
        <footer className="px-9 pb-6 flex flex-wrap justify-between text-[10px] text-muted-foreground gap-2"><span>{branding.name ? `${branding.name}${branding.phone ? ` · ${branding.phone}` : ""} · ` : ""}Escala Nacional © 2026</span><Link to="/ajuda" className="flex items-center gap-1"><CircleHelp size={12} /> Base legal e orientações</Link></footer>
      </div>
    </div>
  );
}

function NoCompany() {
  const { user } = useSchedule();
  const admin = user?.office && user.role === "admin";
  return <main className="page"><div className="empty-state"><Building2 size={32} /><h1 className="text-xl font-semibold">Nenhuma empresa cadastrada</h1>
    <p className="subtle max-w-md">{admin ? "Cadastre o primeiro cliente do escritório. Cada empresa tem escala, funcionários e parâmetros próprios." : "Peça ao escritório para liberar o acesso à sua empresa."}</p>
    {admin && <Button asChild><Link to="/clientes"><Plus />Cadastrar empresa</Link></Button>}</div></main>;
}

export function PageHeading({ title, description, action }: { title: string; description: string; action?: ReactNode }) { return <div className="page-heading"><div><h1>{title}</h1><p className="subtle">{description}</p></div>{action}</div>; }
export function monthLabel(s: string) { return format(parseDate(`${s}-01`), "MMMM 'de' yyyy", { locale: ptBR }); }
