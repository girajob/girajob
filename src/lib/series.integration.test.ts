// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { addDays, duplicateRoles, seriesDates } from "./series";
import { eventDay } from "./team";

// Runs only with disposable sessions: a company owner and one approved professional, plus the server
// key to run the daily routine and block the fixture company. Whoever creates the sessions removes
// the accounts and everything they own afterwards; no existing event is changed.
const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const paths = [process.env["TEST_OWNER_SESSION"], process.env["TEST_PRO_A"]];
const ready = !!url && !!key && !!serviceKey && paths.every(Boolean);
function client(sessionPath: string) {
  const session = JSON.parse(readFileSync(sessionPath, "utf8")) as { access_token: string; user_id: string };
  return { id: session.user_id, api: createClient<Database>(url!, key!, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${session.access_token}` } } }) };
}
const [owner, a] = ready ? paths.map((p) => client(p!)) : [];
const svc = ready ? createClient<Database>(url!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } }) : null;

async function ok<T>(run: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const r = await run;
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>; // void RPCs return null
}
// The next Friday that is 2 to 8 days away, in São Paulo.
function nextFriday() {
  let day = addDays(eventDay(new Date()), 2);
  while (new Date(`${day}T00:00:00Z`).getUTCDay() !== 5) day = addDays(day, 1);
  return day;
}
const ROLES = [{ label: "Garçom", positions: 10, pay_amount: 150, entry_time: "19:00" }, { label: "Caixa", positions: 2, pay_amount: 120, entry_time: "18:30" }];
const routine = (today: string) => ok(svc!.rpc("process_job_series", { _today: today })) as Promise<{ created: number; published: number }>;

describe.skipIf(!ready)("duplicar vaga e vagas que se repetem", () => {
  const friday = nextFriday();
  let company = ""; let template = "";

  async function makeJob(title: string, status: "draft" | "published" = "published") {
    // 20:00 to 02:00 of the next day, São Paulo time.
    const made = await ok(owner!.api.from("jobs").insert({ company_id: company, created_by: owner!.id, title, description: "Teste temporário", venue_name: "Bar do Teste", address: "Rua do Teste, 100, Centro", city: "São Paulo", state: "SP", positions: 12, pay_amount: 120, requirements: "Roupa preta", benefits: "Jantar", checkin_radius_m: 500, payer: "girajob", banner_url: "teste/banner.jpg", starts_at: `${friday}T20:00:00-03:00`, ends_at: `${addDays(friday, 1)}T02:00:00-03:00`, status }).select("id").single());
    await ok(owner!.api.rpc("sync_job_roles", { _job: made.id, _roles: ROLES }));
    await ok(owner!.api.rpc("set_job_location", { _job: made.id, _lat: -23.5505, _lng: -46.6333 }));
    return made.id;
  }
  const seriesJobs = async (series: string) => ok(owner!.api.from("jobs").select("id, starts_at, ends_at, status, address, city, payer, checkin_radius_m, requirements, benefits").eq("series_id", series).order("starts_at"));

  beforeAll(async () => {
    company = (await ok(owner!.api.from("companies").select("id").eq("owner_id", owner!.id).single())).id;
    template = await makeJob("Teste série");
    // Someone is hired in the model job: hires must never be copied.
    const app = await ok(a!.api.rpc("apply_to_job_role", { _job: template, _role: (await ok(owner!.api.from("job_roles").select("id").eq("job_id", template).eq("label", "Garçom").single())).id }));
    await ok(owner!.api.rpc("set_application_status", { _app: app, _status: "approved" }));
    await ok(owner!.api.rpc("confirm_hire", { _app: app }));
  }, 90_000);
  afterAll(async () => { if (company) await svc!.from("companies").update({ blocked: false, blocked_reason: null }).eq("id", company); });

  it("sexta e sábado por 3 semanas: 6 vagas, sem repetir data mesmo rodando a rotina duas vezes", { timeout: 90_000 }, async () => {
    const series = await ok(owner!.api.rpc("create_job_series", { _job: template, _weekdays: [6, 5], _weeks: 3 }));
    expect((await owner!.api.rpc("create_job_series", { _job: template, _weekdays: [5], _weeks: 3 })).error?.message).toBe("Esta vaga já faz parte de uma repetição");
    // The routine is not for app users.
    expect((await owner!.api.rpc("process_job_series", {})).error).not.toBeNull();

    // A week later every remaining date is inside the next 14 days. Running twice changes nothing.
    await routine(addDays(friday, 7));
    expect(await routine(addDays(friday, 7))).toEqual({ created: 0, published: 0 });
    expect(await routine(addDays(friday, 8))).toEqual({ created: 0, published: 0 });

    const jobs = await seriesJobs(series);
    const expected = [friday, ...seriesDates(friday, { weekdays: [5, 6], until: null, weeks: 3 })];
    expect(expected).toHaveLength(6);
    expect(jobs.map((j) => eventDay(j.starts_at))).toEqual(expected);
    expect(await ok(owner!.api.from("job_series_dates").select("day").eq("series_id", series).order("day"))).toEqual(expected.map((day) => ({ day })));

    // Each new job copies the model: time, address, check-in area, who pays, roles and the check-in point; never the hires.
    const copies = jobs.filter((j) => j.id !== template);
    for (const j of copies) {
      const day = eventDay(j.starts_at);
      expect(j).toMatchObject({ status: "draft", address: "Rua do Teste, 100, Centro", city: "São Paulo", payer: "girajob", checkin_radius_m: 500, requirements: "Roupa preta", benefits: "Jantar" });
      expect(new Date(j.starts_at).toISOString()).toBe(new Date(`${day}T20:00:00-03:00`).toISOString());
      expect(new Date(j.ends_at).toISOString()).toBe(new Date(`${addDays(day, 1)}T02:00:00-03:00`).toISOString());
    }
    const ids = copies.map((j) => j.id);
    const roles = await ok(owner!.api.from("job_roles").select("job_id, label, positions, pay_amount, entry_time").in("job_id", ids));
    for (const id of ids) {
      expect(roles.filter((r) => r.job_id === id).map((r) => [r.label, r.positions, Number(r.pay_amount), r.entry_time]).sort()).toEqual([["Caixa", 2, 120, "18:30:00"], ["Garçom", 10, 150, "19:00:00"]]);
    }
    const points = await ok(owner!.api.from("job_checkin_points").select("checkin_lat, checkin_lng").in("job_id", ids));
    expect(points.map((p) => [Number(p.checkin_lat), Number(p.checkin_lng)])).toEqual(ids.map(() => [-23.5505, -46.6333]));
    expect(await ok(owner!.api.from("bookings").select("id").in("job_id", ids))).toEqual([]);
    expect(await ok(owner!.api.from("applications").select("id").in("job_id", ids))).toEqual([]);

    const notices = await ok(owner!.api.from("notifications").select("body").eq("user_id", owner!.id).eq("link", "/contratante/vagas"));
    expect(notices.length).toBeGreaterThan(0);
    for (const n of notices) expect(n.body).toMatch(/^Criamos (a vaga|as vagas) de \d\d\/\d\d(, \d\d\/\d\d)*( e \d\d\/\d\d)? do Teste série\. Confira e publique\.$/);

    // After the last date the repetition is over; nothing was created or removed.
    await routine(addDays(friday, 30));
    expect(await ok(owner!.api.from("job_series").select("active, until").eq("id", series).single())).toEqual({ active: false, until: addDays(friday, 20) });
    expect(await seriesJobs(series)).toHaveLength(6);
  });

  it("duplicar copia cargos e endereço, mas não contratados", { timeout: 60_000 }, async () => {
    // What the "Duplicar" form saves: the fields of the source job with a new date, its roles as new roles and its check-in point.
    const source = await ok(owner!.api.from("jobs").select("*").eq("id", template).single());
    const sourceRoles = await ok(owner!.api.from("job_roles").select("*").eq("job_id", template).order("created_at"));
    const point = await ok(owner!.api.from("job_checkin_points").select("checkin_lat, checkin_lng").eq("job_id", template).single());
    const day = addDays(friday, 3);
    const copy = await ok(owner!.api.from("jobs").insert({ company_id: company, title: source.title, description: source.description, venue_name: source.venue_name, positions: source.positions, address: source.address, city: source.city, state: source.state, pay_amount: source.pay_amount, requirements: source.requirements, benefits: source.benefits, payer: source.payer, checkin_radius_m: source.checkin_radius_m, banner_url: null, starts_at: `${day}T20:00:00-03:00`, ends_at: `${addDays(day, 1)}T02:00:00-03:00` }).select("*").single());
    await ok(owner!.api.rpc("sync_job_roles", { _job: copy.id, _roles: duplicateRoles(sourceRoles).map((r) => ({ ...r, category_id: r.category_id || null, entry_time: r.entry_time || null })) }));
    await ok(owner!.api.rpc("set_job_location", { _job: copy.id, _lat: Number(point.checkin_lat), _lng: Number(point.checkin_lng) }));

    expect(copy).toMatchObject({ status: "draft", series_id: null, banner_url: null, address: "Rua do Teste, 100, Centro", payer: "girajob", checkin_radius_m: 500 });
    const roles = await ok(owner!.api.from("job_roles").select("id, label, positions, pay_amount, entry_time").eq("job_id", copy.id).order("label"));
    expect(roles.map((r) => [r.label, r.positions, Number(r.pay_amount), r.entry_time])).toEqual([["Caixa", 2, 120, "18:30:00"], ["Garçom", 10, 150, "19:00:00"]]);
    expect(roles.some((r) => sourceRoles.some((s) => s.id === r.id))).toBe(false);
    // The source job has one hire; the copy has none.
    expect(await ok(owner!.api.from("bookings").select("id").eq("job_id", template))).toHaveLength(1);
    expect(await ok(owner!.api.from("bookings").select("id").eq("job_id", copy.id))).toEqual([]);
    expect(await ok(owner!.api.from("applications").select("id").eq("job_id", copy.id))).toEqual([]);
  });

  it("publicar sozinho convida a equipe; com a empresa bloqueada a rotina cria rascunhos e não publica", { timeout: 90_000 }, async () => {
    await ok(owner!.api.from("company_favorites").insert({ company_id: company, professional_id: a!.id }).select("company_id"));
    const team = (await ok(owner!.api.from("company_teams").insert({ company_id: company, name: "Equipe série" }).select("id").single())).id;
    await ok(owner!.api.from("company_team_members").insert({ team_id: team, professional_id: a!.id, role_label: "garçom" }).select("team_id"));
    const model = await makeJob("Teste série automática");
    // Fridays for 3 weeks: the second Friday is inside the next 14 days and is created right away, published.
    const series = await ok(owner!.api.rpc("create_job_series", { _job: model, _weekdays: [5], _weeks: 3, _auto_publish: true, _invite_team: team }));
    let jobs = await seriesJobs(series);
    expect(jobs.map((j) => [eventDay(j.starts_at), j.status])).toEqual([[friday, "published"], [addDays(friday, 7), "published"]]);
    const invites = await ok(owner!.api.from("job_invites").select("professional_id").eq("job_id", jobs[1]!.id));
    expect(invites).toEqual([{ professional_id: a!.id }]);
    const published = await ok(owner!.api.from("notifications").select("body").eq("user_id", owner!.id).like("body", "%Teste série automática%"));
    expect(published.map((n) => n.body)).toEqual([`Criamos e publicamos a vaga de ${addDays(friday, 7).slice(8)}/${addDays(friday, 7).slice(5, 7)} do Teste série automática.`]);

    await ok(svc!.from("companies").update({ blocked: true, blocked_reason: "Teste" }).eq("id", company).select("id"));
    expect(await routine(addDays(friday, 7))).toEqual({ created: 1, published: 0 });
    jobs = await seriesJobs(series);
    expect(jobs.map((j) => [eventDay(j.starts_at), j.status])).toEqual([[friday, "published"], [addDays(friday, 7), "published"], [addDays(friday, 14), "draft"]]);
    expect(await ok(owner!.api.from("job_invites").select("id").eq("job_id", jobs[2]!.id))).toEqual([]);
    const last = await ok(owner!.api.from("notifications").select("body").eq("user_id", owner!.id).like("body", "%Teste série automática%").order("created_at", { ascending: false }).limit(1));
    expect(last[0]?.body).toBe(`Criamos a vaga de ${addDays(friday, 14).slice(8)}/${addDays(friday, 14).slice(5, 7)} do Teste série automática. Confira e publique.`);
    await ok(svc!.from("companies").update({ blocked: false, blocked_reason: null }).eq("id", company).select("id"));
  });
});
