// @vitest-environment node
// Обещанията за отговорите остават верни, откакто могат да се запазят в профил.
import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import { answers } from "@/i18n/bg/answers";

import { EMPTY_ANSWERS } from "./answers";
import { formValuesFromAnswers, weddingFromAnswers } from "./toWedding";

function texts(node: unknown): string[] {
  if (typeof node === "string") return [node];
  return Object.values(node as object).flatMap(texts);
}

describe("обещанията", () => {
  it.each(["setup.names.kept", "setup.keptLong", "setup.review.lead"] as const)("%s казва „докато не“", (key) => {
    expect(t(key)).toMatch(/докато не/i);
  });

  it("минал е само един ден или е започнал периодът: не казва, че е минало всичко", () => {
    const today = "2026-12-30";
    for (const when of [
      { kind: "dates", dates: ["2026-12-20", "2027-06-12"] },
      { kind: "period", from: "2026-12-20", to: "2027-01-20" },
    ] as const) {
      expect(weddingFromAnswers({ ...EMPTY_ANSWERS, when }, { today, citySlugs: null }).skipped).toEqual(["passed"]);
    }
    expect(t("answers.skipped.passed")).toContain("или част от него");
  });

  it("попълнената форма може да е с празен град или сезон: казва да се допълни", () => {
    const answers = { ...EMPTY_ANSWERS, city: "zatvoren", when: { kind: "seasons", seasons: ["summer"], year: null } } as const;
    expect(formValuesFromAnswers(answers, ["ruse"])).toMatchObject({ city: "", when: "seasons", season: "" });
    for (const key of ["offerText", "check"] as const) expect(t(`answers.wedding.${key}`)).toContain("допълнете каквото липсва");
  });

  it("името на платената сватба се сменя само от екипа: „всичко може да се смени“ не се казва", () => {
    for (const key of ["savedText", "changeInBasics"] as const) {
      expect(t(`answers.wedding.${key}`)).not.toMatch(/всичко|каквото искате/i);
    }
  });

  it("никой текст не обещава срок за изтриване и не показва вътрешни думи", () => {
    for (const text of texts(answers)) expect(text).not.toMatch(/\d+ дни|конфигуратор|роля|\b(MG|BE|FE)\b/i);
  });
});
