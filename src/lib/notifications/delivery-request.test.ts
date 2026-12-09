// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { handleDeliveryRequest, notificationLink, NOTIFICATION_APP_URL } from "./delivery-request";

const id = "bc2a77ef-9d14-4b6e-a4c4-2dc62fc77f11";
const token = "ed3c13d3-13b7-4c50-9b49-e0baa0e93fc7";
const request = (body: unknown) => new Request("https://attacker.example/api/public/notifications/send", {
  method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
});
describe("notification delivery authorization", () => {
  it("refuses calls naming only a notification without invoking delivery", async () => {
    const send = vi.fn(async () => true);
    expect((await handleDeliveryRequest(request({ id }), send)).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });
  it("refuses a wrong capability", async () => {
    expect((await handleDeliveryRequest(request({ id, token }), async () => false)).status).toBe(401);
  });
  it("accepts a verified capability without passing the caller origin", async () => {
    const send = vi.fn(async () => true);
    expect((await handleDeliveryRequest(request({ id, token }), send)).status).toBe(200);
    expect(send).toHaveBeenCalledExactlyOnceWith(id, token);
  });
  it("links always use the trusted app domain", () => {
    expect(notificationLink("/profissional/agenda", NOTIFICATION_APP_URL)).toBe("https://girajob.com.br/profissional/agenda");
    for (const link of ["https://attacker.example/foo", "//attacker.example/foo", "javascript:alert(1)"]) {
      expect(notificationLink(link, NOTIFICATION_APP_URL)).toBe("https://girajob.com.br/inicio");
    }
  });
});