import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { PRIVACY, PRIVACY_UPDATED } from "@/lib/privacy";

export const Route = createFileRoute("/privacidade")({
  head: () => ({ meta: [
    { title: "Política de privacidade — GiraJob" },
    { name: "description", content: "Como a GiraJob usa e protege os seus dados pessoais." },
  ] }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-5 pb-16">
      <Link to="/" className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> GiraJob</Link>
      <header>
        <h1 className="font-display text-3xl font-extrabold">Política de privacidade</h1>
        <p className="mt-1 text-sm text-muted-foreground">Atualizada em {PRIVACY_UPDATED}.</p>
      </header>
      {PRIVACY.map((s) => (
        <section key={s.title} className="space-y-2">
          <h2 className="text-lg font-bold">{s.title}</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed">
            {s.items.map((t) => <li key={t}>{t}</li>)}
          </ul>
        </section>
      ))}
      <p className="flex gap-4 border-t pt-4 text-sm"><Link to="/termos" className="font-semibold text-primary underline">Termos de uso</Link><Link to="/excluir-conta" className="font-semibold text-primary underline">Excluir minha conta</Link></p>
    </main>
  );
}
