// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getBusiness: vi.fn(), getMapPoints: vi.fn() }));
vi.mock("@/lib/api", () => api);

import type { BusinessDetail } from "@/lib/api/types";

import { bubbleDetails } from "./details";
import { mapFirmResponse } from "./firmResponse";

const FIRM = {
  id: 7,
  name: "Липите",
  category: "venue",
  description: "Зала с градина край София, с място за много гости. Второ изречение.",
  city: { slug: "sofia", name: "София" },
  address: "ул. Първа 1",
  currency: "EUR",
  price_from: "40.00",
  price_to: "70.00",
  phone: "+359 88 000 0000",
  website: "https://lipite.example.com",
  cover_photo: "https://example.com/cover.jpg",
  photos: [{ id: 1, image_url: "https://example.com/1.jpg", caption: "" }],
  packages: [],
  venue_facts: null,
  is_demo: false,
} as unknown as BusinessDetail;

describe("какво стига до балончето", () => {
  it("само показаното: без телефон, сайт и услуги", () => {
    expect(bubbleDetails(FIRM)).toEqual({
      name: "Липите",
      address: "ул. Първа 1, София",
      photo: "https://example.com/1.jpg",
      summary: "Зала с градина край София, с място за много гости.",
      price: "Цена от 40 до 70\u00a0€",
      venue: null,
      is_demo: false,
    });
  });

  it("без снимка, адрес и цена не измисля; чужд вид адрес не става снимка", () => {
    const bare = { ...FIRM, address: "", price_from: null, price_to: null, cover_photo: null, photos: [] };
    expect(bubbleDetails(bare as BusinessDetail)).toMatchObject({ address: "София", photo: null, price: null });
    const odd = { ...FIRM, photos: [{ id: 1, image_url: "javascript:alert(1)", caption: "" }] };
    expect(bubbleDetails(odd as BusinessDetail).photo).toBeNull();
  });

  it("ресторант: места, градина и паркинг като на картата в търсенето; куверт — веднъж", () => {
    const facts = { seats_min: 80, seats_max: 220, price_per_person_from: "45.00", has_garden: true, has_parking: true };
    const withRange = bubbleDetails({ ...FIRM, venue_facts: facts } as BusinessDetail);
    expect(withRange.venue).toEqual({ words: "от 80 до 220 места · куверт от 45\u00a0€", garden: true, parking: true });
    // Без диапазон кувертът вече е цената — не се пише втори път.
    const noRange = bubbleDetails({ ...FIRM, price_from: null, price_to: null, venue_facts: facts } as BusinessDetail);
    expect(noRange.venue?.words).toBe("от 80 до 220 места");
    expect(noRange.price).toBe("Куверт от 45\u00a0€");
  });

  it("нула и липса не се пишат; друг вид фирма няма такива факти", () => {
    const zero = { seats_min: 0, seats_max: 0, price_per_person_from: "0.00", has_garden: false, has_parking: false };
    expect(bubbleDetails({ ...FIRM, venue_facts: zero } as BusinessDetail).venue).toBeNull();
    const garden = { ...zero, has_garden: true };
    expect(bubbleDetails({ ...FIRM, venue_facts: garden } as BusinessDetail).venue).toEqual({
      words: null,
      garden: true,
      parking: false,
    });
    expect(bubbleDetails({ ...FIRM, category: "photo", venue_facts: garden } as BusinessDetail).venue).toBeNull();
  });

  it("ресторант без ценови диапазон показва куверта си", () => {
    const venue = {
      ...FIRM,
      price_from: null,
      price_to: null,
      venue_facts: { seats_min: null, seats_max: null, price_per_person_from: "45.00", has_garden: false, has_parking: false },
    };
    expect(bubbleDetails(venue as BusinessDetail).price).toBe("Куверт от 45\u00a0€");
  });
});

describe("адресът на сайта за балончето", () => {
  beforeEach(() => {
    api.getBusiness.mockReset();
    api.getMapPoints.mockReset().mockResolvedValue({ ok: true, data: { cities: [], firms: [{ id: 7 }, { id: 99 }] } });
  });

  it("скрита фирма, чийто пазен отговор още е жив, е 404: пита се списъкът на картата", async () => {
    // Next.js пази само отговорите 200: след скриване старият отговор за фирмата остава, а списъкът се обновява.
    api.getBusiness.mockResolvedValue({ ok: true, data: FIRM });
    api.getMapPoints.mockResolvedValue({ ok: true, data: { cities: [], firms: [{ id: 8 }] } });
    const response = await mapFirmResponse("7");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({});
  });

  it("без списъка на картата не дава нищо: 503", async () => {
    api.getBusiness.mockResolvedValue({ ok: true, data: FIRM });
    api.getMapPoints.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    const response = await mapFirmResponse("7");
    expect(response.status).toBe(503);
    expect(await response.text()).toBe("{}");
  });

  it("за видима фирма дава само подробностите", async () => {
    api.getBusiness.mockResolvedValue({ ok: true, data: FIRM });
    const response = await mapFirmResponse("7");
    expect(response.status).toBe(200);
    expect(api.getBusiness).toHaveBeenCalledWith(7);
    expect(await response.json()).toEqual(bubbleDetails(FIRM));
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
  });

  it("скрита, неодобрена или липсваща фирма е 404 без нищо в отговора", async () => {
    api.getBusiness.mockResolvedValue({ ok: false, status: 404, detail: "Not found." });
    const response = await mapFirmResponse("99");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({});
  });

  it("неправилен номер не стига до сървъра", async () => {
    for (const bad of ["abc", "0", "-1", "7/../8", "1.5"]) {
      expect((await mapFirmResponse(bad)).status, bad).toBe(404);
    }
    expect(api.getBusiness).not.toHaveBeenCalled();
  });

  it("заспал или счупен сървър е 503 без съобщението му", async () => {
    api.getBusiness.mockResolvedValue({ ok: false, status: 500, detail: "Traceback" });
    const response = await mapFirmResponse("7");
    expect(response.status).toBe(503);
    expect(await response.text()).toBe("{}");
  });
});
