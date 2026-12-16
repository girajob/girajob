import { MascotPose } from "@/components/mascot-pose";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, BellOff } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Field } from "@/components/gj";
import { useMe } from "@/lib/session";
import { errMsg } from "@/lib/format";
import { getPushPublicKey } from "@/lib/notifications/push.functions";
import { ADMIN_KINDS, COMPANY_KINDS, isWhatsappKind, KIND_LABEL, PRO_KINDS, whatsappNumber, type NoticeKind } from "@/lib/notifications/kinds";
import { isIOSDevice } from "@/lib/install";
import { disablePush, enablePush, readPushState, refreshPushSubscription, type PushState } from "@/lib/push";

function usePushState() {
  const [state, setState] = useState<PushState | null>(null);
  useEffect(() => {
    let alive = true;
    void readPushState().then((s) => {
      if (!alive) return;
      setState(s);
      if (s === "on") void refreshPushSubscription().catch(() => {});
    });
    return () => { alive = false; };
  }, []);
  return [state, setState] as const;
}

/** Shown on the home screens. Permission is only requested after the tap on "Ativar avisos". */
/** iPhones set to hide previews show a notice with the icon only. */
const IOS_PREVIEW_TIP = "Se o aviso chegar sem texto, vá em Ajustes › Notificações › GiraJob › Mostrar Pré-visualizações › Sempre.";

export function EnableNoticesCard() {
  const [state, setState] = usePushState();
  const [busy, setBusy] = useState(false);
  const getKey = useServerFn(getPushPublicKey);
  if (!state || state === "on" || state === "unsupported") return null;

  async function activate() {
    setBusy(true);
    try {
      const next = await enablePush(() => getKey());
      setState(next);
      if (next === "on") toast.success("Avisos ativados neste aparelho", isIOSDevice() ? { description: IOS_PREVIEW_TIP, duration: 12000 } : undefined);
    } catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(false); }
  }

  return (
    <section className="flex flex-wrap items-center gap-4 rounded-2xl border-2 border-cta/40 bg-cta-soft p-4">
      <MascotPose pose="celular" className="w-14" />
      <div className="min-w-0 flex-1">
        <h2 className="font-bold">Ative os avisos para não perder convocações</h2>
        <p className="text-sm text-muted-foreground">
          {state === "ios-install" && "Para receber avisos no iPhone, toque em Compartilhar e depois em Adicionar à Tela de Início."}
          {state === "prompt" && "Você recebe um aviso no celular a cada novidade importante: contratação, candidatura, atraso ou aprovação pendente."}
          {state === "denied" && "Os avisos estão bloqueados neste aparelho. Libere as notificações do GiraJob nas configurações do navegador."}
          {state === "embedded" && "Abra o GiraJob direto no navegador ou no app instalado para ativar os avisos neste aparelho."}
        </p>
      </div>
      {state === "prompt" && <Button variant="cta" onClick={activate} disabled={busy}>{busy ? "Ativando…" : "Ativar avisos"}</Button>}
    </section>
  );
}

type Pref = { kind: string; push: boolean; whatsapp: boolean };

/** Perfil > Avisos: per-kind switches, WhatsApp number and consent. */
export function NoticeSettings({ audience }: { audience: "pro" | "company" | "admin" }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const uid = me?.user.id ?? "";
  const [pushState, setPushState] = usePushState();
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const kinds = audience === "pro" ? PRO_KINDS : audience === "admin" ? ADMIN_KINDS : COMPANY_KINDS;
  const prefs = useQuery({
    queryKey: ["notice-prefs", uid],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase.from("notification_preferences").select("kind, push, whatsapp").eq("user_id", uid);
      if (error) throw error;
      return data as Pref[];
    },
  });
  useEffect(() => {
    setPhone(me?.profile?.phone ?? "");
    setConsent(!!me?.profile?.whatsapp_opt_in);
  }, [me?.profile?.phone, me?.profile?.whatsapp_opt_in]);
  if (!me) return null;
  const optedIn = !!me.profile?.whatsapp_opt_in;
  const current = (kind: NoticeKind): Pref => prefs.data?.find((p) => p.kind === kind) ?? { kind, push: true, whatsapp: true };

  async function toggle(kind: NoticeKind, patch: Partial<Pref>) {
    const next = { ...current(kind), ...patch };
    const { error } = await supabase.from("notification_preferences").upsert({ user_id: uid, kind, push: next.push, whatsapp: next.whatsapp, updated_at: new Date().toISOString() });
    if (error) toast.error(errMsg(error));
    await qc.invalidateQueries({ queryKey: ["notice-prefs", uid] });
  }

  async function saveWhatsapp() {
    if (consent && !whatsappNumber(phone)) { toast.error("Informe um número de WhatsApp válido, com DDD"); return; }
    setSaving(true);
    try {
      const { error } = await supabase.from("profiles").update({ phone: phone.trim() || null, whatsapp_opt_in: consent }).eq("id", uid);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["me"] });
      toast.success(consent ? "WhatsApp ativado para os avisos" : "Avisos pelo WhatsApp desativados");
    } catch (e) { toast.error(errMsg(e)); }
    finally { setSaving(false); }
  }

  async function turnOff() {
    try { await disablePush(); setPushState(await readPushState()); toast.success("Avisos desativados neste aparelho"); }
    catch (e) { toast.error(errMsg(e)); }
  }

  return (
    <section className="rounded-2xl border bg-card p-5 shadow-card">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Bell className="size-5 text-primary" /> Avisos</h2>
      <p className="mt-1 text-sm text-muted-foreground">Escolha o que você quer receber no celular e no WhatsApp.</p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <th className="pb-2 font-semibold">Tipo de aviso</th>
              <th className="w-20 pb-2 text-center font-semibold">Celular</th>
              <th className="w-20 pb-2 text-center font-semibold">WhatsApp</th>
            </tr>
          </thead>
          <tbody>
            {kinds.map((kind) => {
              const p = current(kind);
              return (
                <tr key={kind} className="border-t">
                  <td className="py-3 pr-2 font-medium">{KIND_LABEL[kind]}</td>
                  <td className="text-center"><Switch checked={p.push} onCheckedChange={(v) => toggle(kind, { push: v })} aria-label={`${KIND_LABEL[kind]} no celular`} /></td>
                  <td className="text-center">
                    {isWhatsappKind(kind)
                      ? <Switch checked={optedIn && p.whatsapp} disabled={!optedIn} onCheckedChange={(v) => toggle(kind, { whatsapp: v })} aria-label={`${KIND_LABEL[kind]} no WhatsApp`} />
                      : <span className="text-xs text-muted-foreground">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {kinds.includes("empresa_desistencia") && <p className="mt-2 text-xs text-muted-foreground">Desistências só vão para o WhatsApp quando faltar menos de 24 horas para o evento.</p>}

      {audience !== "admin" && <EmailNotices on={(me.profile as { email_notices?: boolean | null } | null)?.email_notices !== false} email={me.user.email ?? null} />}

      <div className="mt-5 space-y-3 rounded-xl bg-muted p-4">
        <Field label="Número do WhatsApp" hint="Com DDD. Usamos o mesmo celular do seu cadastro.">
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(11) 99999-9999" maxLength={20} inputMode="tel" />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" />
          <span>Aceito receber avisos do GiraJob pelo WhatsApp</span>
        </label>
        <Button onClick={saveWhatsapp} disabled={saving}>{saving ? "Salvando…" : "Salvar WhatsApp"}</Button>
      </div>

      {pushState === "on" && isIOSDevice() && <p className="mt-3 text-xs text-muted-foreground">{IOS_PREVIEW_TIP}</p>}
      {pushState === "on" && (
        <Button variant="ghost" size="sm" className="mt-3" onClick={turnOff}><BellOff /> Desativar avisos neste aparelho</Button>
      )}
      {pushState && pushState !== "on" && pushState !== "unsupported" && <div className="mt-4"><EnableNoticesCard /></div>}
    </section>
  );
}

/** Important notices (approval, plan, payments, fees) also by e-mail; one switch for all of them. */
function EmailNotices({ on, email }: { on: boolean; email: string | null }) {
  const qc = useQueryClient();
  const [value, setValue] = useState(on);
  useEffect(() => setValue(on), [on]);
  async function change(v: boolean) {
    setValue(v);
    const rpc = supabase.rpc.bind(supabase) as unknown as (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>;
    const { error } = await rpc("set_my_email_notices", { _on: v });
    if (error) { setValue(!v); toast.error(errMsg(error)); return; }
    await qc.invalidateQueries({ queryKey: ["me"] });
    toast.success(v ? "Avisos importantes também por e-mail" : "E-mails desligados");
  }
  return (
    <div className="mt-5 flex items-start justify-between gap-4 rounded-xl border p-4">
      <div className="min-w-0">
        <p className="font-semibold">Avisos importantes por e-mail</p>
        <p className="text-sm text-muted-foreground">Aprovação do cadastro, plano, pagamentos, cobranças e taxas{email ? `, para ${email}` : ""}.</p>
      </div>
      <Switch checked={value} onCheckedChange={change} aria-label="Avisos importantes por e-mail" />
    </div>
  );
}
