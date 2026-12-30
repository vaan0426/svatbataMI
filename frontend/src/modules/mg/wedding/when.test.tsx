import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { Wedding } from "@/lib/api/types";
import { formatDate, formatDayMonth, formatMoney } from "@/lib/format";
import { basicsChosenHref, basicsPath } from "@/lib/routes";

// „Кога“ с думи, четенето на полетата от „Основни данни“, отказите и „Избрахме дата“.

const navigation = vi.hoisted(() => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect:${to}`);
  }),
}));
vi.mock("next/navigation", () => navigation);
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const api = vi.hoisted(() => ({ createWedding: vi.fn(), updateWedding: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);

import { chooseDateAction } from "./actions";
import { ChooseDate } from "./ChooseDate";
import { whenFailureState } from "./failure";
import { parseWeddingForm, weddingFormValues } from "./form";
import {
  budgetText,
  guestsText,
  monthPassed,
  needsDay,
  weddingDaysLeft,
  whenForm,
  whenPassed,
  whenSentence,
  whenText,
} from "./when";
import { WhenFields } from "./WhenFields";
import { WhenSamples } from "./WhenSamples";

const NOTHING = {
  date: null,
  date_month_only: false,
  date_form: "",
  date_choices: [] as string[],
  date_from: null,
  date_to: null,
} satisfies Partial<Wedding>;

const MONTH = { ...NOTHING, date: "2099-06-30", date_month_only: true };
const DATES = { ...NOTHING, date_form: "dates" as const, date_choices: ["2099-06-12", "2099-06-19"] };

function formData(entries: Array<[string, string]>): FormData {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
}

function parsed(entries: Array<[string, string]>) {
  return parseWeddingForm(formData([["title", "А"], ...entries]));
}

function errorsOf(entries: Array<[string, string]>) {
  const result = parsed(entries);
  return result.ok ? {} : (result.state.fieldErrors ?? {});
}

describe("„кога“ с думи", () => {
  it.each([
    ["точна дата", { ...NOTHING, date: "2099-06-12" }, "exact", formatDate("2099-06-12")],
    ["само месец", MONTH, "month", "Юни 2099"],
    ["възможни дни", DATES, "dates", "12 или 19 юни 2099 г."],
    [
      "дни в два месеца и две години",
      { ...NOTHING, date_form: "dates" as const, date_choices: ["2098-12-30", "2099-01-02", "2099-02-06"] },
      "dates",
      "30 декември 2098 г., 2 януари или 6 февруари 2099 г.",
    ],
    [
      "период",
      { ...NOTHING, date_form: "period" as const, date_from: "2099-05-01", date_to: "2099-06-30" },
      "period",
      `Между 1 май и ${formatDate("2099-06-30")}`,
    ],
    [
      "сезони",
      { ...NOTHING, date_form: "seasons" as const, date_choices: ["2099-summer", "2099-autumn"] },
      "seasons",
      "Лято или есен 2099",
    ],
  ])("%s", (_name, wedding, form, text) => {
    expect(whenForm(wedding)).toBe(form);
    expect(whenText(wedding)?.replace(/\u00a0/g, " ")).toBe(text?.replace(/\u00a0/g, " "));
  });

  it("зимата е с двете си години, а всеки сезон — със своята", () => {
    const winter = { ...NOTHING, date_form: "seasons" as const, date_choices: ["2098-autumn", "2098-winter"] };
    expect(whenText(winter)).toBe("Есен 2098 или зима 2098/2099");
  });

  it("в бележка завършва с една точка", () => {
    expect(whenSentence(MONTH)).toBe("Юни 2099.");
    expect(whenSentence(DATES)).toBe("12 или 19 юни 2099\u00a0г.");
    expect(whenSentence(NOTHING)).toBe("");
  });

  it("оставащи дни има само до избран ден; последният ден на месеца не е такъв", () => {
    const now = new Date("2099-06-02T12:00:00Z");
    expect(weddingDaysLeft({ ...NOTHING, date: "2099-06-12" }, now)).toBe("остават 10 дни");
    for (const wedding of [MONTH, DATES, NOTHING]) expect(weddingDaysLeft(wedding, now)).toBeNull();
    expect(weddingDaysLeft(MONTH, new Date("2099-07-01T12:00:00Z"))).toBe("мина");
  });

  it("още нищо не е казано", () => {
    expect(whenForm(NOTHING)).toBe("unknown");
    expect(whenText(NOTHING)).toBeNull();
  });

  it("„изберете нови“ е само за вариантите, не за месеца и точната дата", () => {
    const now = new Date("2100-01-01T12:00:00Z");
    const exact = { ...NOTHING, date: "2099-06-12" };
    expect(whenPassed(MONTH, now)).toBe(false);
    expect(whenPassed({ ...DATES, date_to: "2099-06-19" }, now)).toBe(true);
    expect(whenPassed(exact, now)).toBe(false);
    expect(whenPassed({ ...DATES, date_to: "2099-06-19" }, new Date("2099-06-01T12:00:00Z"))).toBe(false);
  });

  it("минал месец е минала сватба — ден вече не се чака", () => {
    const after = new Date("2099-07-01T12:00:00Z");
    const during = new Date("2099-06-30T12:00:00Z");
    const days = { ...DATES, date_to: "2099-06-19" };
    expect(monthPassed(MONTH, after)).toBe(true);
    expect(monthPassed(MONTH, during)).toBe(false);
    expect(monthPassed({ ...NOTHING, date: "2099-06-12" }, after)).toBe(false);
    expect(needsDay(MONTH, during)).toBe(true);
    expect(needsDay(MONTH, after)).toBe(false);
    expect(needsDay(days, after)).toBe(true);
    expect(needsDay({ ...NOTHING, date: "2099-06-12" }, during)).toBe(false);
    expect(needsDay(NOTHING, during)).toBe(false);
  });

  it("гости и бюджет „от – до“; еднакво „от“ и „до“ е едно число", () => {
    expect(guestsText({ guests_from: 80, expected_guests: 120 })?.replace(/\u00a0/g, " ")).toBe("80 – 120 гости");
    expect(guestsText({ guests_from: 120, expected_guests: 120 })).toBe(guestsText({ expected_guests: 120 }));
    expect(guestsText({ guests_from: 80, expected_guests: 0 })).toBeNull();
    // И долното число е с разделени хиляди, както горното.
    expect(guestsText({ guests_from: 1000, expected_guests: 1200 })?.replace(/\u00a0/g, " ")).toBe("1 000 – 1 200 гости");
    expect(budgetText("18000.00", "18000.00")).toBe(formatMoney("18000.00"));
    expect(budgetText(null, "18000.00")).toBe(formatMoney("18000.00"));
    expect(budgetText("15000.00", "18000.00")).toContain("– ");
    expect(budgetText("15000.00", null)).toBeNull();
  });
});

describe("полетата от „Основни данни“", () => {
  it("точна дата", () => {
    const result = parsed([["when", "exact"], ["date", "2099-06-12"]]);
    expect(result.ok && result.input).toMatchObject({ date: "2099-06-12", date_month_only: false, date_form: "" });
  });

  it("само месец — праща се последният ден и знакът, че денят не е избран", () => {
    const result = parsed([["when", "month"], ["month", "2"], ["month_year", "2096"], ["date", "2099-01-01"]]);
    expect(result.ok && result.input).toMatchObject({ date: "2096-02-29", date_month_only: true, date_form: "" });
  });

  it("възможни дни: празните и повторените отпадат, редът е по дата", () => {
    const result = parsed([
      ["when", "dates"],
      ["date_choice", "2099-06-19"],
      ["date_choice", ""],
      ["date_choice", "2099-06-12"],
      ["date_choice", "2099-06-19"],
    ]);
    expect(result.ok && result.input).toMatchObject({
      date_form: "dates",
      date_choices: ["2099-06-12", "2099-06-19"],
    });
    expect(result.ok && result.input).not.toHaveProperty("date");
  });

  it("период и сезони", () => {
    const period = parsed([["when", "period"], ["date_from", "2099-05-01"], ["date_to", "2099-06-30"]]);
    expect(period.ok && period.input).toMatchObject({ date_form: "period", date_from: "2099-05-01", date_to: "2099-06-30" });
    const seasons = parsed([["when", "seasons"], ["season", "2099-summer"], ["season", "2099-winter"]]);
    expect(seasons.ok && seasons.input).toMatchObject({ date_form: "seasons", date_choices: ["2099-summer", "2099-winter"] });
  });

  it("„още не знаем“ изчиства всичко", () => {
    const result = parsed([["when", "unknown"], ["date", "2099-06-12"]]);
    expect(result.ok && result.input).toMatchObject({ date: null, date_form: "" });
  });

  it("грешките са при своето поле", () => {
    expect(errorsOf([["when", "exact"], ["date", ""]]).date).toBe(t("wedding.ranges.errors.dateNeeded"));
    expect(errorsOf([["when", "month"], ["month", ""], ["month_year", "2099"]]).month).toBe(
      t("wedding.ranges.errors.monthNeeded"),
    );
    expect(errorsOf([["when", "dates"], ["date_choice", "2099-06-12"]]).date_choices).toBe(
      t("wedding.ranges.errors.daysFew"),
    );
    const six = [1, 2, 3, 4, 5, 6].map((day): [string, string] => ["date_choice", `2099-06-0${day}`]);
    expect(errorsOf([["when", "dates"], ["date_choices_max", "5"], ...six]).date_choices).toBe(
      t("wedding.ranges.errors.daysMany", { max: 5 }),
    );
    expect(errorsOf([["when", "period"], ["date_from", "2099-06-30"], ["date_to", "2099-05-01"]]).date_to).toBe(
      t("wedding.ranges.errors.periodOrder"),
    );
    expect(errorsOf([["when", "seasons"]]).date_choices).toBe(t("wedding.ranges.errors.seasonNeeded"));
  });

  it("„до“ по-малко от „от“, „от“ без „до“", () => {
    expect(errorsOf([["guests_from", "150"], ["expected_guests", "120"]]).expected_guests).toBe(
      t("wedding.ranges.errors.guestsOrder"),
    );
    expect(errorsOf([["guests_from", "80"], ["expected_guests", ""]]).expected_guests).toBe(
      t("wedding.ranges.errors.guestsTo"),
    );
    expect(errorsOf([["budget_from", "20 000"], ["budget_total", "18000"]]).budget_total).toBe(
      t("wedding.ranges.errors.budgetOrder"),
    );
    expect(errorsOf([["budget_from", "20000"], ["budget_total", ""]]).budget_total).toBe(
      t("wedding.ranges.errors.budgetTo"),
    );
  });

  it("записаната сватба се връща в полетата на своя вид", () => {
    const wedding = { id: 1, title: "А", city: null, expected_guests: 0 } as Wedding;
    expect(weddingFormValues({ ...wedding, ...MONTH })).toMatchObject({
      when: "month",
      date: "",
      month: "6",
      month_year: "2099",
    });
    expect(weddingFormValues({ ...wedding, ...DATES })).toMatchObject({
      when: "dates",
      date_choice_1: "2099-06-12",
      date_choice_2: "2099-06-19",
    });
  });
});

describe("отказ на сървъра при „кога“", () => {
  const refused = (fieldErrors: Record<string, string>) => ({ ok: false, message: "х", fieldErrors });

  it("грешка за датата отива при видимото поле", () => {
    // При месец сървърът отказва датата само когато месецът е минал.
    expect(whenFailureState(refused({ date: "а" }), "month").fieldErrors).toEqual({
      month: t("wedding.ranges.errors.monthPassed"),
    });
    expect(whenFailureState(refused({ date: "а" }), "dates").fieldErrors).toEqual({
      date_form: t("wedding.ranges.errors.paidNeedsDay"),
    });
    expect(whenFailureState(refused({ date: "а" }), "exact").fieldErrors).toEqual({ date: "а" });
  });
});

describe("грешката на група полета е вързана с тях", () => {
  const fields = (when: string, errors: Record<string, string> = {}) =>
    render(<WhenFields value={(field) => (field === "when" ? when : "")} errors={errors} maxDays={5} today="2099-01-01" />);
  const describedBy = (element: HTMLElement) =>
    (element.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent)
      .join(" | ");

  it.each([
    ["dates", "wedding.ranges.when.kinds.dates", () => t("wedding.ranges.when.daysHint", { max: 5 })],
    ["seasons", "wedding.ranges.when.kinds.seasons", () => t("wedding.ranges.when.seasonsHint", { max: 4 })],
  ] as const)("%s: групата чете подсказката и грешката, полетата — грешката", (when, legend, hint) => {
    fields(when, { date_choices: "Грешка." });
    const group = screen.getByRole("group", { name: t(legend) });
    expect(describedBy(group)).toBe(`${hint()} | Грешка.`);
    const inputs = [...group.querySelectorAll<HTMLInputElement>(`input[type=${when === "seasons" ? "checkbox" : "date"}]`)];
    expect(inputs.length).toBeGreaterThan(1);
    for (const input of inputs) {
      expect(describedBy(input)).toBe("Грешка.");
      if (when === "seasons") expect(input).toHaveAttribute("data-invalid");
      else expect(input).toHaveAttribute("aria-invalid", "true");
    }
  });

  it("без грешка — само подсказката", () => {
    fields("dates");
    const group = screen.getByRole("group", { name: t("wedding.ranges.when.kinds.dates") });
    expect(describedBy(group)).toBe(t("wedding.ranges.when.daysHint", { max: 5 }));
    const day = screen.getByLabelText(t("wedding.ranges.when.day", { number: 1 }));
    expect(day).not.toHaveAttribute("aria-describedby");
    expect(day).not.toHaveAttribute("aria-invalid");
  });
});

describe("„Избрахме дата“", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    session.getSession.mockResolvedValue({ kind: "personal" });
    session.getAccessToken.mockResolvedValue("at");
    api.updateWedding.mockResolvedValue({ ok: true, data: { updated_at: "2099-01-01T00:00:00Z" } });
  });

  it("бутон за всеки ден, който не е минал", () => {
    render(<ChooseDate weddingId={7} days={["2000-01-01", "2099-06-12"]} today="2026-01-01" />);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveTextContent(formatDayMonth("2099-06-12") ?? "");
    expect(buttons[0]).toHaveAttribute("value", "2099-06-12");
  });

  it("без възможни дни — поле за деня", () => {
    render(<ChooseDate weddingId={7} days={[]} today="2026-01-01" />);
    expect(screen.getByLabelText(t("wedding.ranges.chosen.dateLabel"))).toHaveAttribute("min", "2026-01-01");
    expect(screen.getByRole("button", { name: t("wedding.ranges.chosen.submit") })).toBeInTheDocument();
  });

  it("записва един ден и отваря страницата наново", async () => {
    await expect(chooseDateAction({ ok: false }, formData([["id", "7"], ["date", "2099-06-12"]]))).rejects.toThrow(
      `redirect:${basicsChosenHref(Date.parse("2099-01-01T00:00:00Z"))}`,
    );
    expect(api.updateWedding).toHaveBeenCalledWith("at", 7, {
      date: "2099-06-12",
      date_form: "",
      date_month_only: false,
    });
    expect(cache.refresh).toHaveBeenCalled();
    expect(basicsChosenHref(5).startsWith(`${basicsPath}?`)).toBe(true);
  });

  it.each([
    ["", "wedding.ranges.chosen.required"],
    ["2000-01-01", "wedding.ranges.chosen.past"],
    ["днес", "wedding.fields.dateInvalid"],
  ] as const)("ден „%s“ се отказва, преди да питаме сървъра", async (date, key) => {
    const state = await chooseDateAction({ ok: false }, formData([["id", "7"], ["date", date]]));
    expect(state.fieldErrors?.date).toBe(t(key));
    expect(api.updateWedding).not.toHaveBeenCalled();
  });
});

describe("примерите на „Визия“", () => {
  it("всеки вид „кога“ е показан и е отбелязан като пример", () => {
    render(<WhenSamples />);
    expect(screen.getByText(t("wedding.ranges.samples.mark"))).toBeInTheDocument();
    const terms = screen.getAllByRole("term").map((term) => term.textContent);
    for (const kind of ["exact", "month", "dates", "period", "seasons", "unknown"] as const) {
      expect(terms).toContain(t(`wedding.ranges.when.kinds.${kind}`));
    }
    const month = screen.getByText(t("wedding.ranges.when.kinds.month")).parentElement as HTMLElement;
    expect(within(month).getByText("Юни 2028")).toBeInTheDocument();
  });
});
