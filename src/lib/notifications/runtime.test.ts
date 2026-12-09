// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const chain = {
    update: vi.fn(), eq: vi.fn(), is: vi.fn(), select: vi.fn(), lt: vi.fn(), gt: vi.fn(), order: vi.fn(),
    maybeSingle: vi.fn(), limit: vi.fn(), insert: vi.fn(),
  };
  return { rpc: vi.fn(), from: vi.fn(() => chain), chain };
});
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: mocks }));
import { sendNotification } from "./runtime.server";

afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });
function setup(authorized: boolean, claimed: boolean) {
  vi.stubEnv("VAPID_PRIVATE_KEY", "");
  vi.stubEnv("WHATSAPP_API_KEY", "");
  mocks.from.mockReturnValue(mocks.chain);
  mocks.rpc.mockResolvedValue({ data: authorized, error: null });
  for (const fn of [mocks.chain.update, mocks.chain.eq, mocks.chain.is, mocks.chain.select, mocks.chain.lt, mocks.chain.gt, mocks.chain.order]) fn.mockReturnValue(mocks.chain);
  mocks.chain.maybeSingle.mockResolvedValue({ data: claimed ? { id: "notice", user_id: "worker", title: "Test", body: null, link: "/inicio", kind: null, urgent: false, data: {} } : null, error: null });
  mocks.chain.limit.mockResolvedValue({ data: [], error: null });
  mocks.chain.insert.mockResolvedValue({ data: null, error: null });
}
describe("delivery authorization before side effects", () => {
  it("invalid capabilities cannot read recipients, claim notices or drain the queue", async () => {
    setup(false, false);
    expect(await sendNotification("notice", "wrong")).toBe(false);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("replayed requests do not send or drain the queue", async () => {
    setup(true, false);
    expect(await sendNotification("notice", "valid")).toBe(true);
    expect(mocks.from).toHaveBeenCalledExactlyOnceWith("notifications");
    expect(mocks.chain.insert).not.toHaveBeenCalled();
  });
  it("verified requests claim and record the notice delivery", async () => {
    setup(true, true);
    expect(await sendNotification("notice", "valid")).toBe(true);
    expect(mocks.chain.update).toHaveBeenCalledOnce();
    expect(mocks.chain.insert).toHaveBeenCalledWith({ notification_id: "notice", channel: "push", status: "sem_inscricao" });
  });
});