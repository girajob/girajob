// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";

// Runs only with disposable sessions: a company owner and three approved professionals who share
// the owner's test city and the category TEST_CATEGORY, plus the server key to block the fixture
// company. Fixture IDs go to TEST_CLEANUP_PATH for removal; no existing event is changed.
const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const category = process.env["TEST_CATEGORY"];
const city = process.env["TEST_CITY"];
const paths = [process.env["TEST_OWNER_SESSION"], process.env["TEST_PRO_A"], process.env["TEST_PRO_B"], process.env["TEST_PRO_C"]];
const ready = !!url && !!key && !!serviceKey && !!category && !!city && paths.every(Boolean);
function client(sessionPath: string) {
  const session = JSON.parse(readFileSync(sessionPath, "utf8")) as { access_token: string; user_id: string };
  return { id: session.user_id, api: createClient<Database>(url!, key!, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${session.access_token}` } } }) };
}
const [owner, a, b, c] = ready ? paths.map((p) => client(p!)) : [];
const svc = ready ? createClient<Database>(url!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const jobs: string[] = [];
let company = "";
const HOUR = 3_600_000;
type Who = NonNullable<typeof owner>;
type Result = { called: number; notified: number; referrals: number; open: number; positions: number };

async function ok<T>(run: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const r = await run;
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>; // void RPCs return null
}
const notices = async (who: Who, job: string) =>
  ok(who.api.from("notifications").select("title, body, kind, link").eq("user_id", who.id).eq("link", `/profissional/vagas/${job}`).order("created_at"));
const expand = (role: string, extra: number, askReferral = false) => owner!.api.rpc("expand_job_role", { _job_role: role, _extra: extra, _ask_referral: askReferral });

describe.skipIf(!ready)("ampliar as vagas de um cargo", () => {
  let job = ""; let role = ""; let waitB = "";

  beforeAll(async () => {
    const found = await owner!.api.from("companies").select("id").eq("owner_id", owner!.id).maybeSingle();
    if (!found.data) throw new Error("The owner session needs a company");
    company = found.data.id;
    const start = new Date(Date.now() + 72 * HOUR);
    const made = await ok(owner!.api.from("jobs").insert({ company_id: company, created_by: owner!.id, title: "Teste ampliar vagas", description: "Teste temporário", venue_name: "Teste", city: city!, state: "SP", positions: 1, pay_amount: 150, starts_at: start.toISOString(), ends_at: new Date(start.getTime() + 6 * HOUR).toISOString(), status: "published" }).select("id").single());
    job = made.id; jobs.push(job);
    await ok(owner!.api.rpc("sync_job_roles", { _job: job, _roles: [{ label: "Garçom", positions: 1, pay_amount: 150, category_id: category! }] }));
    role = (await ok(owner!.api.from("job_roles").select("id").eq("job_id", job).single())).id;
    // A is hired (the event becomes "preenchida"), B waits on the reserve list, C has nothing to do with the event.
    const appA = await ok(a!.api.rpc("apply_to_job_role", { _job: job, _role: role }));
    const appB = await ok(b!.api.rpc("apply_to_job_role", { _job: job, _role: role }));
    waitB = await ok(owner!.api.rpc("add_to_waitlist", { _application: appB }));
    await ok(owner!.api.rpc("set_application_status", { _app: appA, _status: "approved" }));
    await ok(owner!.api.rpc("confirm_hire", { _app: appA }));
  }, 60_000);
  afterAll(async () => {
    if (company) await svc!.from("companies").update({ blocked: false, blocked_reason: null }).eq("id", company);
    const cleanupPath = process.env["TEST_CLEANUP_PATH"];
    if (cleanupPath) writeFileSync(cleanupPath, JSON.stringify({ jobs }));
  });

  it("ampliar uma vaga preenchida volta a publicá-la e chama a reserva primeiro", { timeout: 60_000 }, async () => {
    expect((await ok(owner!.api.from("jobs").select("status").eq("id", job).single())).status).toBe("filled");
    // Limits and ownership.
    expect((await expand(role, 0)).error?.message).toBe("Informe de 1 a 50 vagas a mais");
    expect((await expand(role, 51)).error?.message).toBe("Informe de 1 a 50 vagas a mais");
    expect((await c!.api.rpc("expand_job_role", { _job_role: role, _extra: 1 })).error?.message).toBe("Sem permissão");

    // Two more spots: B (reserve) takes the first one, only the other becomes a notice.
    const result = (await ok(expand(role, 2))) as Result;
    expect(result).toMatchObject({ called: 1, open: 1, positions: 3 });
    expect(result.notified).toBeGreaterThanOrEqual(1);
    const after = await ok(owner!.api.from("jobs").select("status, positions").eq("id", job).single());
    expect(after).toEqual({ status: "published", positions: 3 });
    expect((await ok(owner!.api.from("job_roles").select("positions").eq("id", role).single())).positions).toBe(3);
    expect((await ok(owner!.api.from("waitlist").select("status").eq("id", waitB).single())).status).toBe("chamado");

    const forC = await notices(c!, job);
    expect(forC).toHaveLength(1);
    expect(forC[0]?.kind).toBe("vagas_novas");
    expect(forC[0]?.body).toMatch(/^Abriu 1 vaga de Garçom no Teste ampliar vagas, \d\d\/\d\d\. Diária R\$ 150,00\.$/);
    // The one on the reserve list gets the call, not the "vagas novas" notice.
    expect(await notices(b!, job)).toHaveLength(0);
    const audit = await ok(svc!.from("audit_logs").select("details").eq("action", "expand_job_role").eq("entity_id", role));
    expect(audit[0]?.details).toMatchObject({ extra: 2, from: 1, to: 3, job_status_before: "filled", called: 1 });
  });

  it("quem já está no evento não recebe vagas novas; com indicação ligada, recebe o pedido de indicação", { timeout: 60_000 }, async () => {
    // Without the box: A (hired) heard nothing in the first expansion.
    expect(await notices(a!, job)).toHaveLength(0);

    const result = (await ok(expand(role, 2, true))) as Result;
    expect(result).toMatchObject({ called: 0, open: 2, referrals: 1, positions: 5 });
    const forA = await notices(a!, job);
    expect(forA).toHaveLength(1);
    expect(forA[0]).toMatchObject({ kind: "vagas_novas", body: "Precisamos de mais 2 Garçom no Teste ampliar vagas. Conhece alguém? Mande o link." });
    // C is not in the event: gets the "vagas novas" notice again, never the referral.
    const forC = await notices(c!, job);
    expect(forC.map((n) => (n.body ?? "").startsWith("Abri"))).toEqual([true, true]);
    expect(forC[1]?.body).toMatch(/^Abriram 2 vagas de Garçom/);
    expect(await notices(b!, job)).toHaveLength(0);
  });

  it("empresa bloqueada não consegue ampliar", { timeout: 60_000 }, async () => {
    await ok(svc!.from("companies").update({ blocked: true, blocked_reason: "Teste" }).eq("id", company).select("id"));
    const blocked = await expand(role, 1);
    expect(blocked.error?.message).toBe("Sistema bloqueado. Entre em contato com o suporte GiraJob.");
    expect((await ok(owner!.api.from("job_roles").select("positions").eq("id", role).single())).positions).toBe(5);
    await ok(svc!.from("companies").update({ blocked: false, blocked_reason: null }).eq("id", company).select("id"));
  });
});
