import { describe, expect, it } from "vitest";

import type { InquiryOffer, InquiryRecipient } from "@/lib/api/inquiries";

import type { FirmFacts } from "./firms";
import { canAccept, canDecline, offerColumns } from "./offers";

const TODAY = "2027-05-10";

const offer = (id: number, over: Partial<InquiryOffer> = {}): InquiryOffer => ({
  id,
  status: "sent",
  included: "Всичко",
  final_price: "1000.00",
  deposit_amount: "0.00",
  currency: "EUR",
  performance_date: "2027-09-04",
  valid_until: "2027-06-01",
  withdrawal_note: "Без неустойка.",
  message: "",
  sent_at: `2027-04-0${id % 10}T09:00:00Z`,
  decided_at: null,
  is_expired: false,
  ...over,
});

const recipient = (id: number, offers: InquiryOffer[]): InquiryRecipient => ({
  id,
  business: { id: id + 100, name: `Фирма ${id}` },
  status: "offer",
  first_reply_at: null,
  created_at: "2027-04-01T09:00:00Z",
  messages: [],
  offers,
});

const shown: FirmFacts = { shown: true, isDemo: false, city: "София" };
const firms = new Map<number, FirmFacts>([101, 102, 103, 104].map((id) => [id, shown]));
const columns = (recipients: InquiryRecipient[], facts = firms) => offerColumns({ recipients }, facts, TODAY);
const stateOf = (over: Partial<InquiryOffer>, facts = firms) => columns([recipient(1, [offer(1, over)])], facts)[0]?.state;

describe("какво е всяка оферта и какво може с нея", () => {
  it("чакаща, пълна и неизтекла — приема се и се отказва", () => {
    expect(stateOf({})).toBe("open");
    expect([canAccept("open"), canDecline("open")]).toEqual([true, true]);
  });

  it("изтеклата и отговорените са затворени — нищо не се прави", () => {
    expect(stateOf({ is_expired: true })).toBe("expired");
    for (const status of ["accepted", "declined", "withdrawn"] as const) expect(stateOf({ status })).toBe(status);
    for (const state of ["expired", "accepted", "declined", "withdrawn"] as const) {
      expect([canAccept(state), canDecline(state)], state).toEqual([false, false]);
    }
  });

  it("скрита фирма, минал ден на изпълнението и непълна — само отказ, както на сървъра", () => {
    expect(stateOf({}, new Map([[101, { shown: false }]]))).toBe("unavailable");
    expect(stateOf({ performance_date: "2027-05-09" })).toBe("passed");
    expect(stateOf({ performance_date: TODAY })).toBe("open");
    for (const over of [
      { included: "  " },
      { withdrawal_note: "" },
      { final_price: null },
      { deposit_amount: null },
      { deposit_amount: "1000.01" },
      { performance_date: null },
      { valid_until: null },
    ]) {
      expect(stateOf(over), JSON.stringify(over)).toBe("incomplete");
    }
    for (const state of ["unavailable", "passed", "incomplete"] as const) {
      expect([canAccept(state), canDecline(state)], state).toEqual([false, true]);
    }
  });

  it("капаро колкото цялата цена се приема; над нея — не", () => {
    expect(stateOf({ deposit_amount: "1000.00" })).toBe("open");
    expect(stateOf({ final_price: "900.00", deposit_amount: "1000.00" })).toBe("incomplete");
  });

  it("фирма, за която сървърът не отговори, не се обявява за скрита", () => {
    expect(columns([recipient(1, [offer(1)])], new Map())[0]).toMatchObject({ state: "open", gone: false, city: null });
  });
});

describe("кои оферти стоят една до друга", () => {
  it("от всяка фирма най-новата; по-ранните са отбелязани; без оферта — без колона", () => {
    const list = columns([
      recipient(1, [offer(1, { status: "withdrawn" }), offer(3)]),
      recipient(2, []),
      recipient(3, [offer(2)]),
    ]);
    expect(list.map((column) => [column.offer.id, column.hasOlder])).toEqual([
      [3, true],
      [2, false],
    ]);
  });

  it("приетата по-рано остава до новата", () => {
    const list = columns([recipient(1, [offer(3), offer(1, { status: "accepted" }), offer(2, { status: "withdrawn" })])]);
    expect(list.map((column) => [column.offer.id, column.state, column.hasOlder])).toEqual([
      [1, "accepted", false],
      [3, "open", true],
    ]);
  });

  it("приетите са първи, после чакащите, затворените — накрая; при равенство по реда на фирмите", () => {
    const list = columns([
      recipient(1, [offer(1, { status: "withdrawn" })]),
      recipient(2, [offer(2)]),
      recipient(3, [offer(3, { status: "accepted" })]),
      recipient(4, [offer(4)]),
    ]);
    expect(list.map((column) => column.recipient.id)).toEqual([3, 2, 4, 1]);
  });
});
