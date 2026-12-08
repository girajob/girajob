// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";

// Uses only disposable auth-session accounts. Fixture IDs are recorded for
// privileged cleanup; no application account or existing event is changed.
const path = process.env["TEST_FIRST_SESSION"];
const ownerPath = process.env["TEST_OWNER_SESSION"];
const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
function client(sessionPath: string) {
  if (!url || !key) throw new Error("Missing test connection");
  const session = JSON.parse(readFileSync(sessionPath, "utf8")) as { access_token: string; user_id: string };
  return { id: session.user_id, api: createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${session.access_token}` } } }) };
}
const pro = path ? client(path) : null;
const owner = ownerPath ? client(ownerPath) : null;
const jobs: string[] = [];
let company = "";
async function job(withRoles: boolean) {
  if (!owner) throw new Error("Disposable owner required");
  const day = new Date(); day.setUTCDate(day.getUTCDate() + 10 + jobs.length); day.setUTCHours(13, 0, 0, 0);
  const end = new Date(day); end.setUTCHours(23, 0, 0, 0);
  const result = await owner.api.from("jobs").insert({ company_id: company, created_by: owner.id, title: "Teste candidatura por cargo", description: "Teste temporário", venue_name: "Teste", city: "São Paulo", state: "SP", positions: withRoles ? 2 : 1, pay_amount: 120, starts_at: day.toISOString(), ends_at: end.toISOString(), status: "published" }).select("id").single();
  if (result.error) throw new Error(result.error.message);
  jobs.push(result.data.id);
  if (withRoles) {
    const { error } = await owner.api.rpc("sync_job_roles", { _job: result.data.id, _roles: [{ label: "Segurança", positions: 1, pay_amount: 250, entry_time: "10:00" }, { label: "Garçom", positions: 1, pay_amount: 180, entry_time: "13:00" }] });
    if (error) throw new Error(error.message);
  }
  const roles = await owner.api.from("job_roles").select("id,label").eq("job_id", result.data.id);
  if (roles.error) throw new Error(roles.error.message);
  return { id: result.data.id, security: roles.data.find((r) => r.label === "Segurança")?.id, waiter: roles.data.find((r) => r.label === "Garçom")?.id };
}

describe.skipIf(!pro || !owner || !url || !key)("RPCs existentes de candidatura por cargo", () => {
  beforeAll(async () => {
    if (!owner) throw new Error("Owner required");
    const result = await owner.api.from("companies").insert({ owner_id: owner.id, name: "Equipe teste candidatura" }).select("id").single();
    if (result.error) throw new Error(result.error.message);
    company = result.data.id;
  });
  afterAll(() => {
    const cleanupPath = process.env["TEST_CLEANUP_PATH"];
    if (cleanupPath) writeFileSync(cleanupPath, JSON.stringify({ company, jobs }));
  });
  it("impede o mesmo profissional de candidatar-se a dois cargos do evento", async () => {
    if (!pro) throw new Error("Professional required");
    const j = await job(true);
    if (!j.security || !j.waiter) throw new Error("Roles required");
    const a = await pro.api.rpc("apply_to_job_role", { _job: j.id, _role: j.security, _message: "Primeiro cargo" });
    expect(a.error).toBeNull();
    const b = await pro.api.rpc("apply_to_job_role", { _job: j.id, _role: j.waiter });
    expect(b.error?.message).toContain("Você já se candidatou a este evento");
    const rows = await pro.api.from("applications").select("job_role_id").eq("job_id", j.id).eq("professional_id", pro.id);
    expect(rows.data).toEqual([{ job_role_id: j.security }]);
  });
  it("contrata até o limite por cargo preservando valor, horário e outro cargo", async () => {
    if (!pro || !owner) throw new Error("Accounts required");
    const j = await job(true);
    if (!j.security || !j.waiter) throw new Error("Roles required");
    const a = await pro.api.rpc("apply_to_job_role", { _job: j.id, _role: j.security });
    const b = await owner.api.rpc("apply_to_job_role", { _job: j.id, _role: j.security });
    if (!a.data || !b.data) throw new Error(a.error?.message ?? b.error?.message ?? "Applications required");
    for (const id of [a.data, b.data]) {
      const approved = await owner.api.rpc("set_application_status", { _app: id, _status: "approved" });
      expect(approved.error).toBeNull();
    }
    const hire = await owner.api.rpc("confirm_hire", { _app: a.data });
    expect(hire.error).toBeNull();
    const overflow = await owner.api.rpc("confirm_hire", { _app: b.data });
    expect(overflow.error?.message).toContain("As vagas deste cargo já foram preenchidas");
    const occupancy = await owner.api.rpc("job_role_availability", { _job: j.id });
    expect(occupancy.data?.find((r) => r.job_role_id === j.security)?.filled).toBe(1);
    expect(occupancy.data?.find((r) => r.job_role_id === j.waiter)?.filled).toBe(0);
    const booking = await owner.api.from("bookings").select("pay_amount,role_label,starts_at").eq("application_id", a.data).single();
    expect(booking.data?.pay_amount).toBe(250);
    expect(booking.data?.role_label).toBe("Segurança");
    expect(booking.data?.starts_at.slice(11, 16)).toBe("13:00"); // 10:00 America/Sao_Paulo
    const changed = await owner.api.from("job_roles").update({ pay_amount: 999 }).eq("id", j.security);
    expect(changed.error?.message).toContain("mantenha nome, valor e horário");
  });
  it("evento antigo sem cargos mantém candidatura e contratação", async () => {
    if (!pro || !owner) throw new Error("Accounts required");
    const j = await job(false);
    const a = await pro.api.rpc("apply_to_job", { _job: j.id });
    if (!a.data) throw new Error(a.error?.message ?? "Application required");
    const approved = await owner.api.rpc("set_application_status", { _app: a.data, _status: "approved" });
    expect(approved.error).toBeNull();
    const hired = await owner.api.rpc("confirm_hire", { _app: a.data });
    expect(hired.error).toBeNull();
    const booking = await owner.api.from("bookings").select("job_role_id,pay_amount").eq("application_id", a.data).single();
    expect(booking.data?.job_role_id).toBeNull();
    expect(booking.data?.pay_amount).toBe(120);
  });
});
