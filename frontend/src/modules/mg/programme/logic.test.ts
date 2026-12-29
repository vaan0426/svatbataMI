import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import { isProtectedPath, programmeHref } from "@/lib/routes";

import { dayOffset, duration, isAfterMidnight, parseClock } from "./clock";
import { BLOCK_FIELDS, moveFailure, PART_FIELDS, saveFailure } from "./failure";
import { block, DINNER, part, surprise } from "@/test/programme";
import { blockFormValues, parseBlockForm, parsePartForm, partFormValues } from "./form";
import { addBlockHref, addPartHref, DONE, doneHref, editBlockHref, readDone, readStep, removePartHref } from "./steps";
import { blockTime, hasMovable, kindLabel, neighbours, overlapText, partOptions } from "./view";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const ROW = { title: "Торта", from: "22:00", to: "22:15", place_note: "", lead_name: "" };

describe("часовете", () => {
  it("разбира час, написан на телефон, и часове след полунощ", () => {
    for (const [typed, expected] of [
      ["19:30", "19:30"],
      ["1930", "19:30"],
      ["19.30", "19:30"],
      ["19,30", "19:30"],
      ["19 30", "19:30"],
      ["930", "09:30"],
      [" 9 ", "09:00"],
      ["0030", "00:30"],
      ["24:30", "00:30"],
      ["2530", "01:30"],
      ["28:59", "04:59"],
    ] as const) {
      expect(parseClock(typed), typed).toBe(expected);
    }
    for (const typed of ["", "29:00", "19:60", "abc", "19:3", "12345", "-1"]) expect(parseClock(typed), typed).toBeNull();
  });

  it("денят тече от 05:00 до 05:00", () => {
    expect(dayOffset("05:00")).toBe(0);
    expect(dayOffset("00:30")).toBeGreaterThan(dayOffset("23:00"));
    expect(isAfterMidnight("04:59")).toBe(true);
    expect(isAfterMidnight("05:00")).toBe(false);
    expect(duration("23:30", "00:30")).toBe(60);
    expect(duration("22:00", "22:00")).toBe(0);
    expect(duration("03:00", "05:00")).toBe(120);
    expect(duration("05:00", "05:00")).toBe(0);
    expect(duration("19:00", "18:00")).toBeNull();
    expect(duration("04:30", "05:30")).toBeNull();
  });
});

describe("формата на реда", () => {
  it("смята времетраенето от двата часа, и през полунощ", () => {
    const parsed = parseBlockForm(form({ ...ROW, from: "2330", to: "2430", fixed: "on" }));
    expect(parsed.ok && parsed.input).toEqual({
      title: "Торта",
      planned_start: "23:30",
      duration_min: 60,
      place_note: "",
      lead_name: "",
      is_fixed_time: true,
      for_guests: false,
    });
  });

  it("отметката за гостите се праща и се чете обратно от реда", () => {
    const parsed = parseBlockForm(form({ ...ROW, guests: "on" }));
    expect(parsed.ok && parsed.input.for_guests).toBe(true);
    expect(blockFormValues(block(1, "Торта", "22:00", "22:15", 15, { for_guests: true })).guests).toBe("1");
    expect(blockFormValues(block(1, "Торта", "22:00", "22:15", 15)).guests).toBe("");
  });

  it("без край редът е миг", () => {
    const parsed = parseBlockForm(form({ ...ROW, to: "" }));
    expect(parsed.ok && parsed.input.duration_min).toBe(0);
  });

  it("отказва с изречение на полето си, и пази написаното", () => {
    const parsed = parseBlockForm(form({ ...ROW, title: " ", from: "", to: "25:99" }));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.state.fieldErrors).toEqual({
      title: t("programme.fields.titleRequired"),
      from: t("programme.fields.fromRequired"),
      to: t("programme.fields.time"),
    });
    expect(parsed.state.values?.to).toBe("25:99");
    const backwards = parseBlockForm(form({ ...ROW, from: "22:00", to: "21:00" }));
    expect(!backwards.ok && backwards.state.fieldErrors).toEqual({ to: t("programme.fields.endBeforeStart") });
    const long = parseBlockForm(form({ ...ROW, title: "а".repeat(201), place_note: "б".repeat(201), lead_name: "в".repeat(161) }));
    expect(!long.ok && Object.keys(long.state.fieldErrors ?? {})).toEqual(["title", "place_note", "lead_name"]);
  });

  it("край след 05:00 сутринта: отказът казва докъде стига денят", () => {
    for (const [from, to] of [
      ["22:00", "06:00"],
      ["04:00", "05:30"],
    ]) {
      const late = parseBlockForm(form({ ...ROW, from: from!, to: to! }));
      expect(!late.ok && late.state.fieldErrors?.to).toContain("05:00");
    }
  });

  it("„Изненада“ се праща само когато формата показва отметката", () => {
    const plain = parseBlockForm(form({ ...ROW, hide: "on" }));
    expect(plain.ok && "hidden_from" in plain.input).toBe(false);
    const on = parseBlockForm(form({ ...ROW, hide_side: "groom", hide: "on" }));
    expect(on.ok && on.input.hidden_from).toBe("groom");
    const off = parseBlockForm(form({ ...ROW, hide_side: "groom" }));
    expect(off.ok && off.input.hidden_from).toBe("");
    const odd = parseBlockForm(form({ ...ROW, hide_side: "both", hide: "on" }));
    expect(odd.ok && "hidden_from" in odd.input).toBe(false);
  });

  it("непипнати часове пазят времетраенето и на ред, който свършва след 05:00", () => {
    const late = block(1, "До сутринта", "04:30", "05:30", 60);
    const values = blockFormValues(late);
    const same = parseBlockForm(form({ ...ROW, from: values.from, to: values.to }), late);
    expect(same.ok && same.input.duration_min).toBe(60);
    const changed = parseBlockForm(form({ ...ROW, from: "04:00", to: values.to }), late);
    expect(changed.ok).toBe(false);
  });
});

describe("формата на частта", () => {
  it("иска вид и приема празните полета като „не е посочено“", () => {
    const empty = parsePartForm(form({ kind: "", date: "", time: "", place_name: "", address: "" }));
    expect(!empty.ok && empty.state.fieldErrors).toEqual({ kind: t("programme.fields.kind") });
    const parsed = parsePartForm(form({ kind: "civil", date: "", time: "1130", place_name: "Общината", address: "" }));
    expect(parsed.ok && parsed.input).toEqual({
      kind: "civil",
      event_date: null,
      event_time: "11:30",
      place_name: "Общината",
      address: "",
    });
    const wrong = parsePartForm(form({ kind: "party", date: "2027-02-31", time: "x", place_name: "", address: "" }));
    expect(!wrong.ok && Object.keys(wrong.state.fieldErrors ?? {})).toEqual(["kind", "date", "time"]);
  });

  it("попълва формата от частта", () => {
    expect(partFormValues(DINNER)).toEqual({ kind: "venue", date: "", time: "19:00", place_name: "", address: "" });
  });
});

describe("четенето на отговора", () => {
  it("часовете на реда, съседите и припокриването", () => {
    expect(blockTime(DINNER.blocks[0]!)).toBe("19:00 – 20:30");
    expect(blockTime(DINNER.blocks[3]!)).toBe("00:30");
    expect(neighbours(DINNER, 31)).toEqual({ earlier: null, later: DINNER.blocks[1] });
    expect(neighbours(DINNER, 34)).toEqual({ earlier: DINNER.blocks[2], later: null });
    expect(overlapText(DINNER, DINNER.blocks[0]!)).toBe(t("programme.block.overlap", { names: "„Тост“ (20:00 – 20:10)" }));
    expect(overlapText(DINNER, DINNER.blocks[2]!)).toBeNull();
  });

  it("припокриване с изненада не издава заглавие", () => {
    const event = part(1, [block(1, "Танц", "21:00", "21:30", 30, { overlaps: [2, 3] }), surprise(2, "21:00", "21:30", 30), surprise(3, "21:10", "21:20", 10)]);
    const text = overlapText(event, event.blocks[0]!);
    expect(text).toContain(t("programme.block.surprise"));
    expect(text).not.toContain("Surprise");
  });

  it("изборът на част: видът, а при два от един вид — и часът", () => {
    const events = [part(1, [], { kind: "civil" }), part(2, []), part(3, [], { event_time: "22:00:00" })];
    expect(partOptions({ events }).map((option) => option.label)).toEqual([
      t("programme.kinds.civil"),
      `${t("programme.kinds.venue")}, 19:00`,
      `${t("programme.kinds.venue")}, 22:00`,
    ]);
  });

  it("обяснението за бутоните излиза само когато има какво да се мести", () => {
    expect(hasMovable({ events: [DINNER] })).toBe(true);
    expect(hasMovable({ events: [part(1, [block(1, "Сам", "19:00", "20:00", 60)])] })).toBe(false);
    expect(hasMovable({ events: [part(1, [surprise(1, "19:00", "20:00", 60), surprise(2, "20:00", "21:00", 60)])] })).toBe(false);
  });

  it("видът е на български; непознат — както го казва сървърът", () => {
    expect(kindLabel(DINNER)).toBe(t("programme.kinds.venue"));
    expect(kindLabel({ kind: "party" as never, kind_label: "Купон" })).toBe("Купон");
  });
});

describe("стъпките в адреса", () => {
  const stepOf = (href: string) => readStep(Object.fromEntries(new URL(href, "http://x").searchParams));

  it("адресите се четат обратно", () => {
    expect(programmeHref).toBe("/moyata-svatba/programa");
    expect(isProtectedPath(programmeHref)).toBe(true);
    expect(stepOf(addPartHref())).toEqual({ type: "addPart", kind: null });
    expect(stepOf(addPartHref("church"))).toEqual({ type: "addPart", kind: "church" });
    expect(stepOf(addBlockHref(3))).toEqual({ type: "addBlock", part: 3 });
    expect(stepOf(editBlockHref(31))).toEqual({ type: "editBlock", block: 31 });
    expect(stepOf(removePartHref(3))).toEqual({ type: "removePart", part: 3 });
    expect(readDone(Object.fromEntries(new URL(doneHref(DONE.blockAdded), "http://x").searchParams))).toBe(t("programme.done.blockAdded"));
  });

  it("сгрешен адрес не е стъпка", () => {
    for (const query of [{ promyana: "red-0" }, { promyana: "red-x" }, { promyana: "zala" }, { iztrivane: "nov-red-3" }, {}]) {
      expect(readStep(query), JSON.stringify(query)).toBeNull();
    }
    expect(readDone({ gotovo: "toString" })).toBeNull();
  });
});

describe("отказите на сървъра", () => {
  it("трите кода имат свое изречение", () => {
    for (const [code, key] of [
      ["couple_only", "programme.refusals.coupleOnly"],
      ["surprise", "programme.refusals.surprise"],
      ["fixed_time", "programme.refusals.fixedTime"],
      ["demo_read_only", "errors.demoReadOnly"],
      ["email_not_verified", "errors.emailNotVerified"],
    ] as const) {
      expect(saveFailure(toFailure(403, { code, detail: "English" })).message, code).toBe(t(key));
    }
    expect(saveFailure(toFailure(404, { detail: "Not found." })).message).toBe(t("programme.refusals.gone"));
  });

  it("грешките по полета отиват на полето от формата, на български", () => {
    const state = saveFailure(toFailure(400, { planned_start: ["x"], hidden_from: ["y"] }), BLOCK_FIELDS);
    expect(state.fieldErrors).toEqual({ from: t("programme.fields.time"), hide: t("programme.fields.hidden") });
    expect(state.message).toBe(t("errors.checkFields"));
    expect(saveFailure(toFailure(400, { event_time: ["x"] }), PART_FIELDS).fieldErrors).toEqual({ time: t("programme.fields.time") });
    expect(saveFailure(toFailure(400, { nepoznato: ["x"] }), PART_FIELDS).message).toBe(t("errors.generic"));
  });

  it("местене без място в деня", () => {
    expect(moveFailure(toFailure(400, { after: ["no room"] })).message).toBe(t("programme.move.noRoom"));
    expect(moveFailure(toFailure(400, { before: ["no room"] })).message).toBe(t("programme.move.noRoom"));
    expect(moveFailure(toFailure(403, { code: "fixed_time" })).message).toBe(t("programme.refusals.fixedTime"));
    expect(moveFailure({ ok: false, status: 0, code: "unreachable" }).message).toBe(t("errors.unreachable"));
  });
});
