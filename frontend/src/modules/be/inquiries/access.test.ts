import { describe, expect, it } from "vitest";

import type { MeWedding, WeddingRight } from "@/lib/api/types";

import { inquiryGate, inquiryWedding, opensInTasks } from "./access";

const NOW = new Date("2027-03-01T10:00:00Z");

function wedding(id: number, over: Partial<MeWedding> = {}): MeWedding {
  return {
    id,
    title: "Сватба",
    date: "2027-09-01",
    my_role: "owner",
    rights: ["inquiries:read", "inquiries:write"] as WeddingRight[],
    plan: { code: null, state: "none", valid_until: null },
    features: {},
    ...over,
  };
}

const user = (email_verified: boolean) => ({ email_verified }) as never;
const base = { isDemo: false, kind: "personal" as const, user: user(true), weddings: [wedding(1)] };

describe("кой може да изпрати запитване", () => {
  it("двойка със сватба и потвърден имейл — да", () => {
    expect(inquiryGate(base, NOW)).toEqual({ status: "ok", wedding: base.weddings[0] });
    expect(inquiryGate({ ...base, weddings: [wedding(1, { my_role: "partner" })] }, NOW).status).toBe("ok");
  });

  it("пробен профил, фирма, помощник, без сватба и без потвърден имейл — не", () => {
    expect(inquiryGate({ ...base, isDemo: true, kind: "business" }, NOW).status).toBe("demo");
    expect(inquiryGate({ ...base, kind: "business" }, NOW).status).toBe("business");
    const helper = [wedding(1, { my_role: "helper", rights: ["tasks:read"] as WeddingRight[] })];
    expect(inquiryGate({ ...base, weddings: helper }, NOW).status).toBe("helper");
    expect(inquiryGate({ ...base, weddings: helper, user: user(false) }, NOW).status).toBe("helper");
    expect(inquiryGate({ ...base, weddings: [] }, NOW).status).toBe("noWedding");
    expect(inquiryGate({ ...base, weddings: [], user: user(false) }, NOW).status).toBe("unverified");
    expect(inquiryGate({ ...base, user: user(false) }, NOW).status).toBe("unverified");
  });

  it("сватбата: общата на двойката, иначе водената; чужда без право не се избира", () => {
    const past = wedding(1, { date: "2026-01-01" });
    const partner = wedding(2, { my_role: "partner" });
    const own = wedding(3);
    const helper = wedding(4, { my_role: "helper", rights: [] });
    expect(inquiryWedding([helper, past, partner, own], NOW)?.id).toBe(2);
    expect(inquiryWedding([helper, past, own], NOW)?.id).toBe(3);
    expect(inquiryWedding([helper, past, partner], NOW)?.id).toBe(2);
    expect(inquiryWedding([helper, past], NOW)?.id).toBe(1);
    expect(inquiryWedding([helper], NOW)).toBeNull();
  });
});

describe("една и съща сватба в запитванията и „Задачи“", () => {
  const helper = wedding(4, { my_role: "helper", rights: ["inquiries:read", "tasks:read"] as WeddingRight[] });
  const partner = wedding(2, { my_role: "partner" });

  it("предстоящата на другия от двойката е преди тази на помощника — и двата екрана я избират", () => {
    expect(inquiryWedding([helper, partner], NOW)?.id).toBe(2);
    expect(opensInTasks([helper, partner], 2, NOW)).toBe(true);
    expect(opensInTasks([helper, partner], 4, NOW)).toBe(false);
  });

  it("когато „Задачи“ показват друга сватба, към задачата не се води", () => {
    const past = wedding(1, { date: "2026-01-01" });
    const other = wedding(5, { my_role: "helper", rights: ["tasks:read"] as WeddingRight[] });
    expect(inquiryWedding([past, other], NOW)?.id).toBe(1);
    expect(opensInTasks([past, other], 1, NOW)).toBe(false);
  });
});
