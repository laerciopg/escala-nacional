import { Phone, Mail, MessageCircle } from "lucide-react";
import { useSchedule } from "./schedule-provider";
import { telLink, whatsappLink } from "@/lib/api";

/** Logo do escritório (ou nada, se não houver). */
export function OfficeLogo({ className = "" }: { className?: string }) {
  const { branding } = useSchedule();
  if (!branding.logo) return null;
  return <img src={branding.logo} alt={branding.name ? `Logo de ${branding.name}` : "Logo do escritório"} className={`office-logo ${className}`} />;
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
      {b.email && <a href={`mailto:${b.email}`}><Mail size={14} />{b.email}</a>}
    </div>
  );
}
