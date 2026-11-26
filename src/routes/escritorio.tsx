import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Save, Upload, Trash2, ImageIcon } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeading } from "@/components/app-shell";
import { useSchedule } from "@/components/schedule-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, maskPhone, type Branding } from "@/lib/api";
import { pageHead } from "@/lib/page-head";

export const Route = createFileRoute("/escritorio")({ head: () => pageHead("Logo e contato", "Identidade do escritório mostrada no login e em todas as telas."), component: OfficeBranding });

/** Reduz a imagem para no máximo 600×240 px, mantendo a proporção (SVG passa direto). */
function readLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
    reader.onload = () => {
      const url = String(reader.result);
      if (file.type === "image/svg+xml") return resolve(url);
      const img = new Image();
      img.onerror = () => reject(new Error("Imagem inválida."));
      img.onload = () => {
        const scale = Math.min(1, 600 / img.width, 240 / img.height);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/png"));
      };
      img.src = url;
    };
    reader.readAsDataURL(file);
  });
}

function OfficeBranding() {
  const { user, branding, setBranding } = useSchedule();
  const [f, setF] = useState<Branding>(branding);
  const [busy, setBusy] = useState(false);
  useEffect(() => setF(branding), [branding]);
  if (!user?.office || user.role !== "admin") return <AppShell><main className="page"><PageHeading title="Logo e contato" description="Disponível apenas para administradores do escritório." /></main></AppShell>;
  return (
    <AppShell><main className="page">
      <PageHeading title="Logo e contato" description="Aparece na tela de login, no menu lateral e no rodapé, para o escritório e para todos os clientes." />
      <form className="settings-section" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        try { const saved = await api<Branding>("/branding", { method: "PUT", body: f }); setBranding(saved); toast.success("Identidade do escritório salva."); }
        catch (err) { toast.error(err instanceof Error ? err.message : "Não foi possível salvar."); }
        finally { setBusy(false); }
      }}>
        <div><h2>Escritório</h2><p className="subtle">Os clientes veem esses dados para pedir ajuda ou acesso.</p></div>
        <div className="form-grid settings-form">
          <div className="field col-span-full"><label>Logo</label>
            <div className="flex items-center gap-4 flex-wrap">
              <div className="logo-preview">{f.logo ? <img src={f.logo} alt="Prévia da logo" className="office-logo" /> : <ImageIcon className="text-muted-foreground" />}</div>
              <div className="flex flex-col gap-2">
                <label className="inline-flex"><input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" aria-label="Enviar logo" onChange={async (e) => {
                  const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
                  if (file.size > 5 * 1024 * 1024) { toast.error("Escolha uma imagem de até 5 MB."); return; }
                  try { setF({ ...f, logo: await readLogo(file) }); } catch (err) { toast.error(err instanceof Error ? err.message : "Imagem inválida."); }
                }} /><span className="inline-flex items-center gap-2 h-9 px-4 rounded-md border text-sm cursor-pointer bg-card hover:bg-muted"><Upload size={15} />{f.logo ? "Trocar logo" : "Enviar logo"}</span></label>
                {f.logo && <Button type="button" variant="ghost" size="sm" onClick={() => setF({ ...f, logo: "" })}><Trash2 />Remover logo</Button>}
                <span className="subtle text-[11px]">PNG, JPG, WEBP ou SVG. Fundo transparente fica melhor.</span>
              </div>
            </div>
          </div>
          <div className="field"><label htmlFor="b-name">Nome do escritório</label><Input id="b-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ex.: Silva Contabilidade" /></div>
          <div className="field"><label htmlFor="b-phone">Telefone</label><Input id="b-phone" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: maskPhone(e.target.value) })} placeholder="(11) 98888-7777" /></div>
          <label className="flex gap-2 items-center text-xs"><input type="checkbox" checked={f.whatsapp} onChange={(e) => setF({ ...f, whatsapp: e.target.checked })} />Este número é WhatsApp (o link abre a conversa)</label>
          <div className="field"><label htmlFor="b-email">E-mail de contato (opcional)</label><Input id="b-email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="contato@escritorio.com.br" /></div>
          <div className="col-span-full"><Button disabled={busy}><Save />Salvar</Button></div>
        </div>
      </form>
    </main></AppShell>
  );
}
