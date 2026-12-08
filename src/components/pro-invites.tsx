import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { MailOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { brl, fmtShift } from "@/lib/format";
import { myInvitesQuery } from "@/lib/team-queries";

/** Invites the professional received and has not answered by applying; an invite is not a hire. */
export function ProInvites() {
  const invites = useQuery(myInvitesQuery);
  if (!invites.data?.length) return null;
  return (
    <section aria-label="Convites recebidos" className="mb-4 space-y-3">
      {invites.data.map((i) => (
        <div key={i.invite_id} className="animate-rise grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-primary bg-primary-soft p-4">
          <div className="min-w-0">
            <span className="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-primary"><MailOpen className="size-4" /> CONVITE</span>
            <div className="mt-1 font-bold">{i.company_name} convidou você</div>
            <div className="font-semibold text-primary">{i.role_label} · {i.job_title}</div>
            <div className="text-sm text-muted-foreground">{fmtShift(i.starts_at, i.ends_at)} · {i.city} · {brl(i.pay_amount)}</div>
          </div>
          <Button asChild variant="cta" className="shrink-0"><Link to="/profissional/vagas/$id" params={{ id: i.job_id }}>Ver vaga</Link></Button>
        </div>
      ))}
    </section>
  );
}
