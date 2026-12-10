import { describe, expect, it } from "vitest";
import { installWayFor } from "./install";

describe("install card", () => {
  it("hides once installed", () => expect(installWayFor({ standalone: true, ios: true, hasPrompt: true })).toBe("installed"));
  it("offers the button on Android", () => expect(installWayFor({ standalone: false, ios: false, hasPrompt: true })).toBe("android"));
  it("explains Share on iPhone", () => expect(installWayFor({ standalone: false, ios: true, hasPrompt: false })).toBe("ios"));
  it("stays quiet where install is not possible", () => expect(installWayFor({ standalone: false, ios: false, hasPrompt: false })).toBe("none"));
});
