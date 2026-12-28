import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { Task } from "@/lib/api/tasks";

import { taskFailureState } from "./failure";
import { parseTaskForm, taskFormValues } from "./form";

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

const input = (entries: Record<string, string>) => {
  const parsed = parseTaskForm(form({ title: "Музика", ...entries }));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.state.fieldErrors));
  return parsed.input;
};

describe("проверките на формата", () => {
  it("само заглавието стига; празният срок става null", () => {
    expect(input({})).toEqual({ title: "Музика", notes: "", due_date: null, category: "" });
  });

  it.each([
    [{ title: "" }, "title", t("tasks.errors.title")],
    [{ title: "х".repeat(201) }, "title", t("tasks.errors.title")],
    [{ title: "а", due_date: "2027-02-30" }, "due_date", t("tasks.errors.due")],
    [{ title: "а", due_date: "утре" }, "due_date", t("tasks.errors.due")],
    [{ title: "а", category: "banana" }, "category", t("tasks.errors.category")],
    [{ title: "а", notes: "х".repeat(2001) }, "notes", t("tasks.errors.notes")],
    [{ title: "а", list: "everyone" }, "list", t("tasks.errors.list")],
    [{ title: "а", list: "toString" }, "list", t("tasks.errors.list")],
  ])("грешно поле %#: %s", (entries, field, text) => {
    const parsed = parseTaskForm(form(entries as Record<string, string>));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.state.fieldErrors?.[field]).toBe(text);
    expect(parsed.state.message).toBe(t("errors.checkFields"));
  });

  it("200 знака заглавие и 2000 знака бележка с нови редове минават", () => {
    const notes = `${"а".repeat(999)}\r\n${"б".repeat(1000)}`;
    expect(input({ title: "х".repeat(200), notes }).notes).toHaveLength(2000);
  });
});

describe("списъкът и „скрита“", () => {
  it("своят списък: изборът казва изрично скрита ли е", () => {
    expect(input({ list: "bride", my_track: "bride" })).toMatchObject({ track: "bride", is_private: false });
    expect(input({ list: "bride_private", my_track: "bride" })).toMatchObject({ track: "bride", is_private: true });
  });

  it("общ и чужд списък: „скрита“ не се праща (помощникът няма право да я пипа)", () => {
    expect(input({ list: "both", my_track: "" })).not.toHaveProperty("is_private");
    expect(input({ list: "groom", my_track: "bride" })).not.toHaveProperty("is_private");
  });

  it("скрит ред, преместен в общия списък, спира да е скрит", () => {
    expect(input({ list: "both", my_track: "bride", was_private: "1" })).toMatchObject({ track: "both", is_private: false });
  });

  it("без поле за списък нито списъкът, нито „скрита“ се пипат", () => {
    const kept = input({ was_private: "1", my_track: "bride" });
    expect(kept).not.toHaveProperty("track");
    expect(kept).not.toHaveProperty("is_private");
  });

  it("стойностите за промяна идват от задачата", () => {
    const task = { title: "Рокля", due_date: null, category: "dress", notes: "б", track: "bride", is_private: true } as Task;
    expect(taskFormValues(task)).toEqual({ title: "Рокля", due_date: "", category: "dress", notes: "б", list: "bride_private" });
    expect(taskFormValues({ ...task, is_private: false }).list).toBe("bride");
  });
});

describe("отказите на сървъра", () => {
  it.each([
    [403, { code: "not_track_owner", detail: "x" }, t("tasks.refusals.notTrackOwner")],
    [403, { code: "couple_only", detail: "x" }, t("tasks.refusals.coupleOnly")],
    [403, { code: "module_row_stays", detail: "x" }, t("tasks.refusals.moduleRowStays")],
    [403, { detail: "You do not have access to this part of the wedding." }, t("tasks.refusals.forbidden")],
    [403, { code: "demo_read_only" }, t("errors.demoReadOnly")],
    [403, { code: "email_not_verified" }, t("errors.emailNotVerified")],
    [0, null, t("errors.unreachable")],
  ])("%i %j → български текст", (status, body, text) => {
    expect(taskFailureState(toFailure(status, body)).message).toBe(text);
  });

  it("грешките по полета отиват при полетата на формата, без текста на сървъра", () => {
    const state = taskFailureState(
      toFailure(400, { title: ["This field may not be blank."], is_private: ["A shared task cannot be private."], due_date: ["x"] }),
    );
    expect(state.fieldErrors).toEqual({
      title: t("tasks.errors.title"),
      list: t("tasks.errors.list"),
      due_date: t("tasks.errors.due"),
    });
    expect(JSON.stringify(state)).not.toContain("private.");
  });
});
