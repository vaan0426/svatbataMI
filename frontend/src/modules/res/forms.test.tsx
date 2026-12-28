import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { FormState } from "@/lib/forms";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const actions = vi.hoisted(() => ({
  createHallAction: vi.fn(),
  updateHallAction: vi.fn(),
  createTableAction: vi.fn(),
  updateTableAction: vi.fn(),
  createLayoutAction: vi.fn(),
  updateLayoutAction: vi.fn(),
}));
vi.mock("./actions", () => actions);

import { HallForm } from "./HallForm";
import { LayoutForm } from "./LayoutForm";
import { TableForm } from "./TableForm";

async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

const label = () => screen.getByLabelText(new RegExp(t("res.tables.label"))) as HTMLInputElement;
const seats = () => screen.getByLabelText(new RegExp(t("res.tables.seats"))) as HTMLInputElement;
const shape = () => screen.getByLabelText(t("res.tables.shape")) as HTMLSelectElement;
const head = () => screen.getByLabelText(t("res.tables.isHead")) as HTMLInputElement;

function fillTable() {
  fireEvent.change(label(), { target: { value: "7" } });
  fireEvent.change(seats(), { target: { value: "0" } });
  fireEvent.change(shape(), { target: { value: "rect" } });
  fireEvent.click(head());
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("формата за маса", () => {
  it("след грешка написаното остава, грешката е при полето и фокусът отива там", async () => {
    actions.createTableAction.mockImplementation(async (): Promise<FormState> => ({
      ok: false,
      message: t("errors.checkFields"),
      fieldErrors: { seats: t("res.fields.seatsInvalid") },
      values: { label: "7", seats: "0", shape: "rect", is_head: "1" },
    }));
    render(<TableForm mode="create" firm={5} hall={3} layout={8} />);
    fillTable();
    await press(t("res.tables.addSubmit"));
    expect(label().value).toBe("7");
    expect(seats().value).toBe("0");
    expect(shape().value).toBe("rect");
    expect(head().checked).toBe(true);
    expect(seats()).toHaveAttribute("aria-invalid", "true");
    expect(seats()).toHaveAccessibleDescription(t("res.fields.seatsInvalid"));
    expect(seats()).toHaveFocus();
  });

  it("след успех формата е празна за следващата маса и казва, че е добавена", async () => {
    actions.createTableAction.mockImplementation(async (): Promise<FormState> => ({ ok: true, message: t("res.tables.added", { label: "7" }) }));
    render(<TableForm mode="create" firm={5} hall={3} layout={8} />);
    fillTable();
    await press(t("res.tables.addSubmit"));
    expect(screen.getByRole("status")).toHaveTextContent(t("res.tables.added", { label: "7" }));
    expect(label().value).toBe("");
    expect(seats().value).toBe("");
    expect(shape().value).toBe("round");
    expect(head().checked).toBe(false);
  });
});

describe("формата за зала", () => {
  it("след отказ всички полета пазят написаното", async () => {
    const values = { name: "Нова", description: "Текст", rental_price: "-1", min_spend: "", width_cm: "900", length_cm: "" };
    actions.createHallAction.mockImplementation(async (): Promise<FormState> => ({
      ok: false,
      message: t("errors.checkFields"),
      fieldErrors: { rental_price: t("res.fields.moneyInvalid") },
      values,
    }));
    render(<HallForm mode="create" firm={5} currency="EUR" />);
    await press(t("res.hall.addSubmit"));
    expect(screen.getByLabelText(new RegExp(t("res.hall.name")))).toHaveValue("Нова");
    expect(screen.getByLabelText(t("res.hall.description"))).toHaveValue("Текст");
    expect(screen.getByLabelText(t("res.hall.rentalPrice"))).toHaveValue("-1");
    expect(screen.getByLabelText(t("res.hall.width"))).toHaveValue("900");
    expect(screen.getByText(t("res.fields.moneyInvalid"))).toBeInTheDocument();
  });

  it("отметката за сумите се праща с формата и след отказ остава, както е сложена", async () => {
    let sent: FormData | null = null;
    actions.createHallAction.mockImplementation(async (_prev: FormState, data: FormData): Promise<FormState> => {
      sent = data;
      return { ok: false, message: t("errors.checkFields"), values: { prices_public: "1" } };
    });
    render(<HallForm mode="create" firm={5} currency="EUR" />);
    const box = () => screen.getByRole("checkbox", { name: t("res.hall.showPrices") }) as HTMLInputElement;
    expect(box().checked).toBe(false);
    fireEvent.click(box());
    await press(t("res.hall.addSubmit"));
    expect((sent as unknown as FormData).get("prices_public")).toBe("on");
    expect(box().checked).toBe(true);
  });

  it("друга валута на фирмата се пише в етикета", () => {
    render(<HallForm mode="create" firm={5} currency="BGN" />);
    expect(screen.getByLabelText(t("res.hall.currencyOther", { label: t("res.hall.rentalPriceName"), currency: "BGN" }))).toBeInTheDocument();
    expect(screen.queryByLabelText(t("res.hall.rentalPrice"))).toBeNull();
  });
});

// На телефон формата е по-висока от екрана: без това бележката за успех остава над него,
// фокусът пада на страницата и изглежда, че нищо не е станало.
describe("след добавяне бележката се вижда", () => {
  const scrolled = vi.fn();
  beforeEach(() => {
    HTMLElement.prototype.scrollIntoView = scrolled;
  });

  it.each([
    ["зала", actions.createHallAction, () => <HallForm mode="create" firm={5} currency="EUR" />, t("res.hall.addSubmit")],
    ["подредба", actions.createLayoutAction, () => <LayoutForm mode="create" firm={5} hall={3} />, t("res.layouts.addSubmit")],
    ["маса", actions.createTableAction, () => <TableForm mode="create" firm={5} hall={3} layout={8} />, t("res.tables.addSubmit")],
  ])("%s: страницата отива при нея и фокусът е върху нея, всеки път", async (_name, action, form, submit) => {
    action.mockImplementation(async (): Promise<FormState> => ({ ok: true, message: "Добавено." }));
    render(form());
    await press(submit);
    const note = screen.getByRole("status");
    expect(note).toHaveFocus();
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled.mock.contexts[0]).toBe(note);
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
    await press(submit);
    expect(scrolled).toHaveBeenCalledTimes(2);
  });
});
