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
