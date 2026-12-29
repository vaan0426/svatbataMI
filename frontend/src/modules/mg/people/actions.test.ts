import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";
import { peoplePath } from "@/lib/routes";

const api = vi.hoisted(() => ({ addPeople: vi.fn(), changePerson: vi.fn(), deletePerson: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

import { addPeopleAction, changePersonAction, removePersonAction } from "./actions";
import { DONE, doneHref } from "./steps";

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

const ADD = { wedding: "7", names: "Ана Петрова\nБорис", side: "bride", family: "new", new_family: "Петрови" };
const CHANGE = { wedding: "7", person: "12", full_name: "Ана", side: "groom", family: "" };
const REMOVE = { wedding: "7", person: "12" };

const WRITES: Array<[string, Action, Record<string, string>]> = [
  ["добавяне", addPeopleAction, ADD],
  ["промяна", changePersonAction, CHANGE],
  ["триене", removePersonAction, REMOVE],
];

function run(action: Action, fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return action({}, data);
}

beforeEach(() => {
  vi.clearAllMocks();
  session.getAccessToken.mockResolvedValue("at");
  session.getSession.mockResolvedValue({ isDemo: false });
  for (const fn of Object.values(api)) fn.mockResolvedValue({ ok: true, data: null });
});

const nothingSent = () => {
  for (const fn of Object.values(api)) expect(fn).not.toHaveBeenCalled();
};

describe("кой пише гостите", () => {
  it.each(WRITES)("%s: без вход не стига до сървъра", async (_name, action, fields) => {
    session.getSession.mockResolvedValue(null);
    expect((await run(action, fields)).message).toBe(t("errors.signInNeeded"));
    nothingSent();
  });

  it.each(WRITES)("%s: пробният профил не стига до сървъра", async (_name, action, fields) => {
    session.getSession.mockResolvedValue({ isDemo: true });
    expect((await run(action, fields)).message).toBe(t("errors.demoReadOnly"));
    nothingSent();
  });

  it.each(WRITES)("%s: сгрешен номер на сватба не праща нищо", async (_name, action, fields) => {
    expect((await run(action, { ...fields, wedding: "7/../8" })).message).toBe(t("errors.generic"));
    nothingSent();
  });

  it.each(WRITES.slice(1))("%s: сгрешен номер на човек не праща нищо", async (_name, action, fields) => {
    expect((await run(action, { ...fields, person: "12x" })).message).toBe(t("errors.generic"));
    nothingSent();
  });
});

describe("записите", () => {
  // Адресът след запис носи само код — никога име.
  const to = (code: string) => `redirect:${peoplePath}?gotovo=${code}`;

  it("добавяне: всички имена наведнъж, после обратно към списъка", async () => {
    expect(doneHref(DONE.added)).toBe(`${peoplePath}?gotovo=dobaveni`);
    await expect(run(addPeopleAction, ADD)).rejects.toThrow(to(DONE.added));
    expect(api.addPeople).toHaveBeenCalledWith("at", 7, {
      names: ["Ана Петрова", "Борис"],
      side: "bride",
      new_family: "Петрови",
    });
    expect(cache.refresh).toHaveBeenCalled();
  });

  it("промяна и триене", async () => {
    await expect(run(changePersonAction, CHANGE)).rejects.toThrow(to(DONE.saved));
    expect(api.changePerson).toHaveBeenCalledWith("at", 7, 12, { full_name: "Ана", side: "groom", family: null });
    await expect(run(removePersonAction, REMOVE)).rejects.toThrow(to(DONE.removed));
    expect(api.deletePerson).toHaveBeenCalledWith("at", 7, 12);
    expect(cache.refresh).toHaveBeenCalledTimes(2);
  });

  it("грешка във формата не стига до сървъра и пази написаното", async () => {
    const state = await run(addPeopleAction, { ...ADD, side: "" });
    expect(state.fieldErrors).toEqual({ side: t("people.fields.side") });
    expect(state.values?.names).toBe(ADD.names);
    nothingSent();
  });

  it("отказ на сървъра остава на формата", async () => {
    api.addPeople.mockResolvedValue(toFailure(403, { code: "guest_list_full", limit: "300" }));
    const full = await run(addPeopleAction, ADD);
    expect(full.message).toBe(t("people.refusals.full", { limit: 300 }));
    expect(full.values?.names).toBe(ADD.names);
    api.deletePerson.mockResolvedValue(toFailure(404, {}));
    expect((await run(removePersonAction, REMOVE)).message).toBe(t("people.gone"));
    expect(cache.refresh).not.toHaveBeenCalled();
  });
});
