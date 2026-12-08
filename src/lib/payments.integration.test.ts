// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import type { PayBoard } from "./payments";

// Runs only with disposable sessions: a company owner, three approved professionals and an admin,
// plus the server key to age a "marked as paid" time past 24 h. Whoever creates the sessions
// removes the accounts and everything they own afterwards; no existing event is changed.
const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const paths = [process.env["TEST_OWNER_SESSION"], process.env["TEST_PRO_A"], process.env["TEST_PRO_B"], process.env["TEST_PRO_C"], process.env["TEST_ADMIN_SESSION"]];
const ready = !!url && !!key && !!serviceKey && paths.every(Boolean);
function client(sessionPath: string) {
  const session = JSON.parse(readFileSync(sessionPath, "utf8")) as { access_token: string; user_id: string };
  return { id: session.user_id, api: createClient<Database>(url!, key!, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${session.access_token}` } } }) };
}
const [owner, a, b, c, admin] = ready ? paths.map((p) => client(p!)) : [];
const svc = ready ? createClient<Database>(url!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
type Who = NonNullable<typeof owner>;
const HOUR = 3_600_000;
let company = { id: "", name: "" };

async function ok<T>(run: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const r = await run;
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>; // RPCs that return nothing are awaited only for their error
}
async function newJob(title: string, startsInHours: number, payer: "company" | "girajob") {
  const start = new Date(Date.now() + startsInHours * HOUR);
  const end = new Date(start.getTime() + 6 * HOUR);
  const job = await ok(owner!.api.from("jobs").insert({ company_id: company.id, created_by: owner!.id, title, description: "Teste temporário", venue_name: "Teste", city: "São Paulo", state: "SP", positions: 3, pay_amount: 220, starts_at: start.toISOString(), ends_at: end.toISOString(), status: "published", payer }).select("id").single());
  await ok(owner!.api.rpc("sync_job_roles", { _job: job.id, _roles: [{ label: "Garçom", positions: 3, pay_amount: 220 }] }));
  const role = await ok(owner!.api.from("job_roles").select("id").eq("job_id", job.id).single());
  return { id: job.id, role: role.id, title };
}
async function hire(who: Who, job: { id: string; role: string }) {
  const app = await ok(who.api.rpc("apply_to_job_role", { _job: job.id, _role: job.role }));
  await ok(owner!.api.rpc("set_application_status", { _app: app, _status: "approved" }));
  return ok(owner!.api.rpc("confirm_hire", { _app: app }));
}
const entry = (booking: string) => ok(owner!.api.rpc("manual_check_in", { _booking: booking, _document_type: "RG", _reason: "Teste" }));
const board = async (job: string) => (await ok(owner!.api.rpc("job_payment_board", { _job: job }))) as unknown as PayBoard;
const payment = async (id: string) => ok(svc!.from("payments").select("status, paid_at, paid_method, paid_by, paid_note, not_received_at").eq("id", id).single());
const notices = async (who: Who) => ok(who.api.from("notifications").select("title, body, kind").eq("kind", "pagamento").order("created_at"));

describe.skipIf(!ready)("pagamentos: marcar como pago, desfazer e não recebi", () => {
  let direct: Awaited<ReturnType<typeof newJob>>;
  let viaGirajob: Awaited<ReturnType<typeof newJob>>;
  let bookA = ""; let bookB = ""; let bookC = ""; let bookGira = "";
  let payA = ""; let payB = ""; let payC = "";

  beforeAll(async () => {
    const found = await ok(owner!.api.from("companies").select("id, name").eq("owner_id", owner!.id).single());
    company = found;
    direct = await newJob("Casamento Teste", 3, "company");
    // Another day: a professional holds one job per day.
    viaGirajob = await newJob("Jantar Teste", 51, "girajob");
    bookA = await hire(a!, direct);
    bookB = await hire(b!, direct);
    bookC = await hire(c!, direct);
    bookGira = await hire(a!, viaGirajob);
    await entry(bookA);
    await entry(bookB);
    await entry(bookGira);
  }, 120_000);

  it("quem paga: livre sem contratação, travado com uma contratação ativa", { timeout: 60_000 }, async () => {
    const free = await newJob("Livre Teste", 75, "company");
    const changed = await owner!.api.from("jobs").update({ payer: "girajob" }).eq("id", free.id).select("payer").single();
    expect(changed.error).toBeNull();
    expect(changed.data?.payer).toBe("girajob");
    expect((await owner!.api.from("jobs").update({ payer: "company" }).eq("id", free.id).select("payer").single()).data?.payer).toBe("company");

    const locked = await owner!.api.from("jobs").update({ payer: "girajob" }).eq("id", direct.id).select("payer");
    expect(locked.error?.message).toBe("Não dá para mudar quem paga depois de contratar");
    expect((await ok(owner!.api.from("jobs").select("payer").eq("id", direct.id).single())).payer).toBe("company");
    // Other edits to a job with hires still go through, the unchanged payer included.
    const edited = await owner!.api.from("jobs").update({ payer: "company", benefits: "Jantar no local" }).eq("id", direct.id).select("benefits").single();
    expect(edited.data?.benefits).toBe("Jantar no local");
  });

  it("a lista nasce sozinha, só de quem tem entrada; quem não tem ainda pode ser pago", { timeout: 60_000 }, async () => {
    expect(await ok(owner!.api.rpc("generate_payment_list", { _job: direct.id }))).toBe(2);
    expect((await owner!.api.rpc("generate_payment_list", { _job: direct.id })).data).toBe(0);
    const list = await board(direct.id);
    expect(list.payer).toBe("company");
    expect(list.rows).toHaveLength(3);
    const by = Object.fromEntries(list.rows.map((r) => [r.booking_id, r]));
    expect(by[bookA]).toMatchObject({ status: "pending", gross: 220, pix_key: "(11) 98765-4321", pix_key_type: "phone", city: "São Paulo" });
    expect(by[bookA]!.entry_at).not.toBeNull();
    expect(by[bookC]).toMatchObject({ payment_id: null, entry_at: null, status: "pending" });
    payA = by[bookA]!.payment_id!;
    payB = by[bookB]!.payment_id!;
    // The list carries Pix keys: only the owner (or an admin) reads it.
    expect((await a!.api.rpc("job_payment_board", { _job: direct.id })).error?.message).toBe("Sem permissão");
    expect((await a!.api.rpc("payment_for_booking", { _booking: bookC })).error?.message).toBe("Sem permissão");
    payC = await ok(owner!.api.rpc("payment_for_booking", { _booking: bookC }));
    expect(payC).toBeTruthy();
  });

  it("empresa marca 3 pessoas como pagas por Pix: status, data e aviso para as 3", { timeout: 60_000 }, async () => {
    // A professional cannot mark, and nobody writes to payments directly.
    expect((await a!.api.rpc("mark_payments_paid", { _payments: [payA], _method: "pix" })).error?.message).toBe("Sem permissão");
    expect((await owner!.api.rpc("mark_payments_paid", { _payments: [payA], _method: "girajob" })).error).not.toBeNull();
    await owner!.api.from("payments").update({ status: "paid" }).eq("id", payA);
    expect((await payment(payA)).status).toBe("pending");

    const before = Date.now();
    expect(await ok(owner!.api.rpc("mark_payments_paid", { _payments: [payA, payB, payC], _method: "pix" }))).toBe(3);
    for (const id of [payA, payB, payC]) {
      const p = await payment(id);
      expect(p).toMatchObject({ status: "paid", paid_method: "pix", paid_by: owner!.id });
      expect(Math.abs(new Date(p.paid_at!).getTime() - before)).toBeLessThan(60_000);
    }
    for (const who of [a!, b!, c!]) {
      expect(await notices(who)).toEqual([{ title: "Pagamento marcado", kind: "pagamento", body: `${company.name} marcou sua diária do Casamento Teste como paga (Pix).` }]);
    }
    // Marking again changes nothing and sends no second notice.
    expect(await ok(owner!.api.rpc("mark_payments_paid", { _payments: [payA], _method: "dinheiro" }))).toBe(0);
    expect(await notices(a!)).toHaveLength(1);
    const mine = (await ok(a!.api.rpc("my_booking_payments"))).find((p) => p.booking_id === bookA);
    expect(mine).toMatchObject({ status: "paid", paid_method: "pix", payer: "company", payment_id: payA });
    expect((await board(direct.id)).rows.every((r) => r.status === "paid" && r.can_undo === true)).toBe(true);
    const log = await ok(svc!.from("audit_logs").select("action, actor_id").eq("entity_id", payA).eq("action", "payment_marked_paid"));
    expect(log).toEqual([{ action: "payment_marked_paid", actor_id: owner!.id }]);
  });

  it("não recebi: só o profissional da linha, uma vez, e avisa a empresa e os admins", { timeout: 60_000 }, async () => {
    expect((await c!.api.rpc("report_payment_not_received", { _payment: payB })).error?.message).toBe("Sem permissão");
    expect((await owner!.api.rpc("report_payment_not_received", { _payment: payB })).error?.message).toBe("Sem permissão");
    await ok(b!.api.rpc("report_payment_not_received", { _payment: payB, _note: "O Pix não caiu" }));
    expect((await b!.api.rpc("report_payment_not_received", { _payment: payB })).error?.message).toBe("Você já avisou que não recebeu");
    expect((await payment(payB)).not_received_at).not.toBeNull();
    const row = (await board(direct.id)).rows.find((r) => r.booking_id === bookB);
    expect(row?.not_received_note).toBe("O Pix não caiu");
    for (const who of [owner!, admin!]) {
      const got = await ok(who.api.from("notifications").select("title, body").eq("title", "Pagamento não recebido"));
      expect(got).toEqual([{ title: "Pagamento não recebido", body: "Diego Moura Teste avisou que não recebeu a diária do Casamento Teste. O Pix não caiu" }]);
    }
  });

  it("desfazer: pede motivo, vale nas primeiras 24 h e é recusado depois", { timeout: 60_000 }, async () => {
    expect((await a!.api.rpc("undo_payment_paid", { _payment: payA, _reason: "x" })).error?.message).toBe("Sem permissão");
    expect((await owner!.api.rpc("undo_payment_paid", { _payment: payA, _reason: "  " })).error?.message).toBe("Informe o motivo");
    await ok(owner!.api.rpc("undo_payment_paid", { _payment: payA, _reason: "Marquei a pessoa errada" }));
    expect(await payment(payA)).toMatchObject({ status: "pending", paid_at: null, paid_method: null, paid_by: null });
    const log = await ok(svc!.from("audit_logs").select("details").eq("entity_id", payA).eq("action", "payment_paid_undone").single());
    expect(log.details).toMatchObject({ reason: "Marquei a pessoa errada", was_method: "pix" });
    // Not marked as paid: nothing to report.
    expect((await a!.api.rpc("report_payment_not_received", { _payment: payA })).error?.message).toBe("A empresa ainda não marcou este pagamento como pago");

    // 25 hours after marking (the marking time is aged by the server key, for this fixture only).
    await ok(svc!.from("payments").update({ paid_marked_at: new Date(Date.now() - 25 * HOUR).toISOString() }).eq("id", payC).select("id"));
    expect((await owner!.api.rpc("undo_payment_paid", { _payment: payC, _reason: "Tarde demais" })).error?.message).toBe("Só é possível desfazer nas primeiras 24 horas");
    expect((await payment(payC)).status).toBe("paid");
    expect((await board(direct.id)).rows.find((r) => r.booking_id === bookC)?.can_undo).toBe(false);

    // Paid in cash at the event, with the time it happened.
    const when = new Date(Date.now() - 2 * HOUR).toISOString();
    expect(await ok(owner!.api.rpc("mark_payments_paid", { _payments: [payA], _method: "dinheiro", _paid_at: when, _note: "Pago ao fim do evento" }))).toBe(1);
    const p = await payment(payA);
    expect(p).toMatchObject({ status: "paid", paid_method: "dinheiro", paid_note: "Pago ao fim do evento" });
    expect(new Date(p.paid_at!).toISOString()).toBe(when);
    expect((await notices(a!)).at(-1)?.body).toBe(`${company.name} marcou sua diária do Casamento Teste como paga (dinheiro).`);
    expect((await owner!.api.rpc("mark_payments_paid", { _payments: [payB], _method: "pix", _paid_at: new Date(Date.now() + HOUR).toISOString() })).error?.message).toBe("A data do pagamento não pode ser no futuro");
  });

  it("vaga paga pela GiraJob: a empresa não marca; o admin marca o depósito e depois o repasse", { timeout: 60_000 }, async () => {
    expect(await ok(owner!.api.rpc("generate_payment_list", { _job: viaGirajob.id }))).toBe(1);
    const list = await board(viaGirajob.id);
    expect(list.payer).toBe("girajob");
    const pay = list.rows[0]!.payment_id!;
    expect((await owner!.api.rpc("mark_payments_paid", { _payments: [pay], _method: "pix" })).error?.message).toBe("Esta vaga é paga pela GiraJob");
    // One GiraJob-paid line refuses the whole batch.
    expect((await owner!.api.rpc("mark_payments_paid", { _payments: [payB, pay], _method: "pix" })).error?.message).toBe("Esta vaga é paga pela GiraJob");
    expect((await payment(pay)).status).toBe("pending");

    const deposit = await ok(owner!.api.rpc("request_payout", { _job: viaGirajob.id }));
    expect(await ok(owner!.api.rpc("request_payout", { _job: viaGirajob.id }))).toBe(deposit);
    const ins = (await ok(owner!.api.rpc("payment_instructions", { _payment: deposit }))) as { amount: number; status: string; reference: string };
    const pct = Number(await ok(svc!.rpc("contractor_fee_pct")));
    expect(ins.amount).toBeCloseTo(220 * (1 + pct / 100), 2);
    expect(ins).toMatchObject({ status: "pending", reference: `GIRAJOB-${deposit.slice(0, 8).toUpperCase()}` });

    // Only an admin marks the deposit and the payout, in that order.
    expect((await owner!.api.rpc("admin_mark_deposit_received", { _payment: deposit })).error?.message).toBe("Sem permissão");
    expect((await owner!.api.rpc("admin_mark_payout_done", { _payment: pay })).error?.message).toBe("Sem permissão");
    expect((await owner!.api.rpc("admin_girajob_payouts")).error?.message).toBe("Sem permissão");
    expect((await admin!.api.rpc("admin_mark_payout_done", { _payment: pay })).error?.message).toBe("Marque o depósito da empresa como recebido primeiro");
    expect((await admin!.api.rpc("admin_mark_payout_done", { _payment: payB })).error?.message).toBe("Esta vaga é paga direto pela empresa");
    await ok(admin!.api.rpc("admin_mark_deposit_received", { _payment: deposit }));
    expect(((await ok(owner!.api.rpc("payment_instructions", { _payment: deposit }))) as { status: string }).status).toBe("paid");
    await ok(admin!.api.rpc("admin_mark_payout_done", { _payment: pay }));
    expect(await payment(pay)).toMatchObject({ status: "paid", paid_method: "girajob", paid_by: admin!.id });
    expect((await notices(a!)).at(-1)).toMatchObject({ title: "Pagamento feito", body: "A GiraJob pagou sua diária do Jantar Teste." });
    // GiraJob's payout is not the company's to contest or undo.
    expect((await a!.api.rpc("report_payment_not_received", { _payment: pay })).error?.message).toBe("A empresa ainda não marcou este pagamento como pago");
    expect((await owner!.api.rpc("undo_payment_paid", { _payment: pay, _reason: "x" })).error?.message).toBe("Este pagamento não está marcado como pago pela empresa");
    const mine = (await ok(a!.api.rpc("my_booking_payments"))).find((p) => p.booking_id === bookGira);
    expect(mine).toMatchObject({ status: "paid", paid_method: "girajob", payer: "girajob" });
    const all = (await ok(admin!.api.rpc("admin_girajob_payouts"))) as unknown as { payment_id: string; status: string; people: { name: string; status: string }[] }[];
    expect(all.find((d) => d.payment_id === deposit)).toMatchObject({ status: "paid", people: [{ name: "Ana Lima Teste", status: "paid" }] });
  });
});
