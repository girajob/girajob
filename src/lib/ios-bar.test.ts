import { describe, expect, it } from "vitest";
import { barDrop } from "@/lib/ios-bar";

describe("barDrop", () => {
  it("is zero when the screen and the layout end together", () => {
    expect(barDrop(800, 0, 800)).toBe(0);
  });
  it("moves the bar down when the layout got stuck shorter than the screen", () => {
    expect(barDrop(500, 0, 800)).toBe(300);
    expect(barDrop(800, 120, 800)).toBe(120);
  });
  it("ignores the small changes of Safari's toolbar and bounce while scrolling", () => {
    expect(barDrop(800, 0, 830)).toBe(0);
    expect(barDrop(800, 12, 800)).toBe(0);
  });
  it("never moves it up (keyboard open)", () => {
    expect(barDrop(800, 0, 450)).toBe(0);
  });
});
