import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { FormState } from "@/lib/forms";

const actions = vi.hoisted(() => ({
  sent: [] as Array<Record<string, string>>,
  updateProfileAction: vi.fn(),
  signOutEverywhereFormAction: vi.fn(),
}));
vi.mock("./actions", () => actions);

import { languageOptions } from "./form";
import { ProfileForm } from "./ProfileForm";

beforeEach(() => {
  actions.sent.length = 0;
  // Като истинското действие: след запис връща стойностите, дошли от сървъра.
  actions.updateProfileAction.mockImplementation(async (_prev: FormState, data: FormData): Promise<FormState> => {
    const values: Record<string, string> = {};
    for (const [key, value] of data.entries()) values[key] = String(value);
    actions.sent.push(values);
    return { ok: true, message: t("profile.form.saved"), values };
  });
});

async function submit() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: t("profile.form.submit") }));
  });
  await waitFor(() => expect(screen.getByText(t("profile.form.saved"))).toBeInTheDocument());
}

describe("ProfileForm: две изпращания едно след друго", () => {
  it("смененият език остава избран и второто „Запази“ не го връща", async () => {
    render(
      <ProfileForm
        initial={{ first_name: "Елена", last_name: "", phone: "", language: "bg" }}
        languages={languageOptions("bg")}
      />,
    );
    fireEvent.change(screen.getByLabelText(t("profile.form.language")), { target: { value: "en" } });
    await submit();
    expect(actions.sent[0]?.language).toBe("en");
    expect((screen.getByLabelText(t("profile.form.language")) as HTMLSelectElement).value).toBe("en");

    fireEvent.change(screen.getByLabelText(t("profile.form.phone")), { target: { value: "0888 123 456" } });
    await submit();
    expect(actions.sent[1]).toMatchObject({ language: "en", phone: "0888 123 456" });
  });
});

describe("ProfileForm: езикът и грешките", () => {
  it("езикът има точно два избора — „Български“ и „English“; без език е избран българският", () => {
    render(<ProfileForm initial={{ first_name: "", last_name: "", phone: "", language: "" }} languages={languageOptions("")} />);
    const select = screen.getByLabelText(t("profile.form.language")) as HTMLSelectElement;
    expect([...select.options].map((option) => option.textContent)).toEqual(["Български", "English"]);
    expect(select.value).toBe("bg");
    expect(screen.getByText("Езикът на писмата, които ви изпращаме.")).toBeInTheDocument();
  });

  it("отказ за телефона → фокусът е на полето за телефон", async () => {
    actions.updateProfileAction.mockImplementation(async () => ({
      ok: false,
      message: t("errors.checkFields"),
      fieldErrors: { phone: t("errors.fields.phone") },
    }));
    render(<ProfileForm initial={{ first_name: "", last_name: "", phone: "", language: "bg" }} languages={languageOptions("bg")} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Запазете промените" }));
    });
    await waitFor(() => expect(screen.getByLabelText(t("profile.form.phone"))).toHaveFocus());
  });
});
