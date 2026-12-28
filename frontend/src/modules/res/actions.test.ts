import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";

const api = vi.hoisted(() => ({
  createVenueHall: vi.fn(),
  updateVenueHall: vi.fn(),
  deleteVenueHall: vi.fn(),
  createVenueLayout: vi.fn(),
  updateVenueLayout: vi.fn(),
  deleteVenueLayout: vi.fn(),
  createVenueTable: vi.fn(),
  updateVenueTable: vi.fn(),
  deleteVenueTable: vi.fn(),
  updateVenueFacts: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
const cache = vi.hoisted(() => ({ refresh: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/cache", () => cache);
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("next/navigation", () => navigation);

import {
  createHallAction,
  createLayoutAction,
  createTableAction,
  deleteHallAction,
  deleteLayoutAction,
  deleteTableAction,
  saveAmenitiesAction,
  updateHallAction,
  updateLayoutAction,
  updateTableAction,
} from "./actions";

const IDS = { firm: "5", hall: "3", layout: "8", table: "21" };
const HALL = { ...IDS, name: "Голяма" };
const LAYOUT = { ...IDS, name: "Кръгли" };
const TABLE = { ...IDS, label: "1", seats: "10", shape: "round" };

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

const WRITES: Array<[string, Action, Record<string, string>]> = [
  ["нова зала", createHallAction, HALL],
  ["промяна на зала", updateHallAction, HALL],
  ["триене на зала", deleteHallAction, IDS],
  ["нова подредба", createLayoutAction, LAYOUT],
  ["промяна на подредба", updateLayoutAction, LAYOUT],
  ["триене на подредба", deleteLayoutAction, IDS],
  ["нова маса", createTableAction, TABLE],
  ["промяна на маса", updateTableAction, TABLE],
  ["триене на маса", deleteTableAction, IDS],
  ["градина и паркинг", saveAmenitiesAction, { firm: "5", has_garden: "on" }],
];

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function signedIn(isDemo = false) {
  session.getSession.mockResolvedValue({ isDemo });
  session.getAccessToken.mockResolvedValue("at");
}

const written = () => Object.values(api).reduce((sum, fn) => sum + fn.mock.calls.length, 0);

beforeEach(() => {
  vi.clearAllMocks();
  signedIn();
  for (const fn of Object.values(api)) fn.mockResolvedValue({ ok: true, data: {} });
});

describe("кой може да пише", () => {
  it.each(WRITES)("пробният профил — %s: отказ на сайта, без заявка към сървъра", async (_name, action, data) => {
    signedIn(true);
    const state = await action({}, form(data));
    expect(state).toMatchObject({ ok: false, message: t("errors.demoReadOnly") });
    expect(written()).toBe(0);
  });

  it.each(WRITES)("без вход — %s: отказ", async (_name, action, data) => {
    session.getSession.mockResolvedValue(null);
    const state = await action({}, form(data));
    expect(state.message).toBe(t("errors.signInNeeded"));
    expect(written()).toBe(0);
  });

  it.each(WRITES)("без номер на фирмата — %s: нищо не се праща", async (_name, action, data) => {
    const state = await action({}, form({ ...data, firm: "abc" }));
    expect(state).toMatchObject({ ok: false, message: t("errors.generic") });
    expect(written()).toBe(0);
  });
});

describe("зали", () => {
  it("нова зала: праща полетата, опреснява и казва, че е добавена; формата се изчиства", async () => {
    const state = await createHallAction({}, form({ ...HALL, rental_price: "500" }));
    expect(api.createVenueHall).toHaveBeenCalledWith("at", 5, {
      name: "Голяма",
      description: "",
      rental_price: "500",
      min_spend: null,
      prices_public: false,
    });
    expect(cache.refresh).toHaveBeenCalled();
    expect(state).toEqual({ ok: true, message: t("res.hall.added", { name: "„Голяма“" }) });
  });

  it("отметката за сумите стига до сървъра — и отметната, и махната", async () => {
    // Успешната промяна води обратно към залата.
    await expect(updateHallAction({}, form({ ...HALL, prices_public: "on" }))).rejects.toThrow("redirect:");
    await expect(updateHallAction({}, form(HALL))).rejects.toThrow("redirect:");
    expect(api.updateVenueHall.mock.calls.map((call) => call[3].prices_public)).toEqual([true, false]);
  });

  it("грешно поле: сървърът не се пита, написаното остава", async () => {
    const state = await createHallAction({}, form({ ...HALL, rental_price: "-1" }));
    expect(state.fieldErrors?.rental_price).toBe(t("res.fields.moneyInvalid"));
    expect(state.values).toMatchObject({ name: "Голяма", rental_price: "-1" });
    expect(written()).toBe(0);
  });

  it("грешка от сървъра отива при полето си — на български", async () => {
    api.createVenueHall.mockResolvedValue(toFailure(400, { rental_price: ["Ensure this value is greater."] }));
    const state = await createHallAction({}, form(HALL));
    expect(state.fieldErrors).toEqual({ rental_price: t("errors.byContext.hall.rental_price") });
    expect(state.message).toBe(t("errors.checkFields"));
    expect(state.values?.name).toBe("Голяма");
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("непотвърден имейл и чужда фирма — с думите на сайта", async () => {
    api.createVenueHall.mockResolvedValue(toFailure(403, { detail: "x", code: "email_not_verified" }));
    expect((await createHallAction({}, form(HALL))).message).toBe(t("errors.emailNotVerified"));
    api.deleteVenueHall.mockResolvedValue(toFailure(404, { detail: "Not found." }));
    expect((await deleteHallAction({}, form(IDS))).message).toBe(t("errors.notFound"));
    expect(navigation.redirect).not.toHaveBeenCalled();
  });

  it("промяна: обратно към залата с бележка „Записано“", async () => {
    await expect(updateHallAction({}, form(HALL))).rejects.toThrow("redirect:/moyata-firma/5/zali/3?gotovo=zapisano");
    expect(api.updateVenueHall).toHaveBeenCalledWith("at", 5, 3, expect.objectContaining({ name: "Голяма" }));
  });

  it("триене: към списъка със залите", async () => {
    await expect(deleteHallAction({}, form(IDS))).rejects.toThrow("redirect:/moyata-firma/5/zali?gotovo=iztrita-zala");
    expect(api.deleteVenueHall).toHaveBeenCalledWith("at", 5, 3);
  });
});

describe("подредби", () => {
  it("нова подредба", async () => {
    const state = await createLayoutAction({}, form(LAYOUT));
    expect(api.createVenueLayout).toHaveBeenCalledWith("at", 5, 3, { name: "Кръгли" });
    expect(state).toEqual({ ok: true, message: t("res.layouts.added", { name: "„Кръгли“" }) });
  });

  it("границата на подредбите в залата е обикновено изречение, не съобщението на сървъра", async () => {
    api.createVenueLayout.mockResolvedValue(
      toFailure(400, { non_field_errors: ["This hall already has the most seating layouts allowed (3)."] }),
    );
    const state = await createLayoutAction({}, form(LAYOUT));
    expect(state.message).toBe(t("errors.byContext.layout.non_field_errors"));
    expect(state.fieldErrors).toEqual({});
    expect(state.values).toEqual({ name: "Кръгли" });
  });

  it("повторено име — при полето", async () => {
    api.updateVenueLayout.mockResolvedValue(toFailure(400, { name: ["В тази зала вече има подредба с това име."] }));
    const state = await updateLayoutAction({}, form(LAYOUT));
    expect(state.fieldErrors?.name).toBe(t("errors.byContext.layout.name"));
    expect(navigation.redirect).not.toHaveBeenCalled();
  });

  it("промяна и триене водят обратно", async () => {
    await expect(updateLayoutAction({}, form(LAYOUT))).rejects.toThrow("redirect:/moyata-firma/5/zali/3/8?gotovo=zapisano");
    await expect(deleteLayoutAction({}, form(IDS))).rejects.toThrow(
      "redirect:/moyata-firma/5/zali/3?gotovo=iztrita-podredba",
    );
    expect(api.deleteVenueLayout).toHaveBeenCalledWith("at", 5, 8);
  });
});

describe("маси", () => {
  it("нова маса", async () => {
    const state = await createTableAction({}, form({ ...TABLE, is_head: "on" }));
    expect(api.createVenueTable).toHaveBeenCalledWith("at", 5, 8, { label: "1", seats: 10, shape: "round", is_head: true });
    expect(state).toEqual({ ok: true, message: t("res.tables.added", { label: "1" }) });
  });

  it("повторен номер — при полето, отметката и формата остават", async () => {
    api.createVenueTable.mockResolvedValue(toFailure(400, { label: ["…"] }));
    const state = await createTableAction({}, form({ ...TABLE, shape: "rect", is_head: "on" }));
    expect(state.fieldErrors?.label).toBe(t("errors.byContext.table.label"));
    expect(state.values).toEqual({ label: "1", seats: "10", shape: "rect", is_head: "1" });
  });

  it("промяна и триене водят обратно към подредбата", async () => {
    await expect(updateTableAction({}, form(TABLE))).rejects.toThrow("redirect:/moyata-firma/5/zali/3/8?gotovo=zapisano");
    expect(api.updateVenueTable).toHaveBeenCalledWith("at", 5, 21, expect.objectContaining({ seats: 10 }));
    await expect(deleteTableAction({}, form(IDS))).rejects.toThrow(
      "redirect:/moyata-firma/5/zali/3/8?gotovo=iztrita-masa",
    );
    expect(api.deleteVenueTable).toHaveBeenCalledWith("at", 5, 21);
  });
});

describe("бележката за нова маса", () => {
  it("не повтаря „маса“, а към сървъра отива написаното", async () => {
    api.createVenueTable.mockResolvedValue({ ok: true, data: {} });
    const state = await createTableAction({}, form({ ...TABLE, label: "Маса 7" }));
    expect(state.message).toBe("Маса 7 е добавена.");
    expect(api.createVenueTable.mock.calls[0][3]).toMatchObject({ label: "Маса 7" });
  });
});

describe("градина и паркинг", () => {
  it("праща само сменената отметка", async () => {
    const state = await saveAmenitiesAction({}, form({ firm: "5", had_garden: "1", had_parking: "", has_garden: "on", has_parking: "on" }));
    expect(api.updateVenueFacts).toHaveBeenCalledExactlyOnceWith("at", 5, { has_parking: true });
    expect(state).toEqual({ ok: true, message: t("res.search.saved"), values: { has_garden: "1", has_parking: "1" } });
  });

  it("махната отметка се праща като „не“", async () => {
    await saveAmenitiesAction({}, form({ firm: "5", had_garden: "1", had_parking: "1", has_parking: "on" }));
    expect(api.updateVenueFacts).toHaveBeenCalledExactlyOnceWith("at", 5, { has_garden: false });
  });

  it("нищо не е сменено — без заявка", async () => {
    const state = await saveAmenitiesAction({}, form({ firm: "5", had_garden: "1", has_garden: "on" }));
    expect(state.ok).toBe(true);
    expect(written()).toBe(0);
  });

  it("отказ: казва го и пази избраното", async () => {
    api.updateVenueFacts.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    const state = await saveAmenitiesAction({}, form({ firm: "5", has_garden: "on" }));
    expect(state).toMatchObject({ ok: false, message: t("errors.unreachable"), values: { has_garden: "1" } });
  });
});

describe("пазените четения на фирмата след запис", () => {
  it.each(WRITES)("%s: успешният запис ги обявява за стари — само на тази фирма", async (_name, action, data) => {
    // Промяната и триенето завършват с пренасочване.
    await action({}, form(data)).catch(() => undefined);
    expect(written()).toBe(1);
    expect(cache.updateTag).toHaveBeenCalledExactlyOnceWith("firm-5");
  });

  it.each(WRITES)("%s: отказ от сървъра — нищо не се пипа", async (_name, action, data) => {
    for (const fn of Object.values(api)) fn.mockResolvedValue(toFailure(404, {}));
    await action({}, form(data));
    expect(cache.updateTag).not.toHaveBeenCalled();
  });

  it.each(WRITES)("%s: пробният профил не опреснява нищо", async (_name, action, data) => {
    signedIn(true);
    await action({}, form(data));
    expect(cache.updateTag).not.toHaveBeenCalled();
  });
});

describe("име със свои кавички в бележката", () => {
  it("зала и подредба не се ограждат втори път", async () => {
    const hall = await createHallAction({}, form({ ...HALL, name: "Зала „Лозята“" }));
    expect(hall.message).toBe("Залата Зала „Лозята“ е добавена.");
    const layout = await createLayoutAction({}, form({ ...LAYOUT, name: "Маси \"по 10\"" }));
    expect(layout.message).toBe("Подредбата Маси \"по 10\" е добавена.");
  });
});
