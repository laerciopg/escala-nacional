export class ApiError extends Error { constructor(public status: number, message: string, public body?: unknown) { super(message); } }

export async function api<T = unknown>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: options.method ?? "GET",
    credentials: "same-origin",
    headers: options.body !== undefined ? { "Content-Type": "application/json" } : {},
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) throw new ApiError(res.status, json.error ?? "Não foi possível concluir.", json);
  return json as T;
}

export type Role = "admin" | "gestor" | "leitura";
export interface User {
  id: number; email: string; name: string; role: Role; avatar_url: string; must_change_password: boolean;
  /** null = equipe do escritório */
  company_id: number | null; company_name: string | null; office: boolean; manages_users: boolean;
}
export interface Company { id: number; name: string; cnpj: string; active: boolean; client_manages_users: boolean; users: number; updated_at: string | null }
export const roleLabel: Record<Role, string> = { admin: "Administrador", gestor: "Edita", leitura: "Só consulta" };
export const roleHelp: Record<Role, string> = {
  admin: "Edita e, se liberado, cadastra usuários",
  gestor: "Edita escala, funcionários, turnos e parâmetros",
  leitura: "Consulta e imprime",
};
export const userLabel = (u: Pick<User, "office" | "role">) => (u.office ? `Escritório · ${roleLabel[u.role]}` : roleLabel[u.role]);

export interface Branding { name: string; phone: string; whatsapp: boolean; email: string; logo: string }
export const emptyBranding: Branding = { name: "", phone: "", whatsapp: false, email: "", logo: "" };
/** Link do WhatsApp a partir do telefone brasileiro, com DDI 55. */
export const whatsappLink = (phone: string) => { const d = phone.replace(/\D/g, ""); return `https://wa.me/${d.length <= 11 ? `55${d}` : d}`; };
export const telLink = (phone: string) => `tel:+${(() => { const d = phone.replace(/\D/g, ""); return d.length <= 11 ? `55${d}` : d; })()}`;
/** Máscara (11) 98888-7777 / (11) 3333-4444 */
export const maskPhone = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};
