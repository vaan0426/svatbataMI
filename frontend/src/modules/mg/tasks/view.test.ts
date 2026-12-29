import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import { isProtectedPath, TASKS_PATH, tasksHref } from "@/lib/routes";

import { isOverdue, readStep, readView, viewFields, viewFromForm, viewHref, viewQuery } from "./view";

describe("адресът на „Задачи“", () => {
  it("е под „Моята сватба“ и затова иска вход", () => {
    expect(TASKS_PATH).toBe("/moyata-svatba/zadachi");
    expect(isProtectedPath(TASKS_PATH)).toBe(true);
    expect(tasksHref()).toBe(TASKS_PATH);
  });

  it("носи филтрите, страницата и стъпката", () => {
    expect(tasksHref({ show: "gotovi", list: "bulka", page: 2 })).toBe(`${TASKS_PATH}?pokazhi=gotovi&spisak=bulka&page=2`);
    expect(tasksHref({ page: 1, edit: 7 })).toBe(`${TASKS_PATH}?promyana=7`);
    expect(tasksHref({ remove: 7, done: "iztrita" })).toBe(`${TASKS_PATH}?iztrivane=7&gotovo=iztrita`);
  });
});

describe("филтрите", () => {
  it.each([
    [{}, {}],
    [{ pokazhi: "sedmitsa" }, { week: "1" }],
    [{ pokazhi: "prosrocheni" }, { overdue: "1" }],
    [{ pokazhi: "gotovi" }, { status: "done" }],
    [{ spisak: "obshti" }, { track: "both" }],
    [{ spisak: "bulka" }, { track: "bride" }],
    [{ spisak: "mladozhenets", pokazhi: "gotovi", page: "3" }, { track: "groom", status: "done", page: 3 }],
  ])("%j → заявка към сървъра %j", (query, expected) => {
    expect(viewQuery(readView(query))).toEqual({ page: 1, ...expected });
  });

  it("непозната стойност в адреса не стига до сървъра (там тя е грешка)", () => {
    const view = readView({ pokazhi: "вчера", spisak: "__proto__", page: "-4" });
    expect(view).toEqual({ show: "all", list: "all", page: 1 });
    expect(viewQuery(view)).toEqual({ page: 1 });
  });

  it("формите помнят изгледа и го връщат — без чужд адрес", () => {
    const view = readView({ pokazhi: "sedmitsa", spisak: "bulka", page: "2" });
    const data = new FormData();
    for (const [name, value] of Object.entries(viewFields(view))) data.set(name, value);
    data.set("back", "https://example.com");
    expect(viewFromForm(data)).toEqual(view);
    expect(viewHref(viewFromForm(data))).toBe(`${TASKS_PATH}?pokazhi=sedmitsa&spisak=bulka&page=2`);
  });
});

describe("стъпките и бележките", () => {
  it("номерът на задачата е само положително цяло число", () => {
    expect(readStep({ promyana: "12" })).toMatchObject({ edit: 12, remove: null });
    expect(readStep({ iztrivane: "3" })).toMatchObject({ remove: 3 });
    for (const bad of ["0", "-1", "abc", "1.5", ""]) expect(readStep({ promyana: bad }).edit).toBeNull();
  });

  it("бележката идва от познат код; друг код не показва нищо", () => {
    expect(readStep({ gotovo: "gotova" }).note).toBe(t("tasks.done.done"));
    expect(readStep({ gotovo: "lipsva" })).toMatchObject({ note: t("tasks.done.missing"), missing: true });
    expect(readStep({ gotovo: "toString" }).note).toBeNull();
  });
});

describe("просрочена задача", () => {
  // 29.12.2026 в 23:30 UTC в България вече е 30 декември.
  const now = new Date("2026-12-29T23:30:00Z");

  it("отворена и със срок преди днес (по българския календар)", () => {
    expect(isOverdue({ status: "todo", due_date: "2026-12-29" }, now)).toBe(true);
    expect(isOverdue({ status: "waiting", due_date: "2026-12-01" }, now)).toBe(true);
    expect(isOverdue({ status: "todo", due_date: "2026-12-30" }, now)).toBe(false);
  });

  it("без срок или приключена не закъснява", () => {
    expect(isOverdue({ status: "todo", due_date: null }, now)).toBe(false);
    expect(isOverdue({ status: "done", due_date: "2020-01-01" }, now)).toBe(false);
    expect(isOverdue({ status: "skipped", due_date: "2020-01-01" }, now)).toBe(false);
  });
});

describe("една задача (?zadacha=)", () => {
  it("гаси филтрите и страницата и се помни от формите и стъпките", () => {
    const view = readView({ zadacha: "7", pokazhi: "gotovi", page: "3", plan: "moy" });
    expect(view).toEqual({ show: "all", list: "all", page: 1, only: 7 });
    expect(viewFields(view)).toEqual({ zadacha: "7" });
    const data = new FormData();
    data.set("zadacha", "7");
    expect(viewFromForm(data)).toEqual(view);
    expect(viewHref(view)).toBe(`${TASKS_PATH}?zadacha=7`);
    expect(viewHref(view, { edit: 7 })).toBe(`${TASKS_PATH}?zadacha=7&promyana=7`);
  });

  it("негоден номер не значи нищо", () => {
    for (const bad of ["0", "-1", "abc", ""]) expect(readView({ zadacha: bad }).only).toBeUndefined();
  });
});
