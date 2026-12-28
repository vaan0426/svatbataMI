import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { MeWedding, Wedding, WeddingBudget } from "@/lib/api/types";

import { BudgetSummary, isEmptyBudget } from "./BudgetSummary";
import { PlanBlock } from "./PlanBlock";
import { featureAllowance } from "./plan";
import { PlanningTile } from "./PlanningTile";
import { WeddingHero } from "./WeddingHero";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const NOW = new Date("2026-12-28T10:00:00Z");

const baseWedding = {
  id: 7,
  title: "Елена и Георги",
  date: "2027-09-24",
  country: "BG",
  city: "sofia",
  latitude: null,
  longitude: null,
  expected_guests: 120,
  currency: "EUR",
  venue: null,
  layout: null,
  menu: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
} satisfies Wedding;

const owner: MeWedding = {
  id: 7,
  title: "Елена и Георги",
  date: "2027-09-24",
  my_role: "owner",
  rights: ["profile:read", "profile:write", "budget:read"],
  plan: { code: "wedding_free", state: "active", valid_until: null },
  features: {},
};

describe("WeddingHero", () => {
  it("името е единственото h1; дата с оставащите дни, град, гости; план без цена", () => {
    render(<WeddingHero wedding={baseWedding} me={owner} cityName="София" now={NOW} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Елена и Георги");
    expect(screen.getByText("24 септември 2027 г.")).toBeInTheDocument();
    expect(screen.getByText("остават 270 дни")).toBeInTheDocument();
    expect(screen.getByText("София")).toBeInTheDocument();
    expect(screen.getByText("120 гости")).toBeInTheDocument();
    expect(screen.getByText(t("wedding.planCard.free"))).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("€");
  });

  it("без дата и без град — честно", () => {
    render(<WeddingHero wedding={{ ...baseWedding, date: null, city: null, expected_guests: 0 }} me={null} cityName={null} />);
    expect(screen.getByText(t("wedding.summary.dateUnknown"))).toBeInTheDocument();
    expect(screen.getByText(t("wedding.summary.cityUnknown"))).toBeInTheDocument();
    expect(screen.queryByText(/гост/)).toBeNull();
  });
});

describe("PlanningTile", () => {
  it("предстои, с това, което позволява планът", () => {
    render(
      <PlanningTile
        icon={null}
        title="Гости"
        text="Хората, които каните."
        allowance={featureAllowance("guest_details", { mode: "full", limit: 10, used: 0 })}
      />,
    );
    const tile = screen.getByRole("article");
    expect(within(tile).getByText(t("states.coming"))).toBeInTheDocument();
    expect(tile).toHaveTextContent("До 10 гости с подробности");
    expect(tile).toHaveTextContent("Досега: 0 от 10");
    expect(within(tile).queryByRole("button")).toBeNull();
  });

  it("изключено в плана → ключалка; без право → само това", () => {
    const { unmount } = render(
      <PlanningTile icon={null} title="Сметка" text="…" allowance={featureAllowance("budget_detailed", { mode: "off", limit: null, used: null })} allowanceLabel="Детайлна сметка:" />,
    );
    expect(screen.getByText(`Детайлна сметка: ${t("plan.locked")}`)).toBeInTheDocument();
    unmount();
    render(
      <PlanningTile
        icon={null}
        title="Сметка"
        text="…"
        noAccess
        allowance={featureAllowance("budget_detailed", { mode: "off", limit: null, used: null })}
      />,
    );
    expect(screen.getByText(t("wedding.parts.noAccess"))).toBeInTheDocument();
    expect(screen.queryByText(t("plan.locked"))).toBeNull();
  });
});

const budget: WeddingBudget = {
  currency: "EUR",
  guest_count: 120,
  food: "5400.00",
  hall: "500.00",
  services: "0.00",
  reserve: "590.00",
  total: "6490.00",
  paid: "0.00",
  remaining: "6490.00",
  budget_total: "18000.00",
  over_budget: false,
  hall_on_request: false,
};

describe("BudgetSummary", () => {
  it("сумите са от сървъра, с интервал между хилядите", () => {
    render(<BudgetSummary budget={budget} />);
    const total = screen.getByRole("row", { name: /Общо/ });
    expect(total.textContent).toContain("6\u00a0490\u00a0€");
    expect(screen.getByText(t("wedding.budget.budgetTotal")).nextSibling?.textContent).toBe("18\u00a0000\u00a0€");
    expect(screen.queryByText(t("wedding.budget.overBudget"))).toBeNull();
    expect(screen.queryByText(t("wedding.budget.zeroNote"))).toBeNull();
  });

  it("над бюджета и празна сметка", () => {
    const zero = { ...budget, food: "0.00", hall: "0.00", reserve: "0.00", total: "0.00", budget_total: null, over_budget: true };
    expect(isEmptyBudget(zero)).toBe(true);
    expect(isEmptyBudget(budget)).toBe(false);
    render(<BudgetSummary budget={zero} />);
    expect(screen.getByText(t("wedding.budget.overBudget"))).toBeInTheDocument();
    expect(screen.getByText(t("wedding.budget.zeroNote"))).toBeInTheDocument();
    expect(screen.getByText(t("wedding.budget.budgetNotSet"))).toBeInTheDocument();
  });

  it("скрита от ресторанта зала: „при запитване“ вместо сума и защо общото е без нея", () => {
    render(<BudgetSummary budget={{ ...budget, hall: "0.00", total: "5990.00", hall_on_request: true }} />);
    const row = screen.getByRole("row", { name: /Зала/ });
    expect(row.textContent).toContain("при запитване");
    expect(row.textContent).not.toContain("€");
    expect(screen.getByText(t("wedding.budget.hallOnRequestNote"))).toBeInTheDocument();
  });

  it("видима зала: сумата ѝ и никаква уговорка", () => {
    render(<BudgetSummary budget={budget} />);
    expect(screen.getByRole("row", { name: /Зала/ }).textContent).toContain("500\u00a0€");
    expect(screen.queryByText(t("wedding.budget.hallOnRequestNote"))).toBeNull();
    expect(document.body.textContent).not.toContain("при запитване");
  });

  it("платените досега пари са „Платено досега“ — „Платено“ е само платеният пакет", () => {
    render(<BudgetSummary budget={budget} />);
    expect(screen.getByText("Платено досега")).toBeInTheDocument();
    expect(screen.queryByText("Платено")).toBeNull();
  });
});

describe("PlanBlock", () => {
  it("безплатен: шестте платени части, една такса, още не се продава, без цена и без бутон", () => {
    render(<PlanBlock plan={null} />);
    for (const key of ["budget", "seating", "decor", "guests", "invitations", "tryOn"] as const) {
      expect(screen.getByText(t(`wedding.plan.unlocks.${key}`))).toBeInTheDocument();
    }
    expect(screen.getByText(t("plan.oneFee"))).toBeInTheDocument();
    expect(screen.getByText(t("wedding.plan.notForSale"))).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.body.textContent).not.toContain("€");
    // Нищо от платения пакет още не е готово.
    expect(screen.getAllByText("(предстои)")).toHaveLength(6);
    expect(screen.getByText("Безплатно")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/завинаги/);
  });

  it("сватбата мина (само за преглед): неутрална значка, без „Безплатно“ и без предложението за пакета", () => {
    render(<PlanBlock plan={{ code: "wedding_package", state: "read_only", valid_until: "2026-09-24T21:00:00Z" }} />);
    expect(screen.getByText(t("wedding.planCard.readOnly"))).toBeInTheDocument();
    expect(screen.getByText(t("wedding.plan.readOnlyNow"))).toBeInTheDocument();
    expect(screen.queryByText(t("plan.free"))).toBeNull();
    expect(screen.queryByText(t("wedding.plan.unlocksTitle"))).toBeNull();
    expect(screen.queryByText(t("plan.oneFee"))).toBeNull();
  });

  it("платен: казва до кога важи и не пише, че не се продава", () => {
    render(<PlanBlock plan={{ code: "wedding_package", state: "active", valid_until: "2027-09-24T21:00:00Z" }} />);
    expect(screen.getByText(/Важи до 25 септември 2027 г\./)).toBeInTheDocument();
    expect(screen.queryByText(t("wedding.plan.notForSale"))).toBeNull();
  });
});
