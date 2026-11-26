import { createFileRoute } from "@tanstack/react-router";
import { DashboardView } from "@/components/dashboard-view";
import { pageHead } from "@/lib/page-head";
export const Route=createFileRoute("/")({head:()=>pageHead("Gestão de escalas","Planeje sua equipe e acompanhe jornadas, cobertura e alertas trabalhistas."),component:DashboardView});