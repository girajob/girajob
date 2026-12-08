// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";

// Runs only with disposable sessions: a company owner, three approved professionals and the owner of
// another company, plus the server key to move the finished job into the past. Whoever creates the
// sessions removes the accounts and everything they own afterwards; no existing event is changed.
const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const paths = [process.env["TEST_OWNER_SESSION"], process.env["TEST_PRO_A"], process.env["TEST_PRO_B"], process.env["TEST_PRO_C"], process.env["TEST_OTHER_OWNER_SESSION"]];
const ready = !!url && !!key && !!serviceKey && paths.every(Boolean);
function client(sessionPath: string) {
  const session = JSON.parse(readFileSync(sessionPath, "utf8")) as { access_token: string; user_id: string };
  return { id: session.user_id, api: createClient<Database>(url!, key!, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${session.access_token}` } } }) };
}
const [owner, a, b, c, other] = ready ? paths.map((p) => client(p!)) : [];
const svc = ready ? createClient<Database>(url!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const HOUR = 3_600_000;

async function ok<T>(run: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const r = await run;
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>; // void RPCs return null
}

describe.skipIf(!ready)("avaliação depois do evento e Minha equipe", () => {
  let company = ""; let companyName = ""; let done = ""; let next = ""; let booking = ""; let team = "";
  const roles: Record<string, string> = {};
  const endBooking = (hoursAgo: number) =>
    ok(svc!.from("bookings").update({ starts_at: new Date(Date.now() - (hoursAgo + 5) * HOUR).toISOString(), ends_at: new Date(Date.now() - hoursAgo * HOUR).toISOString() }).eq("id", booking).select("id"));

  async function makeJob(title: string, hoursAhead: number, labels: string[]) {
    const start = new Date(Date.now() + hoursAhead * HOUR);
    const made = await ok(owner!.api.from("jobs").insert({ company_id: company, created_by: owner!.id, title, description: "Teste temporário", venue_name: "Teste", city: "São Paulo", state: "SP", positions: labels.length, pay_amount: 150, starts_at: start.toISOString(), ends_at: new Date(start.getTime() + 6 * HOUR).toISOString(), status: "published" }).select("id").single());
    await ok(owner!.api.rpc("sync_job_roles", { _job: made.id, _roles: labels.map((label) => ({ label, positions: 2, pay_amount: 150 })) }));
    const rows = await ok(owner!.api.from("job_roles").select("id, label").eq("job_id", made.id));
    for (const r of rows) roles[`${title}:${r.label}`] = r.id;
    return made.id;
  }

  beforeAll(async () => {
    const found = await ok(owner!.api.from("companies").select("id, name").eq("owner_id", owner!.id).single());
    company = found.id; companyName = found.name;
    done = await makeJob("Teste evento feito", 72, ["Garçom"]);
    next = await makeJob("Teste evento novo", 120, ["Garçom", "Caixa"]);
    const cleanupPath = process.env["TEST_CLEANUP_PATH"];
    if (cleanupPath) writeFileSync(cleanupPath, JSON.stringify({ jobs: [done, next], booking_owner: owner!.id }));
    // A worked the finished event; B and C only applied to it (the company knows them).
    const appA = await ok(a!.api.rpc("apply_to_job_role", { _job: done, _role: roles["Teste evento feito:Garçom"]! }));
    await ok(b!.api.rpc("apply_to_job_role", { _job: done, _role: roles["Teste evento feito:Garçom"]! }));
    await ok(c!.api.rpc("apply_to_job_role", { _job: done, _role: roles["Teste evento feito:Garçom"]! }));
    await ok(owner!.api.rpc("set_application_status", { _app: appA, _status: "approved" }));
    await ok(owner!.api.rpc("confirm_hire", { _app: appA }));
    booking = (await ok(owner!.api.from("bookings").select("id").eq("job_id", done).eq("professional_id", a!.id).single())).id;
  }, 90_000);

  it("avaliar: só quem participou, uma vez por lado, até 7 dias depois do fim", { timeout: 60_000 }, async () => {
    const review = (who: NonNullable<typeof owner>, rating: number, tags: string[] = []) => who.api.rpc("submit_review", { _booking: booking, _rating: rating, _tags: tags });
    // Before the end of the event.
    expect((await review(a!, 5)).error?.message).toBe("A avaliação abre depois do fim do evento");

    // More than 7 days after the end: refused.
    await endBooking(8 * 24);
    expect((await review(owner!, 4)).error?.message).toBe("O prazo de 7 dias para avaliar terminou");
    expect((await review(a!, 5)).error?.message).toBe("O prazo de 7 dias para avaliar terminou");

    // One hour after the end.
    await endBooking(1);
    expect((await review(c!, 5)).error?.message).toBe("Sem permissão");
    expect((await review(other!, 5)).error?.message).toBe("Sem permissão");
    expect((await review(a!, 6)).error?.message).toBe("Dê de 1 a 5 estrelas");
    expect((await review(a!, 5, ["Qualquer coisa"])).error?.message).toBe("Etiqueta inválida");
    await ok(review(a!, 5, ["Pagou certo", "Bem organizado"]));
    await ok(review(owner!, 4));

    // The same job twice: refused, for both sides.
    expect((await review(a!, 3)).error?.message).toBe("Você já avaliou este trabalho");
    expect((await review(owner!, 1)).error?.message).toBe("Você já avaliou este trabalho");
    // The direct write path is closed: only the function writes reviews.
    expect((await a!.api.from("reviews").insert({ booking_id: booking, reviewer_id: a!.id, reviewee_id: owner!.id, rating: 1 })).error).not.toBeNull();

    // The company's rating goes to the professional and the professional's to the company owner.
    const rows = await ok(svc!.from("reviews").select("reviewer_id, reviewee_id, rating, tags").eq("booking_id", booking).order("rating"));
    expect(rows).toEqual([
      { reviewer_id: owner!.id, reviewee_id: a!.id, rating: 4, tags: [] },
      { reviewer_id: a!.id, reviewee_id: owner!.id, rating: 5, tags: ["Pagou certo", "Bem organizado"] },
    ]);
  });

  it("empresa não vê os favoritos de outra empresa", { timeout: 60_000 }, async () => {
    for (const pro of [a!, b!, c!]) await ok(owner!.api.from("company_favorites").insert({ company_id: company, professional_id: pro.id }).select("company_id"));
    expect(await ok(owner!.api.from("company_favorites").select("professional_id").eq("company_id", company))).toHaveLength(3);

    expect(await ok(other!.api.from("company_favorites").select("professional_id"))).toEqual([]);
    expect((await other!.api.rpc("my_team", { _company: company })).error?.message).toBe("Sem permissão");
    expect((await other!.api.from("company_favorites").insert({ company_id: company, professional_id: a!.id })).error).not.toBeNull();
    expect(await ok(other!.api.from("company_favorites").delete().eq("company_id", company).select("professional_id"))).toEqual([]);
    // A professional does not see who favorited them either.
    expect(await ok(a!.api.from("company_favorites").select("professional_id"))).toEqual([]);
    // Favorites are people the company already met: a stranger is refused.
    expect((await owner!.api.from("company_favorites").insert({ company_id: company, professional_id: other!.id })).error).not.toBeNull();
  });

  it("convocar uma equipe: cada pessoa recebe o convite do cargo certo; quem não tem cargo volta na lista", { timeout: 60_000 }, async () => {
    team = (await ok(owner!.api.from("company_teams").insert({ company_id: company, name: "Equipe teste" }).select("id").single())).id;
    await ok(owner!.api.from("company_team_members").insert([
      { team_id: team, professional_id: a!.id, role_label: "garçom", position: 0 },
      { team_id: team, professional_id: b!.id, role_label: "Caixa", position: 1 },
      { team_id: team, professional_id: c!.id, role_label: "Segurança", position: 2 },
    ]).select("team_id"));
    expect(await ok(other!.api.from("company_teams").select("id"))).toEqual([]);
    expect((await other!.api.rpc("invite_team", { _job: next, _team: team })).error?.message).toBe("Sem permissão");

    // Everyone is free on the day of the new event; A is busy on the day of the finished one (still on the calendar).
    const day = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
    const nextStart = (await ok(owner!.api.from("jobs").select("starts_at").eq("id", next).single())).starts_at;
    const free = await ok(owner!.api.rpc("my_team", { _company: company, _date: day(nextStart) }));
    expect(free.map((p) => p.free_on_date)).toEqual([true, true, true]);
    expect(free.find((p) => p.professional_id === a!.id)).toMatchObject({ is_favorite: true, jobs_with_company: 1, avg_rating: 4 });

    const result = await ok(owner!.api.rpc("invite_team", { _job: next, _team: team })) as { invited: number; skipped: number; without_role: { professional_id: string; role_label: string }[] };
    expect(result.invited).toBe(2);
    expect(result.without_role).toMatchObject([{ professional_id: c!.id, role_label: "Segurança" }]);

    const invites = await ok(owner!.api.from("job_invites").select("professional_id, job_role_id").eq("job_id", next));
    expect(Object.fromEntries(invites.map((i) => [i.professional_id, i.job_role_id]))).toEqual({ [a!.id]: roles["Teste evento novo:Garçom"], [b!.id]: roles["Teste evento novo:Caixa"] });
    const notice = async (who: NonNullable<typeof owner>) => ok(who.api.from("notifications").select("title, body, kind, link").eq("user_id", who.id).eq("kind", "convite"));
    expect(await notice(a!)).toEqual([{ title: "Convite para uma vaga", body: `${companyName} convidou você para Garçom no Teste evento novo`, kind: "convite", link: `/profissional/vagas/${next}` }]);
    expect(await notice(b!)).toEqual([{ title: "Convite para uma vaga", body: `${companyName} convidou você para Caixa no Teste evento novo`, kind: "convite", link: `/profissional/vagas/${next}` }]);
    expect(await notice(c!)).toEqual([]);

    // Calling again invites nobody twice.
    expect(await ok(owner!.api.rpc("invite_team", { _job: next, _team: team }))).toMatchObject({ invited: 0, skipped: 2 });
    // Each person only sees their own invite.
    expect((await ok(b!.api.rpc("my_invites"))).map((i) => i.role_label)).toEqual(["Caixa"]);
    expect(await ok(c!.api.from("job_invites").select("id"))).toEqual([]);
  });

  it("convite não é contratação: a pessoa se candidata e aparece no topo como CONVIDADO e NA SUA EQUIPE", { timeout: 60_000 }, async () => {
    expect(await ok(owner!.api.from("applications").select("id").eq("job_id", next))).toEqual([]);
    // C (no invite) applies first, then the invited B.
    await ok(c!.api.rpc("withdraw_application", { _app: (await ok(c!.api.from("applications").select("id").eq("job_id", done).single())).id }));
    await ok(c!.api.rpc("apply_to_job_role", { _job: next, _role: roles["Teste evento novo:Caixa"]! }));
    await ok(owner!.api.from("company_favorites").delete().eq("company_id", company).eq("professional_id", c!.id).select("company_id"));
    await ok(owner!.api.from("company_team_members").delete().eq("team_id", team).eq("professional_id", c!.id).select("team_id"));
    await ok(b!.api.rpc("apply_to_job_role", { _job: next, _role: roles["Teste evento novo:Caixa"]! }));
    const list = await ok(owner!.api.rpc("job_applicants_with_role", { _job: next })) as unknown as { professional_id: string; invited: boolean; in_team: boolean }[];
    expect(list.map((x) => [x.professional_id, x.invited, x.in_team])).toEqual([[b!.id, true, true], [c!.id, false, false]]);
    expect(await ok(b!.api.rpc("my_invites"))).toEqual([]);
    // Inviting directly: only people from the team, and never someone already in the event.
    expect(await ok(owner!.api.rpc("invite_professionals", { _job_role: roles["Teste evento novo:Garçom"]!, _professionals: [b!.id, c!.id] }))).toMatchObject({ invited: 0, skipped: 2 });
    expect((await other!.api.rpc("invite_professionals", { _job_role: roles["Teste evento novo:Garçom"]!, _professionals: [a!.id] })).error?.message).toBe("Sem permissão");
  });
});
