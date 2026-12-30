import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { City } from "@/lib/api/types";

import type { SetupFormState } from "./actions";

// Действието на сървъра е заменено: проверява се какво тръгва от формата при натисната стъпка.
const actions = vi.hoisted(() => ({ saveStepAction: vi.fn() }));
vi.mock("./actions", () => actions);
vi.mock("next/link", () => ({
  default: ({ children, ...rest }: React.ComponentProps<"a">) => <a {...rest}>{children}</a>,
}));

import { EMPTY_FIELDS } from "./answers";
import { StepForm } from "./StepForm";
import { StepTabs } from "./StepTabs";

let sent: FormData[] = [];
let answer: SetupFormState = {};

beforeEach(() => {
  sent = [];
  answer = {};
  actions.saveStepAction.mockImplementation(async (_previous: SetupFormState, data: FormData) => {
    sent.push(data);
    return answer;
  });
});

function show() {
  render(
    <>
      <StepTabs open="gosti" answered={[]} />
      <h1 id="question">?</h1>
      <StepForm
        step="gosti"
        initial={EMPTY_FIELDS}
        cities={[] as City[]}
        today="2026-12-29"
        fromReview={false}
        labelledBy="question"
      />
    </>,
  );
  fireEvent.change(screen.getByLabelText("до"), { target: { value: "90" } });
}

async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
  await waitFor(() => expect(sent).toHaveLength(1));
}

describe("стъпките над въпроса", () => {
  it("натисната стъпка праща написаното и себе си", async () => {
    show();
    await press("Кога");
    expect(Object.fromEntries(sent[0] as FormData)).toMatchObject({ step: "gosti", guests_to: "90", goto: "koga" });
  });

  it("„Напред“ не носи стъпка", async () => {
    show();
    await press("Напред");
    expect(sent[0]?.get("guests_to")).toBe("90");
    expect(sent[0]?.has("goto")).toBe(false);
  });

  it("при грешка написаното остава, грешката се вижда и фокусът е на полето", async () => {
    answer = { ok: false, message: "!", fieldErrors: { guests_to: "Грешка тук" }, fields: { ...EMPTY_FIELDS, guests_to: "90x" }, attempt: 1 };
    show();
    await press("Кога");
    expect(await screen.findByText("Грешка тук")).toBeInTheDocument();
    const field = screen.getByLabelText("до");
    expect(field).toHaveValue("90x");
    expect(field).toHaveFocus();
    expect(screen.getByRole("button", { name: "Гости" })).toHaveAttribute("aria-current", "step");
  });
});

describe("знакът при стъпката", () => {
  it("минало време носи „вече мина“, а не „има отговор“", () => {
    render(<StepTabs open="pregled" answered={["kade"]} passed={["koga"]} />);
    const when = screen.getByRole("link", { name: /Кога/ });
    expect(when).toHaveTextContent("(вече мина)");
    expect(when).not.toHaveTextContent("(има отговор)");
    expect(screen.getByRole("link", { name: /Къде/ })).toHaveTextContent("(има отговор)");
    expect(screen.getByRole("link", { name: /Гости/ })).not.toHaveTextContent("(");
  });
});
