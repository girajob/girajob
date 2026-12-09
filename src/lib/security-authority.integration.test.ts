// @vitest-environment node
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";

const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const ready = Boolean(url && key && serviceKey);
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const service = ready ? createClient<Database>(url ?? "", serviceKey ?? "", options) : null;
type Person = { id: string; api: SupabaseClient<Database> };
async function ok<T>(promise: PromiseLike<{ data: T; error: { message: string } | null }>) {
  const result = await promise;
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
function required<T>(value: T): NonNullable<T> {
  if (value == null) throw new Error("Missing fixture row");
  return value;
}

describe.skipIf(!ready)("selected authority security rules", () => {
  const people: Person[] = [];
  const companies: string[] = [];
  let owner: Person | undefined;
  let seller: Person | undefined;
  let recipient: Person | undefined;
  let company = "";
  let job = "";
  let plan = "";
  let notice = "";

  async function person(role: "contractor" | "seller") {
    if (!service || !url || !key) throw new Error("Missing credentials");
    const email = `authority-${randomUUID()}@example.com`;
    const password = randomUUID();
    const creation = await service.auth.admin.createUser({ email, password, email_confirm: true });
    if (creation.error || !creation.data.user) throw new Error("Cannot create fixture");
    const p = { id: creation.data.user.id, api: createClient<Database>(url, key, options) };
    people.push(p);
    await ok(service.from("user_roles").insert({ user_id: p.id, role }));
    const login = await p.api.auth.signInWithPassword({ email, password });
    if (login.error) throw new Error("Cannot sign in fixture");
    return p;
  }
  const jobRow = (user: Person) => ({ company_id: company, created_by: user.id,
    title: "Authority fixture", description: "Temporary security test", venue_name: "Test", city: "Belo Horizonte", state: "MG",
    starts_at: new Date(Date.now() + 72 * 3600000).toISOString(), ends_at: new Date(Date.now() + 78 * 3600000).toISOString(),
    positions: 1, pay_amount: 100, status: "draft" as const });

  beforeAll(async () => {
    if (!service) throw new Error("Missing credentials");
    owner = await person("contractor"); seller = await person("seller"); recipient = await person("contractor");
    const c = await ok(owner.api.from("companies").insert({ name: "Authority fixture", owner_id: owner.id }).select("id").single());
    company = required(c).id; companies.push(company);
    await ok(service.from("companies").update({ approval: "aprovada", publish_trusted: true }).eq("id", company));
    const p = await ok(service.from("plans").insert({ name: "Authority fixture", kind: "avulsa", price: 49.9, active: false, public: false }).select("id").single());
    plan = required(p).id;
    await ok(service.from("company_billing").insert({ company_id: company, plan_id: plan, custom_price: 49.9, credits: 0 }));
    job = required(await ok(owner.api.from("jobs").insert(jobRow(owner)).select("id").single())).id;
  }, 60000);

  afterAll(async () => {
    if (!service) return;
    if (notice) await ok(service.from("notifications").delete().eq("id", notice));
    for (const cid of companies) {
      await ok(service.from("notifications").delete().in("user_id", people.map(p => p.id)));
      await ok(service.from("payments").delete().eq("company_id", cid));
      await ok(service.from("jobs").delete().eq("company_id", cid));
      await ok(service.from("companies").delete().eq("id", cid));
    }
    if (plan) await ok(service.from("plans").delete().eq("id", plan));
    for (const p of people) await service.auth.admin.deleteUser(p.id);
  }, 60000);

  it("seller cannot claim ownership, but activation invitation still works", async () => {
    if (!seller || !recipient || !service) throw new Error("Missing fixture");
    const created = await ok(seller.api.rpc("seller_create_company", { _data: { name: "Seller authority fixture" } }));
    if (!created || typeof created !== "object" || Array.isArray(created) || typeof created["company_id"] !== "string" || typeof created["token"] !== "string") throw new Error("Invalid fixture");
    const cid = created["company_id"]; companies.push(cid);
    const attempt = await seller.api.from("companies").update({ owner_id: seller.id }).eq("id", cid);
    expect(attempt.error?.code).toBe("42501");
    expect(required(await ok(service.from("companies").select("owner_id").eq("id", cid).single())).owner_id).toBeNull();
    await ok(seller.api.from("companies").update({ phone: "31999999999" }).eq("id", cid));
    expect(await ok(recipient.api.rpc("accept_owner_invite", { _token: created["token"] }))).toBe(cid);
    expect(required(await ok(service.from("companies").select("owner_id").eq("id", cid).single())).owner_id).toBe(recipient.id);
  });
  it("caller cannot supply billing values during insert or update", async () => {
    if (!owner) throw new Error("Missing fixture");
    expect((await owner.api.from("jobs").insert({ ...jobRow(owner), billing_source: "cortesia", status: "published" })).error?.code).toBe("42501");
    expect((await owner.api.from("jobs").update({ billing_source: "cortesia", status: "published" }).eq("id", job)).error?.code).toBe("42501");
    expect((await owner.api.from("jobs").update({ billing_counted_at: new Date().toISOString() }).eq("id", job)).error?.code).toBe("42501");
  });
  it("publication without credit fails, with one credit consumes exactly one", async () => {
    if (!owner || !service) throw new Error("Missing fixture");
    const failed = await owner.api.from("jobs").update({ status: "published" }).eq("id", job);
    expect(failed.error?.details).toBe("sem_credito");
    await ok(service.from("company_billing").update({ credits: 1 }).eq("company_id", company));
    await ok(owner.api.from("jobs").update({ status: "published" }).eq("id", job));
    expect(required(await ok(owner.api.from("jobs").select("billing_source").eq("id", job).single())).billing_source).toBe("avulsa");
    expect(required(await ok(service.from("company_billing").select("credits").eq("company_id", company).single())).credits).toBe(0);
  });
  it("purchase quantity is bounded and its price is calculated on the server", async () => {
    if (!owner || !service) throw new Error("Missing fixture");
    for (const qty of [0, 51]) expect((await owner.api.rpc("buy_single_events", { _company: company, _qty: qty })).error).not.toBeNull();
    const payment = await ok(owner.api.rpc("buy_single_events", { _company: company, _qty: 2 }));
    if (!payment) throw new Error("Missing payment");
    const row = await ok(service.from("payments").select("quantity, total_charge, status").eq("id", payment).single());
    expect(row).toEqual({ quantity: 2, total_charge: 99.8, status: "pending" });
    expect(required(await ok(service.from("company_billing").select("credits").eq("company_id", company).single())).credits).toBe(0);
  });
  it("unrelated users cannot buy credits for another company", async () => {
    if (!seller) throw new Error("Missing fixture");
    expect((await seller.api.rpc("buy_single_events", { _company: company, _qty: 2 })).error?.message).toBe("Sem permissão");
  });
  it("delivery capability is service-only and bound to a single notice", async () => {
    if (!owner || !service) throw new Error("Missing fixture");
    notice = required(await ok(service.from("notifications").insert({ user_id: owner.id, title: "Security fixture", dispatched_at: new Date().toISOString() }).select("id").single())).id;
    const credential = required(await ok(service.from("notification_delivery_credentials").select("token").eq("notification_id", notice).single()));
    const exposed = await owner.api.from("notification_delivery_credentials").select("token").eq("notification_id", notice);
    expect(exposed.data ?? []).toEqual([]);
    expect((await owner.api.rpc("verify_notification_delivery", { _id: notice, _token: credential.token })).error).not.toBeNull();
    expect(await ok(service.rpc("verify_notification_delivery", { _id: notice, _token: randomUUID() }))).toBe(false);
    expect(await ok(service.rpc("verify_notification_delivery", { _id: randomUUID(), _token: credential.token }))).toBe(false);
    expect(await ok(service.rpc("verify_notification_delivery", { _id: notice, _token: credential.token }))).toBe(true);
  });
});