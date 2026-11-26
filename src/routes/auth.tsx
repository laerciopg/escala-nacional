import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { CalendarDays, LogIn, ShieldCheck } from "lucide-react";
import { useSchedule } from "@/components/schedule-provider";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { pageHead } from "@/lib/page-head";
import { OfficeContact, OfficeLogo } from "@/components/office-contact";

export const Route = createFileRoute("/auth")({ head: () => pageHead("Entrar", "Acesse o sistema de escalas com seu e-mail e senha."), component: Auth });

function Auth() {
  const { loading, setupRequired, setupTokenRequired, signIn, setup, branding } = useSchedule();
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setMessage("");
    if (setupRequired && password !== confirm) { setMessage("As senhas não coincidem."); return; }
    setBusy(true);
    try { if (setupRequired) await setup(name, email, password, token); else await signIn(email, password); }
    catch (err) { setMessage(err instanceof Error ? err.message : "Não foi possível entrar."); }
    finally { setBusy(false); }
  };
  return (
    <div className="login-screen">
      <div className="login-card">
        {(branding.logo || branding.name) && <div className="login-office"><OfficeLogo />{branding.name && !branding.logo && <div className="text-lg font-semibold">{branding.name}</div>}</div>}
        <div className="brand login-brand"><span className="brand-mark"><CalendarDays size={23} /></span><span>Escala<span className="font-normal opacity-65"> Nacional</span></span></div>
        <h1 className="text-xl font-semibold mt-6">{setupRequired ? "Primeiro acesso" : "Entrar no sistema"}</h1>
        <p className="subtle mt-1 mb-6">{setupRequired ? "Crie a conta do administrador. Depois, ele cadastra os demais usuários." : "Use o e-mail e a senha fornecidos pelo administrador."}</p>
        <form className="auth-form" onSubmit={submit}>
          {setupRequired && setupTokenRequired && <div className="field"><label htmlFor="token">Código de instalação</label><Input id="token" required autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /><span className="subtle text-[11px]">Está no painel do Render, em Environment, na variável SETUP_TOKEN.</span></div>}
          {setupRequired && <div className="field"><label htmlFor="name">Seu nome</label><Input id="name" required value={name} onChange={(e) => setName(e.target.value)} /></div>}
          <div className="field"><label htmlFor="email">E-mail</label><Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="field"><label htmlFor="password">Senha</label><Input id="password" type="password" required minLength={8} autoComplete={setupRequired ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          {setupRequired && <div className="field"><label htmlFor="confirm">Confirme a senha</label><Input id="confirm" type="password" required minLength={8} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>}
          {setupRequired && <p className="subtle text-xs">Mínimo de 8 caracteres, com letras e números.</p>}
          <Button disabled={busy || loading}>{setupRequired ? <ShieldCheck /> : <LogIn />}{busy ? "Aguarde…" : setupRequired ? "Criar administrador" : "Entrar"}</Button>
        </form>
        {message && <p role="alert" className="text-destructive text-sm mt-4">{message}</p>}
        {!setupRequired && <div className="login-footer"><p className="subtle text-xs">Esqueceu a senha ou precisa de acesso? {branding.name ? <>Fale com <strong>{branding.name}</strong>.</> : "Peça ao administrador."}</p><OfficeContact /></div>}
      </div>
    </div>
  );
}
