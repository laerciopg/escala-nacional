import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Outlet, Link, createRootRouteWithContext, HeadContent, useRouter, useLocation, useNavigate, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { ScheduleProvider, useSchedule } from "@/components/schedule-provider";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";

function NotFound() {
  return <div className="flex min-h-screen items-center justify-center px-4"><div className="max-w-md text-center"><h1 className="text-6xl font-bold">404</h1><p className="mt-3 text-muted-foreground">Página não encontrada.</p><Button asChild className="mt-6"><Link to="/">Voltar ao início</Link></Button></div></div>;
}
function ErrorView({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  return <div className="flex min-h-screen items-center justify-center px-4"><div className="max-w-md text-center"><h1 className="text-xl font-semibold">Esta página não carregou</h1><p className="mt-2 text-sm text-muted-foreground">Algo deu errado. Tente novamente.</p><Button className="mt-6" onClick={() => { void router.invalidate(); reset(); }}>Tentar de novo</Button></div></div>;
}
export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Root,
  notFoundComponent: NotFound,
  errorComponent: ErrorView,
});
function Root() {
  const { queryClient } = Route.useRouteContext();
  return <QueryClientProvider client={queryClient}><HeadContent /><ScheduleProvider><AuthGate><Outlet /></AuthGate><Toaster richColors /></ScheduleProvider></QueryClientProvider>;
}

/** Exige login em todas as páginas, exceto /auth; quem já entrou e abre /auth vai para o painel. */
function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading } = useSchedule();
  const path = useLocation({ select: (l) => l.pathname });
  const navigate = useNavigate();
  const target = loading ? null : !user && path !== "/auth" ? "/auth" : user && path === "/auth" ? "/dashboard" : null;
  useEffect(() => { if (target) void navigate({ to: target, replace: true }); }, [target, navigate]);
  if (loading) return <div className="login-screen"><p className="subtle">Carregando…</p></div>;
  if (target) return null;
  return <>{children}</>;
}
