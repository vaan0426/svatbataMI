// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import type { VenueTerms, VenueTermsInput } from "@/lib/api/venues";
import { SRC } from "@/test/files";

import { parseTermsForm, TERM_ANSWERS, termsFormValues } from "./terms";

const NOTHING: VenueTermsInput = {
  own_drinks: "",
  corkage_unit: "",
  corkage_fee: null,
  outside_cake: "",
  outside_catering: "",
  outside_food_fee: null,
  final_count_days: null,
  has_kitchen: null,
};
const FIELDS = Object.keys(NOTHING);

function form(entries: Record<string, string> = {}): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function input(entries: Record<string, string>): VenueTermsInput {
  const parsed = parseTermsForm(form(entries));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.state.fieldErrors));
  return parsed.input;
}

function errors(entries: Record<string, string>): Record<string, string> {
  const parsed = parseTermsForm(form(entries));
  return parsed.ok ? {} : (parsed.state.fieldErrors ?? {});
}

describe("тялото на PUT", () => {
  it("носи точно полетата, които сървърът пази — неизпратено поле там се изтрива", () => {
    const models = readFileSync(join(SRC, "..", "..", "backend", "apps", "venues", "models.py"), "utf8");
    const block = /ANSWERS = \(([^)]*)\)/.exec(models)?.[1] ?? "";
    const server = [...block.matchAll(/"(\w+)"/g)].map((match) => match[1]);
    expect(server.length).toBeGreaterThan(0);
    expect(Object.keys(input({}))).toEqual(server);
    expect(Object.keys(input({ own_drinks: "free", has_kitchen: "no" }))).toEqual(server);
  });

  it("неотговорено остава „не е посочено“, не „не“", () => {
    expect(input({})).toEqual(NOTHING);
  });

  it.each([
    ["", null],
    ["yes", true],
    ["no", false],
  ] as const)("кухнята: „%s“ → %s", (raw, sent) => {
    expect(input({ has_kitchen: raw }).has_kitchen).toBe(sent);
  });

  it("таксата „тапа“ и таксата за отвън се пращат като низ, със запетая или точка", () => {
    expect(
      input({
        own_drinks: "fee",
        corkage_unit: "per_bottle",
        corkage_fee: "5,50",
        outside_cake: "fee",
        outside_catering: "not_allowed",
        outside_food_fee: "30",
        final_count_days: "7",
        has_kitchen: "yes",
      }),
    ).toEqual({
      own_drinks: "fee",
      corkage_unit: "per_bottle",
      corkage_fee: "5.50",
      outside_cake: "fee",
      outside_catering: "not_allowed",
      outside_food_fee: "30",
      final_count_days: 7,
      has_kitchen: true,
    });
  });

  it.each(TERM_ANSWERS.filter((answer) => answer !== "fee").concat("" as never))(
    "при отговор „%s“ остатъкът в скритите полета за такси не се праща и не пречи",
    (answer) => {
      const sent = input({
        own_drinks: answer,
        corkage_unit: "per_guest",
        corkage_fee: "боклук",
        outside_cake: answer,
        outside_catering: answer,
        outside_food_fee: "12",
      });
      expect(sent).toEqual({ ...NOTHING, own_drinks: answer, outside_cake: answer, outside_catering: answer });
    },
  );

  it("таксата за отвън е нужна и когато само кетърингът е срещу такса", () => {
    expect(input({ outside_catering: "fee", outside_food_fee: "15" }).outside_food_fee).toBe("15");
    expect(errors({ outside_catering: "fee" })).toEqual({ outside_food_fee: t("res.fields.foodFeeRequired") });
  });
});

describe("проверките на формата", () => {
  it("„срещу такса“ иска сума и мярка", () => {
    expect(errors({ own_drinks: "fee" })).toEqual({
      corkage_fee: t("res.fields.corkageFeeRequired"),
      corkage_unit: t("res.fields.corkageUnitRequired"),
    });
  });

  it.each(["-1", "пет", "1,234"])("сума „%s“ не се приема", (raw) => {
    expect(errors({ own_drinks: "fee", corkage_unit: "per_guest", corkage_fee: raw })).toEqual({
      corkage_fee: t("res.fields.feeInvalid"),
    });
    expect(errors({ outside_cake: "fee", outside_food_fee: raw })).toEqual({ outside_food_fee: t("res.fields.feeInvalid") });
  });

  it.each(["0", "-3", "366", "7,5", "седем"])("срок „%s“ дни не се приема", (raw) => {
    expect(errors({ final_count_days: raw })).toEqual({ final_count_days: t("res.fields.daysInvalid") });
  });

  it.each(["1", "365"])("срок „%s“ се приема", (raw) => {
    expect(input({ final_count_days: raw }).final_count_days).toBe(Number(raw));
  });

  it("непознат избор се отказва, а написаното остава за поправка", () => {
    const parsed = parseTermsForm(
      form({ own_drinks: "maybe", outside_cake: "yes", outside_catering: "x", has_kitchen: "true", final_count_days: "5" }),
    );
    expect(parsed.ok).toBe(false);
    expect(Object.keys(parsed.ok ? {} : parsed.state.fieldErrors!)).toEqual([
      "own_drinks",
      "outside_cake",
      "outside_catering",
      "has_kitchen",
    ]);
    expect(parsed.values.final_count_days).toBe("5");
  });

  it("непозната мярка на таксата се отказва", () => {
    expect(errors({ own_drinks: "fee", corkage_unit: "per_table", corkage_fee: "2" })).toEqual({
      corkage_unit: t("res.fields.corkageUnitRequired"),
    });
  });
});

describe("записаното като стойности на полетата", () => {
  it("нищо казано → всички полета са празни; кухнята „не“ е отговор", () => {
    const empty = termsFormValues({ answered: false, ...NOTHING });
    expect(Object.keys(empty)).toEqual(FIELDS);
    expect(Object.values(empty).every((value) => value === "")).toBe(true);
    expect(termsFormValues({ answered: true, ...NOTHING, has_kitchen: false }).has_kitchen).toBe("no");
  });

  it("прочетеното се праща обратно без промяна", () => {
    const saved: VenueTerms = {
      answered: true,
      own_drinks: "fee",
      corkage_unit: "per_guest",
      corkage_fee: "5.50",
      outside_cake: "free",
      outside_catering: "fee",
      outside_food_fee: "30.00",
      final_count_days: 10,
      has_kitchen: true,
    };
    const values = termsFormValues(saved);
    expect(values.corkage_fee).toBe("5,50");
    expect(values.outside_food_fee).toBe("30");
    expect(input(values)).toEqual({
      own_drinks: "fee",
      corkage_unit: "per_guest",
      corkage_fee: "5.50",
      outside_cake: "free",
      outside_catering: "fee",
      outside_food_fee: "30",
      final_count_days: 10,
      has_kitchen: true,
    });
  });
});
