import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const actions = vi.hoisted(() => ({
  createMenuAction: vi.fn(),
  updateMenuAction: vi.fn(),
  createDishAction: vi.fn(),
  updateDishAction: vi.fn(),
}));
vi.mock("./menuActions", () => actions);

import { DishForm } from "./DishForm";
import { MenuForm } from "./MenuForm";

const ALLERGENS = [
  { code: "eggs", label: "Яйца" },
  { code: "milk", label: "Мляко" },
];

async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

const name = () => screen.getByLabelText(new RegExp(t("res.dish.name"))) as HTMLInputElement;
const milk = () => screen.getByLabelText("Мляко") as HTMLInputElement;
const dishForm = (confirmed: boolean) => (
  <DishForm mode="create" firm={5} menu={4} allergens={ALLERGENS} confirmed={confirmed} />
);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("формата за ястие", () => {
  it("след грешка написаното и отметките остават, фокусът е в грешното поле", async () => {
    actions.createDishAction.mockResolvedValue({
      ok: false,
      message: t("errors.checkFields"),
      fieldErrors: { order: t("res.fields.orderInvalid") },
      values: { course: "dessert", name: "Торта", description: "", order: "-1", allergens: "milk" },
    });
    render(dishForm(false));
    await press(t("res.dish.addSubmit"));
    expect(name().value).toBe("Торта");
    expect(screen.getByLabelText(t("res.dish.course"))).toHaveValue("dessert");
    expect(milk().checked).toBe(true);
    expect(screen.getByLabelText(t("res.dish.order"))).toHaveFocus();
    expect(screen.getByLabelText(t("res.dish.order"))).toHaveAccessibleDescription(
      `${t("res.dish.orderHint")} ${t("res.fields.orderInvalid")}`,
    );
  });

  it("грешка в алергените е вързана с отметките и фокусът отива на тях", async () => {
    actions.createDishAction.mockResolvedValue({
      ok: false,
      message: t("errors.checkFields"),
      fieldErrors: { allergens: t("errors.byContext.dish.allergens") },
      values: { allergens: "milk" },
    });
    render(dishForm(false));
    await press(t("res.dish.addSubmit"));
    expect(screen.getByLabelText("Яйца")).toHaveFocus();
    expect(screen.getByLabelText("Яйца")).toHaveAccessibleDescription(t("errors.byContext.dish.allergens"));
  });

  it("след добавяне формата е празна; паднала отметка се казва, а след ново потвърждение — не", async () => {
    actions.createDishAction.mockResolvedValue({ ok: true, message: t("res.dish.added", { name: "Супа" }), dropped: true });
    const view = render(dishForm(true));
    fireEvent.change(name(), { target: { value: "Супа" } });
    fireEvent.click(milk());
    await press(t("res.dish.addSubmit"));
    view.rerender(dishForm(false));
    expect(screen.getByRole("status")).toHaveTextContent(t("res.dish.dropped"));
    expect(screen.getByRole("status")).toHaveFocus();
    expect(name().value).toBe("");
    expect(milk().checked).toBe(false);
    view.rerender(dishForm(true));
    expect(screen.getByRole("status")).not.toHaveTextContent(t("res.dish.dropped"));
  });
});

describe("формата за меню", () => {
  it("след грешка махнатата отметка остава махната и грешката е при цената", async () => {
    actions.createMenuAction.mockResolvedValue({
      ok: false,
      message: t("errors.checkFields"),
      fieldErrors: { price_per_person: t("res.fields.priceInvalid") },
      values: { name: "М", variant: "child", price_per_person: "-1", description: "", is_active: "" },
    });
    render(<MenuForm mode="create" firm={5} currency="EUR" />);
    await press(t("res.menu.addSubmit"));
    expect(screen.getByLabelText(t("res.menu.active"))).not.toBeChecked();
    expect(screen.getByLabelText(t("res.menu.kind"))).toHaveValue("child");
    const price = screen.getByLabelText(new RegExp(t("res.menu.price")));
    expect(price).toHaveValue("-1");
    expect(price).toHaveFocus();
    expect(price).toHaveAccessibleDescription(t("res.fields.priceInvalid"));
  });

  it("друга валута на фирмата се пише в етикета", () => {
    render(<MenuForm mode="create" firm={5} currency="BGN" />);
    expect(
      screen.getByLabelText(new RegExp(`${t("res.menu.priceName")} \\(BGN\\)`)),
    ).toBeInTheDocument();
  });
});
