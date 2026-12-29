import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";

import {
  amountForInput,
  canStartOffer,
  formValues,
  offerDoneHref,
  offerRefusal,
  offersView,
  offerStepHref,
  parseAmount,
  parseOfferForm,
  REQUIRED_FIELDS,
  restAfterDeposit,
  sendingProblems,
} from "./offer";
import { offer } from "./testing";

const TODAY = "2026-12-29";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const EMPTY = {
  included: "",
  final_price: null,
  deposit_amount: null,
  performance_date: null,
  valid_until: null,
  withdrawal_note: "",
  message: "",
};

describe("адресите на стъпките", () => {
  it("са под запитването; „проверка“ и бележката след действие са в адреса", () => {
    expect(offerStepHref(5, 9, "oferta")).toBe("/moyata-firma/5/zapitvania/9?stapka=oferta");
    expect(offerStepHref(5, 9, "oferta", true)).toBe("/moyata-firma/5/zapitvania/9?stapka=oferta&proverka=1");
    expect(offerDoneHref(5, 9, "izpratena")).toBe("/moyata-firma/5/zapitvania/9?gotovo=izpratena#oferta");
  });
});

describe("коя оферта какво е", () => {
  it("чакащата е една; приетата стои отделно; махната чернова не се показва", () => {
    const view = offersView([
      offer({ id: 4, status: "draft", sent_at: null }),
      offer({ id: 3, status: "withdrawn", sent_at: null }),
      offer({ id: 2, status: "accepted" }),
      offer({ id: 1, status: "withdrawn" }),
    ]);
    expect([view.live?.id, view.accepted?.id, view.earlier.map((o) => o.id)]).toEqual([4, 2, [1]]);
  });

  it.each([
    ["чернова", "draft"],
    ["изпратена", "sent"],
    ["отказана от двойката", "declined"],
  ] as const)("%s: нова не се прави, преди да се оттегли", (_name, status) => {
    expect(canStartOffer(offersView([offer({ status })]), "answered", false)).toBe(false);
  });

  it("нова може без оферта, след оттеглена и след приета — не и при отказано запитване или отменена сделка", () => {
    expect(canStartOffer(offersView([]), "seen", false)).toBe(true);
    expect(canStartOffer(offersView([offer({ status: "withdrawn" })]), "answered", false)).toBe(true);
    expect(canStartOffer(offersView([offer({ status: "accepted" })]), "accepted", false)).toBe(true);
    expect(canStartOffer(offersView([]), "declined", false)).toBe(false);
    expect(canStartOffer(offersView([offer({ status: "accepted" })]), "accepted", true)).toBe(false);
  });
});

describe("какво липсва преди изпращане (както на сървъра)", () => {
  it("празна чернова: всяко задължително поле е назовано, бележката не е задължителна", () => {
    expect(Object.keys(sendingProblems(EMPTY, TODAY))).toEqual([...REQUIRED_FIELDS]);
  });

  it("пълна оферта: нищо; капаро 0 и капаро колкото цената са позволени", () => {
    expect(sendingProblems(offer(), TODAY)).toEqual({});
    expect(sendingProblems(offer({ deposit_amount: "0" }), TODAY)).toEqual({});
    expect(sendingProblems(offer({ deposit_amount: "1200" }), TODAY)).toEqual({});
  });

  it("капаро над цената и минали дни; днешният ден още става", () => {
    expect(sendingProblems(offer({ deposit_amount: "1200.01", valid_until: "2026-12-28", performance_date: "2020-01-01" }), TODAY)).toEqual({
      deposit_amount: t("firmInquiries.offer.invalid.depositHigh"),
      performance_date: t("firmInquiries.offer.invalid.passed"),
      valid_until: t("firmInquiries.offer.invalid.passed"),
    });
    expect(sendingProblems(offer({ valid_until: TODAY, performance_date: TODAY }), TODAY)).toEqual({});
  });

  it("само интервали не е попълнено поле", () => {
    expect(Object.keys(sendingProblems(offer({ included: "  \n ", withdrawal_note: " " }), TODAY))).toEqual(["included", "withdrawal_note"]);
  });
});

describe("сумите", () => {
  it.each([
    ["1200", "1200"],
    ["1 200,50", "1200.50"],
    ["0", "0"],
    ["", ""],
    ["-5", null],
    ["12,345", null],
    ["много", null],
    ["12345678901", null],
  ])("„%s“ → %s", (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected);
  });

  it("остатъкът се смята без грешки от плаваща запетая", () => {
    expect(restAfterDeposit("1200.00", "300.00")).toBe("900.00");
    expect(restAfterDeposit("0.30", "0.10")).toBe("0.20");
    expect(restAfterDeposit("100", "100.01")).toBeNull();
    expect(restAfterDeposit(null, "1")).toBeNull();
  });

  it("за полето: „1200.00“ → „1200“, „1200.50“ → „1200,50“", () => {
    expect([amountForInput("1200.00"), amountForInput("1200.50"), amountForInput(null)]).toEqual(["1200", "1200,50", ""]);
  });
});

describe("формата", () => {
  it("празните суми и дати отиват като null, текстовете — без краища и с един знак за нов ред", () => {
    const parsed = parseOfferForm(form({ included: "  Ред 1\r\nРед 2 ", final_price: "1 500,50", deposit_amount: "" }));
    expect(parsed.errors).toEqual({});
    expect(parsed.input).toEqual({ ...EMPTY, included: "Ред 1\nРед 2", final_price: "1500.50" });
  });

  it("грешна сума, дата и твърде дълги текстове — грешка при полето, написаното остава", () => {
    const parsed = parseOfferForm(
      form({
        final_price: "abc",
        deposit_amount: "-1",
        valid_until: "2027-02-30",
        included: "а".repeat(4001),
        withdrawal_note: "а".repeat(2001),
        message: "а".repeat(4001),
      }),
    );
    expect(Object.keys(parsed.errors).sort()).toEqual(
      ["deposit_amount", "final_price", "included", "message", "valid_until", "withdrawal_note"].sort(),
    );
    expect(parsed.values.final_price).toBe("abc");
  });

  it("начало: само денят на двойката, ако още не е минал; иначе — от предишната оферта", () => {
    expect(formValues(null, "2027-06-14", TODAY)).toMatchObject({ performance_date: "2027-06-14", final_price: "", included: "" });
    expect(formValues(null, "2020-01-01", TODAY).performance_date).toBe("");
    expect(formValues(offer({ performance_date: null }), "2027-06-14", TODAY)).toMatchObject({
      performance_date: "",
      final_price: "1200",
      deposit_amount: "300",
      valid_until: "2099-03-01",
    });
  });
});

describe("отказите на сървъра с думи", () => {
  it.each([
    ["offer_exists", "firmInquiries.offer.refusal.exists"],
    ["offer_not_draft", "firmInquiries.offer.refusal.notDraft"],
    ["offer_accepted", "firmInquiries.offer.refusal.accepted"],
    ["deal_cancelled", "firmInquiries.offer.refusal.dealCancelled"],
    ["inquiry_declined", "firmInquiries.refusal.declined"],
    ["firm_not_available", "firmInquiries.offer.refusal.notVisible"],
    ["demo_read_only", "errors.demoReadOnly"],
  ] as const)("%s", (code, key) => {
    const state = offerRefusal(toFailure(code === "demo_read_only" ? 403 : 400, { detail: "English text", code }));
    expect(state.message).toBe(t(key));
  });

  it("404 — офертата вече я няма; грешка по поле — на български при полето", () => {
    expect(offerRefusal(toFailure(404, { detail: "Not found." })).message).toBe(t("firmInquiries.offer.refusal.gone"));
    const state = offerRefusal(toFailure(400, { final_price: ["Ensure this value is greater than or equal to 0."] }));
    expect(state.fieldErrors).toEqual({ final_price: t("firmInquiries.offer.invalid.money") });
  });
});
