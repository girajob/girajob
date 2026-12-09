import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, ChevronsUpDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { errMsg } from "@/lib/format";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type Category = { id: string; name: string };

/** Lowercase without accents, so "garcom" finds "Garçom". */
export const normalizeText = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Searchable picker over the functions GiraJob has registered (professional_categories).
 * The contractor can only choose from the list; a missing function is asked for with request_category
 * and, while GiraJob decides, the role goes out as "Outros" with the typed name (onRequested).
 */
export function FunctionPicker({ value, categories, onChange, label, onRequested, jobId }: {
  value: string; categories: Category[]; onChange: (c: Category) => void; label: string;
  onRequested?: (name: string) => void; jobId?: string | undefined;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const current = categories.find((c) => c.id === value);
  const typed = search.trim().replace(/\s+/g, " ");

  async function ask() {
    setBusy(true);
    const { data, error } = await supabase.rpc("request_category", { _name: typed, ...(jobId ? { _job: jobId } : {}) });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    const r = data as unknown as { status: string; category_id?: string; name: string };
    if (r.status === "existente" && r.category_id) {
      await qc.invalidateQueries({ queryKey: ["categories"] });
      onChange({ id: r.category_id, name: r.name });
      toast.success(`${r.name} já existe e foi escolhida`);
    } else {
      toast.success(r.status === "ja_pedido"
        ? "Esta função já foi pedida. Enquanto a equipe GiraJob decide, o cargo vai como Outros."
        : "Pedido enviado. Avisamos quando a função for liberada. Enquanto isso, o cargo vai como Outros.");
      onRequested?.(typed);
    }
    setSearch("");
    setOpen(false);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" role="combobox" aria-expanded={open} aria-label={label}
          className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-input bg-card px-3 text-left text-sm">
          <span className={cn("truncate", !current && "text-muted-foreground")}>{current?.name ?? "Digite a função…"}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-64 p-0" align="start">
        <Command filter={(itemValue, search) => (normalizeText(itemValue).includes(normalizeText(search)) ? 1 : 0)}>
          <CommandInput placeholder="Ex.: eletricista, garçom, segurança" value={search} onValueChange={setSearch} maxLength={60} />
          <CommandList className="max-h-64">
            <CommandEmpty className="space-y-2 px-3 py-4 text-sm">
              <p className="text-muted-foreground">Não encontramos “{typed}”.</p>
              {onRequested && typed.length >= 3 && (
                <Button type="button" size="sm" className="h-auto min-h-9 whitespace-normal text-left" disabled={busy} onClick={() => void ask()}>
                  {busy ? "Enviando…" : `Pedir para liberar ${typed}`}
                </Button>
              )}
              {onRequested && typed.length < 3 && <p className="text-xs text-muted-foreground">Digite pelo menos 3 letras para pedir uma função nova.</p>}
            </CommandEmpty>
            {categories.map((c) => (
              <CommandItem key={c.id} value={c.name} onSelect={() => { onChange(c); setOpen(false); }}>
                <Check className={cn("mr-2 size-4", c.id === value ? "opacity-100" : "opacity-0")} />
                {c.name}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
