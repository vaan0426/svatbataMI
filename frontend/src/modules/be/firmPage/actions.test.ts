import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";

const api = vi.hoisted(() => ({
  createMyBusiness: vi.fn(),
  updateOwnerPage: vi.fn(),
  deleteDraftFirm: vi.fn(),
  submitFirm: vi.fn(),
  createOwnerPackage: vi.fn(),
  updateOwnerPackage: vi.fn(),
  deleteOwnerPackage: vi.fn(),
  moveOwnerPackage: vi.fn(),
  markBusyRange: vi.fn(),
  markBusyDay: vi.fn(),
  freeBusyDay: vi.fn(),
  withdrawPageChange: vi.fn(),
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
  busyDayAction,
  createFirmAction,
  createPackageAction,
  deleteDraftAction,
  deletePackageAction,
  markRangeAction,
  packageRowAction,
  saveDetailsAction,
  saveNoteAction,
  savePlaceAction,
  submitFirmAction,
  updatePackageAction,
} from "./actions";

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

const PACKAGE = { firm: "5", package: "3", name: "Репортаж", price: "800", unit: "event", is_active: "on" };
const RANGE = { firm: "5", today: "2026-12-29", last_day: "2029-12-29", date_from: "2027-06-14", date_to: "2027-06-16" };

const WRITES: Array<[string, Action, Record<string, string>]> = [
  ["нова фирма", createFirmAction, { name: "Фото", category: "photo", city: "sofia" }],
  ["изпращане", submitFirmAction, { firm: "5" }],
  ["триене на чернова", deleteDraftAction, { firm: "5" }],
  ["име и място", savePlaceAction, { firm: "5", name: "Фото", city: "sofia", address: "" }],
  ["описание и цени", saveDetailsAction, { firm: "5", description: "Добри сме", phone: "0888" }],
  ["нова услуга", createPackageAction, PACKAGE],
  ["промяна на услуга", updatePackageAction, PACKAGE],
  ["местене на услуга", packageRowAction, { firm: "5", package: "3", step: "later" }],
  ["триене на услуга", deletePackageAction, { firm: "5", package: "3" }],
  ["ден", busyDayAction, { firm: "5", day: "2027-06-14", step: "busy" }],
  ["бележка", saveNoteAction, { firm: "5", day: "2027-06-14", note: "Тържество" }],
  ["период", markRangeAction, RANGE],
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

/** Изпълнява действието и връща състоянието или адреса на пренасочването. */
async function run(action: Action, entries: Record<string, string>): Promise<FormState | string> {
  try {
    return await action({}, form(entries));
  } catch (error) {
    const message = (error as Error).message;
    if (!message.startsWith("redirect:")) throw error;
    return message.slice("redirect:".length);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  signedIn();
  for (const fn of Object.values(api)) fn.mockResolvedValue({ ok: true, data: {} });
  api.createMyBusiness.mockResolvedValue({ ok: true, data: { id: 9 } });
  api.markBusyRange.mockResolvedValue({ ok: true, data: { added: 2, already: 1 } });
  api.updateOwnerPage.mockResolvedValue({
    ok: true,
    data: { name: "Фото", city: { slug: "sofia" }, address: "", description: "Добри сме", phone: "0888", website: "", price_from: null, price_to: null, sent_for_check: false },
  });
});

describe("кой пише", () => {
  it.each(WRITES)("%s: без вход не се праща нищо", async (_name, action, entries) => {
    session.getSession.mockResolvedValue(null);
    session.getAccessToken.mockResolvedValue(null);
    const state = (await run(action, entries)) as FormState;
    expect(state.message).toBe(t("errors.signInNeeded"));
    expect(written()).toBe(0);
  });

  it.each(WRITES)("%s: пробният профил не стига до сървъра", async (_name, action, entries) => {
    signedIn(true);
    const state = (await run(action, entries)) as FormState;
    expect(state.message).toBe(t("errors.demoReadOnly"));
    expect(written()).toBe(0);
    expect(cache.updateTag).not.toHaveBeenCalled();
  });

  it.each(WRITES.filter(([, action]) => action !== createFirmAction))(
    "%s: боклук вместо номер на фирма не се праща",
    async (_name, action, entries) => {
      const state = (await run(action, { ...entries, firm: "../7" })) as FormState;
      expect(state.ok).toBe(false);
      expect(written()).toBe(0);
    },
  );
});

describe("след успех", () => {
  it("нова фирма → към „Първи стъпки“ с бележка", async () => {
    expect(await run(createFirmAction, { name: "Фото", category: "photo", city: "sofia" })).toBe("/moyata-firma/9/stapki?gotovo=vpisana");
    expect(api.createMyBusiness).toHaveBeenCalledWith("at", { name: "Фото", category: "photo", city: "sofia" });
    expect(cache.refresh).toHaveBeenCalled();
  });

  it("изпращане → страницата на фирмата се опреснява", async () => {
    expect(await run(submitFirmAction, { firm: "5" })).toBe("/moyata-firma/5/stapki?gotovo=izpratena");
    expect(cache.updateTag).toHaveBeenCalledWith("firm-5");
  });

  it("триене на чернова → „Моята фирма“", async () => {
    expect(await run(deleteDraftAction, { firm: "5" })).toBe("/moyata-firma?gotovo=iztrita");
  });

  it("запис без нова проверка: кратка бележка и етикетът на фирмата", async () => {
    const state = (await run(saveDetailsAction, { firm: "5", description: "Добри сме", phone: "0888" })) as FormState;
    expect(state).toMatchObject({ ok: true, message: t("firmPage.page.done.saved") });
    expect(state.values?.phone).toBe("0888");
    expect(cache.updateTag).toHaveBeenCalledWith("firm-5");
    expect(cache.refresh).toHaveBeenCalled();
  });

  it("смяна, върнала одобрена страница за проверка, се казва направо", async () => {
    api.updateOwnerPage.mockResolvedValue({
      ok: true,
      data: { name: "Ново име", city: { slug: "sofia" }, address: "", sent_for_check: true },
    });
    const state = (await run(savePlaceAction, { firm: "5", name: "Ново име", city: "sofia", address: "" })) as FormState;
    expect(state.message).toBe(t("firmPage.page.done.recheck"));
    expect(state.values).toEqual({ name: "Ново име", city: "sofia", address: "" });
    expect(api.updateOwnerPage).toHaveBeenCalledWith("at", 5, { name: "Ново име", city: "sofia", address: "" });
  });

  it("„Откажете промяната“ не чете полетата и връща във формата това, което е на страницата", async () => {
    const page = { name: "Фото", city: { slug: "sofia" }, address: "ул. Липа 1", change: null, change_withdrawn: true };
    api.withdrawPageChange.mockResolvedValue({ ok: true, data: page });
    // Празно име би спряло записа, но отказът не записва нищо от формата.
    const state = (await run(savePlaceAction, { firm: "5", step: "withdraw", name: "", city: "varna" })) as FormState;
    expect(state.message).toBe(t("firmPage.page.done.withdrawn"));
    expect(state.values).toEqual({ name: "Фото", city: "sofia", address: "ул. Липа 1" });
    expect(api.withdrawPageChange).toHaveBeenCalledWith("at", 5);
    expect(api.updateOwnerPage).not.toHaveBeenCalled();
    expect(cache.updateTag).toHaveBeenCalledWith("firm-5");

    api.withdrawPageChange.mockResolvedValue({ ok: true, data: { ...page, change_withdrawn: false } });
    const again = (await run(savePlaceAction, { firm: "5", step: "withdraw" })) as FormState;
    expect(again.message).toBe(t("firmPage.page.done.nothingWaits"));
    // Бележката стои над полетата: сегашните данни са долу.
    expect(again.message).toContain("В полетата долу");
  });

  it("пробният профил не отказва нищо", async () => {
    signedIn(true);
    await run(savePlaceAction, { firm: "5", step: "withdraw" });
    expect(written()).toBe(0);
  });

  it("запис, който връща старите стойности, казва, че промяната е махната", async () => {
    api.updateOwnerPage.mockResolvedValue({
      ok: true,
      data: { name: "Фото", city: { slug: "sofia" }, address: "", sent_for_check: false, change_withdrawn: true },
    });
    const state = (await run(savePlaceAction, { firm: "5", name: "Фото", city: "sofia", address: "" })) as FormState;
    expect(state.message).toBe(t("firmPage.page.done.withdrawn"));
  });

  it("чакащата промяна остава в полетата след записа", async () => {
    api.updateOwnerPage.mockResolvedValue({
      ok: true,
      data: {
        name: "Старо име",
        city: { slug: "sofia" },
        address: "",
        sent_for_check: true,
        change: { state: "waiting", name: "Ново име", city: { slug: "varna" }, address: "ул. Нова 2" },
      },
    });
    const state = (await run(savePlaceAction, { firm: "5", name: "Ново име", city: "varna", address: "ул. Нова 2" })) as FormState;
    expect(state.values).toEqual({ name: "Ново име", city: "varna", address: "ул. Нова 2" });
  });

  it("точката отива заедно с името и мястото; отказът ѝ стои на полето с наши думи", async () => {
    const entries = { firm: "5", name: "Фото", city: "sofia", address: "ул. Липа 1", latitude: "42.15", longitude: "24.75" };
    api.updateOwnerPage.mockResolvedValue(toFailure(400, { latitude: ["place_too_far"] }));
    const state = (await run(savePlaceAction, entries)) as FormState;
    expect(api.updateOwnerPage).toHaveBeenCalledWith("at", 5, {
      name: "Фото",
      city: "sofia",
      address: "ул. Липа 1",
      latitude: 42.15,
      longitude: 24.75,
    });
    expect(state).toMatchObject({ ok: false, message: t("errors.checkFields"), fieldErrors: { latitude: t("errors.placeTooFar") } });
    // Написаното остава, а страницата не се обявява за стара.
    expect(state.values?.address).toBe("ул. Липа 1");
    expect(cache.updateTag).not.toHaveBeenCalled();
  });

  it("услугите: нова остава на екрана, промяна и триене пренасочват", async () => {
    expect(await run(createPackageAction, PACKAGE)).toMatchObject({ ok: true, message: t("firmPage.packages.done.added") });
    expect(await run(updatePackageAction, PACKAGE)).toBe("/moyata-firma/5/uslugi?gotovo=zapazena");
    expect(await run(deletePackageAction, { firm: "5", package: "3" })).toBe("/moyata-firma/5/uslugi?gotovo=premahnata");
    expect(cache.updateTag).toHaveBeenCalledTimes(3);
  });

  it("услугата остава без цена: бележката казва, че старата е изтрита — само ако е имала", async () => {
    const request = { ...PACKAGE, pricing: "request" };
    api.updateOwnerPackage.mockResolvedValueOnce({ ok: true, data: { price_removed: true } });
    // Формата е отворена, когато услугата още не е имала цена — сървърът казва, че е изтрил.
    expect(await run(updatePackageAction, request)).toBe("/moyata-firma/5/uslugi?gotovo=po-zapitvane");
    expect(api.updateOwnerPackage).toHaveBeenLastCalledWith("at", 5, 3, {
      name: "Репортаж",
      description: "",
      price: null,
      is_active: true,
    });
    expect(await run(updatePackageAction, request)).toBe("/moyata-firma/5/uslugi?gotovo=zapazena");
  });

  it.each([
    ["earlier", "moveOwnerPackage", "earlier", "moved"],
    ["later", "moveOwnerPackage", "later", "moved"],
    ["hide", "updateOwnerPackage", { is_active: false }, "hidden"],
    ["show", "updateOwnerPackage", { is_active: true }, "shown"],
  ] as const)("редът на услугата: %s", async (step, call, argument, done) => {
    const state = (await run(packageRowAction, { firm: "5", package: "3", step })) as FormState;
    expect(api[call]).toHaveBeenCalledWith("at", 5, 3, argument);
    expect(state).toEqual({ ok: true, message: t(`firmPage.packages.done.${done}`), values: { package: "3" } });
  });

  it("непозната стъпка на реда не прави нищо", async () => {
    const state = (await run(packageRowAction, { firm: "5", package: "3", step: "delete" })) as FormState;
    expect(state.ok).toBe(false);
    expect(written()).toBe(0);
  });

  it("ден: зает без бележка (старата остава) и освободен", async () => {
    const busy = (await run(busyDayAction, { firm: "5", day: "2027-06-14", step: "busy", from: "grid" })) as FormState;
    expect(api.markBusyDay).toHaveBeenCalledWith("at", 5, "2027-06-14");
    expect(busy.message).toBe("14 юни 2027\u00a0г. е отбелязан за зает.");
    const free = (await run(busyDayAction, { firm: "5", day: "2027-06-14", step: "free" })) as FormState;
    expect(api.freeBusyDay).toHaveBeenCalledWith("at", 5, "2027-06-14");
    expect(free.message).toContain("свободен");
    expect(cache.refresh).toHaveBeenCalledTimes(2);
  });

  it("лош ден не стига до адрес на сървъра", async () => {
    for (const day of ["", "2027-02-30", "2027-06-14/../.."]) {
      await run(busyDayAction, { firm: "5", day, step: "free" });
    }
    expect(written()).toBe(0);
  });

  it("бележката и периодът водят към месеца им", async () => {
    expect(await run(saveNoteAction, { firm: "5", day: "2027-06-14", note: "" })).toBe(
      "/moyata-firma/5/zaeti-dni?mesets=2027-06&gotovo=belezhka",
    );
    expect(api.markBusyDay).toHaveBeenCalledWith("at", 5, "2027-06-14", "");
    expect(await run(markRangeAction, RANGE)).toBe("/moyata-firma/5/zaeti-dni?mesets=2027-06&gotovo=otbelyazani&broi=2&veche=1");
    expect(api.markBusyRange).toHaveBeenCalledWith("at", 5, { date_from: "2027-06-14", date_to: "2027-06-16" });
  });
});

describe("отказ от сървъра", () => {
  it("непълна страница при изпращане: текст и опреснен екран", async () => {
    api.submitFirm.mockResolvedValue(toFailure(400, { detail: "x", code: "page_incomplete", missing: ["phone"] }));
    const state = (await run(submitFirmAction, { firm: "5" })) as FormState;
    expect(state.message).toBe(t("errors.pageIncomplete"));
    expect(cache.refresh).toHaveBeenCalled();
    expect(cache.updateTag).not.toHaveBeenCalled();
  });

  it.each([
    ["ден", busyDayAction, { firm: "5", day: "2027-06-14", step: "busy", from: "grid" }],
    ["бележка", saveNoteAction, { firm: "5", day: "2027-06-14", note: "Тържество" }],
  ] as const)("отказан %s: под календара няма поле „дата“, затова бележката казва причината", async (_name, action, entries) => {
    api.markBusyDay.mockResolvedValue(toFailure(400, { date: ["The day has passed."] }));
    const state = (await run(action, entries)) as FormState;
    expect(state).toMatchObject({ ok: false, message: t("errors.byContext.busyDates.date") });
  });

  it("отказан ден опреснява календара (отворена от вчера страница); спрял сървър — не", async () => {
    api.markBusyDay.mockResolvedValue(toFailure(400, { date: ["The day has passed."] }));
    await run(busyDayAction, { firm: "5", day: "2027-06-14", step: "busy" });
    expect(cache.refresh).toHaveBeenCalledTimes(1);
    api.markBusyDay.mockResolvedValue(toFailure(503, null));
    const state = (await run(busyDayAction, { firm: "5", day: "2027-06-14", step: "busy" })) as FormState;
    expect(state.message).toBe(t("errors.unreachable"));
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it("границата на фирмите; въведеното остава", async () => {
    api.createMyBusiness.mockResolvedValue(toFailure(400, { detail: "x", code: "firm_limit_reached" }));
    const state = (await run(createFirmAction, { name: "Фото", category: "photo", city: "sofia" })) as FormState;
    expect(state.message).toBe(t("errors.firmLimitReached"));
    expect(state.values?.name).toBe("Фото");
  });

  it("грешка по поле идва с нашия текст, не с този на сървъра", async () => {
    api.updateOwnerPage.mockResolvedValue(toFailure(400, { price_to: ["The highest price is below the lowest price."] }));
    const state = (await run(saveDetailsAction, { firm: "5", price_to: "1" })) as FormState;
    expect(state.fieldErrors).toEqual({ price_to: t("errors.byContext.firmPage.price_to") });
  });

  it("непотвърден имейл", async () => {
    api.createOwnerPackage.mockResolvedValue(toFailure(403, { detail: "x", code: "email_not_verified" }));
    const state = (await run(createPackageAction, PACKAGE)) as FormState;
    expect(state.message).toBe(t("errors.emailNotVerified"));
  });
});
