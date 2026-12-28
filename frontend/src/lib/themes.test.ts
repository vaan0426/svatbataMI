import { describe, expect, it } from "vitest";

import type { AccountKind, AccountRole } from "@/lib/api/types";

import { themeFor, type ThemeSubject } from "./themes";

function person(
  user: { is_staff?: boolean; role?: AccountRole; account_kind?: AccountKind } = {},
  categories: string[] = [],
): ThemeSubject {
  return {
    user: { is_staff: false, role: "couple", account_kind: "personal", ...user },
    businesses: categories.map((category) => ({ category })),
  };
}

const firm = (role: AccountRole, categories: string[] = []) => person({ role, account_kind: "business" }, categories);

describe("темата на влезлия човек", () => {
  it("екипът: is_staff или роля admin — дори да има фирма", () => {
    expect(themeFor(person({ is_staff: true }))).toBe("team");
    expect(themeFor(person({ role: "admin" }))).toBe("team");
    expect(themeFor(person({ is_staff: true, account_kind: "business", role: "venue" }, ["venue"]))).toBe("team");
  });

  it("фирмата: по модула на вида на първата си фирма", () => {
    expect(themeFor(firm("venue", ["venue"]))).toBe("res");
    expect(themeFor(firm("vendor", ["photo", "venue"]))).toBe("fv");
    expect(themeFor(firm("vendor", ["video"]))).toBe("fv");
    expect(themeFor(firm("vendor", ["suit"]))).toBe("mag");
    expect(themeFor(firm("vendor", ["flowers"]))).toBe("pc");
    expect(themeFor(firm("vendor", ["cake"]))).toBe("ket");
    expect(themeFor(firm("agency", ["agency"]))).toBe("ag");
    expect(themeFor(firm("vendor", ["pyro"]))).toBe("ap");
  });

  it("профил с поне една фирма се брои за фирма, и да е личен", () => {
    expect(themeFor(person({}, ["catering"]))).toBe("ket");
  });

  it("вид без своя тема, „Други“ и непознат вид → firm", () => {
    expect(themeFor(firm("vendor", ["transport"]))).toBe("firm");
    expect(themeFor(firm("vendor", ["other"]))).toBe("firm");
    expect(themeFor(firm("venue", ["spaceship"]))).toBe("firm");
  });

  it("фирмен профил още без фирма: venue → res, agency → ag, иначе firm", () => {
    expect(themeFor(firm("venue"))).toBe("res");
    expect(themeFor(firm("agency"))).toBe("ag");
    expect(themeFor(firm("vendor"))).toBe("firm");
    expect(themeFor(firm(""))).toBe("firm");
  });

  it("двойките, помощниците и всички останали → couple", () => {
    expect(themeFor(person())).toBe("couple");
    expect(themeFor(person({ role: "" }))).toBe("couple");
    // Личен профил си остава личен, каквото и да е записаната роля.
    expect(themeFor(person({ role: "venue" }))).toBe("couple");
  });
});
