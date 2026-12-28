import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";
import { TASKS_PATH } from "@/lib/routes";

const api = vi.hoisted(() => ({ createTask: vi.fn(), updateTask: vi.fn(), deleteTask: vi.fn() }));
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

import { createTaskAction, deleteTaskAction, setTaskStateAction, updateTaskAction } from "./actions";

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

const IDS = { wedding: "7", task: "21" };
const TASK = { ...IDS, title: "Музика" };

const WRITES: Array<[string, Action, Record<string, string>]> = [
  ["нова задача", createTaskAction, TASK],
  ["промяна", updateTaskAction, TASK],
  ["смяна на състоянието", setTaskStateAction, { ...IDS, status: "done" }],
  ["триене", deleteTaskAction, IDS],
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
