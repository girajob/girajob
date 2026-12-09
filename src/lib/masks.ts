/** Input masks for Brazilian numbers: they format while typing and keep only what fits. */
const digits = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);

export function maskCnpj(v: string) {
  const d = digits(v, 14);
  return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
}

export function maskCep(v: string) {
  const d = digits(v, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

/** (11) 98877-1234 for mobiles, (11) 3333-4444 for landlines. */
export function maskPhone(v: string) {
  let all = v.replace(/\D/g, "");
  if (all.length > 11 && all.startsWith("55")) all = all.slice(2);
  const d = all.slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  const ddd = d.slice(0, 2), rest = d.slice(2);
  if (rest.length <= 4) return `(${ddd}) ${rest}`;
  const head = rest.length === 9 ? 5 : 4;
  return `(${ddd}) ${rest.slice(0, head)}-${rest.slice(head)}`;
}

export const onlyDigits = (v: string) => v.replace(/\D/g, "");
