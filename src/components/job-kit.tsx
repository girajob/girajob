import { useEffect, useState } from "react";
import { MoneyInput } from "@/components/money-input";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Package, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errMsg } from "@/lib/format";
import {
  groupByBooking,
  kitShortfall,
  kitState,
  KIT_STATE_LABEL,
  parseMoney,
  type KitLine,
} from "@/lib/kit";
import { cn } from "@/lib/utils";

type KitItem = {
  id: string;
  job_role_id: string;
  role_label: string;
  label: string;
  kind: string;
  item_order: number;
};

export function useJobKit(jobId: string) {
  return useQuery({
    queryKey: ["job-kit", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_kit", { _job: jobId });
      if (error) return [] as KitItem[];
      return (data ?? []) as KitItem[];
    },
  });
}
export function useJobKitBoard(jobId: string, enabled = true) {
  return useQuery({
    queryKey: ["job-kit-board", jobId],
    enabled,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_kit_board", { _job: jobId });
      if (error) return new Map<string, KitLine[]>();
      return groupByBooking((data ?? []) as KitLine[]);
    },
  });
}

/** Company job page: per role, "Teremos kit de entrega" and its items. */
export function JobKitSetup({ jobId, canEdit }: { jobId: string; canEdit: boolean }) {
  const roles = useQuery({
    queryKey: ["job-roles-kit", jobId],
    queryFn: async () => {
      const { data } = await supabase
        .from("job_roles")
        .select("id, label")
        .eq("job_id", jobId)
        .order("label");
      return data ?? [];
    },
  });
  const kit = useJobKit(jobId);
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  if (!roles.data?.length) return null;
  const byRole = (id: string) => (kit.data ?? []).filter((k) => k.job_role_id === id);
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-card">
      <h2 className="flex items-center gap-2 font-extrabold">
        <Package className="size-5 text-primary" /> Kit de entrega
      </h2>
      <p className="mb-3 text-sm text-muted-foreground">
        Cadastre os itens que você vai entregar ao profissional, como máquina de cartão, troco, crachá ou rádio. Na portaria você marca o que entregou,
        ele confirma no app que recebeu e, na saída, você registra a devolução.
      </p>
      <ul className="divide-y">
        {roles.data.map((r) => {
          const items = byRole(r.id);
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{r.label}</span>
                <span className="block text-sm text-muted-foreground">
                  {items.length
                    ? items
                        .map((i) => (i.kind === "valor" ? `${i.label} (valor)` : i.label))
                        .join(" · ")
                    : "Sem kit"}
                </span>
              </span>
              {canEdit && (
                <Button
                  size="sm"
                  variant={items.length ? "outline" : "secondary"}
                  onClick={() => setEditing(r)}
                >
                  {items.length ? "Editar kit" : "Cadastrar itens"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {editing && (
        <KitEditor
          jobId={jobId}
          role={editing}
          items={byRole(editing.id)}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

type Draft = { id?: string; label: string; kind: "item" | "valor" };

function KitEditor({
  jobId,
  role,
  items,
  onClose,
}: {
  jobId: string;
  role: { id: string; label: string };
  items: KitItem[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [on, setOn] = useState(items.length > 0);
  const [list, setList] = useState<Draft[]>(() =>
    items.length
      ? items.map((i) => ({
          id: i.id,
          label: i.label,
          kind: i.kind === "valor" ? "valor" : "item",
        }))
      : [
          { label: "Máquina de cartão", kind: "item" },
          { label: "Troco", kind: "valor" },
        ],
  );
  const [busy, setBusy] = useState(false);
  async function save() {
    const payload = on
      ? list
          .filter((d) => d.label.trim())
          .map((d) => ({ id: d.id ?? "", label: d.label.trim(), kind: d.kind }))
      : [];
    if (on && !payload.length) {
      toast.error("Coloque pelo menos um item, ou desligue o kit");
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc("set_role_kit", { _role: role.id, _items: payload });
    setBusy(false);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success(on ? `Kit de ${role.label} salvo` : `${role.label} sem kit`);
    void qc.invalidateQueries({ queryKey: ["job-kit", jobId] });
    void qc.invalidateQueries({ queryKey: ["job-kit-board", jobId] });
    onClose();
  }
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Kit de entrega · {role.label}</DialogTitle>
          <DialogDescription>
            Cadastre os itens que você vai entregar a quem trabalhar como {role.label}. O profissional confirma no app
            que recebeu. Use “Marcar” para objetos (dá para anotar o número da máquina) e “Valor” para dinheiro, como o
            troco: você digita quanto entregou e quanto voltou.
          </DialogDescription>
        </DialogHeader>
        <label className="flex items-center justify-between gap-3 rounded-xl border p-3 text-sm font-semibold">
          Entregar itens para {role.label}
          <Switch checked={on} onCheckedChange={setOn} />
        </label>
        {on && (
          <div className="space-y-2">
            {list.map((d, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  value={d.label}
                  maxLength={60}
                  aria-label={`Item ${i + 1}`}
                  placeholder="Ex.: Crachá"
                  onChange={(e) =>
                    setList((l) => l.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))
                  }
                />
                <div
                  role="radiogroup"
                  aria-label="Tipo"
                  className="flex shrink-0 rounded-lg border p-0.5 text-xs font-semibold"
                >
                  {(["item", "valor"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={d.kind === k}
                      onClick={() =>
                        setList((l) => l.map((x, j) => (j === i ? { ...x, kind: k } : x)))
                      }
                      className={cn(
                        "rounded-md px-2 py-1",
                        d.kind === k && "bg-primary text-primary-foreground",
                      )}
                    >
                      {k === "item" ? "Marcar" : "Valor"}
                    </button>
                  ))}
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Tirar item"
                  onClick={() => setList((l) => l.filter((_, j) => j !== i))}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
            {list.length < 15 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setList((l) => [...l, { label: "", kind: "item" }])}
              >
                <Plus /> Item
              </Button>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} disabled={busy}>
            {busy ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const STATE_TONE: Record<string, string> = {
  a_entregar: "bg-cta-soft text-cta-ink",
  aguardando_confirmacao: "bg-cta-soft text-cta-ink",
  com_a_pessoa: "bg-primary-soft text-primary",
  devolvido: "bg-success-soft text-success",
  devolvido_com_falta: "bg-destructive/10 text-destructive",
};

/** Small pill for the gate list and the team. */
export function KitPill({
  lines,
  onClick,
}: {
  lines: KitLine[] | undefined;
  onClick?: (() => void) | undefined;
}) {
  const st = kitState(lines ?? []);
  if (st === "sem_kit") return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("rounded-md px-1.5 py-0.5 text-left text-xs font-bold", STATE_TONE[st])}
    >
      {KIT_STATE_LABEL[st]}
    </button>
  );
}

/** Gate: hand over the kit, or record what came back. */
export function KitDialog({
  jobId,
  person,
  lines,
  onClose,
}: {
  jobId: string;
  person: { booking_id: string; name: string };
  lines: KitLine[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const delivered = lines.filter((l) => l.delivered_at);
  const withPerson = delivered.filter((l) => !l.returned_at);
  const notYet = lines.filter((l) => !l.delivered_at);
  const [mode, setMode] = useState<"entregar" | "devolver">(
    withPerson.length ? "devolver" : "entregar",
  );
  const returning = mode === "devolver";
  const pending = returning ? withPerson : notYet;
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [values, setValues] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // Delivery starts blank: the gate ticks only what it really hands over. Return lists only what is with the person.
    setPicked(Object.fromEntries(pending.map((l) => [l.item_id, returning])));
    setValues(
      Object.fromEntries(
        pending.map((l) => [
          l.item_id,
          returning && l.amount != null ? String(l.amount).replace(".", ",") : "",
        ]),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [person.booking_id, mode]);
  async function send() {
    const chosen = pending.filter((l) => picked[l.item_id]);
    if (!chosen.length) {
      toast.error(returning ? "Marque o que voltou" : "Marque o que foi entregue");
      return;
    }
    for (const l of chosen)
      if (l.kind === "valor" && parseMoney(values[l.item_id] ?? "") == null) {
        toast.error(`Digite o valor de ${l.label}`);
        return;
      }
    setBusy(true);
    const items = chosen.map((l) =>
      returning
        ? {
            item_id: l.item_id,
            returned_amount: l.kind === "valor" ? parseMoney(values[l.item_id] ?? "") : null,
            note: notes[l.item_id] ?? "",
          }
        : {
            item_id: l.item_id,
            amount: l.kind === "valor" ? parseMoney(values[l.item_id] ?? "") : null,
            note: notes[l.item_id] ?? "",
          },
    );
    const { data, error } = returning
      ? await supabase.rpc("return_kit", { _booking: person.booking_id, _items: items })
      : await supabase.rpc("deliver_kit", { _booking: person.booking_id, _items: items });
    setBusy(false);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    if (returning) {
      const short =
        (data as { shortfall?: { label: string; faltou: number }[] } | null)?.shortfall ?? [];
      if (short.length)
        toast.warning("Devolução registrada com falta", {
          description:
            short
              .map((s) => `${s.label}: faltou R$ ${Number(s.faltou).toFixed(2).replace(".", ",")}`)
              .join(" · ") + ". Se precisar, registre uma ocorrência.",
          duration: 10_000,
        });
      else toast.success("Devolução registrada");
    } else
      toast.success("Entrega registrada", { description: `${person.name} vai confirmar no app.` });
    void qc.invalidateQueries({ queryKey: ["job-kit-board", jobId] });
    onClose();
  }
  const short = kitShortfall(delivered);
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {returning ? "Devolução do kit" : "Entregar kit"} · {person.name}
          </DialogTitle>
          <DialogDescription>
            {returning
              ? "Marque o que voltou. No troco, digite quanto voltou."
              : "Marque só o que você está entregando agora. O que não marcar fica para depois, e na devolução só aparece o que foi entregue."}
          </DialogDescription>
        </DialogHeader>
        {withPerson.length > 0 && (
          <p className="rounded-xl bg-muted p-3 text-sm">
            <span className="font-semibold">Com a pessoa:</span>{" "}
            {withPerson
              .map((l) =>
                l.kind === "valor"
                  ? `${l.label} R$ ${Number(l.amount ?? 0)
                      .toFixed(2)
                      .replace(".", ",")}`
                  : `${l.label}${l.note ? ` nº ${l.note}` : ""}`,
              )
              .join(" · ")}
          </p>
        )}
        {withPerson.length > 0 && notYet.length > 0 && (
          <div role="tablist" className="flex rounded-lg border p-0.5 text-sm font-semibold">
            {(["devolver", "entregar"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={cn(
                  "flex-1 rounded-md px-2 py-1.5",
                  mode === m && "bg-primary text-primary-foreground",
                )}
              >
                {m === "devolver" ? "Registrar devolução" : `Entregar mais (${notYet.length})`}
              </button>
            ))}
          </div>
        )}
        {!pending.length ? (
          <p className="rounded-xl bg-success-soft p-3 text-sm font-semibold text-success">
            Tudo devolvido.
            {short.length
              ? ` Faltou: ${short.map((s) => `${s.label} R$ ${s.missing.toFixed(2).replace(".", ",")}`).join(", ")}.`
              : ""}
          </p>
        ) : (
          <ul className="space-y-2">
            {pending.map((l) => (
              <li key={l.item_id} className="rounded-xl border p-3">
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    className="size-5 accent-primary"
                    checked={!!picked[l.item_id]}
                    onChange={(e) => setPicked((p) => ({ ...p, [l.item_id]: e.target.checked }))}
                  />
                  {l.label}
                  {returning && l.kind === "valor" && (
                    <span className="text-sm font-normal text-muted-foreground">
                      (entregue R${" "}
                      {Number(l.amount ?? 0)
                        .toFixed(2)
                        .replace(".", ",")}
                      )
                    </span>
                  )}
                  {returning && l.note && (
                    <span className="text-sm font-normal text-muted-foreground">nº {l.note}</span>
                  )}
                </label>
                {picked[l.item_id] && l.kind === "valor" && (
                  <MoneyInput
                    className="mt-2"
                    placeholder={returning ? "Valor devolvido" : "Valor entregue"}
                    aria-label={`Valor de ${l.label}`}
                    value={values[l.item_id] ?? ""}
                    onValueChange={(nv) => setValues((v) => ({ ...v, [l.item_id]: nv }))}
                  />
                )}
                {picked[l.item_id] && l.kind !== "valor" && !returning && (
                  <Input
                    className="mt-2"
                    maxLength={80}
                    placeholder="Número ou observação (opcional)"
                    aria-label={`Número de ${l.label}`}
                    value={notes[l.item_id] ?? ""}
                    onChange={(e) => setNotes((v) => ({ ...v, [l.item_id]: e.target.value }))}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Fechar
          </Button>
          {pending.length > 0 && (
            <Button onClick={() => void send()} disabled={busy}>
              {busy ? "Salvando…" : returning ? "Registrar devolução" : "Registrar entrega"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
