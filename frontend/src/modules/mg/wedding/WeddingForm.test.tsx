import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { FormState } from "@/lib/forms";

// Действията на сървъра са заменени: връщат същото като истинските (стойностите след запис).
const actions = vi.hoisted(() => ({
  sent: [] as Array<Record<string, string>>,
  createWeddingAction: vi.fn(),
  updateWeddingAction: vi.fn(),
}));
vi.mock("./actions", () => actions);

import { WeddingForm } from "./WeddingForm";

const CITIES = [
  { value: "sofia", label: "София" },
  { value: "plovdiv", label: "Пловдив" },
];

function record(_prev: FormState, data: FormData): FormState {
  const values: Record<string, string> = {};
  for (const [key, value] of data.entries()) values[key] = String(value);
  actions.sent.push(values);
  return { ok: true, message: t("wedding.edit.saved"), values };
}

async function submit() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: t("wedding.edit.submit") }));
  });
  await waitFor(() => expect(screen.getByText(t("wedding.edit.saved"))).toBeInTheDocument());
}

beforeEach(() => {
  actions.sent.length = 0;
  actions.updateWeddingAction.mockImplementation(async (prev: FormState, data: FormData) => record(prev, data));
});

describe("WeddingForm: две изпращания едно след друго", () => {
  it("сменен град и дата остават след „Запази“, второто „Запази“ праща същото", async () => {
    render(
      <WeddingForm
        mode="edit"
        weddingId={7}
        initial={{ title: "Елена и Георги", date: "2027-09-24", city: "sofia", expected_guests: "120" }}
        cityOptions={CITIES}
        showBudget={false}
      />,
    );
    const city = screen.getByLabelText(t("wedding.create.cityLabel")) as HTMLSelectElement;
    fireEvent.change(city, { target: { value: "plovdiv" } });
    fireEvent.change(screen.getByLabelText(t("wedding.create.dateLabel")), { target: { value: "2027-10-02" } });

    await submit();
    expect(actions.sent[0]).toMatchObject({ city: "plovdiv", date: "2027-10-02" });
    expect((screen.getByLabelText(t("wedding.create.cityLabel")) as HTMLSelectElement).value).toBe("plovdiv");
    expect((screen.getByLabelText(t("wedding.create.dateLabel")) as HTMLInputElement).value).toBe("2027-10-02");

    // Сменя само гостите — градът не трябва да се върне на София.
    const guests = screen.getByRole("group", { name: t("wedding.ranges.guestsLegend") });
    fireEvent.change(within(guests).getByLabelText(t("wedding.ranges.to")), { target: { value: "90" } });
    await submit();
    expect(actions.sent[1]).toMatchObject({ city: "plovdiv", date: "2027-10-02", expected_guests: "90" });
  });

  it("след запис бележката идва на екрана и взима фокуса — и при втори запис", async () => {
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    // Без списък с градове в формата има и друга бележка — фокусът е за тази от записа.
    render(
      <WeddingForm
        mode="edit"
        weddingId={7}
        initial={{ title: "Елена и Георги", expected_guests: "120" }}
        cityOptions={null}
        showBudget={false}
      />,
    );
    const note = () => screen.getByText(t("wedding.edit.saved")).closest('[role="status"]');

    await submit();
    await waitFor(() => expect(document.activeElement).toBe(note()));
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });

    screen.getByRole("button", { name: t("wedding.edit.submit") }).focus();
    await submit();
    await waitFor(() => expect(document.activeElement).toBe(note()));
    expect(scroll).toHaveBeenCalledTimes(2);
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  });

  it("град, който вече не е в списъка, остава избран и се праща обратно", async () => {
    render(
      <WeddingForm
        mode="edit"
        weddingId={7}
        initial={{ title: "Елена и Георги", city: "bansko", expected_guests: "50" }}
        cityOptions={CITIES}
        showBudget={false}
      />,
    );
    expect((screen.getByLabelText(t("wedding.create.cityLabel")) as HTMLSelectElement).value).toBe("bansko");
    await submit();
    expect(actions.sent[0]?.city).toBe("bansko");
  });
});
