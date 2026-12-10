import { BadgeCheck, Bell, CalendarDays, Clock, DoorOpen, MapPin, ScanFace, Users } from "lucide-react";
import { demoStep } from "@/lib/audience";
import { cn } from "@/lib/utils";
import { PhoneFrame, Pill, useTick } from "./audience-page";

/** Worker side: a job shows up, the person applies, gets hired and arrives. Invented names and values. */
export function WorkerDemo() {
  const { tick, still } = useTick(1600);
  const step = still ? 3 : demoStep(tick, 4, 2);
  return (
    <PhoneFrame label="Exemplo: uma vaga de garçom aparece, a pessoa se candidata, é contratada e chega no evento">
      <div className={cn("flex items-center gap-2 rounded-2xl bg-cta-soft p-3 text-sm font-semibold text-cta-ink transition-all duration-500", step >= 0 ? "opacity-100" : "opacity-0")}>
        <Bell className="size-4 shrink-0" /> Nova vaga perto de você
      </div>
      <div className="rounded-2xl border bg-card p-3 shadow-card">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-bold leading-tight">Garçom · Festa de fim de ano</p>
            <p className="text-xs text-muted-foreground">Salão Primavera · 2,4 km</p>
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-lg bg-success-soft px-2 py-1 text-sm font-extrabold text-success">R$ 160</span>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
          <span className="flex items-center gap-1"><CalendarDays className="size-3.5 text-primary" /> Sáb, 20/12</span>
          <span className="flex items-center gap-1"><Clock className="size-3.5 text-primary" /> Chegue até 17:00</span>
        </div>
        <div className="mt-3">
          {step === 0 && <span className="block rounded-xl bg-cta py-2 text-center text-sm font-bold text-cta-foreground">Quero esta vaga</span>}
          {step === 1 && <Pill tone="wait">Candidatura enviada</Pill>}
          {step >= 2 && <Pill tone="ok">Contratado</Pill>}
        </div>
      </div>
      <div className={cn("rounded-2xl border bg-card p-3 shadow-card transition-all duration-700", step >= 3 ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0")}>
        <p className="flex items-center gap-1.5 text-sm font-bold text-primary"><MapPin className="size-4" /> Você chegou às 16:52</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><ScanFace className="size-3.5" /> Na portaria, é só olhar para a câmera</p>
      </div>
      <div className={cn("rounded-2xl bg-success-soft p-3 text-sm font-semibold text-success transition-all duration-700", step >= 3 ? "opacity-100" : "opacity-0")}>
        Diária de R$ 160 direto no seu Pix
      </div>
    </PhoneFrame>
  );
}

const TEAM = [
  { name: "Ana", role: "Garçom" },
  { name: "Bruno", role: "Bartender" },
  { name: "Carla", role: "Caixa" },
  { name: "Diego", role: "Garçom" },
];
// Each person moves along: a caminho → chegou (na porta) → entrou. Staggered so the board fills up.
const STATES = ["A caminho", "Na porta", "Entrou"] as const;
const stateOf = (tick: number, i: number) => Math.max(0, Math.min(2, tick - i));

/** Company side: the team arrives and the gate validates each person. Invented names. */
export function CompanyDemo() {
  const { tick, still } = useTick(1100);
  const t = still ? 99 : tick % (TEAM.length + 5);
  const rows = TEAM.map((p, i) => ({ ...p, s: stateOf(t, i) }));
  const inside = rows.filter((r) => r.s === 2).length;
  const door = rows.filter((r) => r.s === 1).length;
  return (
    <PhoneFrame label="Exemplo: a equipe do evento chega, aparece na porta e a portaria confirma a entrada de cada pessoa">
      <div className="rounded-2xl bg-sidebar p-3 text-sidebar-foreground">
        <p className="text-xs opacity-80">Festa de fim de ano · hoje</p>
        <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
          <div><p className="font-display text-2xl font-extrabold text-[#2fd07a]">{inside}</p><p className="text-[10px] opacity-80">entraram</p></div>
          <div><p className="font-display text-2xl font-extrabold text-[#ffd27a]">{door}</p><p className="text-[10px] opacity-80">na porta</p></div>
          <div><p className="font-display text-2xl font-extrabold">{TEAM.length - inside - door}</p><p className="text-[10px] opacity-80">a caminho</p></div>
        </div>
      </div>
      <ul className="divide-y rounded-2xl border bg-card shadow-card">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center gap-2.5 p-2.5">
            <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-primary-soft text-sm font-bold text-primary">{r.name[0]}</span>
            <span className="min-w-0 flex-1 text-sm"><span className="block font-semibold leading-tight">{r.name}</span><span className="text-xs text-muted-foreground">{r.role}</span></span>
            <Pill tone={r.s === 2 ? "ok" : r.s === 1 ? "wait" : "muted"}>{r.s === 1 && <DoorOpen className="size-3" />}{STATES[r.s]}</Pill>
          </li>
        ))}
      </ul>
      <div className={cn("flex items-center gap-2 rounded-2xl p-3 text-sm font-semibold transition-colors duration-500", inside === TEAM.length ? "bg-success-soft text-success" : "bg-muted text-muted-foreground")}>
        {inside === TEAM.length ? <BadgeCheck className="size-4" /> : <Users className="size-4" />}
        {inside === TEAM.length ? "Equipe completa, sem furo" : "Você vê quem chegou, em tempo real"}
      </div>
    </PhoneFrame>
  );
}
