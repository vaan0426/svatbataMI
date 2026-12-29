import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";

import type { SetupFormState } from "../../mg/setup/actions";

// Действието на сървъра е заменено: проверява се какво праща картата и как показва отказа.
const actions = vi.hoisted(() => ({ startSetupAction: vi.fn(), saveStepAction: vi.fn() }));
vi.mock("../../mg/setup/actions", () => actions);
vi.mock("next/link", () => ({
  default: ({ children, ...rest }: React.ComponentProps<"a">) => <a {...rest}>{children}</a>,
}));

import { SetupCard } from "./SetupCard";

const cities = [{ slug: "plovdiv", name: "Пловдив" }] as City[];
const show = () => render(<SetupCard cities={cities} today="2026-12-29" />);
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const group = (name: string) => within(screen.getByRole("group", { name }));

let sent: FormData[] = [];

beforeEach(() => {
  sent = [];
  actions.startSetupAction.mockImplementation(async (_previous: SetupFormState, data: FormData) => {
    sent.push(data);
    return { ok: true };
  });
});

async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
  await waitFor(() => expect(sent.length).toBeGreaterThan(0));
}

describe("SetupCard (пълната карта на посетителя)", () => {
  it.each([
    ["2026-12-29", ["2026", "2027", "2028", "2029"]],
    // Зимата на 2026 г. още тече.
    ["2027-01-15", ["2026", "2027", "2028", "2029", "2030"]],
    ["2027-03-01", ["2027", "2028", "2029", "2030"]],
  ])("годините за сезона на %s", (today, years) => {
    render(<SetupCard cities={cities} today={today} />);
    const options = within(field("Година")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Още не знаем", ...years]);
    expect(field("Година")).toHaveAccessibleDescription("Зимата започва през декември на избраната година.");
  });

  it("редът е като във въпросите: къде, бюджет, гости, кога; подробностите са веднага след „Кога“", () => {
    const { container } = show();
    const names = [...container.querySelectorAll("input, select")].map((item) => item.getAttribute("name"));
    expect([...new Set(names)]).toEqual([
      ...["city", "budget_from", "budget_to", "guests_from", "guests_to", "when"],
      ...["season", "year", "day", "period_from", "period_to", "category"],
    ]);
  });

  it("къде, бюджет, гости и кога с български етикети; без имена; един златен бутон", () => {
    const { container } = show();
    expect(screen.getByRole("form", { name: t("home.setup.title") })).toBeInTheDocument();
    expect(field("Къде ще е сватбата")).toHaveAccessibleDescription("Село или хижа? Изберете близък град.");
    expect(within(field("Кога")).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Още не знаем",
      "Знаем сезона",
      "Знаем датата",
      "Знаем периода",
    ]);
    for (const name of ["Гости, без вас двамата", "Бюджет в евро"]) {
      expect(group(name).getByLabelText("от")).toHaveAttribute("inputmode", "numeric");
      expect(group(name).getByLabelText("до")).not.toBeRequired();
    }
    expect(container.querySelectorAll('[name="day"]')).toHaveLength(3);
    expect(container.querySelector('[name="bride"], [name="groom"]')).toBeNull();
    expect(container.querySelectorAll(".bg-gold")).toHaveLength(1);
    expect(container.querySelector(".bg-main")).toBeNull();
    expect(screen.getByText("Сезонът, периодът и бюджетът още не отсяват фирмите.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Трябва ви само една фирма? Търсете направо" })).toHaveAttribute("href", "/tarsene");
    expect(screen.queryByText(/конфигуратор|регистр|профил/i)).not.toBeInTheDocument();
  });

  it("праща написаното; „Вижте всички въпроси“ казва накъде", async () => {
    show();
    fireEvent.change(field("Къде ще е сватбата"), { target: { value: "plovdiv" } });
    fireEvent.change(group("Гости, без вас двамата").getByLabelText("до"), { target: { value: "120" } });
    await press("Вижте ресторантите");
    expect(Object.fromEntries(sent[0] as unknown as Iterable<[string, string]>)).toMatchObject({
      city: "plovdiv",
      when: "unknown",
      guests_to: "120",
    });
    expect(sent[0]?.get("next")).toBeNull();
  });

  it("вторият бутон праща next=questions", async () => {
    show();
    await press("Вижте всички въпроси");
    expect(sent[0]?.get("next")).toBe("questions");
  });

  it("отказ: грешката е под полето и вързана с него, написаното остава, фокусът отива там", async () => {
    actions.startSetupAction.mockImplementation(async (_previous: SetupFormState, data: FormData) => {
      sent.push(data);
      return {
        ok: false,
        message: t("errors.checkFields"),
        fieldErrors: { guests_to: t("setup.errors.upsideDown") },
        fields: {
          city: "plovdiv",
          budget_from: "",
          budget_to: "",
          guests_from: "200",
          guests_to: "100",
          when: "period",
          date: "",
          day: [],
          period_from: "2027-05-01",
          period_to: "",
          month: "",
          season: [],
          year: "",
          bride: "",
          groom: "",
        },
        attempt: 1,
      };
    });
    show();
    await press("Вижте ресторантите");
    const to = group("Гости, без вас двамата").getByLabelText("до") as HTMLInputElement;
    expect(to.value).toBe("100");
    expect(to).toHaveAttribute("aria-invalid", "true");
    expect(to).toHaveAccessibleDescription(t("setup.errors.upsideDown"));
    expect(to).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent(t("errors.checkFields"));
    expect(field("Къде ще е сватбата").value).toBe("plovdiv");
    expect(field("Кога").value).toBe("period");
    expect(field("Най-ранен ден").value).toBe("2027-05-01");
  });

  it("мострата не изпраща и не води никъде", () => {
    const { container } = render(<SetupCard cities={cities} today="2026-12-29" sample={{ titleId: "mostra" }} />);
    expect(container.querySelectorAll("form, a, button[type='submit']")).toHaveLength(0);
    expect(screen.getByRole("group", { name: t("home.setup.title") })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3 })).toHaveAttribute("id", "mostra");
  });
});
