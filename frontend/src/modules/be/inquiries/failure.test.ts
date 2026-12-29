import { describe, expect, it } from "vitest";

import type { ApiFailure } from "@/lib/api/core";
import { toFailure } from "@/lib/api/core";

import { inquiryFailureState, isFirmRefusal } from "./failure";

const LIMITS = { firms_per_inquiry: 5, firms_per_kind: 10, firms_per_day: 15 };
const state = (failure: ApiFailure) => inquiryFailureState(failure, {}, LIMITS);
const refused = (code?: string) => toFailure(400, { businesses: ["Server text in English."], ...(code ? { code } : {}) });

describe("отказите на сървъра при запитване", () => {
  it("всяка граница се казва с числото си, до фирмите", () => {
    expect(state(refused("inquiry_too_many_firms")).fieldErrors?.businesses).toContain("най-много 5 фирми");
    expect(state(refused("inquiry_kind_limit")).fieldErrors?.businesses).toContain("най-много 10 фирми от този вид");
    expect(state(refused("inquiry_day_limit")).fieldErrors?.businesses).toContain("За едно денонощие");
    expect(isFirmRefusal(refused("inquiry_day_limit"))).toBe(false);
  });

  it("границата по вид е вярна и когато още не е стигната — само с избраните се минава", () => {
    const text = state(refused("inquiry_kind_limit")).fieldErrors?.businesses;
    expect(text).toContain("а с избраните стават повече");
    expect(text).not.toMatch(/стигна границата|вече сте питали/);
  });

  it("фирма, която не може да получи запитване (скрита, затворен вид), идва без код", () => {
    expect(state(refused()).fieldErrors?.businesses).toContain("вече не може да получи запитване");
    expect(isFirmRefusal(refused())).toBe(true);
    expect(state(refused()).message).toBe("Запитването не е изпратено.");
  });

  it("съобщение на сървъра никога не се показва", () => {
    const all = [
      refused(),
      refused("inquiry_kind_limit"),
      toFailure(400, { message: ["Server text."], guests_count: ["Server text."], task: ["Server text."] }),
      toFailure(403, { detail: "Server text." }),
      toFailure(404, { detail: "Server text." }),
      toFailure(429, { detail: "Server text." }),
      toFailure(500, "Server text."),
    ];
    for (const failure of all) expect(JSON.stringify(state(failure))).not.toContain("Server text");
  });

  it("без право, изчезнала сватба, непотвърден имейл и задача, която я няма", () => {
    expect(state(toFailure(403, { detail: "x" })).message).toContain("само двамата");
    expect(state(toFailure(403, { detail: "x", code: "email_not_verified" })).message).toContain("потвърдете имейла");
    expect(state(toFailure(403, { detail: "x", code: "demo_read_only" })).message).toContain("пробния профил");
    expect(state(toFailure(404, { detail: "x" })).message).toContain("Не намерихме тази сватба");
    expect(state(toFailure(400, { task: ["x"] })).message).toContain("задача вече я няма");
  });
});
