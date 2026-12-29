import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { FormState } from "@/lib/forms";

vi.mock("../map/maplibre", () => import("@/test/streetMap"));
const actions = vi.hoisted(() => ({
  savePlaceAction: vi.fn<(prev: unknown, data: FormData) => Promise<unknown>>(),
  saveDetailsAction: vi.fn(),
}));
vi.mock("./actions", () => actions);

import { fake } from "@/test/streetMap";

import { PlaceForm } from "./PageForms";

// Точката на картата във формата „Име и място“: какво тръгва към сървъра и какво се вижда после.

const SOFIA = { slug: "sofia", name: "София", latitude: 42.6977, longitude: 23.3219 };
const VARNA = { slug: "varna", name: "Варна", latitude: 43.2141, longitude: 27.9147 };
const PIN = {
  styleUrl: "https://tiles.example.org/styles/test",
  latitude: null as number | null,
  longitude: null as number | null,
  source: "" as const,
  byAddress: true,
};
const INITIAL = { name: "Зала Липа", city: "sofia", address: "ул. Липа 1" };

async function show(pin: Partial<typeof PIN> = {}) {
  render(<PlaceForm firm={5} initial={INITIAL} cities={[SOFIA, VARNA]} venue approved={false} pin={{ ...PIN, ...pin }} />);
  await act(() => vi.dynamicImportSettled());
  await waitFor(() => expect(document.querySelector("[data-map-stage]")).toHaveAttribute("data-map-state", "ready"));
  return userEvent.setup();
}

const save = () => screen.getByRole("button", { name: t("firmPage.page.place.submit") });
const sent = () => Object.fromEntries(actions.savePlaceAction.mock.calls.at(-1)![1]);
const says = (text: string) => expect(document.querySelector("fieldset [role=status]")).toHaveTextContent(text);

beforeEach(() => {
  fake.reset();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
  actions.savePlaceAction.mockReset();
});

describe("точката на картата във формата на фирмата", () => {
  it("полето стои под адреса, в същата форма, и праща и двете числа заедно с името", async () => {
    actions.savePlaceAction.mockResolvedValue({ ok: true, message: "Запазено.", values: INITIAL } satisfies FormState);
    const user = await show();
    const address = screen.getByLabelText(t("firmPage.page.place.address"));
    const field = screen.getByRole("group", { name: t("map.picker.title") });
    expect(address.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(field.closest("form")).toBe(address.closest("form"));
    act(() => fake.map.click(undefined, [23.4, 42.7]));
    await user.click(save());
    expect(sent()).toMatchObject({ firm: "5", ...INITIAL, latitude: "42.7", longitude: "23.4" });
  });

  it("отказът на сървъра се чете до точката, фокусът отива при него, а точката остава", async () => {
    const error = t("errors.placeTooFar");
    actions.savePlaceAction.mockResolvedValue({ ok: false, message: t("errors.checkFields"), fieldErrors: { latitude: error }, values: INITIAL });
    const user = await show();
    act(() => fake.map.click(undefined, [24.75, 42.15]));
    await user.click(save());
    const said = await screen.findByText(error);
    expect(said.closest("fieldset")).toBe(screen.getByRole("group", { name: t("map.picker.title") }));
    await waitFor(() => expect(said).toHaveFocus());
    await user.click(save());
    expect(sent()).toMatchObject({ latitude: "42.15", longitude: "24.75" });
  });

  it("друг град в същата форма: картата отива край него", async () => {
    const user = await show({ latitude: 42.69, longitude: 23.31 });
    expect(fake.map.center).toEqual([23.31, 42.69]);
    await user.selectOptions(screen.getByLabelText(new RegExp(`^${t("firmPage.page.place.city")}`)), "varna");
    expect(fake.map.center).toEqual([27.9147, 43.2141]);
    says(t("map.picker.townChanged"));
  });

  it("поставена и махната точка: след записа не се говори за нещо, което вече е записано", async () => {
    actions.savePlaceAction.mockResolvedValue({ ok: true, message: "Запазено.", values: INITIAL });
    const user = await show();
    act(() => fake.map.click(undefined, [23.4, 42.7]));
    await user.click(screen.getByRole("button", { name: t("map.picker.remove") }));
    says(t("map.picker.removed"));
    await user.click(save());
    await screen.findByText("Запазено.");
    says(t("map.picker.bySource.none"));
    expect(sent()).toMatchObject({ latitude: "", longitude: "" });
  });
});
