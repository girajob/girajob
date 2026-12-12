import { describe, expect, it } from "vitest";
import { averageFace, faceDistance, faceProblem, identityVerdict, readsAgree } from "./face-rules";

const vec = (v: number) => new Array(128).fill(v);
const read = (over: Partial<{ score: number; w: number; frame: number; d: number[] }> = {}) => ({
  score: over.score ?? 0.9, box: { width: over.w ?? 200, height: over.w ?? 200 }, frameWidth: over.frame ?? 640, descriptor: over.d ?? vec(0.05),
});

describe("face rules", () => {
  it("measures distance and averages", () => {
    expect(faceDistance(vec(0), vec(0))).toBe(0);
    expect(faceDistance([0, 0], [3, 4])).toBe(5);
    expect(faceDistance([1], [1, 2])).toBe(Infinity);
    expect(averageFace([[0, 2], [2, 4]])).toEqual([1, 3]);
    expect(averageFace([])).toEqual([]);
  });
  it("explains what is wrong with a read", () => {
    expect(faceProblem([])).toMatch(/Posicione/);
    expect(faceProblem([read(), read()])).toMatch(/Só uma pessoa/);
    expect(faceProblem([read({ score: 0.3 })])).toMatch(/luz/);
    expect(faceProblem([read({ w: 60 })])).toMatch(/Aproxime/);
    expect(faceProblem([read({ w: 60 })], { minShare: 0.05 })).toBeNull();
    expect(faceProblem([read({ d: [1, 2] })])).toMatch(/tente de novo/);
    expect(faceProblem([read({ d: [] })], { framingOnly: true })).toBeNull();
    expect(faceProblem([read()])).toBeNull();
  });
  it("checks that reads agree", () => {
    expect(readsAgree([vec(0.05), vec(0.06), vec(0.04)])).toBe(true);
    expect(readsAgree([vec(0.05), vec(0.2)])).toBe(false);
  });
  it("turns the selfie × ID comparison into a hint", () => {
    expect(identityVerdict(0.3).tone).toBe("ok");
    expect(identityVerdict(0.55).tone).toBe("warn");
    expect(identityVerdict(0.8).tone).toBe("bad");
    expect(identityVerdict(null).tone).toBe("muted");
    expect(identityVerdict(undefined).text).toMatch(/antigo/);
  });
});
