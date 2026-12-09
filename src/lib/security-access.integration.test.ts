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
async function ok<T>(result: PromiseLike<{ data: T; error: { message: string } | null }>) {
  const response = await result;
  if (response.error) throw new Error(response.error.message);
  return response.data;
}

describe.skipIf(!ready)("selected security access rules", () => {
  const people: Person[] = [];
  let owner: Person | undefined;
  let worker: Person | undefined;
  let stranger: Person | undefined;
  let admin: Person | undefined;
  let company = "";
  let job = "";
  let application = "";
  let booking = "";
  let review = "";
  let file = "";

  async function person(role: "contractor" | "professional" | "admin") {
    if (!service || !url || !key) throw new Error("Missing test credentials");
    const password = randomUUID();
    const email = `security-check-${randomUUID()}@example.com`;
    const creation = await service.auth.admin.createUser({ email, password, email_confirm: true });
    if (creation.error) throw new Error(creation.error.message);
    const created = creation.data;
    if (!created.user) throw new Error("Missing test user");
    const api = createClient<Database>(url, key, options);
    const who = { id: created.user.id, api };
    people.push(who);
    await ok(service.from("user_roles").insert({ user_id: who.id, role }));
    const signIn = await api.auth.signInWithPassword({ email, password });
    if (signIn.error) throw new Error(signIn.error.message);
    return who;
  }

  beforeAll(async () => {
    if (!service) throw new Error("Missing test credentials");
    owner = await person("contractor");
    worker = await person("professional");
    stranger = await person("professional");
    admin = await person("admin");
    const c = await ok(owner.api.from("companies").insert({ name: "Security fixture", owner_id: owner.id, phone: "31999999999" }).select("id").single());
    if (!c) throw new Error("Missing company");
    company = c.id;
    const starts = new Date(Date.now() - 72 * 3600000).toISOString();
    const ends = new Date(Date.now() - 66 * 3600000).toISOString();
    const j = await ok(owner.api.from("jobs").insert({ company_id: company, created_by: owner.id, title: "Security fixture", description: "Temporary test", venue_name: "Test", city: "Belo Horizonte", state: "MG", starts_at: starts, ends_at: ends, positions: 1, pay_amount: 100, status: "draft" }).select("id").single());
    if (!j) throw new Error("Missing job");
    job = j.id;
    const a = await ok(service.from("applications").insert({ job_id: job, professional_id: worker.id }).select("id").single());
    if (!a) throw new Error("Missing application");
    application = a.id;
    const b = await ok(service.from("bookings").insert({ application_id: application, company_id: company, job_id: job, professional_id: worker.id, starts_at: starts, ends_at: ends }).select("id").single());
    if (!b) throw new Error("Missing booking");
    booking = b.id;
    const r = await ok(service.from("reviews").insert({ booking_id: booking, reviewer_id: owner.id, reviewee_id: worker.id, rating: 5 }).select("id").single());
    if (!r) throw new Error("Missing review");
    review = r.id;
    file = `${worker.id}/security-${randomUUID()}.png`;
    await ok(worker.api.storage.from("media").upload(file, new Uint8Array([137, 80, 78, 71]), { contentType: "image/png" }));
  }, 60000);

  afterAll(async () => {
    if (!service) return;
    if (file) await ok(service.storage.from("media").remove([file]));
    if (review) await ok(service.from("reviews").delete().eq("id", review));
    if (booking) await ok(service.from("bookings").delete().eq("id", booking));
    if (application) await ok(service.from("applications").delete().eq("id", application));
    if (job) await ok(service.from("jobs").delete().eq("id", job));
    if (company) await ok(service.from("companies").delete().eq("id", company));
    for (const p of people) {
      const deleted = await service.auth.admin.deleteUser(p.id);
      if (deleted.error) throw new Error(deleted.error.message);
    }
  }, 60000);

  it("ordinary users cannot read internal settings, administrators can", async () => {
    if (!stranger || !admin) throw new Error("Missing fixture");
    expect(await ok(stranger.api.from("platform_settings").select("key").eq("key", "notify_webhook_urls"))).toEqual([]);
    expect(await ok(admin.api.from("platform_settings").select("key").eq("key", "notify_webhook_urls"))).toEqual([{ key: "notify_webhook_urls" }]);
  });
  it("company contacts are visible only to authorized users", async () => {
    if (!stranger || !owner || !admin) throw new Error("Missing fixture");
    expect(await ok(stranger.api.from("companies").select("phone").eq("id", company))).toEqual([]);
    expect(await ok(owner.api.from("companies").select("phone").eq("id", company))).toEqual([{ phone: "31999999999" }]);
    expect(await ok(admin.api.from("companies").select("phone").eq("id", company))).toEqual([{ phone: "31999999999" }]);
  });
  it("reviews are visible to the parties, not unrelated users", async () => {
    if (!stranger || !owner || !worker) throw new Error("Missing fixture");
    expect(await ok(stranger.api.from("reviews").select("rating").eq("id", review))).toEqual([]);
    expect(await ok(owner.api.from("reviews").select("rating").eq("id", review))).toEqual([{ rating: 5 }]);
    expect(await ok(worker.api.from("reviews").select("rating").eq("id", review))).toEqual([{ rating: 5 }]);
  });
  it("unrelated users cannot download an unlinked media file", async () => {
    if (!stranger || !worker || !admin) throw new Error("Missing fixture");
    expect((await stranger.api.storage.from("media").createSignedUrl(file, 60)).error).not.toBeNull();
    expect((await worker.api.storage.from("media").createSignedUrl(file, 60)).error).toBeNull();
    expect((await admin.api.storage.from("media").createSignedUrl(file, 60)).error).toBeNull();
  });
  it("legacy image buckets reject unlinked images", async () => {
    if (!stranger) throw new Error("Missing fixture");
    for (const bucket of ["avatars", "banners"]) {
      expect(await ok(stranger.api.rpc("can_read_linked_media", { _bucket: bucket, _path: file }))).toBe(false);
    }
  });
  it("job display relationship works without exposing company contacts", async () => {
    if (!owner || !worker) throw new Error("Missing fixture");
    const result = await ok(owner.api.from("jobs").select("id, companies:company_display_info(name, logo_url)").eq("id", job).single());
    expect(result?.companies).toEqual({ name: "Security fixture", logo_url: null });
    const hired = await ok(owner.api.from("bookings").select("jobs(companies:company_display_info(name))").eq("id", booking).single());
    expect(hired?.jobs?.companies).toEqual({ name: "Security fixture" });
  });
});