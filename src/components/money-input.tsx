import { forwardRef } from "react";
import { Input } from "@/components/ui/input";
import { maskMoney } from "@/lib/masks";
import { cn } from "@/lib/utils";

/** Money field with the Brazilian mask: typing 100000 shows 1.000,00. value/onChange carry the masked text
 *  (read it with moneyNumber from @/lib/masks; show stored numbers with moneyText). */
export const MoneyInput = forwardRef<HTMLInputElement, Omit<React.ComponentProps<typeof Input>, "value" | "onChange"> & {
  value: string;
  onValueChange: (v: string) => void;
}>(function MoneyInput({ value, onValueChange, className, placeholder, ...rest }, ref) {
  return (
    <div className="relative">
      <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">R$</span>
      <Input
        ref={ref}
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder ?? "0,00"}
        value={value}
        onChange={(e) => onValueChange(maskMoney(e.target.value))}
        className={cn("pl-9 text-right tabular-nums", className)}
        {...rest}
      />
    </div>
  );
});
