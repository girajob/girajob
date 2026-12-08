import { describe, expect, it } from "vitest";
import { duplicateForm, duplicateRoles, seriesDates, seriesProblem, seriesState, weekdaysLabel } from "./series";

describe("vaga que se repete", () => {
  it("mostra os dias como no selo", () => {
    expect(weekdaysLabel([6, 5])).toBe("sex e sáb");
    expect(weekdaysLabel([1, 3, 5])).toBe("seg, qua e sex");
    expect(weekdaysLabel([0])).toBe("dom");
  });
  it("sexta e sábado por 3 semanas são 6 vagas: a primeira e mais 5", () => {
    // 2026-12-11 is a Friday.
    expect(seriesDates("2026-12-11", { weekdays: [5, 6], until: null, weeks: 3 })).toEqual(["2026-12-12", "2026-12-18", "2026-12-19", "2026-12-25", "2026-12-26"]);
  });
  it("para na data final, mesmo com semanas sobrando", () => {
    expect(seriesDates("2026-12-11", { weekdays: [5, 6], until: "2026-12-18", weeks: 3 })).toEqual(["2026-12-12", "2026-12-18"]);
    expect(seriesDates("2026-12-11", { weekdays: [5], until: "2026-12-25", weeks: null })).toEqual(["2026-12-18", "2026-12-25"]);
  });
  it("pede dias e um fim", () => {
    expect(seriesProblem("2026-12-11", { weekdays: [], until: null, weeks: 3 })).toMatch(/dias da semana/);
    expect(seriesProblem("2026-12-11", { weekdays: [5], until: null, weeks: null })).toMatch(/até quando/);
    expect(seriesProblem("2026-12-11", { weekdays: [5], until: "2026-12-11", weeks: null })).toMatch(/depois da primeira/);
    expect(seriesProblem("2026-12-11", { weekdays: [5], until: null, weeks: 3 })).toBeNull();
  });
  it("pausada pode voltar; encerrada não", () => {
    expect(seriesState({ active: true, until: null }, "2026-12-11")).toBe("active");
    expect(seriesState({ active: false, until: "2027-01-10" }, "2026-12-11")).toBe("paused");
    expect(seriesState({ active: false, until: "2026-12-11" }, "2026-12-11")).toBe("ended");
  });
});

describe("duplicar vaga", () => {
  const form = { title: "Festa", category_id: "c", description: "d", venue_name: "Bar", positions: 3, address: "Rua A, 10", city: "São Paulo", state: "SP", date: "2026-12-11", start_time: "18:00", end_time: "23:00", pay_amount: 150, requirements: "r", benefits: "b", deadline_date: "2026-12-10", deadline_time: "12:00" };
  it("copia tudo e deixa só a data vazia", () => {
    expect(duplicateForm(form)).toEqual({ ...form, date: "", deadline_date: "", deadline_time: "" });
  });
  it("copia função, pessoas, diária e horário de entrada dos cargos, como cargos novos", () => {
    expect(duplicateRoles([{ id: "r1", category_id: "c", label: "Garçom", positions: 10, pay_amount: "150.00", entry_time: "17:00:00" }, { id: "r2", category_id: null, label: "Caixa", positions: 2, pay_amount: 120, entry_time: null }]))
      .toEqual([{ category_id: "c", label: "Garçom", positions: 10, pay_amount: 150, entry_time: "17:00:00" }, { category_id: "", label: "Caixa", positions: 2, pay_amount: 120, entry_time: "" }]);
  });
});
