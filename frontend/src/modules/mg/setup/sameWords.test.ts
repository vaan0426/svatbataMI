// @vitest-environment node
// Въпросите без регистрация (/zapochnete) и „Основни данни“ питат едно и също: еднакви думи,
// еднакъв ред. Поканата на началната страница не пита нищо; четирите думи под иконите ѝ са
// setup.rows и ги пази be/home/StartBlock.test.tsx.
import { describe, expect, it } from "vitest";

import { dictionary, t } from "@/i18n";
import { SETUP_STEPS } from "@/lib/routes";

import { guestsText as weddingGuests, WHEN_FORMS, whenText as weddingWhen, type WhenForm } from "../wedding/when";

import { EMPTY_ANSWERS, WHEN_KINDS, type SetupWhen, type WhenKind } from "./answers";
import { guestsText, whenText } from "./summary";

const { setup, wedding } = dictionary;

describe("настройката и „Основни данни“", () => {
  it("редовете са със същите имена и в същия ред; празното се казва еднакво", () => {
    const { name, ...rows } = wedding.basics.rows;
    expect(name).toBe("Име на сватбата");
    const { imena, ...asked } = setup.rows;
    expect(imena).toBe("Имена");
    expect(Object.values(rows)).toEqual(Object.values(asked));
    expect(Object.keys(asked)).toEqual(SETUP_STEPS.filter((step) => step !== "imena" && step !== "pregled"));
    expect(wedding.basics.notSaid).toBe(setup.review.notSet);
  });

  it("въпросите за бюджета, гостите и датата са същите", () => {
    expect(wedding.ranges.budgetLegend).toBe(setup.questions.byudzhet);
    expect(wedding.ranges.guestsLegend).toBe(setup.questions.gosti);
    expect(wedding.ranges.when.legend).toBe(setup.questions.koga);
  });

  it("видовете „кога“ са същите шест, в същия ред, и полетата им се казват еднакво", () => {
    const inWedding = (kind: WhenKind): WhenForm => (kind === "date" ? "exact" : kind);
    expect(WHEN_KINDS.map(inWedding)).toEqual([...WHEN_FORMS]);
    for (const kind of WHEN_KINDS) {
      expect(t(`wedding.ranges.when.kinds.${inWedding(kind)}`), kind).toBe(t(`setup.when.kinds.${kind}`));
    }
    for (const field of ["day", "periodFrom", "periodTo", "month"] as const) {
      expect(wedding.ranges.when[field], field).toBe(setup.when[field]);
    }
  });

  it("възможните дати са поне две — и в двете подсказки", () => {
    expect(setup.when.daysHint).toMatch(/^Напишете поне две дати/);
    expect(wedding.ranges.when.daysHint).toMatch(/^Напишете поне две дати/);
    // Една дата въпросът приема, но като точна; „Нова сватба“ праща към „Точна дата“.
    expect(setup.when.daysHint).toContain("Ако е само една, я записваме като точна дата.");
    expect(wedding.ranges.errors.daysFew).toContain("За една изберете „Точна дата“.");
  });

  it("гостите „от – до“ се пишат еднакво, и над хиляда", () => {
    for (const [from, to] of [[80, 120], [999, 1000], [1000, 1200]] as const) {
      const words = guestsText({ ...EMPTY_ANSWERS, guestsFrom: from, guestsTo: to });
      expect(words, `${from}–${to}`).toBe(weddingGuests({ guests_from: from, expected_guests: to }));
    }
  });

  it("отговорът се чете както записаната сватба", () => {
    const nothing = { date: null, date_month_only: false };
    const pairs: Array<[SetupWhen, Parameters<typeof weddingWhen>[0]]> = [
      [{ kind: "month", month: "2099-02" }, { date: "2099-02-28", date_month_only: true }],
      [
        { kind: "seasons", seasons: ["autumn", "winter"], year: 2099 },
        { ...nothing, date_form: "seasons", date_choices: ["2099-autumn", "2099-winter"] },
      ],
      [
        { kind: "period", from: "2099-06-01", to: "2099-06-20" },
        { ...nothing, date_form: "period", date_from: "2099-06-01", date_to: "2099-06-20" },
      ],
    ];
    for (const [when, saved] of pairs) {
      const words = whenText({ ...EMPTY_ANSWERS, when }, "2026-12-29");
      expect(words).toBe(weddingWhen(saved));
      expect(words).toMatch(/2099/);
    }
  });
});
