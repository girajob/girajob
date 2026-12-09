import { useState } from "react";
import { Input } from "@/components/ui/input";
import { isValidCpf } from "@/lib/cpf";
import { maskCpfOrCnpj, onlyDigits } from "@/lib/masks";

/** One field for CNPJ or CPF: the mask follows what is typed. Looks the CNPJ up as soon as the 14 digits are in. */
export function DocumentField({ value, onChange, onCnpjComplete, emptyHint }: { value: string; onChange: (v: string) => void; onCnpjComplete?: (v: string) => void; emptyHint?: string }) {
  const [touched, setTouched] = useState(false);
  const digits = onlyDigits(value);
  const isCpf = digits.length === 11;
  const cpfWrong = touched && isCpf && !isValidCpf(digits);
  const incomplete = touched && digits.length > 0 && digits.length !== 11 && digits.length !== 14;
  const hint = cpfWrong ? "CPF inválido: confira os números."
    : incomplete ? "Faltam números: o CPF tem 11 e o CNPJ tem 14."
    : emptyHint && (digits.length === 14 || isCpf || !digits.length) ? emptyHint
    : digits.length === 14 ? "CNPJ: nome, endereço e telefone são preenchidos sozinhos."
    : isCpf ? "CPF: para quem trabalha sem empresa aberta (produtor, pessoa física)."
    : "Digite o CNPJ da empresa ou, se não tiver, o CPF do responsável.";
  return (
    <div className="space-y-1.5">
      <label htmlFor="doc-field" className="text-sm font-semibold">CNPJ ou CPF</label>
      <Input id="doc-field" value={value} inputMode="numeric" maxLength={18} placeholder="00.000.000/0000-00 ou 000.000.000-00"
        aria-invalid={cpfWrong || incomplete || undefined}
        onBlur={() => setTouched(true)}
        onChange={(e) => {
          const v = maskCpfOrCnpj(e.target.value);
          onChange(v);
          if (onlyDigits(v).length === 14 && onlyDigits(v) !== digits) onCnpjComplete?.(v);
        }} />
      <p className={`text-xs ${cpfWrong || incomplete ? "font-semibold text-destructive" : "text-muted-foreground"}`}>{hint}</p>
    </div>
  );
}
