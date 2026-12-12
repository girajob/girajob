import { describe, expect, it } from "vitest";
import { freshHere } from "./here";

describe("freshHere", () => {
  it("keeps a position for 2 hours", () => {
    const now = 10_000_000;
    expect(freshHere(JSON.stringify({ lat: -21.88, lng: -47.99, at: now - 60_000 }), now)).toEqual({ lat: -21.88, lng: -47.99 });
    expect(freshHere(JSON.stringify({ lat: -21.88, lng: -47.99, at: now - 3 * 3600_000 }), now)).toBeNull();
    expect(freshHere("x", now)).toBeNull();
    expect(freshHere(null, now)).toBeNull();
  });
});
