import { createFileRoute, redirect } from "@tanstack/react-router";

// The old report (team payment volume, before plans) was replaced by "Ganhos da GiraJob".
export const Route = createFileRoute("/_authenticated/admin/relatorios")({
  beforeLoad: () => { throw redirect({ to: "/admin/receita" }); },
});
