import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";
import { TASKS_PATH } from "@/lib/routes";

const api = vi.hoisted(() => ({
  createTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
  startTrack: vi.fn(),
  agreeWithFirm: vi.fn(),
  agreeWithOutsideFirm: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("next/navigation", () => navigation);

import {
  chooseFirmAction,
  createTaskAction,
  deleteTaskAction,
  setTaskStateAction,
  setVisibilityAction,
  startPlanAction,
  typeFirmAction,
  updateTaskAction,
} from "./actions";

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

const IDS = { wedding: "7", task: "21" };
const TASK = { ...IDS, title: "Музика" };

const WRITES: Array<[string, Action, Record<string, string>]> = [
  ["нова задача", createTaskAction, TASK],
  ["промяна", updateTaskAction, TASK],
  ["смяна на състоянието", setTaskStateAction, { ...IDS, status: "done" }],
  ["триене", deleteTaskAction, IDS],
  ["ключът „само аз / двамата“", setVisibilityAction, { ...IDS, hidden: "1" }],
  ["пускане на личен списък", startPlanAction, { wedding: "7", track: "bride", default_private: "0" }],
  ["„Избрахме тази“", chooseFirmAction, { ...IDS, business: "31", agreed: "1200" }],
  ["„Впишете фирма“", typeFirmAction, { ...IDS, name: "Чичо Петър", city: "Враца" }],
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
  it.each(WRITES)("пробният профил — %s: отказ на сайта, без заявка", async (_name, action, data) => {
    signedIn(true);
    expect(await action({}, form(data))).toMatchObject({ ok: false, message: t("errors.demoReadOnly") });
    expect(written()).toBe(0);
  });

  it.each(WRITES)("без вход — %s: без заявка", async (_name, action, data) => {
    session.getSession.mockResolvedValue(null);
    expect(await action({}, form(data))).toMatchObject({ ok: false, message: t("errors.signInNeeded") });
    expect(written()).toBe(0);
  });

  it.each(WRITES)("боклук вместо номер — %s: без заявка", async (_name, action, data) => {
    const state = await action({}, form({ ...data, wedding: "7/../8" }));
    expect(state.ok).toBe(false);
    expect(written()).toBe(0);
  });
});

describe("нова задача", () => {
  it("праща само полетата на формата и чете списъка наново", async () => {
    const state = await createTaskAction({}, form({ ...TASK, due_date: "2027-05-01", list: "both", category: "dj", notes: "" }));
    expect(api.createTask).toHaveBeenCalledWith("at", 7, {
      title: "Музика",
      due_date: "2027-05-01",
      track: "both",
      category: "dj",
      notes: "",
    });
    expect(cache.refresh).toHaveBeenCalled();
    expect(state).toEqual({ ok: true, message: t("tasks.form.added", { name: "Музика" }) });
  });

  it("казва, че новият ред може да не е пред очите — списъкът е по срок и на страници", async () => {
    for (const extra of [{}, { pokazhi: "gotovi" }] as Array<Record<string, string>>) {
      const state = await createTaskAction({}, form({ ...TASK, ...extra }));
      expect(state.message).toContain("по срок");
      expect(state.message).toContain("на следваща страница");
    }
  });

  it("при избран филтър казва къде да се види", async () => {
    const state = await createTaskAction({}, form({ ...TASK, pokazhi: "gotovi" }));
    expect(state.message).toBe(t("tasks.form.addedFiltered", { name: "Музика" }));
  });

  it("без заглавие не се праща нищо, а попълненото остава", async () => {
    const state = await createTaskAction({}, form({ ...IDS, title: "", notes: "моя бележка" }));
    expect(state.fieldErrors?.title).toBe(t("tasks.errors.title"));
    expect(state.values?.notes).toBe("моя бележка");
    expect(written()).toBe(0);
  });

  it("отказ от сървъра остава на формата", async () => {
    api.createTask.mockResolvedValue(toFailure(403, { code: "email_not_verified" }));
    const state = await createTaskAction({}, form(TASK));
    expect(state).toMatchObject({ ok: false, message: t("errors.emailNotVerified") });
    expect(cache.refresh).not.toHaveBeenCalled();
  });
});

describe("смяна на състоянието", () => {
  it.each([
    ["done", "gotova"],
    ["skipped", "propusnata"],
    ["todo", "varnata"],
  ])("%s → само състоянието и бележка, изгледът се пази", async (status, code) => {
    await expect(setTaskStateAction({}, form({ ...IDS, status, spisak: "bulka" }))).rejects.toThrow(
      `redirect:${TASKS_PATH}?spisak=bulka&gotovo=${code}`,
    );
    expect(api.updateTask).toHaveBeenCalledWith("at", 7, 21, { status });
  });

  it("две еднакви действия дават два различни адреса — второто също се вижда", async () => {
    const run = () =>
      setTaskStateAction({}, form({ ...IDS, status: "done", pokazhi: "sedmitsa" })).then(
        () => "",
        (error: Error) => error.message,
      );
    const first = await run();
    const second = await run();
    expect(first).toContain("gotovo=gotova&hod=");
    expect(second).not.toBe(first);
    // В адреса няма нищо от задачата — нито заглавие, нито номер.
    const params = new URL(second.replace("redirect:", ""), "http://x").searchParams;
    expect([...params.keys()]).toEqual(["pokazhi", "gotovo", "hod"]);
  });

  it("разход, останал след връщане в работа, се казва", async () => {
    api.updateTask.mockResolvedValue({ ok: true, data: { budget_row_kept: true } });
    await expect(setTaskStateAction({}, form({ ...IDS, status: "todo" }))).rejects.toThrow("gotovo=varnata-s-razhod");
  });

  it.each(["doing", "waiting", "toString", ""])("друго състояние (%s) не се праща", async (status) => {
    expect((await setTaskStateAction({}, form({ ...IDS, status }))).ok).toBe(false);
    expect(written()).toBe(0);
  });

  it("задача, която вече я няма (или е скрита) → списъкът с бележка", async () => {
    api.updateTask.mockResolvedValue(toFailure(404, { detail: "Not found." }));
    await expect(setTaskStateAction({}, form({ ...IDS, status: "done" }))).rejects.toThrow("gotovo=lipsva");
  });

  it("отказ (помощник без право) остава на реда с български текст", async () => {
    api.updateTask.mockResolvedValue(toFailure(403, { detail: "No." }));
    expect(await setTaskStateAction({}, form({ ...IDS, status: "done" }))).toMatchObject({
      ok: false,
      message: t("tasks.refusals.forbidden"),
    });
  });
});

describe("промяна и триене", () => {
  it("записаната промяна връща към списъка", async () => {
    await expect(updateTaskAction({}, form({ ...TASK, pokazhi: "sedmitsa" }))).rejects.toThrow(
      `redirect:${TASKS_PATH}?pokazhi=sedmitsa&gotovo=zapisana`,
    );
  });

  it("триенето връща към списъка с бележка", async () => {
    await expect(deleteTaskAction({}, form(IDS))).rejects.toThrow("gotovo=iztrita");
    expect(api.deleteTask).toHaveBeenCalledWith("at", 7, 21);
  });

  it("от изгледа с една задача промяната остава при нея, а триенето връща към целия списък", async () => {
    await expect(updateTaskAction({}, form({ ...TASK, zadacha: "21" }))).rejects.toThrow(
      `redirect:${TASKS_PATH}?zadacha=21&gotovo=zapisana`,
    );
    navigation.redirect.mockClear();
    await expect(deleteTaskAction({}, form({ ...IDS, zadacha: "21" }))).rejects.toThrow("gotovo=iztrita");
    expect(navigation.redirect.mock.calls[0][0]).not.toContain("zadacha=");
  });

  it("ред, който не се трие — обяснение", async () => {
    api.deleteTask.mockResolvedValue(toFailure(403, { code: "module_row_stays" }));
    expect(await deleteTaskAction({}, form(IDS))).toMatchObject({ message: t("tasks.refusals.moduleRowStays") });
  });

  it.each([
    [updateTaskAction, "updateTask"],
    [deleteTaskAction, "deleteTask"],
  ] as const)("липсваща задача при %# → бележка, не грешка", async (action, call) => {
    api[call].mockResolvedValue(toFailure(404, null));
    await expect(action({}, form(TASK))).rejects.toThrow("gotovo=lipsva");
  });
});

describe("ключът „само аз / двамата“", () => {
  it.each([
    ["1", true],
    ["0", false],
  ])("hidden=%s праща само is_private и чете страницата наново, без пренасочване", async (hidden, is_private) => {
    expect(await setVisibilityAction({}, form({ ...IDS, hidden, plan: "moy" }))).toEqual({ ok: true });
    expect(api.updateTask).toHaveBeenCalledWith("at", 7, 21, { is_private });
    expect(cache.refresh).toHaveBeenCalled();
    expect(navigation.redirect).not.toHaveBeenCalled();
  });

  it("друга стойност → без заявка", async () => {
    expect((await setVisibilityAction({}, form({ ...IDS, hidden: "true" }))).ok).toBe(false);
    expect(api.updateTask).not.toHaveBeenCalled();
  });

  it("изтрит или чужд ред → обратно в плана с бележка", async () => {
    api.updateTask.mockResolvedValue(toFailure(404, { detail: "Not found." }));
    await expect(setVisibilityAction({}, form({ ...IDS, hidden: "1", plan: "moy" }))).rejects.toThrow(
      `redirect:${TASKS_PATH}?plan=moy&gotovo=lipsva`,
    );
  });

  it("отказът на сървъра е на български", async () => {
    api.updateTask.mockResolvedValue(toFailure(403, { code: "not_track_owner", detail: "Only the owner." }));
    expect(await setVisibilityAction({}, form({ ...IDS, hidden: "1" }))).toMatchObject({
      ok: false,
      message: t("tasks.refusals.notTrackOwner"),
    });
  });
});

describe("пускане на личен списък", () => {
  const BRIDE = { wedding: "7", track: "bride", default_private: "1", rented_dress: "1", rented_suit: "1" };

  it("праща отговорите само за своя списък и отива в плана", async () => {
    await expect(startPlanAction({}, form(BRIDE))).rejects.toThrow(`redirect:${TASKS_PATH}?plan=moy&gotovo=zapochnat`);
    expect(api.startTrack).toHaveBeenCalledWith("at", 7, "bride", {
      default_private: true,
      has_bridesmaids: false,
      rented_dress: true,
    });
  });

  it("младоженецът: само костюмът", async () => {
    await expect(startPlanAction({}, form({ ...BRIDE, track: "groom", default_private: "0" }))).rejects.toThrow("redirect:");
    expect(api.startTrack).toHaveBeenCalledWith("at", 7, "groom", { default_private: false, rented_suit: true });
  });

  it("без избор кой да вижда → грешка на полето, отметките остават, без заявка", async () => {
    const state = await startPlanAction({}, form({ wedding: "7", track: "bride", rented_dress: "1" }));
    expect(state).toMatchObject({
      ok: false,
      fieldErrors: { default_private: t("tasks.plan.start.choose") },
      values: { rented_dress: "1" },
    });
    expect(api.startTrack).not.toHaveBeenCalled();
  });

  it.each(["both", "common", "", "bride/start/../x"])("списък „%s“ → без заявка", async (track) => {
    expect((await startPlanAction({}, form({ ...BRIDE, track }))).ok).toBe(false);
    expect(api.startTrack).not.toHaveBeenCalled();
  });

  it.each([
    ["track_taken", "tasks.refusals.trackTaken"],
    ["other_track_is_yours", "tasks.refusals.otherTrackIsYours"],
    ["couple_only", "tasks.refusals.coupleOnly"],
  ] as const)("отказ %s → текст на български", async (code, key) => {
    api.startTrack.mockResolvedValue(toFailure(403, { code, detail: "Refused." }));
    expect(await startPlanAction({}, form(BRIDE))).toMatchObject({ ok: false, message: t(key) });
  });
});

describe("избраната фирма", () => {
  const chosen = { ...IDS, business: "31" };
  const typed = { ...IDS, name: "Чичо Петър", city: "Враца", phone: "", website: "", note: "" };
  const line = { ok: true, data: { budget: { line: { id: 3 }, reason: null } } };
  const noLine = { ok: true, data: { budget: { line: null, reason: "venue_not_a_row" } } };
  const to = (code: string) => `redirect:${TASKS_PATH}?pokazhi=gotovi&gotovo=${code}&hod=`;

  beforeEach(() => {
    api.agreeWithFirm.mockResolvedValue(line);
    api.agreeWithOutsideFirm.mockResolvedValue(line);
  });

  it("праща фирмата и само казаните суми; връща към същия изглед", async () => {
    await expect(
      chooseFirmAction({}, form({ ...chosen, agreed: "1 200,50", paid: "", due_date: "", pokazhi: "gotovi" })),
    ).rejects.toThrow(to("izbrana"));
    expect(api.agreeWithFirm).toHaveBeenCalledWith("at", 7, 21, 31, { agreed: "1200.50" });
  });

  it("залата и храната: бележката не обещава ред в разходите", async () => {
    api.agreeWithFirm.mockResolvedValue(noLine);
    await expect(chooseFirmAction({}, form({ ...chosen, pokazhi: "gotovi" }))).rejects.toThrow(to("izbrana-zala"));
    api.agreeWithOutsideFirm.mockResolvedValue(noLine);
    await expect(typeFirmAction({}, form({ ...typed, pokazhi: "gotovi" }))).rejects.toThrow(to("vpisana-zala"));
  });

  it("вписаната фирма: празните контакти не се пращат, за да не изтрият записаните по-рано", async () => {
    await expect(
      typeFirmAction({}, form({ ...typed, website: "www.primer.bg", paid: "200", pokazhi: "gotovi" })),
    ).rejects.toThrow(to("vpisana"));
    expect(api.agreeWithOutsideFirm).toHaveBeenCalledWith("at", 7, 21, {
      name: "Чичо Петър",
      city: "Враца",
      website: "https://www.primer.bg",
      paid: "200",
    });
  });

  it("вписаната фирма: изтритият попълнен телефон и бележка се пращат празни", async () => {
    const had = { had_phone: "1", had_note: "1", was_name: "Чичо Петър", was_city: "Враца" };
    await expect(typeFirmAction({}, form({ ...typed, ...had, pokazhi: "gotovi" }))).rejects.toThrow(to("vpisana"));
    expect(api.agreeWithOutsideFirm).toHaveBeenCalledWith("at", 7, 21, {
      name: "Чичо Петър",
      city: "Враца",
      phone: "",
      note: "",
    });
  });

  it("грешна сума или празно име — без заявка, стойностите остават", async () => {
    expect(await chooseFirmAction({}, form({ ...chosen, agreed: "много" }))).toMatchObject({
      ok: false,
      fieldErrors: { agreed: t("tasks.firm.errors.amount") },
      values: { agreed: "много" },
    });
    expect(await typeFirmAction({}, form({ ...typed, name: "" }))).toMatchObject({
      ok: false,
      fieldErrors: { name: t("tasks.firm.errors.name") },
    });
    expect(api.agreeWithFirm).not.toHaveBeenCalled();
    expect(api.agreeWithOutsideFirm).not.toHaveBeenCalled();
  });

  it("без номер на фирма — без заявка", async () => {
    expect((await chooseFirmAction({}, form({ ...IDS }))).ok).toBe(false);
    expect(api.agreeWithFirm).not.toHaveBeenCalled();
  });

  it("задачата я няма или е скрита (404) → към списъка с бележка", async () => {
    api.agreeWithFirm.mockResolvedValue(toFailure(404, {}));
    await expect(chooseFirmAction({}, form({ ...chosen, pokazhi: "gotovi" }))).rejects.toThrow(to("lipsva"));
    api.agreeWithOutsideFirm.mockResolvedValue(toFailure(404, {}));
    await expect(typeFirmAction({}, form({ ...typed, pokazhi: "gotovi" }))).rejects.toThrow(to("lipsva"));
  });

  it("помощник (403 couple_only) и свалена фирма — с български текст", async () => {
    api.agreeWithFirm.mockResolvedValue(toFailure(403, { code: "couple_only", detail: "Only the couple" }));
    expect(await chooseFirmAction({}, form(chosen))).toMatchObject({ message: t("tasks.refusals.coupleOnly") });
    api.agreeWithFirm.mockResolvedValue(toFailure(400, { business: ['Invalid pk "31" - object does not exist.'] }));
    const gone = await chooseFirmAction({}, form(chosen));
    expect(gone).toMatchObject({ ok: false, message: t("tasks.firm.errors.business") });
    expect(gone.fieldErrors).toEqual({});
  });

  it("грешките на сървъра по полета отиват при полетата", async () => {
    api.agreeWithOutsideFirm.mockResolvedValue(toFailure(400, { website: ["Enter a valid URL."], city: ["x"] }));
    expect(await typeFirmAction({}, form(typed))).toMatchObject({
      fieldErrors: { website: t("tasks.firm.errors.website"), city: t("tasks.firm.errors.city") },
    });
  });
});
