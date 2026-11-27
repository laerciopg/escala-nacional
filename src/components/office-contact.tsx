import { useState } from "react";
import { Phone, Mail, MessageCircle } from "lucide-react";
import { useSchedule } from "./schedule-provider";
import { telLink, whatsappLink } from "@/lib/api";

/** Logo do escritório (ou nada, se não houver). */
export function OfficeLogo({ className = "" }: { className?: string }) {
  const { branding } = useSchedule();
  const [transparent, setTransparent] = useState(false);
  if (!branding.logo) return null;
  return <img src={branding.logo} alt={branding.name ? `Logo de ${branding.name}` : "Logo do escritório"}
    className={`office-logo ${transparent ? "logo-transparent" : "logo-opaque"} ${className}`}
    onLoad={(e) => setTransparent(hasTransparentEdges(e.currentTarget))} />;
}

/** Logo com fundo transparente ganha um fundo claro no menu escuro; logo com fundo próprio aparece como está. */
function hasTransparentEdges(img: HTMLImageElement): boolean {
  try {
    const w = Math.min(img.naturalWidth, 200), h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * w));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d"); if (!ctx) return false;
    ctx.drawImage(img, 0, 0, w, h);
    const px = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3] ?? 255;
    const corners = [px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)];
    return corners.filter((a) => a < 200).length >= 2;
  } catch { return false; }
}

/** Telefone, WhatsApp e e-mail do escritório. */
export function OfficeContact({ compact = false }: { compact?: boolean }) {
  const { branding: b } = useSchedule();
  if (!b.phone && !b.email) return null;
  return (
    <div className={`office-contact ${compact ? "compact" : ""}`}>
      {b.phone && (b.whatsapp
        ? <a href={whatsappLink(b.phone)} target="_blank" rel="noreferrer"><MessageCircle size={14} />{b.phone}</a>
        : <a href={telLink(b.phone)}><Phone size={14} />{b.phone}</a>)}
      {b.email && <a href={`mailto:${b.email}`} title={b.email}><Mail size={14} /><span className="truncate">{b.email}</span></a>}
    </div>
  );
}
