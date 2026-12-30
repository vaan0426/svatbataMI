// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getCities: vi.fn(), getCategories: vi.fn(), searchBusinesses: vi.fn() }));
vi.mock("@/lib/api", () => api);

import { loadSearchPage } from "./lists";

const SOFIA = { slug: "sofia", name: "София", name_en: "Sofia", country: "BG", latitude: 42.7, longitude: 23.3, business_count: 3 };
const PAGE = { ok: true, data: { count: 0, next: null, previous: null, results: [] } };

beforeEach(() => {
  vi.clearAllMocks();
  api.getCategories.mockResolvedValue({
    ok: true,
    data: [
      { value: "venue", key: "venue", label: "Venue", module: "RES", is_open: true },
      { value: "winery", key: "winery", label: "Winery", module: "AP", is_open: false },
    ],
  });
  api.searchBusinesses.mockResolvedValue(PAGE);
});

describe("loadSearchPage", () => {
  it("с град пита и за гостуващите; без град — не", async () => {
    api.getCities.mockResolvedValue({ ok: true, data: [SOFIA] });
    await loadSearchPage({ city: "sofia", page: 1 });
    expect(api.searchBusinesses).toHaveBeenLastCalledWith(expect.objectContaining({ visiting: "1" }));
    await loadSearchPage({ category: "venue", page: 1 });
    expect(api.searchBusinesses).toHaveBeenLastCalledWith(expect.objectContaining({ visiting: undefined }));
  });

  it("търсенето тръгва, преди градовете да са дошли (не чака два пъти поред)", async () => {
    let answerCities: (value: unknown) => void = () => {};
    api.getCities.mockReturnValue(new Promise((resolve) => (answerCities = resolve)));
    const pending = loadSearchPage({ city: "sofia", category: "venue", page: 1 });
    await Promise.resolve();
    expect(api.searchBusinesses).toHaveBeenCalledTimes(1);
    expect(api.searchBusinesses).toHaveBeenCalledWith(expect.objectContaining({ city: "sofia", category: "venue" }));
    answerCities({ ok: true, data: [SOFIA] });
    const data = await pending;
    expect(api.searchBusinesses).toHaveBeenCalledTimes(1);
    expect(data.filters.city).toBe("sofia");
    expect(data.ignored).toBe(false);
    expect(data.result).toBe(PAGE);
  });

  it("непознат град → търси се още веднъж без него и бележката „пропуснахме“ се показва", async () => {
    api.getCities.mockResolvedValue({ ok: true, data: [SOFIA] });
    const data = await loadSearchPage({ city: "atlantis", page: 1 });
    expect(api.searchBusinesses).toHaveBeenCalledTimes(2);
    expect(api.searchBusinesses).toHaveBeenLastCalledWith(expect.objectContaining({ city: null }));
    expect(data.filters.city).toBeNull();
    expect(data.ignored).toBe(true);
  });

  it("затворен вид от адреса → не се показва: търси се без него и се казва „пропуснахме“", async () => {
    api.getCities.mockResolvedValue({ ok: true, data: [SOFIA] });
    const data = await loadSearchPage({ category: "winery", page: 1 });
    expect(data.lists.kinds.map((kind) => kind.key)).toEqual(["venue"]);
    expect(api.searchBusinesses).toHaveBeenCalledTimes(2);
    expect(api.searchBusinesses).toHaveBeenLastCalledWith(expect.objectContaining({ category: null }));
    expect(data.filters.category).toBeNull();
    expect(data.ignored).toBe(true);
  });

  it("филтрите за ресторанти стигат до сървъра само при вид „Ресторанти“", async () => {
    api.getCities.mockResolvedValue({ ok: true, data: [SOFIA] });
    await loadSearchPage({ category: "venue", seats: "150", price_to: "60", garden: "1", parking: "1", page: 1 });
    expect(api.searchBusinesses).toHaveBeenLastCalledWith(
      expect.objectContaining({ seats: "150", price_to: "60", garden: "1", parking: "1" }),
    );
    const data = await loadSearchPage({ category: "venue", seats: "много", page: 1 });
    expect(api.searchBusinesses).toHaveBeenLastCalledWith(expect.objectContaining({ seats: undefined }));
    expect(data.invalid.seats).toBe("много");
    await loadSearchPage({ seats: "150", garden: "1", page: 1 });
    expect(api.searchBusinesses).toHaveBeenLastCalledWith(
      expect.objectContaining({ seats: undefined, garden: undefined }),
    );
  });

  it("градовете не се заредиха → градът от адреса остава, без второ търсене", async () => {
    api.getCities.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    const data = await loadSearchPage({ city: "sofia", page: 1 });
    expect(api.searchBusinesses).toHaveBeenCalledTimes(1);
    expect(data.filters.city).toBe("sofia");
  });
});
