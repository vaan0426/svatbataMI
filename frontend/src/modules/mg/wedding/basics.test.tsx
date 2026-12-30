import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t, tn } from "@/i18n";
import type { MeWedding, Wedding, WeddingRight } from "@/lib/api/types";
import { formatDate, formatDaysLeft, formatMoney } from "@/lib/format";
import { BASICS_CHOSEN_PARAM, basicsPath, isProtectedPath, routes } from "@/lib/routes";
import type { Session } from "@/lib/session";

// „Основни данни“: блокът горе в „Моята сватба“ и страницата /moyata-svatba/osnovni-danni —
// кой какво вижда и кой получава формата.

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect:${to}`);
  }),
}));
const api = vi.hoisted(() => ({ listWeddings: vi.fn(), getCities: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./actions", () => ({ chooseDateAction: vi.fn(), createWeddingAction: vi.fn(), updateWeddingAction: vi.fn() }));

import { BasicsBlock } from "./BasicsBlock";
import { BasicsScreen } from "./BasicsScreen";
import { WeddingHero } from "./WeddingHero";

const WEDDING = {
  id: 7,
  title: "Елена и Георги",
  date: "2099-09-24",
  country: "BG",
  city: "sofia",
  latitude: null,
  longitude: null,
  expected_guests: 120,
  currency: "EUR",
  budget_total: "18000.00",
  venue: null,
  layout: null,
  menu: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
} satisfies Wedding;

/** Нова сватба, в която е казано само името. */
const EMPTY = { ...WEDDING, date: null, city: null, expected_guests: 0, budget_total: null } satisfies Wedding;

const COUPLE: WeddingRight[] = ["profile:read", "profile:write", "budget:read", "budget:write"];
/** Кум: гледа профила, без сметката. */
const HELPER: WeddingRight[] = ["profile:read", "tasks:read"];

function me(rights: WeddingRight[], id = 7, role: MeWedding["my_role"] = "owner"): MeWedding {
  return {
    id,
    title: WEDDING.title,
    date: WEDDING.date,
    my_role: role,
    rights,
    plan: { code: "wedding_free", state: "active", valid_until: null },
    features: {},
  };
}

function makeSession(
  weddings: MeWedding[],
  { isDemo = false, verified = true, kind = "personal" as Session["kind"] } = {},
): Session {
  return {
    user: {
      id: 1,
      email: "x@primer.bg",
      names: { first_name: "", last_name: "" },
      is_staff: false,
      email_verified: verified,
      account_kind: kind,
      role: "couple",
      firm_kind: "",
      wedding_answers: "",
      phone: "",
      country: "",
      language: "",
      is_demo: isDemo,
    },
    weddings,
    businesses: [],
    plan: null,
    kind,
    isDemo,
  };
}

/** Полето „До“ в групата „от – до“ (гости или бюджет); null — групата я няма. */
function upper(legend: "guestsLegend" | "budgetLegend") {
  const group = screen.queryByRole("group", { name: t(`wedding.ranges.${legend}`) });
  return group ? within(group).getByLabelText(t("wedding.ranges.to")) : null;
}

function weddings(...list: Wedding[]) {
  api.listWeddings.mockResolvedValue({ ok: true, data: { count: list.length, next: null, previous: null, results: list } });
}

/** Стойността в реда с този етикет; undefined — ред няма. */
function row(label: string): string | undefined {
  const term = screen.queryAllByRole("term").find((item) => item.textContent === label);
  return term?.nextElementSibling?.textContent ?? undefined;
}

beforeEach(() => {
  vi.clearAllMocks();
  session.getAccessToken.mockResolvedValue("at");
  session.requireUser.mockResolvedValue(makeSession([me(COUPLE)]));
  api.getCities.mockResolvedValue({ ok: true, data: [{ slug: "sofia", name: "София" }] });
  weddings(WEDDING);
});

describe("блокът „Основни данни“", () => {
  it("попълнените данни са редове, „Променете“ води към страницата", () => {
    render(<BasicsBlock wedding={WEDDING} me={me(COUPLE)} cityName="София" />);
    expect(row(t("wedding.basics.rows.name"))).toBe("Елена и Георги");
    expect(row(t("wedding.basics.rows.date"))).toBe(formatDate(WEDDING.date));
    expect(row(t("wedding.basics.rows.city"))).toBe("София");
    expect(row(t("wedding.basics.rows.guests"))).toBe(tn("common.count.guests", 120));
    // Testing Library изравнява интервалите в текста, формата ги държи слепени.
    expect(row(t("wedding.basics.rows.budget"))).toBe(formatMoney("18000.00"));
    expect(screen.getByRole("link", { name: t("wedding.basics.change") })).toHaveAttribute("href", basicsPath);
  });

  it("празното се казва с думи", () => {
    render(<BasicsBlock wedding={EMPTY} me={me(COUPLE)} cityName={null} />);
    for (const key of ["date", "city", "guests", "budget"] as const) {
      expect(row(t(`wedding.basics.rows.${key}`)), key).toBe(t("wedding.basics.notSaid"));
    }
  });

  it("записан град без име (списъкът не дойде) не се показва като неизбран", () => {
    render(<BasicsBlock wedding={WEDDING} me={me(COUPLE)} cityName={null} />);
    expect(row(t("wedding.basics.rows.city"))).toBe(t("wedding.basics.cityUnnamed"));
  });

  it("помощник: редовете без бюджета, без връзка за промяна и с обяснение", () => {
    // Дори сумата да стигне дотук, ред за бюджета няма.
    render(<BasicsBlock wedding={WEDDING} me={me(HELPER, 7, "helper")} cityName="София" />);
    expect(row(t("wedding.basics.rows.city"))).toBe("София");
    expect(row(t("wedding.basics.rows.budget"))).toBeUndefined();
    expect(screen.queryByRole("link")).toBeNull();
    // И другият от двойката има това право, не само който „води“ сватбата.
    expect(screen.getByText("Основните данни се сменят само от двамата от двойката.")).toBeInTheDocument();
  });
});

describe("страницата „Основни данни“", () => {
  it("адресът е под „Моята сватба“ и иска вход", () => {
    expect(basicsPath).toBe("/moyata-svatba/osnovni-danni");
    expect(isProtectedPath(basicsPath)).toBe(true);
  });

  it("двойката: формата, попълнена с данните на сватбата", async () => {
    render(await BasicsScreen());
    expect(session.requireUser).toHaveBeenCalledWith(basicsPath);
    expect(screen.getByRole("heading", { level: 1, name: t("wedding.edit.title") })).toBeInTheDocument();
    expect(screen.getByLabelText(t("wedding.create.titleLabel"), { exact: false })).toHaveValue("Елена и Георги");
    expect(screen.getByLabelText(t("wedding.create.dateLabel"))).toHaveValue("2099-09-24");
    expect(screen.getByLabelText(t("setup.city.label"))).toHaveValue("sofia");
    expect(upper("guestsLegend")).toHaveValue("120");
    expect(upper("budgetLegend")).toHaveValue("18000");
    expect(screen.getByRole("button", { name: t("wedding.edit.submit") })).toBeInTheDocument();
    expect(screen.queryByText(t("wedding.basics.unverified"))).toBeNull();
    expect(screen.getByRole("link", { name: t("tasks.back") })).toHaveAttribute("href", routes.myWedding);
  });

  it("непотвърден имейл: сървърът отказва записа — редове и обяснение, без формата", async () => {
    session.requireUser.mockResolvedValue(makeSession([me(COUPLE, 7, "partner")], { verified: false }));
    render(await BasicsScreen());
    expect(screen.getByText(t("wedding.basics.unverified"))).toBeInTheDocument();
    // Сватбата вече я има — не се говори за създаването ѝ.
    expect(screen.queryByText(t("wedding.create.unverified"))).toBeNull();
    expect(screen.queryByText(t("wedding.edit.lead"))).toBeNull();
    expect(row(t("wedding.basics.rows.name"))).toBe("Елена и Георги");
    expect(row(t("wedding.basics.rows.budget"))).toBe(formatMoney("18000.00"));
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("без право да сменя бюджета — полето му го няма", async () => {
    session.requireUser.mockResolvedValue(makeSession([me(["profile:read", "profile:write"])]));
    render(await BasicsScreen());
    expect(upper("budgetLegend")).toBeNull();
    expect(screen.getByRole("button", { name: t("wedding.edit.submit") })).toBeInTheDocument();
  });

  it("помощник: редове и обяснение, без формата и без бюджета", async () => {
    session.requireUser.mockResolvedValue(makeSession([me(HELPER, 7, "helper")]));
    render(await BasicsScreen());
    expect(row(t("wedding.basics.rows.city"))).toBe("София");
    expect(row(t("wedding.basics.rows.budget"))).toBeUndefined();
    expect(screen.getByText(t("wedding.edit.readOnly"))).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("пробната двойка: попълнени редове за четене, без форма", async () => {
    session.requireUser.mockResolvedValue(makeSession([me(COUPLE)], { isDemo: true }));
    render(await BasicsScreen());
    expect(row(t("wedding.basics.rows.name"))).toBe("Елена и Георги");
    expect(row(t("wedding.basics.rows.budget"))).toBe(formatMoney("18000.00"));
    expect(screen.getByText(t("wedding.basics.demoNote"))).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("човек с две сватби получава същата като на другите екрани — тази, която води", async () => {
    const foreign = { ...WEDDING, id: 3, title: "Чужда сватба", date: "2099-01-01" };
    weddings(foreign, WEDDING);
    session.requireUser.mockResolvedValue(makeSession([me(HELPER, 3, "helper"), me(COUPLE)]));
    render(await BasicsScreen());
    expect(screen.getByLabelText(t("wedding.create.titleLabel"), { exact: false })).toHaveValue("Елена и Георги");
    expect(screen.queryByText("Чужда сватба")).toBeNull();
  });

  it("без сватба: кратко обяснение и път към „Моята сватба“", async () => {
    weddings();
    session.requireUser.mockResolvedValue(makeSession([]));
    render(await BasicsScreen());
    expect(screen.getByText(t("wedding.basics.noWedding.title"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("wedding.basics.noWedding.action") })).toHaveAttribute(
      "href",
      routes.myWedding,
    );
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("сървърът не отговаря: „Опитайте пак“ към същата страница", async () => {
    api.listWeddings.mockResolvedValue({ ok: false, status: 0, code: null, fields: {} });
    render(await BasicsScreen());
    expect(screen.getByRole("link", { name: t("states.retry") })).toHaveAttribute("href", basicsPath);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("профил за фирма се праща към „Моята сватба“, преди да се четат сватби", async () => {
    session.requireUser.mockResolvedValue(makeSession([], { kind: "business" }));
    await expect(BasicsScreen()).rejects.toThrow(`redirect:${routes.myWedding}`);
    expect(api.listWeddings).not.toHaveBeenCalled();
  });

  it("без ключ за вход се иска вход с връщане тук", async () => {
    session.getAccessToken.mockResolvedValue(null);
    await expect(BasicsScreen()).rejects.toThrow(`redirect:${routes.signIn}?next=`);
    expect(api.listWeddings).not.toHaveBeenCalled();
  });
});

// Линия „setup-basics“: ден още не е избран.
describe("„Основни данни“ без избран ден", () => {
  const month: Wedding = { ...WEDDING, date: "2099-06-30", date_month_only: true, guests_from: 80, budget_from: "15000.00" };

  it("месецът се чете като месец, гостите и бюджетът са „от – до“", () => {
    render(<BasicsBlock wedding={month} me={me(COUPLE)} cityName="София" />);
    expect(row(t("wedding.basics.rows.date"))).toBe("Юни 2099");
    expect(row(t("wedding.basics.rows.guests"))).toMatch(/^80\s–\s120\sгости$/);
    expect(row(t("wedding.basics.rows.budget"))).toContain("–");
    expect(screen.getByText(t("wedding.ranges.approximate"))).toBeInTheDocument();
  });

  it("помощникът не вижда и долната сума", () => {
    render(<BasicsBlock wedding={month} me={me(HELPER, 7, "helper")} cityName="София" />);
    expect(row(t("wedding.basics.rows.budget"))).toBeUndefined();
    expect(screen.queryByText(/15\s?000/)).toBeNull();
  });

  it("бележката за приблизителните срокове не подканя помощника да избира ден", () => {
    render(<BasicsBlock wedding={month} me={me(HELPER, 7, "helper")} cityName="София" />);
    const note = screen.getByText(t("wedding.ranges.approximate"));
    expect(note.textContent).not.toMatch(/изберете/i);
    expect(screen.getByText(t("wedding.edit.readOnly"))).toBeInTheDocument();
  });

  it("горната част не брои дни до последния ден на месеца", () => {
    render(<WeddingHero wedding={month} me={me(COUPLE)} cityName="София" now={new Date("2099-06-01T00:00:00Z")} />);
    expect(screen.getByText("Юни 2099")).toBeInTheDocument();
    expect(screen.queryByText(formatDaysLeft(month.date, new Date("2099-06-01T00:00:00Z")) ?? "-")).toBeNull();
    expect(screen.queryByText(t("wedding.ranges.passed"))).toBeNull();
  });

  it("минал месец е минала сватба, не „изберете нови дни“", () => {
    render(<WeddingHero wedding={month} me={me(COUPLE)} cityName="София" now={new Date("2100-01-01T00:00:00Z")} />);
    expect(screen.getByText(t("common.date.passed"))).toBeInTheDocument();
    expect(screen.queryByText(t("wedding.ranges.passed"))).toBeNull();
  });

  it("след миналия месец не се подканя да се избере ден", async () => {
    const past: Wedding = { ...month, date: "2000-06-30" };
    const view = render(<BasicsBlock wedding={past} me={me(COUPLE)} cityName="София" />);
    expect(screen.queryByText(t("wedding.ranges.approximate"))).toBeNull();
    view.unmount();
    weddings(past);
    render(await BasicsScreen());
    expect(screen.queryByRole("heading", { name: t("wedding.ranges.chosen.title") })).toBeNull();
    expect(screen.queryByText(t("wedding.ranges.approximate"))).toBeNull();
  });

  it("двойката получава „Избрахме дата“; пробната — не", async () => {
    weddings(month);
    const view = render(await BasicsScreen());
    expect(screen.getByRole("heading", { name: t("wedding.ranges.chosen.title") })).toBeInTheDocument();
    view.unmount();
    session.requireUser.mockResolvedValue(makeSession([me(COUPLE)], { isDemo: true }));
    render(await BasicsScreen());
    expect(screen.queryByRole("heading", { name: t("wedding.ranges.chosen.title") })).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("след избора пише кой ден е; при точна дата картата за избор я няма", async () => {
    render(await BasicsScreen({ query: { [BASICS_CHOSEN_PARAM]: "1" } }));
    expect(screen.getByText(t("wedding.ranges.chosen.done", { date: formatDate(WEDDING.date)?.replace(/\u00a0/g, " ") ?? "" }))).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: t("wedding.ranges.chosen.title") })).toBeNull();
  });
});
