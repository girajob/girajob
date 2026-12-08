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
let otherCompany = "";
let nextDay = 10;
/** Each call uses a new day unless `sameDayAsLast` keeps the previous one. */
async function job(withRoles: boolean, opts: { sameDayAsLast?: boolean; other?: boolean } = {}) {
  if (!owner || !pro) throw new Error("Disposable accounts required");
  // The second company belongs to the other disposable account: one company per owner.
  const by = opts.other ? pro : owner;
  if (!opts.sameDayAsLast) nextDay += 1;
  const day = new Date(); day.setUTCDate(day.getUTCDate() + nextDay); day.setUTCHours(13, 0, 0, 0);
  const end = new Date(day); end.setUTCHours(23, 0, 0, 0);
  const result = await by.api.from("jobs").insert({ company_id: opts.other ? otherCompany : company, created_by: by.id, title: "Teste candidatura por cargo", description: "Teste temporário", venue_name: "Teste", city: "São Paulo", state: "SP", positions: withRoles ? 2 : 1, pay_amount: 120, starts_at: day.toISOString(), ends_at: end.toISOString(), status: "published" }).select("id").single();
  if (result.error) throw new Error(result.error.message);
  jobs.push(result.data.id);
  if (withRoles) {
    const { error } = await by.api.rpc("sync_job_roles", { _job: result.data.id, _roles: [{ label: "Segurança", positions: 1, pay_amount: 250, entry_time: "10:00" }, { label: "Garçom", positions: 1, pay_amount: 180, entry_time: "13:00" }] });
    if (error) throw new Error(error.message);
  }
  const roles = await by.api.from("job_roles").select("id,label").eq("job_id", result.data.id);
  if (roles.error) throw new Error(roles.error.message);
  return { id: result.data.id, security: roles.data.find((r) => r.label === "Segurança")?.id, waiter: roles.data.find((r) => r.label === "Garçom")?.id };
}

describe.skipIf(!pro || !owner || !url || !key)("RPCs existentes de candidatura por cargo", () => {
  beforeAll(async () => {
    if (!owner || !pro) throw new Error("Accounts required");
    const ensure = async (who: typeof owner, name: string) => {
      const found = await who.api.from("companies").select("id").eq("owner_id", who.id).maybeSingle();
      if (found.data) return found.data.id;
      const made = await who.api.from("companies").insert({ owner_id: who.id, name }).select("id").single();
      if (made.error) throw new Error(made.error.message);
      return made.data.id;
    };
    company = await ensure(owner, "Equipe teste candidatura");
    otherCompany = await ensure(pro, "Outra empresa teste");
  });
  afterAll(() => {
    const cleanupPath = process.env["TEST_CLEANUP_PATH"];
    if (cleanupPath) writeFileSync(cleanupPath, JSON.stringify({ company, otherCompany, jobs }));
  });
  it("impede o mesmo profissional de candidatar-se a dois cargos do evento", async () => {
    if (!pro) throw new Error("Professional required");
    const j = await job(true);
    if (!j.security || !j.waiter) throw new Error("Roles required");
    const a = await pro.api.rpc("apply_to_job_role", { _job: j.id, _role: j.security, _message: "Primeiro cargo" });
    expect(a.error).toBeNull();
    const b = await pro.api.rpc("apply_to_job_role", { _job: j.id, _role: j.waiter });
    expect(b.error?.message).toBe("ja_tem_vaga_no_dia");
    expect(JSON.parse(b.error?.details ?? "{}")).toMatchObject({ application_id: a.data, job_id: j.id, role_label: "Segurança", company_name: "Equipe teste candidatura" });
    const rows = await pro.api.from("applications").select("job_role_id").eq("job_id", j.id).eq("professional_id", pro.id);
    expect(rows.data).toEqual([{ job_role_id: j.security }]);
  });
  it("recusa outra vaga no mesmo dia e troca com switch_application", async () => {
    if (!pro || !owner) throw new Error("Accounts required");
    const first = await job(false);
    const second = await job(true, { sameDayAsLast: true, other: true });
    if (!second.waiter) throw new Error("Roles required");
    const a = await pro.api.rpc("apply_to_job", { _job: first.id });
    if (!a.data) throw new Error(a.error?.message ?? "Application required");
    const refused = await pro.api.rpc("apply_to_job_role", { _job: second.id, _role: second.waiter });
    expect(refused.error?.message).toBe("ja_tem_vaga_no_dia");
    expect(JSON.parse(refused.error?.details ?? "{}")).toMatchObject({ application_id: a.data, job_title: "Teste candidatura por cargo", company_name: "Equipe teste candidatura", status: "applied" });
    // Contratado na primeira (1 vaga: o evento fica preenchido), depois troca para a segunda.
    expect((await owner.api.rpc("set_application_status", { _app: a.data, _status: "approved" })).error).toBeNull();
    expect((await owner.api.rpc("confirm_hire", { _app: a.data })).error).toBeNull();
    expect((await owner.api.from("jobs").select("status").eq("id", first.id).single()).data?.status).toBe("filled");
    const stranger = await owner.api.rpc("switch_application", { _old_application: a.data, _new_job_role: second.waiter });
    expect(stranger.error?.message).toContain("Candidatura não encontrada");
    const switched = await pro.api.rpc("switch_application", { _old_application: a.data, _new_job_role: second.waiter });
    expect(switched.error).toBeNull();
    const mine = await pro.api.from("applications").select("id,job_id,status,job_role_id").in("job_id", [first.id, second.id]);
    expect(mine.data?.find((x) => x.job_id === first.id)?.status).toBe("withdrawn");
    expect(mine.data?.find((x) => x.job_id === second.id)).toMatchObject({ id: switched.data, status: "applied", job_role_id: second.waiter });
    const booking = await owner.api.from("bookings").select("status,late_cancellation,cancelled_at").eq("application_id", a.data).single();
    expect(booking.data?.status).toBe("cancelled");
    expect(booking.data?.late_cancellation).toBe(false); // faltam mais de 24 h
    expect(booking.data?.cancelled_at).not.toBeNull();
    // A vaga liberada volta a aceitar candidatos na hora e a empresa é avisada.
    expect((await owner.api.from("jobs").select("status").eq("id", first.id).single()).data?.status).toBe("published");
    const notes = await owner.api.from("notifications").select("title").eq("user_id", owner.id).ilike("title", "%desistiu de%");
    expect(notes.data?.[0]?.title).toMatch(/desistiu de Teste candidatura por cargo\. A vaga voltou a ficar aberta\.$/);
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
