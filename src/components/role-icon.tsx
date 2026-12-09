import { Briefcase, Calculator, Camera, Car, ChefHat, ConciergeBell, Coffee, HandPlatter, HeartPulse, Martini, Megaphone, Music, Package, ShieldCheck, SprayCan, Ticket, type LucideIcon } from "lucide-react";
import { roleIconKey, type RoleIconKey } from "@/lib/role-icons";

const ICONS: Record<RoleIconKey, LucideIcon> = {
  garcom: HandPlatter, caixa: Calculator, seguranca: ShieldCheck, bar: Martini, cozinha: ChefHat, limpeza: SprayCan,
  recepcao: ConciergeBell, manobrista: Car, promotor: Megaphone, montagem: Package, som: Music, saude: HeartPulse,
  foto: Camera, cafe: Coffee, bilheteria: Ticket, outro: Briefcase,
};

/** Small picture for a job function (garçom, caixa, segurança…), chosen from its name. */
export function RoleIcon({ name, className }: { name: string | null | undefined; className?: string }) {
  const Icon = ICONS[roleIconKey(name)];
  return <Icon className={className} aria-hidden />;
}
