import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type Category = { id: string; name: string };

/** Lowercase without accents, so "garcom" finds "Garçom". */
export const normalizeText = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Searchable picker over the functions GiraJob has registered (professional_categories).
 * The contractor can only choose from the list; a missing function is requested from support.
 */
export function FunctionPicker({ value, categories, onChange, label }: {
  value: string; categories: Category[]; onChange: (c: Category) => void; label: string;
}) {
  const [open, setOpen] = useState(false);
  const current = categories.find((c) => c.id === value);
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
          <CommandInput placeholder="Ex.: eletricista, garçom, segurança" />
          <CommandList className="max-h-64">
            <CommandEmpty className="px-3 py-4 text-sm text-muted-foreground">
              Não encontramos essa função. Fale com o suporte GiraJob para incluir.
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
