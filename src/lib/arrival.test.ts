import { describe, expect, it } from "vitest";
import { arrivalText, retimeRoles, teamArrival } from "./arrival";

describe("team arrival", () => {
  it("reads the shared time", () => {
    expect(teamArrival([{ entry_time: "17:00" }, { entry_time: "17:00" }], "18:00")).toBe("17:00");
    expect(teamArrival([{ entry_time: "17:00" }, { entry_time: "16:00" }], "18:00")).toBe("18:00");
    expect(teamArrival([], "18:00")).toBe("18:00");
  });
  it("moves only the roles that followed it", () => {
    const r = retimeRoles([{ entry_time: "18:00" }, { entry_time: "" }, { entry_time: "15:00" }], "18:00", "17:00");
    expect(r.map((x) => x.entry_time)).toEqual(["17:00", "17:00", "15:00"]);
  });
  it("tells the worker when to arrive", () => {
    expect(arrivalText("17:00", "18:00", "23:00")).toBe("Chegue até 17:00 · evento das 18:00 às 23:00");
    expect(arrivalText("18:00", "18:00", "23:00")).toBe("Chegue até 18:00 · termina às 23:00");
  });
});
