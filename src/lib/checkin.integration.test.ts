import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";

// Runs only with disposable sessions: a company owner and three professionals, plus the server key
// to run the late-arrival routine at a chosen time, scoped to the fixture job. Fixture IDs go to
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
const MIN = 60_000;
type Who = NonNullable<typeof owner>;
// The event point, and positions 150 m and 1.2 km north of it (1° of latitude ≈ 111.195 km).
const POINT = { lat: -23.55, lng: -46.63 };
const north = (meters: number) => ({ _lat: POINT.lat + meters / 111_195, _lng: POINT.lng });

async function newJob(startsInMinutes: number, positions: number, withPoint = true) {
  const start = new Date(Date.now() + startsInMinutes * MIN);
  const end = new Date(start.getTime() + 6 * 60 * MIN);
  const made = await owner!.api.from("jobs").insert({ company_id: company, created_by: owner!.id, title: "Teste check-in", description: "Teste temporário", venue_name: "Teste", city: "São Paulo", state: "SP", positions, pay_amount: 150, starts_at: start.toISOString(), ends_at: end.toISOString(), status: "published" }).select("id, checkin_radius_m").single();
  if (made.error) throw new Error(made.error.message);
  jobs.push(made.data.id);
  expect(made.data.checkin_radius_m).toBe(200);
  const synced = await owner!.api.rpc("sync_job_roles", { _job: made.data.id, _roles: [{ label: "Garçom", positions, pay_amount: 150 }] });
  if (synced.error) throw new Error(synced.error.message);
  const role = await owner!.api.from("job_roles").select("id").eq("job_id", made.data.id).single();
  if (role.error) throw new Error(role.error.message);
  if (withPoint) {
    const placed = await owner!.api.rpc("set_job_location", { _job: made.data.id, _lat: POINT.lat, _lng: POINT.lng });
    if (placed.error) throw new Error(placed.error.message);
  }
  return { id: made.data.id, role: role.data.id, start };
}
async function hire(who: Who, job: { id: string; role: string }) {
  const applied = await who.api.rpc("apply_to_job_role", { _job: job.id, _role: job.role });
  if (applied.error) throw new Error(applied.error.message);
  const ok = await owner!.api.rpc("set_application_status", { _app: applied.data as string, _status: "approved" });
  if (ok.error) throw new Error(ok.error.message);
  const h = await owner!.api.rpc("confirm_hire", { _app: applied.data as string });
  if (h.error) throw new Error(h.error.message);
  return h.data as string;
}
const entryRow = async (who: Who, booking: string, kind: "entrada" | "saida") =>
  (await who.api.from("checkins").select("*").eq("booking_id", booking).eq("kind", kind).maybeSingle()).data;

describe.skipIf(!ready)("check-in por localização, portaria e atraso", () => {
  let soon: Awaited<ReturnType<typeof newJob>>; // starts in 30 minutes: check-in is open
  let later: Awaited<ReturnType<typeof newJob>>; // starts in 3 hours: check-in is still closed
  let bookingA = ""; let bookingB = ""; let bookingC = "";

  beforeAll(async () => {
    const found = await owner!.api.from("companies").select("id").eq("owner_id", owner!.id).maybeSingle();
    if (!found.data) throw new Error("The owner session needs a company");
    company = found.data.id;
    soon = await newJob(30, 2);
    later = await newJob(180, 1);
    bookingA = await hire(a!, soon);
    bookingC = await hire(c!, soon);
    bookingB = await hire(b!, later);
  }, 90_000);
  afterAll(() => {
    const cleanupPath = process.env["TEST_CLEANUP_PATH"];
    if (cleanupPath) writeFileSync(cleanupPath, JSON.stringify({ jobs }));
  });

  it("a 1,2 km com raio de 200 m: recusado com a distância; a 150 m: aceito", { timeout: 60_000 }, async () => {
    const far = await a!.api.rpc("check_in_by_location", { _booking: bookingA, ...north(1200) });
    expect(far.error?.message).toBe("fora_da_area");
    const detail = JSON.parse(far.error!.details) as { distance_m: number; radius_m: number };
    expect(detail.radius_m).toBe(200);
    expect(detail.distance_m).toBeGreaterThanOrEqual(1195);
    expect(detail.distance_m).toBeLessThanOrEqual(1205);
    expect((await a!.api.from("bookings").select("checked_in_at").eq("id", bookingA).single()).data?.checked_in_at).toBeNull();

    // Nobody else can check in for A.
    expect((await c!.api.rpc("check_in_by_location", { _booking: bookingA, ...north(150) })).error?.message).toBe("Trabalho não encontrado");

    const near = await a!.api.rpc("check_in_by_location", { _booking: bookingA, ...north(150) });
    expect(near.error).toBeNull();
    const mine = await a!.api.from("bookings").select("checked_in_at").eq("id", bookingA).single();
    expect(mine.data?.checked_in_at).not.toBeNull();
    const row = await entryRow(a!, bookingA, "entrada");
    expect(row).toMatchObject({ method: "celular", document_type: null, validated_by: null });
    expect(row!.distance_m).toBeGreaterThanOrEqual(148);
    expect(row!.distance_m).toBeLessThanOrEqual(152);
    // The other professional cannot read A's entry; the company can.
    expect(await entryRow(c!, bookingA, "entrada")).toBeNull();
    expect((await entryRow(owner!, bookingA, "entrada"))?.method).toBe("celular");
    expect((await a!.api.rpc("check_in_by_location", { _booking: bookingA, ...north(150) })).error?.message).toBe("Entrada já registrada");
  });

  it("a saída vale até 500 m e fecha as horas trabalhadas", { timeout: 60_000 }, async () => {
    const far = await a!.api.rpc("check_out_by_location", { _booking: bookingA, ...north(1200) });
    expect(far.error?.message).toBe("fora_da_area");
    expect((JSON.parse(far.error!.details) as { radius_m: number }).radius_m).toBe(500);
    // 400 m is outside the entry radius (200 m) but inside the exit limit.
    expect((await a!.api.rpc("check_out_by_location", { _booking: bookingA, ...north(400) })).error).toBeNull();
    const done = await a!.api.from("bookings").select("checked_in_at, checked_out_at").eq("id", bookingA).single();
    expect(done.data?.checked_out_at).not.toBeNull();
    expect((await entryRow(a!, bookingA, "saida"))?.method).toBe("celular");
  });

  it("antes de 60 minutos do horário: recusado", { timeout: 60_000 }, async () => {
    const early = await b!.api.rpc("check_in_by_location", { _booking: bookingB, ...north(10) });
    expect(early.error?.message).toBe("cedo_demais");
    const opens = (JSON.parse(early.error!.details) as { opens_at: string }).opens_at;
    expect(Math.abs(new Date(opens).getTime() - (later.start.getTime() - 60 * MIN))).toBeLessThan(1000);
    expect((await b!.api.from("bookings").select("checked_in_at").eq("id", bookingB).single()).data?.checked_in_at).toBeNull();
  });

  it("atrasado aparece 15 minutos depois do horário sem entrada, e a empresa é avisada uma vez", { timeout: 60_000 }, async () => {
    const boardAt = async (minutesAfterStart: number) => {
      const r = await owner!.api.rpc("job_checkin_board", { _job: later.id, _now: new Date(later.start.getTime() + minutesAfterStart * MIN).toISOString() });
      if (r.error) throw new Error(r.error.message);
      return r.data;
    };
    expect((await boardAt(14))[0]).toMatchObject({ booking_id: bookingB, status: "a_caminho" });
    expect((await boardAt(15))[0]).toMatchObject({ booking_id: bookingB, status: "atrasado" });
    // The professional cannot open the company's board.
    expect((await b!.api.rpc("job_checkin_board", { _job: later.id })).data).toEqual([]);

    const run = async (minutesAfterStart: number) => {
      const r = await svc!.rpc("process_late_checkins", { _now: new Date(later.start.getTime() + minutesAfterStart * MIN).toISOString(), _job: later.id });
      if (r.error) throw new Error(r.error.message);
      return r.data;
    };
    expect(await run(14)).toBe(0);
    expect(await run(16)).toBe(1);
    expect(await run(21)).toBe(0);
    const notices = await owner!.api.from("notifications").select("kind, title").eq("link", `/contratante/vagas/${later.id}/checkin`);
    expect(notices.data).toEqual([{ kind: "empresa_atraso", title: "Profissional atrasado" }]);
    // Only the routine may run it.
    expect((await owner!.api.rpc("process_late_checkins", { _job: later.id })).error).not.toBeNull();
  });

  it("portaria grava documento, motivo e quem liberou; o profissional não consegue chamar", { timeout: 60_000 }, async () => {
    expect((await b!.api.rpc("manual_check_in", { _booking: bookingB, _document_type: "CNH", _reason: "Sem bateria" })).error?.message).toBe("Sem permissão");
    expect((await owner!.api.rpc("manual_check_in", { _booking: bookingB, _document_type: "CPF", _reason: "Sem bateria" })).error?.message).toBe("Informe o documento conferido: RG ou CNH");
    expect((await owner!.api.rpc("manual_check_in", { _booking: bookingB, _document_type: "CNH", _reason: " " })).error?.message).toBe("Informe o motivo");
    expect((await b!.api.from("bookings").select("checked_in_at").eq("id", bookingB).single()).data?.checked_in_at).toBeNull();

    expect((await owner!.api.rpc("manual_check_in", { _booking: bookingB, _document_type: "CNH", _reason: "Sem bateria" })).error).toBeNull();
    expect(await entryRow(owner!, bookingB, "entrada")).toMatchObject({ method: "portaria", document_type: "CNH", reason: "Sem bateria", validated_by: owner!.id, lat: null, distance_m: null });
    expect((await b!.api.from("bookings").select("checked_in_at").eq("id", bookingB).single()).data?.checked_in_at).not.toBeNull();

    expect((await b!.api.rpc("manual_check_out", { _booking: bookingB, _reason: "Sem internet" })).error?.message).toBe("Sem permissão");
    expect((await owner!.api.rpc("manual_check_out", { _booking: bookingB, _reason: "Sem internet" })).error).toBeNull();
    expect(await entryRow(owner!, bookingB, "saida")).toMatchObject({ method: "portaria", reason: "Sem internet", validated_by: owner!.id });
    // Nobody writes to the list directly.
    expect((await owner!.api.from("checkins").insert({ booking_id: bookingA, kind: "entrada", method: "portaria" })).error).not.toBeNull();
  });

  it("o QR continua funcionando e também entra na lista", { timeout: 60_000 }, async () => {
    const token = await c!.api.rpc("get_booking_qr", { _booking: bookingC });
    expect(token.data).toBeTruthy();
    const scanned = await owner!.api.rpc("check_in_booking", { _token: token.data as string });
    expect(scanned.error).toBeNull();
    expect(await entryRow(owner!, bookingC, "entrada")).toMatchObject({ method: "qr", validated_by: owner!.id });
    const board = await owner!.api.rpc("job_checkin_board", { _job: soon.id });
    const byBooking = Object.fromEntries((board.data ?? []).map((r) => [r.booking_id, r]));
    expect(byBooking[bookingC]).toMatchObject({ status: "chegou", in_method: "qr" });
    expect(byBooking[bookingA]).toMatchObject({ status: "saiu", in_method: "celular", out_method: "celular" });
  });

  it("vaga sem ponto no mapa: orienta a portaria", { timeout: 60_000 }, async () => {
    // The point is removed by the server key only for this fixture job.
    const { error } = await svc!.from("job_checkin_points").delete().eq("job_id", soon.id);
    expect(error).toBeNull();
    const mine = await c!.api.rpc("check_out_by_location", { _booking: bookingC, ...north(10) });
    expect(mine.error?.message).toBe("sem_ponto");
  });
});
