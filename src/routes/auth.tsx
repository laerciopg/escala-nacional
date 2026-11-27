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
      <div className="login-split">
        <aside className="login-aside">
          <div>
            {branding.logo ? <OfficeLogo /> : <div className="brand" style={{ padding: 0 }}><span className="brand-mark"><CalendarDays size={23} /></span><span>Escala<span className="font-normal opacity-65"> Nacional</span></span></div>}
            <h2>Escalas de trabalho dentro da lei, sem planilha.</h2>
            <p>Monte e confira a escala da sua equipe com as regras da CLT e da Portaria MTE nº 2.041/2026: repousos, domingos, intervalos e horas extras.</p>
            <div className="gold-line" />
          </div>
          <div className="text-xs" style={{ color: "#8f8a7e" }}>{branding.name ? `${branding.name} · ` : ""}Escala Nacional</div>
        </aside>
        <main className="login-main">
          <div className="login-card">
            <h1 className="login-title">{setupRequired ? "Primeiro acesso" : "Bem-vindo"}</h1>
            <p className="subtle mt-2 mb-8">{setupRequired ? "Crie a conta do administrador. Depois, ele cadastra os demais usuários." : "Entre com o e-mail e a senha fornecidos pelo escritório."}</p>
            <form className="auth-form" onSubmit={submit}>
              {setupRequired && setupTokenRequired && <div className="field"><label htmlFor="token">Código de instalação</label><Input id="token" required autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /><span className="subtle text-[11px]">Está no painel do Render, em Environment, na variável SETUP_TOKEN.</span></div>}
              {setupRequired && <div className="field"><label htmlFor="name">Seu nome</label><Input id="name" required value={name} onChange={(e) => setName(e.target.value)} /></div>}
              <div className="field"><label htmlFor="email">E-mail</label><Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              <div className="field"><label htmlFor="password">Senha</label><Input id="password" type="password" required minLength={8} autoComplete={setupRequired ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
              {setupRequired && <div className="field"><label htmlFor="confirm">Confirme a senha</label><Input id="confirm" type="password" required minLength={8} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>}
              {setupRequired && <p className="subtle text-xs">Mínimo de 8 caracteres, com letras e números.</p>}
              <Button size="lg" disabled={busy || loading}>{setupRequired ? <ShieldCheck /> : <LogIn />}{busy ? "Aguarde…" : setupRequired ? "Criar administrador" : "Entrar"}</Button>
            </form>
            {message && <p role="alert" className="text-destructive text-sm mt-4">{message}</p>}
            {!setupRequired && <div className="login-footer" style={{ alignItems: "flex-start", textAlign: "left" }}><p className="subtle text-xs">Esqueceu a senha ou precisa de acesso? {branding.name ? <>Fale com <strong>{branding.name}</strong>.</> : "Peça ao administrador."}</p><OfficeContact /></div>}
          </div>
        </main>
      </div>
    </div>
  );
}
