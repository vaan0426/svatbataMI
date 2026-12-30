// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { City } from "@/lib/api/types";

import { EMPTY_ANSWERS, isPastWhen, seasonEnd, type SetupAnswers, type SetupWhen } from "./answers";
import { budgetText, cityText, guestsText, namesText, whenText } from "./summary";

const answers = (part: Partial<SetupAnswers>): SetupAnswers => ({ ...EMPTY_ANSWERS, ...part });
const plain = (value: string | null) => value?.replace(/\u00a0/g, " ") ?? null;
const today = "2026-12-29";

describe("отговорите с думи", () => {
  it("бюджет и гости „от – до“, само „до“ и само „от“", () => {
    expect(plain(budgetText(answers({ budgetFrom: 10000, budgetTo: 15000 })))).toBe("10 000 – 15 000 €");
    expect(plain(budgetText(answers({ budgetTo: 15000 })))).toBe("до 15 000 €");
    expect(budgetText(answers({}))).toBeNull();
    expect(guestsText(answers({ guestsFrom: 80 }))).toBe("от 80 гости");
    expect(guestsText(answers({ guestsFrom: 80, guestsTo: 80 }))).toBe("80 гости");
    expect(guestsText(answers({ guestsFrom: 1, guestsTo: 1 }))).toBe("1 гост");
    expect(guestsText(answers({ guestsTo: 1 }))).toBe("до 1 гост");
    expect(guestsText(answers({ guestsFrom: 1 }))).toBe("от 1 гост");
    expect(plain(guestsText(answers({ guestsFrom: 1, guestsTo: 120 })))).toBe("1 – 120 гости");
  });

  it.each<[SetupWhen, string | null]>([
    [{ kind: "unknown" }, null],
    [{ kind: "date", date: "2027-06-12" }, "12 юни 2027 г."],
    [{ kind: "dates", dates: ["2027-06-12", "2027-06-19", "2027-06-26"] }, "12, 19 или 26 юни 2027 г."],
    [{ kind: "period", from: "2027-05-01", to: "2027-06-30" }, "Между 1 май и 30 юни 2027 г."],
    [{ kind: "month", month: "2027-06" }, "Юни 2027"],
    [{ kind: "seasons", seasons: ["summer", "autumn"], year: 2027 }, "Лято или есен 2027"],
    [{ kind: "seasons", seasons: ["spring"], year: null }, "Пролет (годината още не е ясна)"],
    [{ kind: "date", date: "2026-06-12" }, "12 юни 2026 г. (вече мина)"],
    [{ kind: "month", month: "2026-12" }, "Декември 2026"],
    // Зимата минава в следващата година — пише се с двете.
    [{ kind: "seasons", seasons: ["winter"], year: 2026 }, "Зима 2026/2027"],
    [{ kind: "seasons", seasons: ["winter"], year: 2027 }, "Зима 2027/2028"],
    [{ kind: "seasons", seasons: ["summer", "winter"], year: 2027 }, "Лято 2027 или зима 2027/2028"],
    [{ kind: "seasons", seasons: ["spring", "autumn", "winter"], year: 2027 }, "Пролет, есен 2027 или зима 2027/2028"],
    [{ kind: "seasons", seasons: ["winter"], year: null }, "Зима (годината още не е ясна)"],
  ])("кога: %o", (when, words) => {
    expect(plain(whenText(answers({ when }), today))).toBe(words);
  });

  it("зимата свършва в края на февруари на следващата година", () => {
    expect(seasonEnd("winter", 2026)).toBe("2027-02-28");
    expect(seasonEnd("winter", 2027)).toBe("2028-02-29");
  });

  it("град и имена", () => {
    const cities = [{ slug: "sofia", name: "София" }] as City[];
    expect(cityText(answers({ city: "sofia" }), cities)).toBe("София");
    expect(cityText(answers({ city: "sofia" }), null)).toBe("Избран град");
    expect(cityText(answers({}), cities)).toBeNull();
    expect(namesText(answers({ bride: "Елена", groom: "Георги" }))).toBe("Елена и Георги");
    expect(namesText(answers({ groom: "Георги" }))).toBe("Георги");
    expect(namesText(answers({}))).toBeNull();
  });
});

describe("минало време: прегледът и редът със стъпките са по едно правило", () => {
  const past: SetupAnswers["when"][] = [
    { kind: "date", date: "2020-05-01" },
    { kind: "dates", dates: ["2020-05-01", "2020-05-02"] },
    { kind: "period", from: "2020-05-01", to: "2020-05-20" },
    { kind: "month", month: "2020-05" },
    { kind: "seasons", seasons: ["summer"], year: 2020 },
  ];
  const ahead: SetupAnswers["when"][] = [
    { kind: "date", date: "2099-05-01" },
    { kind: "dates", dates: ["2020-05-01", "2099-05-01"] },
    { kind: "period", from: "2020-05-01", to: "2099-05-20" },
    { kind: "month", month: "2099-05" },
    { kind: "seasons", seasons: ["summer"], year: null },
  ];
  it("прегледът пише „вече мина“ точно когато isPastWhen го казва", () => {
    for (const [list, gone] of [
      [past, true],
      [ahead, false],
    ] as const) {
      for (const when of list) {
        expect(isPastWhen(when, "2026-12-30"), when.kind).toBe(gone);
        const words = whenText({ ...EMPTY_ANSWERS, when }, "2026-12-30") ?? "";
        expect(words.includes("вече мина"), when.kind).toBe(gone);
      }
    }
  });
});
