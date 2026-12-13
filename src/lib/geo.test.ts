import { describe, expect, it, vi } from "vitest";
import { approxCoord, approxPos, clusterPins, distanceFrom, EMPTY_FILTERS, matchesFilters, snapBounds } from "@/lib/geo";
import { geocode, makeTileToken, placeFromFeature, searchPlaces, verifyTileToken } from "@/lib/geocode.server";

const job = { category_id: "garcom", city: "São Paulo", starts_at: "2027-03-10T18:00:00.000Z", pay_amount: 180 };

describe("posição da vaga", () => {
  it("arredonda a posição da vitrine para 2 casas e mantém a exata fora dela", () => {
    const exact = { lat: -23.564886, lng: -46.651918 };
    expect(approxPos(exact)).toEqual({ lat: -23.56, lng: -46.65 });
    expect(approxCoord(-19.9245)).toBe(-19.92);
    expect(approxPos(exact)).not.toEqual(exact);
  });
});

describe("filtro de distância do Explorar", () => {
  const me = { lat: -23.55, lng: -46.63 };
  it("encontra a vaga que acabou de receber posição", () => {
    const km = distanceFrom(me, -23.56, -46.65);
    expect(km).not.toBeNull();
    expect(matchesFilters(job, km, { ...EMPTY_FILTERS, maxKm: "5" })).toBe(true);
  });
  it("deixa de fora a vaga sem posição e a vaga longe demais", () => {
    expect(matchesFilters(job, distanceFrom(me, null, null), { ...EMPTY_FILTERS, maxKm: "5" })).toBe(false);
    expect(matchesFilters(job, distanceFrom(me, -22.9, -43.2), { ...EMPTY_FILTERS, maxKm: "50" })).toBe(false);
  });
  it("sem filtro de distância, mostra também a vaga sem posição", () => {
    expect(matchesFilters(job, null, EMPTY_FILTERS)).toBe(true);
  });
  it("a categoria vale para qualquer cargo do evento", () => {
    expect(matchesFilters({ ...job, roleCategoryIds: ["seguranca"] }, null, { ...EMPTY_FILTERS, cat: "seguranca" })).toBe(true);
    expect(matchesFilters(job, null, { ...EMPTY_FILTERS, cat: "seguranca" })).toBe(false);
  });
});

describe("mapa", () => {
  it("junta pinos próximos e separa os distantes", () => {
    const groups = clusterPins([{ x: 10, y: 10 }, { x: 40, y: 30 }, { x: 400, y: 10 }]);
    expect(groups.map((g) => g.length).sort()).toEqual([1, 2]);
  });
  it("busca a área visível numa grade estável", () => {
    expect(snapBounds({ minLat: -23.57, maxLat: -23.51, minLng: -46.68, maxLng: -46.61 })).toEqual({ minLat: -23.6, maxLat: -23.5, minLng: -46.7, maxLng: -46.6 });
  });
});

describe("busca de endereço", () => {
  const address = { address: "Avenida Paulista 1000", city: "São Paulo", state: "SP" };
  it("sem a chave da MapTiler não busca nada e não quebra a criação da vaga", async () => {
    const fetchImpl = vi.fn();
    await expect(geocode(address, undefined, fetchImpl as unknown as typeof fetch)).resolves.toEqual({ ok: false, reason: "no_key" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("quando a busca falha devolve um resultado, não um erro", async () => {
    const down = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    await expect(geocode(address, "k", down)).resolves.toEqual({ ok: false, reason: "failed" });
    const empty = (async () => new Response(JSON.stringify({ features: [] }))) as unknown as typeof fetch;
    await expect(geocode(address, "k", empty)).resolves.toEqual({ ok: false, reason: "not_found" });
  });
  it("devolve lat e lng do primeiro resultado", async () => {
    const found = (async () => new Response(JSON.stringify({ features: [{ center: [-46.651918, -23.564886] }] }))) as unknown as typeof fetch;
    await expect(geocode(address, "k", found)).resolves.toEqual({ ok: true, lat: -23.564886, lng: -46.651918 });
  });
  it("recusa o endereço achado em outra cidade (mesma rua, cidade errada)", async () => {
    // 1st answer: the address (Belo Horizonte); 2nd: the city asked (São Miguel Arcanjo).
    const answers = [[-43.94, -19.92], [-47.99, -23.88]];
    const wrong = (async () => new Response(JSON.stringify({ features: [{ center: answers.shift() }] }))) as unknown as typeof fetch;
    await expect(geocode({ address: "Rua Tal 10", city: "São Miguel Arcanjo", state: "SP" }, "k", wrong)).resolves.toEqual({ ok: false, reason: "other_city" });
  });
});

describe("acesso às imagens do mapa", () => {
  it("aceita só o código válido e dentro do prazo", async () => {
    const token = await makeTileToken("segredo", 1_000);
    expect(await verifyTileToken(token, "segredo", 2_000)).toBe(true);
    expect(await verifyTileToken(token, "outro", 2_000)).toBe(false);
    expect(await verifyTileToken(token, "segredo", 1_000 + 13 * 60 * 60 * 1000)).toBe(false);
    expect(await verifyTileToken(null, "segredo")).toBe(false);
  });
});

describe("card do mapa", () => {
  it("mostra a distância com uma casa e a hora curta", async () => {
    const { preciseKm, shortHour } = await import("@/lib/geo");
    expect(preciseKm({ lat: -23.55, lng: -46.63 }, -23.54, -46.63)).toBe(1.1);
    expect(preciseKm(null, -23.54, -46.63)).toBeNull();
    expect(shortHour(new Date(2026, 11, 20, 19, 0))).toBe("19h");
    expect(shortHour(new Date(2026, 11, 20, 19, 30))).toBe("19h30");
  });
});

describe("busca de local pelo nome", () => {
  const arena = {
    text: "Arena MRV", place_name: "Arena MRV, Rua Cândido da Silveira, Califórnia, Belo Horizonte, Minas Gerais, Brasil", place_type: ["poi"],
    center: [-44.006, -19.909] as [number, number],
    context: [{ id: "street.1", text: "Rua Cândido da Silveira" }, { id: "neighbourhood.2", text: "Califórnia" },
      { id: "municipality.3", text: "Belo Horizonte" }, { id: "region.4", text: "Minas Gerais" }, { id: "country.5", text: "Brasil" }],
  };
  it("lê nome, rua, cidade e UF de um lugar", () => {
    expect(placeFromFeature(arena)).toEqual({ name: "Arena MRV", label: arena.place_name, address: "Rua Cândido da Silveira, Califórnia",
      city: "Belo Horizonte", state: "MG", lat: -19.909, lng: -44.006 });
  });
  it("UF pelo código ISO quando vier", () => {
    const f = { ...arena, context: [{ id: "municipality.3", text: "Patos de Minas" }, { id: "region.4", text: "MG", ref: "ISO 3166-2:BR-MG" }] };
    expect(placeFromFeature(f)?.state).toBe("MG");
  });
  it("descarta resultado sem cidade", () => {
    expect(placeFromFeature({ ...arena, context: [{ id: "region.4", text: "São Paulo" }] })).toBeNull();
  });
  it("sem chave ou texto curto não busca", async () => {
    const fetchImpl = vi.fn();
    await expect(searchPlaces("Arena MRV", undefined, fetchImpl as unknown as typeof fetch)).resolves.toEqual([]);
    await expect(searchPlaces("ab", "k", fetchImpl as unknown as typeof fetch)).resolves.toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
