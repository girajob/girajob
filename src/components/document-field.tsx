import { useState } from "react";
import { Input } from "@/components/ui/input";
import { isValidCpf } from "@/lib/cpf";
import { docKindOf, maskDocument, onlyDigits, type DocKind } from "@/lib/masks";

/** CNPJ or, for someone without a company, CPF. Looks the CNPJ up as soon as the 14 digits are typed. */
export function DocumentField({ value, onChange, onCnpjComplete }: { value: string; onChange: (v: string) => void; onCnpjComplete?: (v: string) => void }) {
  const [kind, setKind] = useState<DocKind>(() => (value ? docKindOf(value) : "cnpj"));
  const digits = onlyDigits(value);
  const cpfWrong = kind === "cpf" && digits.length === 11 && !isValidCpf(digits);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">{kind === "cnpj" ? "CNPJ" : "CPF do responsável"}</span>
        <div className="inline-flex rounded-lg border p-0.5 text-xs" role="radiogroup" aria-label="Tipo de documento">
          {([["cnpj", "Tem CNPJ"], ["cpf", "Sem CNPJ (CPF)"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => { setKind(k); onChange(""); }}
              className={`rounded-md px-2 py-1 font-bold ${kind === k ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{l}</button>
          ))}
        </div>
      </div>
      <Input aria-label={kind === "cnpj" ? "CNPJ" : "CPF"} value={value} inputMode="numeric" maxLength={kind === "cnpj" ? 18 : 14}
        placeholder={kind === "cnpj" ? "00.000.000/0000-00" : "000.000.000-00"} aria-invalid={cpfWrong || undefined}
        onChange={(e) => {
          const v = maskDocument(e.target.value, kind);
          onChange(v);
          if (kind === "cnpj" && onlyDigits(v).length === 14 && onlyDigits(v) !== digits) onCnpjComplete?.(v);
        }} />
      <p className={`text-xs ${cpfWrong ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
        {cpfWrong ? "CPF inválido: confira os números." : kind === "cnpj" ? "Preenche nome, endereço e telefone sozinho." : "Para quem trabalha sem empresa aberta (produtor, pessoa física)."}
      </p>
    </div>
  );
}
