import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";

const api = vi.hoisted(() => ({
  getProgramme: vi.fn(),
  createProgrammeEvent: vi.fn(),
  updateProgrammeEvent: vi.fn(),
  deleteProgrammeEvent: vi.fn(),
  createProgrammeBlock: vi.fn(),
  updateProgrammeBlock: vi.fn(),
  deleteProgrammeBlock: vi.fn(),
  moveProgrammeBlock: vi.fn(),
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
  createBlockAction,
  createPartAction,
  deleteBlockAction,
  deletePartAction,
  moveBlockAction,
  updateBlockAction,
  updatePartAction,
} from "./actions";
import { PROGRAMME } from "@/test/programme";
import { DONE, doneHref } from "./steps";

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

const IDS = { wedding: "7", part: "3", block: "32", direction: "later" };
const PART = { ...IDS, kind: "civil", date: "", time: "1100", place_name: "", address: "" };
const ROW = { ...IDS, title: "Тост", from: "2000", to: "2010", place_note: "", lead_name: "" };

const WRITES: Array<[string, Action, Record<string, string>]> = [
  ["нова част", createPartAction, PART],
  ["промяна на част", updatePartAction, PART],
  ["триене на част", deletePartAction, IDS],
  ["нов ред", createBlockAction, ROW],
  ["промяна на ред", updateBlockAction, ROW],
  ["триене на ред", deleteBlockAction, IDS],
  ["местене", moveBlockAction, IDS],
];

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const run = (action: Action, fields: Record<string, string>) => action({}, form(fields));
const writes = () => Object.entries(api).filter(([name]) => name !== "getProgramme").map(([, fn]) => fn);

beforeEach(() => {
  vi.clearAllMocks();
  session.getAccessToken.mockResolvedValue("at");
  session.getSession.mockResolvedValue({ isDemo: false });
  api.getProgramme.mockResolvedValue({ ok: true, data: PROGRAMME });
  for (const fn of writes()) fn.mockResolvedValue({ ok: true, data: { title: "Тост", planned_start: "21:30:00" } });
});

describe("кой пише", () => {
  it.each(WRITES)("%s: без вход не стига до сървъра", async (_name, action, fields) => {
    session.getSession.mockResolvedValue(null);
    expect((await run(action, fields)).message).toBe(t("errors.signInNeeded"));
    for (const fn of Object.values(api)) expect(fn).not.toHaveBeenCalled();
  });

  it.each(WRITES)("%s: пробният профил не стига до сървъра", async (_name, action, fields) => {
    session.getSession.mockResolvedValue({ isDemo: true });
    expect((await run(action, fields)).message).toBe(t("errors.demoReadOnly"));
    for (const fn of Object.values(api)) expect(fn).not.toHaveBeenCalled();
  });

  it.each(WRITES)("%s: сгрешен номер на сватба не праща нищо", async (_name, action, fields) => {
    expect((await run(action, { ...fields, wedding: "7/../8" })).message).toBe(t("errors.generic"));
    for (const fn of writes()) expect(fn).not.toHaveBeenCalled();
  });
});

describe("записите", () => {
  it("нова част и нов ред връщат на програмата с бележка", async () => {
    await expect(run(createPartAction, PART)).rejects.toThrow(`redirect:${doneHref(DONE.partAdded)}`);
    expect(api.createProgrammeEvent).toHaveBeenCalledWith("at", 7, {
      kind: "civil",
      event_date: null,
      event_time: "11:00",
      place_name: "",
      address: "",
    });
    await expect(run(createBlockAction, ROW)).rejects.toThrow(`redirect:${doneHref(DONE.blockAdded)}`);
    expect(api.createProgrammeBlock).toHaveBeenCalledWith("at", 7, expect.objectContaining({ event: 3, duration_min: 10 }));
  });

  it("сгрешено поле не стига до сървъра", async () => {
    const state = await run(createBlockAction, { ...ROW, from: "" });
    expect(state.fieldErrors).toEqual({ from: t("programme.fields.fromRequired") });
    expect(api.createProgrammeBlock).not.toHaveBeenCalled();
  });

  it("промяната на ред чете програмата наново; изчезнал ред не се записва", async () => {
    await expect(run(updateBlockAction, { ...ROW, event: "3", hide_side: "groom", hide: "on" })).rejects.toThrow(doneHref(DONE.blockSaved));
    expect(api.getProgramme).toHaveBeenCalledWith("at", 7);
    expect(api.updateProgrammeBlock).toHaveBeenCalledWith("at", 7, 32, expect.objectContaining({ event: 3, hidden_from: "groom" }));
    api.updateProgrammeBlock.mockClear();
    expect((await run(updateBlockAction, { ...ROW, block: "999" })).message).toBe(t("programme.refusals.gone"));
    expect(api.updateProgrammeBlock).not.toHaveBeenCalled();
  });

  it("отказът на сървъра остава на формата с написаното", async () => {
    api.createProgrammeBlock.mockResolvedValue(toFailure(403, { code: "couple_only" }));
    const state = await run(createBlockAction, ROW);
    expect(state.message).toBe(t("programme.refusals.coupleOnly"));
    expect(state.values?.title).toBe("Тост");
    api.deleteProgrammeEvent.mockResolvedValue(toFailure(403, { code: "surprise" }));
    expect((await run(deletePartAction, IDS)).message).toBe(t("programme.refusals.surprise"));
    expect(navigation.redirect).not.toHaveBeenCalled();
  });
});

describe("местенето", () => {
  it("„По-късно“ — след долния ред; „По-рано“ — преди горния", async () => {
    const later = await run(moveBlockAction, IDS);
    expect(api.moveProgrammeBlock).toHaveBeenLastCalledWith("at", 7, 32, { after: 33 });
    const message = t("programme.move.done", { name: "„Тост“", time: "21:30" });
    // Номерът на реда казва под кой ред да излезе бележката.
    expect(later).toEqual({ ok: true, message, values: { block: "32" } });
    await run(moveBlockAction, { ...IDS, direction: "earlier" });
    expect(api.moveProgrammeBlock).toHaveBeenLastCalledWith("at", 7, 32, { before: 31 });
    expect(cache.refresh).toHaveBeenCalledTimes(2);
  });

  it("най-горният ред няма накъде по-рано: само се чете наново", async () => {
    const state = await run(moveBlockAction, { ...IDS, block: "31", direction: "earlier" });
    expect(state.message).toBe(t("programme.move.nowhere"));
    expect(api.moveProgrammeBlock).not.toHaveBeenCalled();
    expect(cache.refresh).toHaveBeenCalled();
  });

  it("непозната посока и отказ на сървъра", async () => {
    expect((await run(moveBlockAction, { ...IDS, direction: "up" })).message).toBe(t("errors.generic"));
    api.moveProgrammeBlock.mockResolvedValue(toFailure(400, { after: ["x"] }));
    expect((await run(moveBlockAction, IDS)).message).toBe(t("programme.move.noRoom"));
    expect(cache.refresh).not.toHaveBeenCalled();
  });
});
