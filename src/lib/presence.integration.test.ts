// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";

// Runs only with disposable sessions: a company owner and three professionals, plus the server key
// to run the scheduled routine at a chosen time, scoped to the fixture job. Fixture IDs go to
// TEST_CLEANUP_PATH for removal; no existing event is changed.
const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const paths = [process.env["TEST_OWNER_SESSION"], process.env["TEST_PRO_A"], process.env["TEST_PRO_B"], process.env["TEST_PRO_C"]];
const ready = !!url && !!key && !!serviceKey && paths.every(Boolean);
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

async function newJob(startsInHours: number) {
  const start = new Date(Date.now() + startsInHours * HOUR);
  const end = new Date(start.getTime() + 6 * HOUR);
  const made = await owner!.api.from("jobs").insert({ company_id: company, created_by: owner!.id, title: "Teste confirmação e reserva", description: "Teste temporário", venue_name: "Teste", city: "São Paulo", state: "SP", positions: 1, pay_amount: 150, starts_at: start.toISOString(), ends_at: end.toISOString(), status: "published" }).select("id").single();
  if (made.error) throw new Error(made.error.message);
  jobs.push(made.data.id);
  const synced = await owner!.api.rpc("sync_job_roles", { _job: made.data.id, _roles: [{ label: "Garçom", positions: 1, pay_amount: 150 }] });
  if (synced.error) throw new Error(synced.error.message);
  const role = await owner!.api.from("job_roles").select("id").eq("job_id", made.data.id).single();
  if (role.error) throw new Error(role.error.message);
  return { id: made.data.id, role: role.data.id, start };
}
async function apply(who: Who, job: { id: string; role: string }) {
  const r = await who.api.rpc("apply_to_job_role", { _job: job.id, _role: job.role });
  if (r.error) throw new Error(r.error.message);
  return r.data as string;
}
async function hire(app: string) {
  const ok = await owner!.api.rpc("set_application_status", { _app: app, _status: "approved" });
  if (ok.error) throw new Error(ok.error.message);
  const h = await owner!.api.rpc("confirm_hire", { _app: app });
  if (h.error) throw new Error(h.error.message);
  return h.data as string;
}
async function reserve(app: string) {
  const r = await owner!.api.rpc("add_to_waitlist", { _application: app });
  if (r.error) throw new Error(r.error.message);
  return r.data as string;
}
async function runAt(when: Date, job: string) {
  const r = await svc!.rpc("process_presence_and_waitlist", { _now: when.toISOString(), _job: job });
  if (r.error) throw new Error(r.error.message);
  return r.data as { opened: number; released: number; expired: number; called: number };
}
const entry = async (id: string) => (await owner!.api.from("waitlist").select("status, expires_at, position").eq("id", id).single()).data;

describe.skipIf(!ready)("confirmação na véspera e lista de reserva", () => {
  let job1: Awaited<ReturnType<typeof newJob>>;
  let bookingA = ""; let waitB = ""; let waitC = "";

  beforeAll(async () => {
    const found = await owner!.api.from("companies").select("id").eq("owner_id", owner!.id).maybeSingle();
    if (!found.data) throw new Error("The owner session needs a company");
    company = found.data.id;
  });
  afterAll(() => {
    const cleanupPath = process.env["TEST_CLEANUP_PATH"];
    if (cleanupPath) writeFileSync(cleanupPath, JSON.stringify({ jobs }));
  });

  it("não confirmou até 2 h antes: a vaga é liberada e o primeiro da reserva é chamado", { timeout: 60_000 }, async () => {
    job1 = await newJob(30);
    // Everyone applies while the role is still open; then one is hired and two go to the reserve.
    const appA = await apply(a!, job1);
    waitB = await reserve(await apply(b!, job1));
    waitC = await reserve(await apply(c!, job1));
    bookingA = await hire(appA);
    expect((await entry(waitB))?.position).toBe(1);
    expect((await entry(waitC))?.position).toBe(2);

    // 20 h before: the confirmation opens, with the deadline 2 h before the start.
    expect(await runAt(new Date(job1.start.getTime() - 20 * HOUR), job1.id)).toMatchObject({ opened: 1, released: 0 });
    const asked = await a!.api.from("bookings").select("confirm_deadline, confirmed_at, status").eq("id", bookingA).single();
    expect(new Date(asked.data!.confirm_deadline!).getTime()).toBe(job1.start.getTime() - 2 * HOUR);
    expect(asked.data?.confirmed_at).toBeNull();
    const notice = await a!.api.from("notifications").select("kind, link").eq("link", `/profissional/confirmar/${bookingA}`);
    expect(notice.data?.[0]?.kind).toBe("confirmar_presenca");
    // Someone else cannot answer for A.
    expect((await b!.api.rpc("confirm_presence", { _booking: bookingA })).error?.message).toBe("Trabalho não encontrado");

    // 4 h before: the last call goes out once, 2 h before the confirmation deadline.
    const lastCallAt = new Date(job1.start.getTime() - 4 * HOUR);
    await runAt(lastCallAt, job1.id);
    const reminded = await a!.api.from("bookings").select("confirm_last_call_at").eq("id", bookingA).single();
    expect(reminded.data?.confirm_last_call_at).not.toBeNull();
    await runAt(lastCallAt, job1.id);
    const lastCalls = await a!.api.from("notifications").select("title").eq("link", `/profissional/confirmar/${bookingA}`).eq("title", "Último aviso: confirme sua presença");
    expect(lastCalls.data).toHaveLength(1);

    // 1 h before, still no answer: the spot is released and B (first in the queue) is called.
    expect(await runAt(new Date(job1.start.getTime() - 1 * HOUR), job1.id)).toMatchObject({ released: 1 });
    const released = await a!.api.from("bookings").select("status, cancel_reason").eq("id", bookingA).single();
    expect(released.data).toMatchObject({ status: "cancelled", cancel_reason: "sem_resposta" });
    expect((await entry(waitB))?.status).toBe("chamado");
    expect((await entry(waitC))?.status).toBe("aguardando");
    const called = await b!.api.from("notifications").select("kind, urgent").eq("link", `/profissional/reserva/${waitB}`);
    expect(called.data?.[0]).toMatchObject({ kind: "chamado_reserva", urgent: true });
    const companyNotice = await owner!.api.from("notifications").select("kind").eq("link", `/contratante/vagas/${job1.id}`).eq("kind", "empresa_desistencia");
    expect(companyNotice.data?.length).toBeGreaterThan(0);
    const professionalNotice = await a!.api.from("notifications").select("title").eq("link", `/profissional/vagas/${job1.id}`).eq("title", "Você perdeu a vaga por não confirmar");
    expect(professionalNotice.data).toHaveLength(1);
  });

  it("chamado não aceitou em 30 minutos: chama o próximo, que aceita e fica com a vaga", { timeout: 60_000 }, async () => {
    // The 30 minutes count from the moment the spot was released.
    const releasedAt = job1.start.getTime() - 1 * HOUR;
    expect(new Date((await entry(waitB))!.expires_at!).getTime()).toBe(releasedAt + 30 * 60_000);
    // C cannot accept before being called.
    expect((await c!.api.rpc("accept_waitlist_call", { _waitlist: waitC })).error?.message).toBe("Este chamado não está mais disponível");

    expect(await runAt(new Date(releasedAt + 29 * 60_000), job1.id)).toMatchObject({ expired: 0, called: 0 });
    expect((await entry(waitB))?.status).toBe("chamado");
    expect(await runAt(new Date(releasedAt + 31 * 60_000), job1.id)).toMatchObject({ expired: 1, called: 1 });
    expect((await entry(waitB))?.status).toBe("expirou");
    expect((await entry(waitC))?.status).toBe("chamado");
    expect((await b!.api.rpc("accept_waitlist_call", { _waitlist: waitB })).error?.message).toBe("Este chamado não está mais disponível");

    const accepted = await c!.api.rpc("accept_waitlist_call", { _waitlist: waitC });
    expect(accepted.error).toBeNull();
    const mine = await c!.api.from("bookings").select("status, confirmed_at, role_label").eq("id", accepted.data as string).single();
    expect(mine.data).toMatchObject({ status: "confirmed", role_label: "Garçom" });
    expect(mine.data?.confirmed_at).not.toBeNull();
    expect((await entry(waitC))?.status).toBe("aceitou");
    const board = await owner!.api.rpc("job_confirmations", { _job: job1.id });
    expect(board.data?.[0]).toMatchObject({ role_label: "Garçom", confirmed: 1, awaiting: 0, declined: 1 });
  });

  it("quem tem outra vaga no mesmo dia é pulado na fila", { timeout: 60_000 }, async () => {
    const job2 = await newJob(54);
    const job3 = await newJob(55); // same day as job2
    const appA = await apply(a!, job2);
    const waitB2 = await reserve(await apply(b!, job2));
    const waitC2 = await reserve(await apply(c!, job2));
    const booking = await hire(appA);
    // Being on the reserve list does not hold B's day: B takes another job that day.
    await hire(await apply(b!, job3));

    // A says "Não vou conseguir": B is skipped (already working that day) and C is called.
    expect((await a!.api.rpc("decline_presence", { _booking: booking })).error).toBeNull();
    expect((await a!.api.from("bookings").select("cancel_reason").eq("id", booking).single()).data?.cancel_reason).toBe("recusou");
    expect((await entry(waitB2))?.status).toBe("aguardando");
    expect((await entry(waitC2))?.status).toBe("chamado");
    // And B cannot take it by hand either.
    expect((await b!.api.rpc("accept_waitlist_call", { _waitlist: waitB2 })).error?.message).toBe("Este chamado não está mais disponível");
  });
});
