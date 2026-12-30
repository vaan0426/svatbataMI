import { readFileSync } from "node:fs";
import path from "node:path";

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

import type { SetupFormState } from "./actions";

// Действието на сървъра е заменено: проверява се как въпросът показва отказа.
const actions = vi.hoisted(() => ({ saveStepAction: vi.fn() }));
vi.mock("./actions", () => actions);
vi.mock("next/link", () => ({
  default: ({ children, ...rest }: React.ComponentProps<"a">) => <a {...rest}>{children}</a>,
}));

import { EMPTY_FIELDS } from "./answers";
import { StepForm, type QuestionStep } from "./StepForm";

const show = (step: QuestionStep, today = "2026-12-29") =>
  render(<StepForm step={step} initial={EMPTY_FIELDS} cities={[]} today={today} fromReview={false} labelledBy="vapros" />);
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("StepForm (един въпрос)", () => {
  it.each([
    ["2026-12-29", ["2026", "2027", "2028", "2029"]],
    // Зимата на 2026 г. още тече.
    ["2027-01-15", ["2026", "2027", "2028", "2029", "2030"]],
    ["2027-03-01", ["2027", "2028", "2029", "2030"]],
  ])("годините за сезона на %s", (today, years) => {
    show("koga", today);
    const options = within(field("Година")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Още не знаем", ...years]);
    expect(field("Година")).toHaveAccessibleDescription("Зимата започва през декември на избраната година.");
  });

  it("записан минал месец и минала година се виждат в списъците си, а не като празно поле", () => {
    const initial = { ...EMPTY_FIELDS, when: "month", month: "2025-05", year: "2024" };
    render(<StepForm step="koga" initial={initial} cities={[]} today="2026-12-29" fromReview={false} labelledBy="vapros" />);
    expect(field("Месец").value).toBe("2025-05");
    expect(field("Година").value).toBe("2024");
  });

  // Кой блок под „Кога“ се вижда, решава само globals.css — пробата държи правилата вързани за
  // изборите, които въпросът наистина показва.
  it("под „Кога“ всеки избор с подробности има своето правило в globals.css и нищо излишно", () => {
    const { container } = show("koga");
    const css = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
    const kinds = [...container.querySelectorAll("[data-when] [data-when-detail]")].map(
      (block) => block.getAttribute("data-when-detail") as string,
    );
    expect(kinds).toEqual(["seasons", "date", "dates", "period", "month"]);
    for (const kind of kinds) {
      expect(container.querySelector(`[data-when] input[type="radio"][name="when"][value="${kind}"]`)).not.toBeNull();
      expect(css).toContain(`[data-when]:has([name="when"][value="${kind}"]:checked) [data-when-detail="${kind}"]`);
    }
    // Падащ списък за „кога“ вече няма никъде.
    expect(css).not.toContain('[name="when"] option');
  });

  // „Назад“ и „Пропуснете“ записват: бутони на същата форма са, а не връзки (решение на собственика).
  it.each([
    ["kade", null, "byudzhet"],
    ["byudzhet", "kade", "gosti"],
    ["gosti", "byudzhet", "koga"],
    ["koga", "gosti", "imena"],
    ["imena", "koga", "pregled"],
  ] as const)("%s: „Назад“ и „Пропуснете“ изпращат формата с накъде да се отиде", (step, back, skip) => {
    const { container } = show(step);
    const form = container.querySelector("form") as HTMLFormElement;
    expect(screen.queryByRole("link")).toBeNull();
    for (const [name, to] of [
      ["Назад", back],
      ["Пропуснете", skip],
    ] as const) {
      const button = screen.queryByRole("button", { name }) as HTMLButtonElement | null;
      if (to === null) {
        expect(button).toBeNull();
        continue;
      }
      expect(button).toHaveAttribute("type", "submit");
      expect(button).toHaveAttribute("name", "goto");
      expect(button).toHaveAttribute("value", to);
      expect(button?.form).toBe(form);
    }
    // Редът за клавиатурата и Enter: „Напред“ е първият бутон и не казва накъде.
    const buttons = [...form.querySelectorAll<HTMLButtonElement>('button[type="submit"]')];
    expect(buttons.map((button) => button.textContent)).toEqual(["Напред", ...(back ? ["Назад"] : []), "Пропуснете"]);
    expect(buttons[0]).not.toHaveAttribute("name");
  });

  it.each([
    ["Назад", "byudzhet"],
    ["Пропуснете", "koga"],
  ])("„%s“ праща написаното заедно с накъде; при грешка човекът остава на въпроса", async (name, to) => {
    actions.saveStepAction.mockImplementation(
      async (): Promise<SetupFormState> => ({
        ok: false,
        message: t("errors.checkFields"),
        fieldErrors: { guests_to: t("setup.errors.upsideDown") },
        fields: { ...EMPTY_FIELDS, guests_from: "150", guests_to: "100" },
        attempt: 1,
      }),
    );
    show("gosti");
    fireEvent.change(field("от"), { target: { value: "150" } });
    fireEvent.change(field("до"), { target: { value: "100" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name }));
    });
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(t("errors.checkFields")));
    const sent = actions.saveStepAction.mock.calls[0]?.[1] as FormData;
    expect(Object.fromEntries(sent)).toEqual({ step: "gosti", guests_from: "150", guests_to: "100", goto: to });
    expect(field("до")).toHaveFocus();
    expect(field("до").value).toBe("100");
  });

  // Недописаната дата браузърът праща празна: без тази проверка записаната дата изчезва мълчаливо.
  describe("недописана дата", () => {
    const halfType = (input: HTMLInputElement, bad = true) =>
      Object.defineProperty(input, "validity", { configurable: true, value: { badInput: bad } });
    const press = (name: string) =>
      act(async () => {
        fireEvent.click(screen.getByRole("button", { name }));
      });
    const choose = (container: HTMLElement, kind: string) =>
      fireEvent.click(container.querySelector(`input[name="when"][value="${kind}"]`) as HTMLInputElement);

    beforeEach(() => {
      actions.saveStepAction.mockResolvedValue({});
    });

    it.each(["Напред", "Назад", "Пропуснете"])("„%s“ не изпраща: грешката е под полето и фокусът е там", async (name) => {
      const { container } = show("koga");
      choose(container, "date");
      halfType(field("Дата"));
      await press(name);
      expect(actions.saveStepAction).not.toHaveBeenCalled();
      expect(field("Дата")).toHaveFocus();
      expect(field("Дата")).toHaveAccessibleDescription(t("setup.errors.date"));
      expect(field("Дата")).toHaveAttribute("aria-invalid", "true");

      // Дописана: формата тръгва и грешката я няма.
      halfType(field("Дата"), false);
      await press(name);
      expect(actions.saveStepAction).toHaveBeenCalledTimes(1);
      expect(field("Дата")).not.toHaveAttribute("aria-invalid");
    });

    it.each([
      ["dates", t("setup.when.day", { number: 2 })],
      ["period", t("setup.when.periodTo")],
    ])("%s: грешката е при недописаното поле", async (kind, label) => {
      const { container } = show("koga");
      choose(container, kind);
      halfType(field(label));
      await press("Напред");
      expect(actions.saveStepAction).not.toHaveBeenCalled();
      expect(field(label)).toHaveFocus();
      expect(field(label)).toHaveAccessibleDescription(t("setup.errors.date"));
      expect(container.querySelectorAll('[aria-invalid="true"]')).toHaveLength(1);
    });

    it("поле от неизбран вариант не спира формата", async () => {
      const { container } = show("koga");
      choose(container, "month");
      halfType(field("Дата"));
      await press("Напред");
      expect(actions.saveStepAction).toHaveBeenCalledTimes(1);
    });
  });

  it("отворен от прегледа: „Запазете“ записва, а „Към прегледа“ остава връзка без запис", () => {
    render(<StepForm step="gosti" initial={EMPTY_FIELDS} cities={[]} today="2026-12-29" fromReview labelledBy="vapros" />);
    expect(screen.getByRole("button", { name: "Запазете" })).not.toHaveAttribute("name");
    expect(screen.getByRole("link", { name: "Към прегледа" })).toHaveAttribute("href", "/zapochnete?stapka=pregled");
    expect(screen.queryByRole("button", { name: "Назад" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Пропуснете" })).toBeNull();
  });

  it("отказ: грешката е под полето и вързана с него, написаното остава, фокусът отива там", async () => {
    actions.saveStepAction.mockImplementation(
      async (): Promise<SetupFormState> => ({
        ok: false,
        message: t("errors.checkFields"),
        fieldErrors: { guests_to: t("setup.errors.upsideDown") },
        fields: { ...EMPTY_FIELDS, guests_from: "200", guests_to: "100" },
        attempt: 1,
      }),
    );
    show("gosti");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Напред" }));
    });
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(t("errors.checkFields")));
    expect(field("до").value).toBe("100");
    expect(field("от").value).toBe("200");
    expect(field("до")).toHaveAttribute("aria-invalid", "true");
    expect(field("до")).toHaveAccessibleDescription(t("setup.errors.upsideDown"));
    expect(field("до")).toHaveFocus();
  });
});
