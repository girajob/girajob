// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";

// Runs only with disposable sessions: the company owner, three approved professionals, an admin and
// the owner of another company, plus the server key to read the audit log. Whoever creates the
// sessions removes the accounts and everything they own afterwards; no existing event is changed.
const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const paths = [process.env["TEST_OWNER_SESSION"], process.env["TEST_PRO_A"], process.env["TEST_PRO_B"], process.env["TEST_PRO_C"], process.env["TEST_ADMIN_SESSION"], process.env["TEST_OTHER_OWNER_SESSION"]];
const ready = !!url && !!key && !!serviceKey && paths.every(Boolean);
function client(sessionPath: string) {
  const session = JSON.parse(readFileSync(sessionPath, "utf8")) as { access_token: string; user_id: string };
  return { id: session.user_id, api: createClient<Database>(url!, key!, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${session.access_token}` } } }) };
}
const [owner, a, b, c, admin, other] = ready ? paths.map((p) => client(p!)) : [];
const svc = ready ? createClient<Database>(url!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
type Who = NonNullable<typeof owner>;
const HOUR = 3_600_000;
const FULL = /^\d{3}\.\d{3}\.\d{3}-\d{2}$/;

async function ok<T>(run: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const r = await run;
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>; // RPCs that return nothing are awaited only for their error
}

describe.skipIf(!ready)("lista de presença e CPF", () => {
  let job = ""; let waiter = ""; let guard = ""; let bookA = "";
  const fullRequests = async () => ok(svc!.from("audit_logs").select("actor_id, details").eq("action", "attendance_full_cpf").eq("entity_id", job).order("created_at"));

  beforeAll(async () => {
    const company = await ok(owner!.api.from("companies").select("id").eq("owner_id", owner!.id).single());
    const start = new Date(Date.now() + 3 * HOUR);
    const made = await ok(owner!.api.from("jobs").insert({ company_id: company.id, created_by: owner!.id, title: "Presença Teste", description: "Teste temporário", venue_name: "Teste", city: "São Paulo", state: "SP", positions: 3, pay_amount: 200, starts_at: start.toISOString(), ends_at: new Date(start.getTime() + 6 * HOUR).toISOString(), status: "published" }).select("id").single());
    job = made.id;
    await ok(owner!.api.rpc("sync_job_roles", { _job: job, _roles: [{ label: "Garçom", positions: 2, pay_amount: 200 }, { label: "Segurança", positions: 1, pay_amount: 250 }] }));
    const roles = await ok(owner!.api.from("job_roles").select("id, label").eq("job_id", job));
    waiter = roles.find((r) => r.label === "Garçom")!.id;
    guard = roles.find((r) => r.label === "Segurança")!.id;
    const hire = async (who: Who, role: string) => {
      const app = await ok(who.api.rpc("apply_to_job_role", { _job: job, _role: role }));
      await ok(owner!.api.rpc("set_application_status", { _app: app, _status: "approved" }));
      return ok(owner!.api.rpc("confirm_hire", { _app: app }));
    };
    bookA = await hire(a!, waiter);
    await hire(b!, waiter);
    await hire(c!, guard);
    await ok(owner!.api.rpc("manual_check_in", { _booking: bookA, _document_type: "RG", _reason: "Sem bateria" }));
  }, 120_000);

  it("o CPF só entra com os dígitos verificadores certos e só o dono lê o próprio", { timeout: 60_000 }, async () => {
    for (const bad of ["52998224726", "11111111111", "529.982.247-25", "5299822472"]) {
      expect((await a!.api.from("profiles").update({ cpf: bad }).eq("id", a!.id).select("cpf")).error, bad).not.toBeNull();
    }
    expect((await ok(a!.api.from("profiles").update({ cpf: "52998224725" }).eq("id", a!.id).select("cpf").single())).cpf).toBe("52998224725");
    await ok(b!.api.from("profiles").update({ cpf: "11144477735" }).eq("id", b!.id).select("cpf").single());
    // The company cannot read the professional's profile row, and applicant lists carry no CPF.
    expect((await owner!.api.from("profiles").select("cpf").eq("id", a!.id)).data).toEqual([]);
    expect((await b!.api.from("profiles").select("cpf").eq("id", a!.id)).data).toEqual([]);
    const applicants = JSON.stringify([
      (await owner!.api.rpc("job_applicants_with_role", { _job: job })).data,
      (await owner!.api.rpc("job_checkin_board", { _job: job })).data,
      (await owner!.api.rpc("job_applicant_track_record", { _job: job })).data,
    ]);
    expect(applicants).toContain("Ana Lima Teste");
    expect(applicants).not.toMatch(/529\D?982\D?247|111\D?444\D?777/);
  });

  it("profissional e empresa de outra vaga não conseguem chamar", { timeout: 60_000 }, async () => {
    for (const who of [a!, c!, other!]) {
      for (const full of [false, true]) {
        const r = await who.api.rpc("attendance_list", { _job: job, _full_cpf: full });
        expect(r.error?.message).toBe("Sem permissão");
        expect(r.data).toBeNull();
      }
    }
    expect(await fullRequests()).toEqual([]);
  });

  it("sem _full_cpf nenhum CPF sai completo; sem CPF sai 'não informado'", { timeout: 60_000 }, async () => {
    const rows = await ok(owner!.api.rpc("attendance_list", { _job: job }));
    expect(rows).toHaveLength(3);
    const by = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(by["Ana Lima Teste"]).toMatchObject({ cpf: "***.982.247-**", role_label: "Garçom", entry_method: "portaria", entry_document: "RG", entry_distance_m: null, exit_at: null });
    expect(by["Ana Lima Teste"]!.entry_at).not.toBeNull();
    expect(by["Diego Moura Teste"]).toMatchObject({ cpf: "***.444.777-**", entry_at: null, entry_method: null });
    expect(by["Rita Campos Teste"]).toMatchObject({ cpf: "não informado", role_label: "Segurança" });
    expect(rows.some((r) => FULL.test(r.cpf))).toBe(false);
    expect(JSON.stringify(rows)).not.toMatch(/52998224725|529\.982|247-25/);
    expect(await fullRequests()).toEqual([]);
  });

  it("com _full_cpf sai completo e grava quem pediu", { timeout: 60_000 }, async () => {
    const rows = await ok(owner!.api.rpc("attendance_list", { _job: job, _full_cpf: true }));
    const by = Object.fromEntries(rows.map((r) => [r.name, r.cpf]));
    expect(by).toEqual({ "Ana Lima Teste": "529.982.247-25", "Diego Moura Teste": "111.444.777-35", "Rita Campos Teste": "não informado" });
    expect(await fullRequests()).toEqual([{ actor_id: owner!.id, details: { job_role_id: null, people: 3 } }]);
    // The admin can ask too, and that request is recorded under the admin.
    await ok(admin!.api.rpc("attendance_list", { _job: job, _job_role: guard, _full_cpf: true }));
    expect((await fullRequests()).at(-1)).toEqual({ actor_id: admin!.id, details: { job_role_id: guard, people: 1 } });
  });

  it("filtrar por cargo traz só aquele setor", { timeout: 60_000 }, async () => {
    const guards = await ok(owner!.api.rpc("attendance_list", { _job: job, _job_role: guard }));
    expect(guards.map((r) => [r.name, r.role_label])).toEqual([["Rita Campos Teste", "Segurança"]]);
    const waiters = await ok(owner!.api.rpc("attendance_list", { _job: job, _job_role: waiter }));
    expect(waiters.map((r) => r.name)).toEqual(["Ana Lima Teste", "Diego Moura Teste"]);
    // A role of another job brings nobody.
    expect(await ok(owner!.api.rpc("attendance_list", { _job: job, _job_role: job }))).toEqual([]);
  });
});
