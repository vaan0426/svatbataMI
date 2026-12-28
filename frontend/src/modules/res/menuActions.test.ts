import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";

const api = vi.hoisted(() => ({
  createVenueMenu: vi.fn(),
  updateVenueMenu: vi.fn(),
  deleteVenueMenu: vi.fn(),
  confirmMenuAllergens: vi.fn(),
  createVenueDish: vi.fn(),
  updateVenueDish: vi.fn(),
  deleteVenueDish: vi.fn(),
  getVenueMenu: vi.fn(),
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

import { dishesFingerprint } from "./fingerprint";
import {
  confirmAllergensAction,
  createDishAction,
  createMenuAction,
  deleteDishAction,
  deleteMenuAction,
  updateDishAction,
  updateMenuAction,
} from "./menuActions";

const IDS = { firm: "5", menu: "4", dish: "9" };
const MENU = { ...IDS, name: "Сватбено", variant: "standard", price_per_person: "45,50", is_active: "on" };
const DISH = { ...IDS, course: "main", name: "Супа" };

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

const WRITES: Array<[string, Action, Record<string, string>]> = [
  ["ново меню", createMenuAction, MENU],
  ["промяна на меню", updateMenuAction, MENU],
  ["триене на меню", deleteMenuAction, IDS],
  ["потвърждаване на алергените", confirmAllergensAction, IDS],
  ["ново ястие", createDishAction, DISH],
  ["промяна на ястие", updateDishAction, DISH],
  ["триене на ястие", deleteDishAction, IDS],
];

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

const written = () =>
  Object.entries(api).reduce((sum, [name, fn]) => sum + (name === "getVenueMenu" ? 0 : fn.mock.calls.length), 0);

beforeEach(() => {
  vi.clearAllMocks();
  session.getSession.mockResolvedValue({ isDemo: false });
  session.getAccessToken.mockResolvedValue("at");
  for (const fn of Object.values(api)) fn.mockResolvedValue({ ok: true, data: {} });
});

describe("кой може да пише", () => {
  it.each(WRITES)("пробният профил — %s: отказ на сайта, без заявка към сървъра", async (_name, action, data) => {
    session.getSession.mockResolvedValue({ isDemo: true });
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

describe("менюта", () => {
  it("ново меню: цената отива като низ, страницата се опреснява, бележката казва накъде", async () => {
    const state = await createMenuAction({}, form(MENU));
    expect(api.createVenueMenu).toHaveBeenCalledWith("at", 5, {
      name: "Сватбено",
      description: "",
      price_per_person: "45.50",
      is_active: true,
      variant: "standard",
    });
    expect(cache.refresh).toHaveBeenCalled();
    expect(state).toEqual({ ok: true, message: t("res.menu.added", { name: "„Сватбено“" }) });
  });

  it("грешка от сървъра отива при полето си — на български", async () => {
    api.createVenueMenu.mockResolvedValue(toFailure(400, { price_per_person: ["Ensure that there are no more than 12."] }));
    const state = await createMenuAction({}, form(MENU));
    expect(state.fieldErrors).toEqual({ price_per_person: t("errors.byContext.menu.price_per_person") });
    expect(state.values?.name).toBe("Сватбено");
  });

  it("промяна и триене водят обратно с бележка", async () => {
    await expect(updateMenuAction({}, form(MENU))).rejects.toThrow("redirect:/moyata-firma/5/menyuta/4?gotovo=zapisano");
    await expect(deleteMenuAction({}, form(IDS))).rejects.toThrow("redirect:/moyata-firma/5/menyuta?gotovo=iztrito-menyu");
  });

  it("без потвърден имейл сървърът отказва и причината се казва", async () => {
    api.getVenueMenu.mockResolvedValue({ ok: true, data: { items: [] } });
    api.confirmMenuAllergens.mockResolvedValue(toFailure(403, { code: "email_not_verified" }));
    const state = await confirmAllergensAction({}, form({ ...IDS, seen: dishesFingerprint([]) }));
    expect(state).toMatchObject({ ok: false, message: t("errors.emailNotVerified") });
  });
});

describe("потвърждаването на алергените", () => {
  const SEEN_DISH = { id: 9, menu: 4, course: "main", name: "Супа", description: "", order: 0, allergens: ["milk"] } as const;
  const seen = () => dishesFingerprint([{ ...SEEN_DISH, allergens: [...SEEN_DISH.allergens] }]);
  const holds = (items: unknown[]) => api.getVenueMenu.mockResolvedValue({ ok: true, data: { items } });
  beforeEach(() => holds([SEEN_DISH]));

  it("вика действието на сървъра и казва, че е потвърдено", async () => {
    await expect(confirmAllergensAction({}, form({ ...IDS, seen: seen() }))).rejects.toThrow(
      "redirect:/moyata-firma/5/menyuta/4?gotovo=potvardeni",
    );
    expect(api.getVenueMenu).toHaveBeenCalledWith("at", 5, 4);
    expect(api.confirmMenuAllergens).toHaveBeenCalledExactlyOnceWith("at", 5, 4);
  });

  it.each([
    ["добавено ястие", [SEEN_DISH, { ...SEEN_DISH, id: 10, name: "Невидяно", allergens: [] }]],
    ["сменени алергени", [{ ...SEEN_DISH, allergens: [] }]],
    ["махнато ястие", []],
  ])("междувременно: %s → не се потвърждава, страницата се опреснява и се казва защо", async (_name, items) => {
    holds(items);
    const state = await confirmAllergensAction({}, form({ ...IDS, seen: seen() }));
    expect(state).toEqual({ ok: false, message: t("res.allergens.changed") });
    expect(api.confirmMenuAllergens).not.toHaveBeenCalled();
    expect(cache.refresh).toHaveBeenCalled();
  });

  it("форма без отпечатък не потвърждава нищо", async () => {
    const state = await confirmAllergensAction({}, form(IDS));
    expect(state.message).toBe(t("res.allergens.changed"));
    expect(api.confirmMenuAllergens).not.toHaveBeenCalled();
  });

  it("менюто не може да се прочете → не се потвърждава", async () => {
    api.getVenueMenu.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    const state = await confirmAllergensAction({}, form({ ...IDS, seen: seen() }));
    expect(state).toMatchObject({ ok: false, message: t("errors.unreachable") });
    expect(api.confirmMenuAllergens).not.toHaveBeenCalled();
  });

  it("менюто вече го няма → отказ на български", async () => {
    api.confirmMenuAllergens.mockResolvedValue(toFailure(404, {}));
    expect((await confirmAllergensAction({}, form({ ...IDS, seen: seen() }))).message).toBe(t("errors.notFound"));
  });
});

describe("ястия и паднало потвърждение", () => {
  const menuIs = (confirmed: boolean) => api.getVenueMenu.mockResolvedValue({ ok: true, data: { allergens_confirmed: confirmed } });

  it("ново ястие с отметки: праща кодовете и остава на страницата", async () => {
    const data = form(DISH);
    data.append("allergens", "gluten");
    data.append("allergens", "milk");
    const state = await createDishAction({}, data);
    expect(api.createVenueDish).toHaveBeenCalledWith("at", 5, 4, {
      course: "main",
      name: "Супа",
      description: "",
      order: 0,
      allergens: ["gluten", "milk"],
    });
    expect(state).toEqual({ ok: true, message: t("res.dish.added", { name: "„Супа“" }), dropped: false });
    // Менюто не беше потвърдено — няма какво да се пита.
    expect(api.getVenueMenu).not.toHaveBeenCalled();
  });

  it("беше потвърдено и вече не е → казва, че потвърждението падна", async () => {
    menuIs(false);
    const confirmed = { ...DISH, was_confirmed: "1" };
    expect((await createDishAction({}, form(confirmed))) as { dropped?: boolean }).toMatchObject({ dropped: true });
    await expect(updateDishAction({}, form(confirmed))).rejects.toThrow("gotovo=zapisano-nepotvardeni");
    await expect(deleteDishAction({}, form({ ...IDS, was_confirmed: "1" }))).rejects.toThrow(
      "gotovo=iztrito-yastie-nepotvardeni",
    );
  });

  it("сървърът е оставил отметката (сменен само редът) → обикновена бележка", async () => {
    menuIs(true);
    await expect(updateDishAction({}, form({ ...DISH, was_confirmed: "1" }))).rejects.toThrow(
      "redirect:/moyata-firma/5/menyuta/4?gotovo=zapisano",
    );
  });

  it("менюто не може да се прочете наново → не се твърди, че е паднало", async () => {
    api.getVenueMenu.mockResolvedValue({ ok: false, status: 0 });
    await expect(deleteDishAction({}, form({ ...IDS, was_confirmed: "1" }))).rejects.toThrow(/gotovo=iztrito-yastie$/);
  });

  it("отказ за алергените отива при тях и отметките остават", async () => {
    api.updateVenueDish.mockResolvedValue(toFailure(400, { allergens: ["Unknown allergens: x."] }));
    const data = form(DISH);
    data.append("allergens", "fish");
    const state = await updateDishAction({}, data);
    expect(state.fieldErrors).toEqual({ allergens: t("errors.byContext.dish.allergens") });
    expect(state.values?.allergens).toBe("fish");
  });

  it("грешно поле: сървърът не се пита", async () => {
    const state = await createDishAction({}, form({ ...DISH, name: "" }));
    expect(state.fieldErrors?.name).toBe(t("res.fields.nameRequired"));
    expect(written()).toBe(0);
  });
});

describe("пазените четения на фирмата след запис", () => {
  // Кувертът „от“ идва от менютата и стои на пазената страница на фирмата.
  it.each(WRITES.slice(0, 3))("%s: обявява ги за стари — само на тази фирма", async (_name, action, data) => {
    await action({}, form(data)).catch(() => undefined);
    expect(cache.updateTag).toHaveBeenCalledExactlyOnceWith("firm-5");
  });

  it.each(WRITES.slice(0, 3))("%s: отказ от сървъра — нищо не се пипа", async (_name, action, data) => {
    for (const fn of Object.values(api)) fn.mockResolvedValue(toFailure(404, {}));
    await action({}, form(data));
    expect(cache.updateTag).not.toHaveBeenCalled();
  });

  // Ястията и алергените са само в менютата, а те не се пазят.
  it.each(WRITES.slice(3))("%s: няма пазено за опресняване", async (_name, action, data) => {
    api.getVenueMenu.mockResolvedValue({ ok: true, data: { items: [] } });
    await action({}, form({ ...data, seen: dishesFingerprint([]) })).catch(() => undefined);
    expect(cache.updateTag).not.toHaveBeenCalled();
  });
});

describe("име със свои кавички в бележката", () => {
  it("меню и ястие не се ограждат втори път", async () => {
    const menu = await createMenuAction({}, form({ ...MENU, name: "Меню „Проба“" }));
    expect(menu.message).toBe("Менюто Меню „Проба“ е добавено. Отворете го, за да добавите ястията.");
    const dish = await createDishAction({}, form({ ...DISH, name: "Торта „Гараш“" }));
    expect(dish.message).toBe("Ястието Торта „Гараш“ е добавено.");
  });
});
