import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import type { MeWedding, Wedding } from "@/lib/api/types";

import { extraCreateVariant, featureAllowance, hasRight, isActiveWedding, pickWedding, planCard, planKind } from "./plan";

const NOW = new Date("2026-12-28T10:00:00Z");

function wedding(id: number, date: string | null): Wedding {
  return { id, title: `W${id}`, date, city: null, expected_guests: 0 } as Wedding;
}

function me(id: number, role: MeWedding["my_role"], rights: MeWedding["rights"] = []): MeWedding {
  return {
    id,
    title: `W${id}`,
    date: null,
    my_role: role,
    rights,
    plan: { code: "wedding_free", state: "none", valid_until: null },
    features: {},
  };
}

describe("featureAllowance", () => {
  it("безплатният план: граница и брояч", () => {
    const allowance = featureAllowance("guest_details", { mode: "full", limit: 10, used: 3 });
    expect(allowance?.kind).toBe("limited");
    expect(allowance?.text).toBe("До 10 гости с подробности");
    expect(allowance?.usage).toBe("Досега: 3 от 10");
  });

  it("единствено число и маси", () => {
    expect(featureAllowance("seating", { mode: "full", limit: 1, used: null })?.text).toBe("До 1 маса");
    expect(featureAllowance("seating", { mode: "full", limit: 2, used: null })?.usage).toBeNull();
  });

  it("без граница, само за преглед, изключено, нула", () => {
    expect(featureAllowance("seating", { mode: "full", limit: null, used: 4 })).toEqual({
      kind: "unlimited",
      text: t("wedding.allowance.unlimited"),
      usage: "Досега: 4",
    });
    expect(featureAllowance("invitations", { mode: "read", limit: 10, used: 0 })?.kind).toBe("read");
    expect(featureAllowance("budget_detailed", { mode: "off", limit: null, used: null })?.kind).toBe("off");
    expect(featureAllowance("invitations", { mode: "full", limit: 0, used: 0 })?.kind).toBe("off");
    expect(featureAllowance("budget_detailed", { mode: "full", limit: null, used: null })?.text).toBe(
      t("wedding.allowance.included"),
    );
  });

  it("сървърът не е казал нищо → null", () => {
    expect(featureAllowance("guest_details", undefined)).toBeNull();
  });
});

describe("plan", () => {
  it("видът на плана", () => {
    expect(planKind(null)).toBe("free");
    expect(planKind({ code: "wedding_free", state: "active", valid_until: null })).toBe("free");
    expect(planKind({ code: "wedding_package", state: "none", valid_until: null })).toBe("free");
    expect(planKind({ code: "wedding_package", state: "active", valid_until: null })).toBe("paid");
    expect(planKind({ code: "wedding_package", state: "provisional", valid_until: null })).toBe("provisional");
    expect(planKind({ code: "wedding_package", state: "read_only", valid_until: null })).toBe("readOnly");
  });

  it("картата на плана — без цена", () => {
    const free = planCard(null);
    expect(free.name).toBe(t("wedding.planCard.free"));
    expect(free.note).toBe(t("wedding.planCard.freeNote"));
    const paid = planCard({ code: "wedding_package", state: "active", valid_until: "2027-06-14T21:00:00Z" });
    expect(paid.note).toBe("Важи до 15 юни 2027\u00a0г.");
    expect(`${free.name}${free.note}${paid.name}${paid.note}`).not.toMatch(/€|\d+\s*лв/);
  });
});

describe("hasRight", () => {
  it("само правата от сървъра", () => {
    expect(hasRight(me(1, "owner", ["budget:read"]), "budget:read")).toBe(true);
    expect(hasRight(me(1, "helper", ["tasks:read"]), "budget:read")).toBe(false);
    expect(hasRight(null, "budget:read")).toBe(false);
  });
});

describe("pickWedding", () => {
  it("без сватби → null", () => {
    expect(pickWedding([], [], NOW)).toBeNull();
  });

  it("приелият поканата планира в общата сватба, дори да има своя", () => {
    const list = [wedding(1, null), wedding(2, "2027-05-01")];
    const picked = pickWedding([me(1, "owner"), me(2, "partner")], list, NOW);
    expect(picked?.wedding.id).toBe(2);
    expect(picked?.me?.my_role).toBe("partner");
  });

  it("минала обща срещу предстояща своя → своята", () => {
    const list = [wedding(1, "2025-05-01"), wedding(2, "2027-05-01")];
    expect(pickWedding([me(1, "partner"), me(2, "owner")], list, NOW)?.wedding.id).toBe(2);
  });

  it("предстоящата, която човекът води, е преди тази, в която помага", () => {
    const list = [wedding(1, null), wedding(2, "2027-05-01")];
    const picked = pickWedding([me(1, "helper"), me(2, "owner")], list, NOW);
    expect(picked?.wedding.id).toBe(2);
    expect(picked?.me?.my_role).toBe("owner");
  });

  it("минала собствена срещу предстояща чужда → предстоящата", () => {
    const list = [wedding(3, "2027-09-01"), wedding(4, "2025-05-01")];
    expect(pickWedding([me(3, "partner"), me(4, "owner")], list, NOW)?.wedding.id).toBe(3);
  });

  it("своята на другия от двойката е преди тази, в която човекът помага", () => {
    const list = [wedding(8, "2027-03-01"), wedding(9, "2027-09-01")];
    expect(pickWedding([me(8, "helper"), me(9, "partner")], list, NOW)?.wedding.id).toBe(9);
  });

  it("само минали → последната собствена", () => {
    const list = [wedding(5, "2024-05-01"), wedding(6, "2025-05-01"), wedding(7, "2025-06-01")];
    expect(pickWedding([me(5, "owner"), me(6, "owner"), me(7, "helper")], list, NOW)?.wedding.id).toBe(6);
  });

  it("днешната сватба още не е минала (по часа в България)", () => {
    expect(isActiveWedding({ date: "2026-12-28" }, NOW)).toBe(true);
    expect(isActiveWedding({ date: "2026-12-27" }, NOW)).toBe(false);
    expect(isActiveWedding({ date: null }, NOW)).toBe(true);
  });
});

describe("extraCreateVariant", () => {
  const base = { readOnly: false, passed: false, ownsAnActive: false };
  it("поканен в чужда предстояща сватба (кум, родител) без своя → може да започне своя", () => {
    expect(extraCreateVariant({ ...base, role: "helper" })).toBe("own");
  });
  it("партньорът в предстояща сватба и собственикът на предстояща — не", () => {
    expect(extraCreateVariant({ ...base, role: "partner" })).toBeNull();
    expect(extraCreateVariant({ ...base, role: "owner", ownsAnActive: true })).toBeNull();
    expect(extraCreateVariant({ ...base, role: "helper", ownsAnActive: true })).toBeNull();
  });
  it("показаната сватба е минала → нова", () => {
    expect(extraCreateVariant({ ...base, passed: true, role: "owner" })).toBe("passed");
    expect(extraCreateVariant({ ...base, passed: true, role: "partner" })).toBe("passed");
  });
  it("пробният профил — никога", () => {
    expect(extraCreateVariant({ ...base, readOnly: true, role: "helper" })).toBeNull();
    expect(extraCreateVariant({ ...base, readOnly: true, passed: true, role: "owner" })).toBeNull();
  });
});
