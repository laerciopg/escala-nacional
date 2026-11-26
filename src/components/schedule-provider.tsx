import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { api, ApiError, emptyBranding, type Branding, type Company, type User } from "@/lib/api";
import { defaultSettings, defaultShifts, nationalHolidays, normalizeData, type ScheduleData } from "@/lib/schedule-engine";

type Profile = { name: string; avatar_url: string };
type Status = { setupRequired: boolean; setupTokenRequired?: boolean; user: User | null; companies: Company[] };
interface AppContext {
  data: ScheduleData; month: string; setMonth: (s: string) => void;
  user: User | null; loading: boolean; saving: boolean; setupRequired: boolean; setupTokenRequired: boolean;
  /** empresas que o usuário enxerga e a empresa aberta agora */
  companies: Company[]; company: Company | null; selectCompany: (id: number) => void; reloadCompanies: () => Promise<void>;
  canEdit: boolean; profile: Profile; updatedBy: string | null;
  update: (data: ScheduleData) => Promise<boolean>;
  saveProfile: (p: Profile) => Promise<boolean>;
  signIn: (email: string, password: string) => Promise<void>;
  setup: (name: string, email: string, password: string, setupToken?: string) => Promise<void>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
  refreshUser: () => Promise<void>;
  /** logo e contato do escritório */
  branding: Branding; setBranding: (b: Branding) => void;
}
const Context = createContext<AppContext | null>(null);
export const emptySchedule = (): ScheduleData => ({ employees: [], shifts: defaultShifts.map((s) => ({ ...s })), settings: { ...defaultSettings }, holidays: nationalHolidays.map((h) => ({ ...h })), overrides: [] });
const KEY = "escala.empresa";
const remembered = () => { try { return Number(localStorage.getItem(KEY)) || null; } catch { return null; } };
const remember = (id: number) => { try { localStorage.setItem(KEY, String(id)); } catch { /* sem armazenamento */ } };

export function ScheduleProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<ScheduleData>(emptySchedule);
  const [month, setMonth] = useState(() => format(new Date(), "yyyy-MM"));
  const [user, setUser] = useState<User | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [companyId, setCompanyId] = useState<number | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [setupTokenRequired, setSetupTokenRequired] = useState(false);
  const [updatedBy, setUpdatedBy] = useState<string | null>(null);
  const [branding, setBranding] = useState<Branding>(emptyBranding);
  const version = useRef(0);
  useEffect(() => { api<Branding>("/branding").then(setBranding).catch(() => {}); }, []);

  const loadSchedule = useCallback(async (id: number | null) => {
    if (!id) { setData(emptySchedule()); setCanEdit(false); setUpdatedBy(null); return; }
    const w = await api<{ data: ScheduleData | null; version: number; updatedBy: string | null; canEdit: boolean }>(`/companies/${id}/schedule`);
    version.current = w.version; setUpdatedBy(w.updatedBy); setCanEdit(w.canEdit);
    setData(w.data ? normalizeData(w.data) : emptySchedule());
  }, []);

  /** escolhe a empresa: a lembrada, senão a primeira ativa */
  const applyStatus = useCallback(async (s: Pick<Status, "user" | "companies">) => {
    setUser(s.user); setCompanies(s.companies);
    if (!s.user) { setCompanyId(null); return; }
    const pick = s.companies.find((c) => c.id === remembered()) ?? s.companies.find((c) => c.active) ?? s.companies[0] ?? null;
    setCompanyId(pick?.id ?? null);
    if (pick) remember(pick.id);
    await loadSchedule(pick?.id ?? null);
  }, [loadSchedule]);

  const boot = useCallback(async () => {
    setLoading(true);
    try { const s = await api<Status>("/status"); setSetupRequired(s.setupRequired); setSetupTokenRequired(!!s.setupTokenRequired); await applyStatus(s); }
    catch { toast.error("Não foi possível conectar ao servidor."); }
    finally { setLoading(false); }
  }, [applyStatus]);
  useEffect(() => { void boot(); }, [boot]);

  const selectCompany = (id: number) => {
    if (id === companyId) return;
    remember(id); setCompanyId(id); setLoading(true);
    loadSchedule(id).catch((e) => toast.error(e instanceof Error ? e.message : "Erro ao abrir a empresa.")).finally(() => setLoading(false));
  };
  const reloadCompanies = async () => {
    const r = await api<{ companies: Company[] }>("/companies");
    setCompanies(r.companies);
    if (!companyId || !r.companies.some((c) => c.id === companyId)) await applyStatus({ user, companies: r.companies });
  };

  const update = async (next: ScheduleData) => {
    if (!user || !companyId) { toast.error("Escolha uma empresa."); return false; }
    if (!canEdit) { toast.error("Seu acesso a esta empresa é somente consulta."); return false; }
    setSaving(true);
    try {
      const r = await api<{ version: number }>(`/companies/${companyId}/schedule`, { method: "PUT", body: { data: next, version: version.current } });
      version.current = r.version; setData(next); setUpdatedBy(user.name); return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) { toast.error(e.message); await loadSchedule(companyId); }
      else if (e instanceof ApiError && e.status === 401) { setUser(null); toast.error("Sua sessão expirou. Entre novamente."); }
      else toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
      return false;
    } finally { setSaving(false); }
  };
  const signIn = async (email: string, password: string) => { const r = await api<Status>("/login", { method: "POST", body: { email, password } }); await applyStatus(r); };
  const setup = async (name: string, email: string, password: string, setupToken?: string) => { const r = await api<Status>("/setup", { method: "POST", body: { name, email, password, setupToken } }); setSetupRequired(false); setSetupTokenRequired(false); await applyStatus(r); };
  const signOut = async () => { try { await api("/logout", { method: "POST", body: {} }); } finally { setUser(null); setCompanies([]); setCompanyId(null); setData(emptySchedule()); } };
  const saveProfile = async (p: Profile) => {
    try { const r = await api<{ user: User }>("/me", { method: "PUT", body: p }); setUser(r.user); return true; }
    catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível salvar o perfil."); return false; }
  };
  const company = companies.find((c) => c.id === companyId) ?? null;

  return <Context.Provider value={{
    data, month, setMonth, user, loading, saving, setupRequired, setupTokenRequired, companies, company, selectCompany, reloadCompanies,
    canEdit, profile: { name: user?.name ?? "", avatar_url: user?.avatar_url ?? "" }, updatedBy, update, saveProfile, signIn, setup, signOut,
    reload: () => loadSchedule(companyId), branding, setBranding,
    refreshUser: async () => { const me = await api<{ user: User }>("/me"); setUser(me.user); },
  }}>{children}</Context.Provider>;
}
export function useSchedule() { const value = useContext(Context); if (!value) throw new Error("Schedule provider missing"); return value; }
