import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import type { VenueHall } from "@/lib/api/venues";

import {
  formId,
  hallFormValues,
  parseHallForm,
  parseLayoutForm,
  parseMoney,
  parseTableForm,
  parseWhole,
  SEATS_MAX,
  SIZE_MAX,
} from "./form";

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

describe("parseHallForm", () => {
  it("попълнена зала → тялото на заявката", () => {
    const parsed = parseHallForm(
      form({
        name: " Голяма зала ",
        description: "С тераса",
        rental_price: "1 500,50",
        min_spend: "3000",
        prices_public: "on",
        width_cm: "1200",
        length_cm: "2400",
      }),
    );
    expect(parsed.ok && parsed.input).toEqual({
      name: "Голяма зала",
      description: "С тераса",
      rental_price: "1500.50",
      min_spend: "3000",
      prices_public: true,
      width_cm: 1200,
      length_cm: 2400,
    });
  });

  it("само име: наемът е 0, без минимална консумация, размерът не се праща", () => {
    const parsed = parseHallForm(form({ name: "Малка" }));
    expect(parsed.ok && parsed.input).toEqual({
      name: "Малка",
      description: "",
      rental_price: "0",
      min_spend: null,
      prices_public: false,
    });
  });

  it("грешките са при полетата си и написаното остава", () => {
    const parsed = parseHallForm(
      form({ name: "", rental_price: "-5", min_spend: "много", width_cm: "12,5", length_cm: String(SIZE_MAX + 1) }),
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.state.message).toBe(t("errors.checkFields"));
    expect(parsed.state.fieldErrors).toEqual({
      name: t("res.fields.nameRequired"),
      rental_price: t("res.fields.moneyInvalid"),
      min_spend: t("res.fields.moneyInvalid"),
      width_cm: t("res.fields.sizeInvalid"),
      length_cm: t("res.fields.sizeInvalid"),
    });
    expect(parsed.state.values).toMatchObject({ rental_price: "-5", min_spend: "много" });
  });

  it("име до 160 знака; над тях — отказ", () => {
    expect(parseHallForm(form({ name: "x".repeat(160) })).ok).toBe(true);
    const long = parseHallForm(form({ name: "x".repeat(161) }));
    expect(!long.ok && long.state.fieldErrors?.name).toBe(t("res.fields.nameTooLong"));
  });
});

describe("parseLayoutForm", () => {
  it("име — задължително и до 160 знака", () => {
    expect(parseLayoutForm(form({ name: "Кръгли маси" })).ok).toBe(true);
    const empty = parseLayoutForm(form({ name: "  " }));
    expect(!empty.ok && empty.state.fieldErrors?.name).toBe(t("res.fields.nameRequired"));
    expect(parseLayoutForm(form({ name: "x".repeat(161) })).ok).toBe(false);
  });
});

describe("parseTableForm", () => {
  it("маса: номер, места, форма и отметката за младоженците", () => {
    const parsed = parseTableForm(form({ label: "1", seats: "10", shape: "rect", is_head: "on" }));
    expect(parsed.ok && parsed.input).toEqual({ label: "1", seats: 10, shape: "rect", is_head: true });
  });

  it("без отметка — не е масата на младоженците (праща се изрично)", () => {
    const parsed = parseTableForm(form({ label: "2", seats: "8", shape: "round" }));
    expect(parsed.ok && parsed.input.is_head).toBe(false);
  });

  it.each(["0", "", "-3", "2.5", String(SEATS_MAX + 1), "десет"])("места „%s“ не минават", (seats) => {
    const parsed = parseTableForm(form({ label: "1", seats, shape: "round" }));
    expect(!parsed.ok && parsed.state.fieldErrors).toEqual({ seats: t("res.fields.seatsInvalid") });
  });

  it("границите на местата са тези на сървъра", () => {
    expect(parseTableForm(form({ label: "1", seats: "1", shape: "round" })).ok).toBe(true);
    expect(parseTableForm(form({ label: "1", seats: String(SEATS_MAX), shape: "round" })).ok).toBe(true);
  });

  it("номер до 20 знака и позната форма", () => {
    const parsed = parseTableForm(form({ label: "x".repeat(21), seats: "4", shape: "star", is_head: "on" }));
    expect(!parsed.ok && parsed.state.fieldErrors).toEqual({
      label: t("res.fields.labelTooLong"),
      shape: t("res.fields.shapeInvalid"),
    });
    expect(!parsed.ok && parsed.state.values?.is_head).toBe("1");
  });
});

describe("помощните", () => {
  it.each([
    ["500", "500"],
    ["500,5", "500.5"],
    ["3 000.00", "3000.00"],
    ["", ""],
    ["1.234", null],
    ["-1", null],
    ["12345678901", null],
  ])("сума %s → %s", (raw, expected) => {
    expect(parseMoney(raw)).toBe(expected);
  });

  it("цяло число в граници", () => {
    expect(parseWhole("0", 0, 10)).toBe(0);
    expect(parseWhole("11", 0, 10)).toBeNull();
    expect(parseWhole("1e3", 0, 10_000)).toBeNull();
  });

  it("номер от скрито поле — само цяло положително число", () => {
    expect(formId(form({ firm: "12" }), "firm")).toBe(12);
    for (const raw of ["", "0", "-1", "12/halls", "abc"]) expect(formId(form({ firm: raw }), "firm"), raw).toBeNull();
  });

  it("стойностите на залата за формата: без излишни нули; нулев наем — празно поле", () => {
    const hall: VenueHall = {
      id: 1,
      name: "Зала",
      description: "",
      rental_price: "0.00",
      min_spend: "2000.00",
      prices_public: false,
      width_cm: 2000,
      length_cm: 1500,
      layouts: [],
    };
    expect(hallFormValues(hall)).toEqual({
      name: "Зала",
      description: "",
      rental_price: "",
      min_spend: "2000",
      prices_public: "",
      width_cm: "2000",
      length_cm: "1500",
    });
    expect(hallFormValues({ ...hall, prices_public: true }).prices_public).toBe("1");
  });
});
