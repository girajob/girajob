import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { COMPANY_TERMS, TERMS_FULL, TERMS_SUMMARY } from "@/lib/terms";
import { TERMS_VERSION } from "@/lib/consents";

export const Route = createFileRoute("/termos")({
  head: () => ({ meta: [{ title: "Termos de uso do trabalhador — GiraJob" }] }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-5 pb-16">
      <Link to="/" className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> GiraJob</Link>
      <header>
        <h1 className="font-display text-3xl font-extrabold">Termos de uso do trabalhador</h1>
        <p className="text-sm text-muted-foreground">Versão {TERMS_VERSION}</p>
      </header>
      <section className="rounded-2xl border bg-card p-5 shadow-card">
        <h2 className="font-bold">Em poucas linhas</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {TERMS_SUMMARY.map((s) => <li key={s.title}><strong>{s.title}.</strong> {s.text}</li>)}
        </ul>
      </section>
      {TERMS_FULL.map((c) => (
        <section key={c.title} className="space-y-2">
          <h2 className="text-lg font-bold">{c.title}</h2>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            {c.items.map((t) => <li key={t}>{t}</li>)}
          </ol>
        </section>
      ))}
      <h2 id="empresas" className="border-t pt-6 text-2xl font-extrabold">Para empresas</h2>
      {COMPANY_TERMS.map((c) => (
        <section key={c.title} className="space-y-2">
          <h3 className="text-lg font-bold">{c.title}</h3>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            {c.items.map((t) => <li key={t}>{t}</li>)}
          </ol>
        </section>
      ))}
    </main>
  );
}
