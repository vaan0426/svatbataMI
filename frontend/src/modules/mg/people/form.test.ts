import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";

import { peopleFailure } from "./failure";
import { namesFrom, parseAddForm, parsePersonForm } from "./form";
import { readDone, readStep } from "./steps";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const ADD = { names: "Ана Петрова", side: "bride", family: "", new_family: "" };
const PERSON = { full_name: "Ана Петрова", side: "groom", family: "4", new_family: "" };

const inputOf = (fields: Record<string, string>) => {
  const parsed = parseAddForm(form(fields));
  return parsed.ok ? parsed.input : null;
};
const errorsOf = (fields: Record<string, string>) => {
  const parsed = parseAddForm(form(fields));
  return parsed.ok ? {} : parsed.state.fieldErrors;
};

describe("редовете на поставен списък", () => {
  it("по едно име на ред — и с краищата на Windows, празните отпадат, интервалите се чистят", () => {
    expect(namesFrom("Ана\r\n\r\n  Борис \t Колев  \nВили\r")).toEqual(["Ана", "Борис Колев", "Вили"]);
    expect(namesFrom("   \n\n")).toEqual([]);
  });
});

describe("формата „Добавете хора“", () => {
  it("един или много души, без семейство", () => {
    expect(inputOf({ ...ADD, names: "Ана\nБорис" })).toEqual({ names: ["Ана", "Борис"], side: "bride", family: null });
  });

  it("с избрано и с ново семейство", () => {
    expect(inputOf({ ...ADD, family: "12" })).toEqual({ names: ["Ана Петрова"], side: "bride", family: 12 });
    expect(inputOf({ ...ADD, family: "new", new_family: "  Петрови " })).toEqual({
      names: ["Ана Петрова"],
      side: "bride",
      new_family: "Петрови",
    });
  });

  it("без имена и без страна не тръгва", () => {
    expect(errorsOf({ ...ADD, names: " \r\n ", side: "" })).toEqual({
      names: t("people.fields.namesRequired"),
      side: t("people.fields.side"),
    });
    expect(errorsOf({ ...ADD, side: "friends" })).toHaveProperty("side");
  });

  it("твърде дълго име казва кой е редът", () => {
    expect(errorsOf({ ...ADD, names: `Ана\n\n${"Б".repeat(161)}` })).toEqual({
      names: t("people.fields.nameTooLong", { line: 3 }),
    });
    expect(inputOf({ ...ADD, names: "Б".repeat(160) })).not.toBeNull();
  });

  it("ново семейство без име, и име без „Ново семейство“ — не се изпускат мълчаливо", () => {
    expect(errorsOf({ ...ADD, family: "new" })).toEqual({ new_family: t("people.fields.newFamilyRequired") });
    expect(errorsOf({ ...ADD, new_family: "Петрови" })).toEqual({ new_family: t("people.fields.newFamilyNotChosen") });
    expect(errorsOf({ ...ADD, family: "new", new_family: "П".repeat(161) })).toEqual({
      new_family: t("people.fields.newFamilyTooLong"),
    });
    expect(errorsOf({ ...ADD, family: "abc" })).toEqual({ family: t("people.fields.family") });
  });

  it("написаното се пази за втория опит, точно както е", () => {
    const parsed = parseAddForm(form({ ...ADD, names: "Ана\n\nБорис", side: "" }));
    expect(parsed.values.names).toBe("Ана\n\nБорис");
  });
});

describe("формата за един човек", () => {
  it("име, страна и семейство; без семейство — null", () => {
    const parsed = parsePersonForm(form(PERSON));
    expect(parsed.ok && parsed.input).toEqual({ full_name: "Ана Петрова", side: "groom", family: 4 });
    const none = parsePersonForm(form({ ...PERSON, family: "" }));
    expect(none.ok && none.input).toEqual({ full_name: "Ана Петрова", side: "groom", family: null });
  });

  it("празно или твърде дълго име и липсваща страна", () => {
    const empty = parsePersonForm(form({ ...PERSON, full_name: "  ", side: "" }));
    expect(!empty.ok && empty.state.fieldErrors).toEqual({
      full_name: t("people.fields.nameRequired"),
      side: t("people.fields.side"),
    });
    const long = parsePersonForm(form({ ...PERSON, full_name: "А".repeat(161) }));
    expect(!long.ok && long.state.fieldErrors).toEqual({ full_name: t("people.fields.fullNameTooLong") });
  });
});

describe("отказите на сървъра", () => {
  it("пълен списък — с числото от сървъра", () => {
    const failure = toFailure(403, { detail: "x", code: "guest_list_full", limit: "300" });
    expect(peopleFailure(failure).message).toBe(t("people.refusals.full", { limit: 300 }));
    expect(peopleFailure(failure).fieldErrors).toBeUndefined();
  });

  it("няма го, нямате право, поле и непознато поле — без текст от сървъра", () => {
    expect(peopleFailure(toFailure(404, { detail: "Not found." })).message).toBe(t("people.gone"));
    expect(peopleFailure(toFailure(403, { detail: "no" })).message).toBe(t("people.refusals.forbidden"));
    const field = peopleFailure(toFailure(400, { family: ["This family is not in this wedding."] }));
    expect(field.fieldErrors).toEqual({ family: t("people.fields.family") });
    expect(field.message).toBe(t("errors.checkFields"));
    const unknown = peopleFailure(toFailure(400, { wedding: ["x"] }));
    expect(unknown).toMatchObject({ message: t("errors.generic"), fieldErrors: {} });
    const demo = peopleFailure(toFailure(403, { code: "demo_read_only" }));
    expect(demo.message).toBe(t("errors.demoReadOnly"));
  });
});

describe("стъпките в адреса", () => {
  it("номер за промяна или триене; сгрешеното не е стъпка", () => {
    expect(readStep({ promyana: "12" })).toEqual({ type: "edit", person: 12 });
    expect(readStep({ iztrivane: ["3", "4"] })).toEqual({ type: "remove", person: 3 });
    for (const bad of [{}, { promyana: "0" }, { promyana: "7a" }, { iztrivane: "-1" }]) {
      expect(readStep(bad)).toBeNull();
    }
  });

  it("бележката „готово“ е само по познат код", () => {
    expect(readDone({ gotovo: "dobaveni" })).toBe(t("people.done.added"));
    expect(readDone({ gotovo: "zapisan" })).toBe(t("people.done.saved"));
    expect(readDone({ gotovo: "iztrit" })).toBe(t("people.done.removed"));
    expect(readDone({ gotovo: "drugo" })).toBeNull();
    expect(readDone({})).toBeNull();
  });
});
