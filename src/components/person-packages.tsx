import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { PackagePlus, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PixPayDialog } from "@/components/pix-pay";
import { startCompanyPix } from "@/lib/mercadopago.functions";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { useCan, useMe } from "@/lib/session";
import { balanceBar, nextExpiry, purchaseNote, unitPrice, type PackagesStatus, type PersonPackage } from "@/lib/packages";

export const packagesQuery = (companyId: string) => ({
  queryKey: ["company-packages", companyId],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("company_packages_status", { _company: companyId });
    if (error) return null;
    return data as unknown as PackagesStatus;
  },
});

export function usePackages(companyId: string | undefined) {
  return useQuery({ ...packagesQuery(companyId ?? ""), enabled: !!companyId });
}

/** Financeiro / home: the balance of people ("usou X de Y"), extras to charge after the event, and buying a package. */
export function PackagesSummary({ companyId, compact }: { companyId: string; compact?: boolean }) {
  const q = usePackages(companyId);
  const canPay = useCan("financeiro");
  const [buying, setBuying] = useState(false);
  if (!q.data?.on) return null;
  const s = q.data;
  const b = balanceBar(s);
  const exp = nextExpiry(s.lots);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Saldo de pessoas</p>
          <p className="text-xl font-extrabold">
            {b.total ? <>Usou {b.used.toLocaleString("pt-BR")} de {b.total.toLocaleString("pt-BR")} <span className="text-base font-semibold text-muted-foreground">· restam {b.left.toLocaleString("pt-BR")}</span></> : "Sem saldo"}
          </p>
          <p className="text-sm text-muted-foreground">Conta só quem entrou no evento. Quem passar do saldo trabalha normalmente e é cobrado depois, a {brl(s.extra_price)} por pessoa.</p>
        </div>
        {canPay && <Button variant="cta" size="sm" onClick={() => setBuying(true)}><PackagePlus /> Comprar pacote</Button>}
      </div>
      {b.total > 0 && <Progress value={b.pct} aria-label={`Usou ${b.used} de ${b.total}`} />}
      {b.extras > 0 && (
        <p className="rounded-xl bg-cta-soft p-3 text-sm font-semibold text-cta-ink">
          {b.extras} {b.extras === 1 ? "pessoa passou" : "pessoas passaram"} do saldo em eventos que ainda não terminaram. A cobrança sai no fim do evento, pelo menor valor.
        </p>
      )}
      {!compact && exp && <p className="text-xs text-muted-foreground">{exp.people} pessoas do saldo vencem em {fmtDate(exp.date)}. O saldo vale 12 meses e não é devolvido em dinheiro.</p>}
      {buying && <BuyPackageDialog companyId={companyId} s={s} onClose={() => setBuying(false)} />}
    </div>
  );
}

/** Pick a package; it is created as a charge and paid right away by Pix. */
export function BuyPackageDialog({ companyId, s, onClose }: { companyId: string; s: PackagesStatus; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const [busy, setBusy] = useState<string | null>(null);
  const [paying, setPaying] = useState<{ id: string; label: string } | null>(null);
  const start = useServerFn(startCompanyPix);
  const payingId = paying?.id;
  const startPix = useCallback(() => start({ data: { payment: payingId! } }), [start, payingId]);
  const pending = me?.company?.approval !== "aprovada";
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["company-packages", companyId] });
    void qc.invalidateQueries({ queryKey: ["company-plan", companyId] });
  };

  async function buy(p: PersonPackage) {
    setBusy(p.id);
    const { data, error } = await supabase.rpc("buy_person_package", { _company: companyId, _package: p.id });
    setBusy(null);
    if (error) { toast.error(errMsg(error)); return; }
    refresh();
    setPaying({ id: String(data), label: `Pacote de ${p.name}` });
  }

  if (paying) {
    return <PixPayDialog title={paying.label} start={startPix} onPaid={() => { refresh(); toast.success("Pacote pago. O saldo já está disponível."); }} onClose={() => { setPaying(null); onClose(); }} />;
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Pacotes de pessoas</DialogTitle>
          <DialogDescription>
            Cada pessoa que entra num evento usa uma do saldo. Quanto maior o pacote, menor o preço por pessoa. O saldo vale 12 meses e não é devolvido em dinheiro (<a href="/termos#empresas" target="_blank" rel="noreferrer" className="underline">termos</a>).
          </DialogDescription>
        </DialogHeader>
        {pending ? (
          <p className="rounded-xl bg-muted p-3 text-sm">Você poderá comprar depois que a GiraJob aprovar o seu cadastro. Até lá, quem trabalhar é cobrado depois do evento, a {brl(s.extra_price)} por pessoa.</p>
        ) : (
          <ul className="space-y-2">
            {s.founder_until && <li className="rounded-2xl bg-cta-soft p-3 text-sm text-cta-ink"><strong>Empresa Fundadora GiraJob.</strong> Você tem preço de fundador até {fmtDate(s.founder_until + "T12:00:00")}. Depois, valem os pacotes normais.</li>}
            {s.packages.map((p) => {
              const tooSmall = s.open_people > p.people;
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-4">
                  <div>
                    <p className="font-extrabold">{p.name}{p.founders_only && <span className="ml-2 rounded-full bg-cta px-2 py-0.5 text-[11px] font-bold text-white">Preço de fundador</span>}</p>
                    <p className="text-sm">{brl(p.price)} · {brl(unitPrice(p))} por pessoa</p>
                    <p className="text-xs text-muted-foreground">{tooSmall ? `Menor que as ${s.open_people} pessoas em aberto` : purchaseNote(p, s.open_people)}</p>
                  </div>
                  <Button size="sm" variant="cta" disabled={!!busy || tooSmall} onClick={() => void buy(p)}>
                    {busy === p.id ? "Gerando Pix…" : "Comprar"}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <DialogFooter><Button variant="ghost" onClick={onClose}>Fechar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One line before publishing a job in packages mode. */
export function PackagesPublishNote({ companyId }: { companyId: string }) {
  const q = usePackages(companyId);
  if (!q.data?.on) return null;
  const s = q.data;
  return (
    <p className="flex items-start gap-2 rounded-xl bg-muted p-3 text-sm text-muted-foreground">
      <Users className="mt-0.5 size-4 shrink-0" />
      {s.balance > 0
        ? `Seu saldo: ${s.balance.toLocaleString("pt-BR")} pessoas. Quem passar do saldo trabalha normalmente e é cobrado depois do evento, a ${brl(s.extra_price)} por pessoa.`
        : `Sem saldo: cada pessoa que entrar é cobrada depois do evento, a ${brl(s.extra_price)}. Com um pacote, sai mais barato.`}
    </p>
  );
}
