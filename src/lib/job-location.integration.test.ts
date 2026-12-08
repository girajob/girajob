// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";

// Runs only with two disposable sessions: a company owner and a professional who was not hired.
// Fixture IDs are written to TEST_CLEANUP_PATH for removal; no existing event is changed.
const proPath = process.env["TEST_FIRST_SESSION"];
const ownerPath = process.env["TEST_OWNER_SESSION"];
const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
const bartender = process.env["TEST_CATEGORY_ID"];
function client(sessionPath: string) {
  if (!url || !key) throw new Error("Missing test connection");
  const session = JSON.parse(readFileSync(sessionPath, "utf8")) as { access_token: string; user_id: string };
  return { id: session.user_id, api: createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${session.access_token}` } } }) };
}
const pro = proPath ? client(proPath) : null;
const owner = ownerPath ? client(ownerPath) : null;
const jobs: string[] = [];
const EXACT = { lat: -23.564886, lng: -46.651918 };
let company = "";
let day = Number(process.env["TEST_DAY_OFFSET"] ?? 20);

async function newJob() {
  if (!owner) throw new Error("Owner required");
  day += 1;
  const start = new Date(); start.setUTCDate(start.getUTCDate() + day); start.setUTCHours(13, 0, 0, 0);
  const end = new Date(start); end.setUTCHours(23, 0, 0, 0);
  const made = await owner.api.from("jobs").insert({ company_id: company, created_by: owner.id, title: "Teste mapa de vagas", description: "Teste temporário", venue_name: "Teste", address: "Avenida Paulista 1000", city: "São Paulo", state: "SP", positions: 1, pay_amount: 180, starts_at: start.toISOString(), ends_at: end.toISOString(), status: "published" }).select("id, approx_lat, approx_lng").single();
  if (made.error) throw new Error(made.error.message);
  jobs.push(made.data.id);
  return made.data;
}

describe.skipIf(!pro || !owner || !url || !key)("posição da vaga no banco", () => {
  beforeAll(async () => {
    if (!owner) throw new Error("Owner required");
    const found = await owner.api.from("companies").select("id").eq("owner_id", owner.id).maybeSingle();
    if (!found.data) throw new Error("The owner session needs a company");
    company = found.data.id;
  });
  afterAll(() => {
    const cleanupPath = process.env["TEST_CLEANUP_PATH"];
    if (cleanupPath) writeFileSync(cleanupPath, JSON.stringify({ jobs }));
  });

  it("sem posição (sem a busca de endereço) a vaga é criada normalmente", async () => {
    const j = await newJob();
    expect(j.approx_lat).toBeNull();
    expect(j.approx_lng).toBeNull();
  });

  it("vaga nova recebe a posição aproximada arredondada e o ponto de check-in exato", async () => {
    if (!owner) throw new Error("Owner required");
    const j = await newJob();
    const saved = await owner.api.rpc("set_job_location", { _job: j.id, _lat: EXACT.lat, _lng: EXACT.lng });
    expect(saved.error).toBeNull();
    const row = await owner.api.from("jobs").select("approx_lat, approx_lng").eq("id", j.id).single();
    expect(Number(row.data?.approx_lat)).toBe(-23.56);
    expect(Number(row.data?.approx_lng)).toBe(-46.65);
    const point = await owner.api.from("job_checkin_points").select("checkin_lat, checkin_lng").eq("job_id", j.id).single();
    expect(Number(point.data?.checkin_lat)).toBe(EXACT.lat);
    expect(Number(point.data?.checkin_lng)).toBe(EXACT.lng);
  });

  it("o profissional não lê nem altera o ponto exato de uma vaga em que não foi contratado, e passa a ler ao ser contratado", async () => {
    if (!owner || !pro) throw new Error("Accounts required");
    const j = await newJob();
    await owner.api.rpc("set_job_location", { _job: j.id, _lat: EXACT.lat, _lng: EXACT.lng });
    const hidden = await pro.api.from("job_checkin_points").select("checkin_lat, checkin_lng").eq("job_id", j.id);
    expect(hidden.error).toBeNull();
    expect(hidden.data).toEqual([]);
    const moved = await pro.api.rpc("set_job_location", { _job: j.id, _lat: 0, _lng: 0 });
    expect(moved.error?.message).toBe("forbidden");
    const showcase = await pro.api.from("jobs").select("*").eq("id", j.id).single();
    expect(Number(showcase.data?.approx_lat)).toBe(-23.56);
    expect(JSON.stringify(showcase.data)).not.toContain("564886");

    const applied = await pro.api.rpc("apply_to_job", { _job: j.id });
    expect(applied.error).toBeNull();
    const approved = await owner.api.rpc("set_application_status", { _app: applied.data as string, _status: "approved" });
    expect(approved.error).toBeNull();
    const hired = await owner.api.rpc("confirm_hire", { _app: applied.data as string });
    expect(hired.error).toBeNull();
    const visible = await pro.api.from("job_checkin_points").select("checkin_lat, checkin_lng").eq("job_id", j.id).single();
    expect(Number(visible.data?.checkin_lat)).toBe(EXACT.lat);
  });

  it("a busca por área do mapa encontra a vaga nova, só com a posição aproximada", async () => {
    if (!owner || !pro) throw new Error("Accounts required");
    const j = await newJob();
    await owner.api.rpc("set_job_location", { _job: j.id, _lat: EXACT.lat, _lng: EXACT.lng });
    if (bartender) {
      const roles = await owner.api.rpc("sync_job_roles", { _job: j.id, _roles: [{ label: "Bartender", category_id: bartender, positions: 1, pay_amount: 220, entry_time: "13:00" }] });
      expect(roles.error).toBeNull();
    }
    const near = await pro.api.rpc("jobs_in_area", { _min_lat: -23.6, _max_lat: -23.5, _min_lng: -46.7, _max_lng: -46.6 });
    expect(near.error).toBeNull();
    const hit = near.data?.find((r) => r.id === j.id);
    expect(hit).toMatchObject({ approx_lat: -23.56, approx_lng: -46.65, pay_amount: 180, city: "São Paulo" });
    expect(JSON.stringify(hit)).not.toContain("564886");
    const far = await pro.api.rpc("jobs_in_area", { _min_lat: -20, _max_lat: -19, _min_lng: -45, _max_lng: -44 });
    expect(far.data?.some((r) => r.id === j.id)).toBe(false);
  });
});
