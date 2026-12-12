import { describe, expect, it } from "vitest";
import { EXIT_CHOICES, exitPays, exitReady } from "./early-exit";

describe("saída antecipada", () => {
  it("tem a saída normal e as três saídas antes do fim", () => {
    expect(EXIT_CHOICES.map((c) => c.id)).toEqual(["turno", "liberado_sem_pagamento", "dispensado_sem_pagamento", "dispensado_pago"]);
  });
  it("só paga quem não foi liberado ou dispensado sem pagamento", () => {
    expect(exitPays(null)).toBe(true);
    expect(exitPays("dispensado_pago")).toBe(true);
    expect(exitPays("liberado_sem_pagamento")).toBe(false);
    expect(exitPays("dispensado_sem_pagamento")).toBe(false);
  });
  it("dispensar sem pagamento exige motivo", () => {
    expect(exitReady("dispensado_sem_pagamento", "")).toBe(false);
    expect(exitReady("dispensado_sem_pagamento", "Chegou alcoolizado")).toBe(true);
    expect(exitReady("liberado_sem_pagamento", "")).toBe(true);
    expect(exitReady(null, "x")).toBe(false);
  });
});
