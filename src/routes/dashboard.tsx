import { createFileRoute } from "@tanstack/react-router";
import { DashboardView } from "@/components/dashboard-view";
import { pageHead } from "@/lib/page-head";
export const Route=createFileRoute("/dashboard")({head:()=>pageHead("Visão geral","Indicadores da equipe, cobertura diária e horas extras da escala mensal."),component:DashboardView});