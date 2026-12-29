import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { MODULE_CODES, MODULES } from "@/lib/modules";
import { THEME_KEYS } from "@/lib/themes";

import { LookScreen } from "./LookScreen";

// Бавна проба: рисува цялата мостра и при натоварен компютър минава над 5 секунди. Само за този файл.
vi.setConfig({ testTimeout: 30_000 });

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("LookScreen (/vizia)", () => {
  it("едно h1, съдържание с връзки към всеки раздел", () => {
    render(<LookScreen page={3} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const nav = screen.getByRole("navigation", { name: t("look.contents") });
    for (const link of nav.querySelectorAll("a")) {
      const id = link.getAttribute("href")?.slice(1) ?? "";
      expect(document.getElementById(id), id).not.toBeNull();
    }
  });

  it("дванайсетте модула: съкращение, цвят и име — само тук", () => {
    render(<LookScreen />);
    for (const code of MODULE_CODES) {
      expect(screen.getByText(code, { selector: "span" })).toBeInTheDocument();
      expect(screen.getAllByText(new RegExp(MODULES[code].color)).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByText(t("modules.names.RES")).length).toBeGreaterThan(0);
  });

  it("темите по роли: по една мостра с името и „за кого“; страницата остава в основната", () => {
    const { container } = render(<LookScreen />);
    const section = document.getElementById("temi") as HTMLElement;
    const samples = [...section.querySelectorAll<HTMLElement>("[data-theme]")];
    expect(samples.map((sample) => sample.dataset.theme)).toEqual([...THEME_KEYS]);
    for (const key of THEME_KEYS) {
      const sample = within(section.querySelector(`[data-theme="${key}"]`) as HTMLElement);
      expect(sample.getByRole("heading", { level: 3, name: t(`look.themes.roles.${key}.name`) })).toBeInTheDocument();
      expect(sample.getByText(t(`look.themes.roles.${key}.who`))).toBeInTheDocument();
      expect(sample.getByRole("link", { name: t("look.themes.sample.link") })).toBeInTheDocument();
      expect(sample.getByRole("button", { name: t("look.buttons.quiet") })).toBeInTheDocument();
      expect(sample.getByRole("button", { name: t("look.buttons.primary") })).toBeInTheDocument();
    }
    // Без data-theme-area: мострите не оцветяват горната и долната лента на /vizia.
    expect(container.querySelector("[data-theme-area]")).toBeNull();
  });

  it("сред видовете фирми ги няма затворените", () => {
    render(<LookScreen />);
    expect(screen.getAllByText(t("kinds.catering")).length).toBeGreaterThan(0);
    for (const closed of ["kinds.winery", "kinds.drinks_trade", "kinds.pyro"] as const) {
      expect(screen.queryByText(t(closed))).not.toBeInTheDocument();
    }
  });

  it("предложенията са отбелязани; страниците показват текущата", () => {
    render(<LookScreen page={3} />);
    expect(screen.getAllByText(t("look.proposal")).length).toBeGreaterThanOrEqual(4);
    // Това го няма в образеца на екраните — всеки раздел носи „Предложение“.
    for (const id of ["temi", "sastoyaniya", "poleta", "belezhki", "prazno", "stranici", "fokus", "moduli", "shirini"]) {
      const section = document.getElementById(id) as HTMLElement;
      expect(within(section).getAllByText(t("look.proposal")).length, id).toBeGreaterThan(0);
    }
    // По-тъмната рамка на полетата е показана с кода си и като предложение.
    const colors = document.getElementById("cvetove") as HTMLElement;
    expect(within(colors).getByText("#8F6F8A")).toBeInTheDocument();
    expect(within(colors).getByText(t("look.controlsTitle")).parentElement).toHaveTextContent(t("look.proposal"));
    expect(screen.getByText(t("nav.pagination.current", { page: 3, total: 12 }))).toBeInTheDocument();
  });

  it("поканата за началото: мостри със знак „Пример“, които не изпращат нищо и не водят никъде", () => {
    render(<LookScreen />);
    const section = document.getElementById("nachalo") as HTMLElement;
    expect(within(section).getAllByRole("heading", { level: 3, name: t("home.start.title") })).toHaveLength(2);
    expect(within(section).getAllByText(t("look.setupSample.mark"))).toHaveLength(6);
    // Редът със стъпките: шест, отворена е „Гости“, двете преди нея имат знак. Не е навигация.
    const steps = within(section).getByText(t("setup.tabs.pregled")).closest("ol") as HTMLElement;
    expect(within(steps).getAllByRole("listitem")).toHaveLength(6);
    expect(steps.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    expect(steps.querySelector('[aria-current="step"]')).toHaveTextContent(t("setup.rows.gosti"));
    expect(within(steps).getAllByText(t("setup.tabs.answered"))).toHaveLength(2);
    expect(within(section).queryByRole("navigation")).toBeNull();
    // Мостри на върналия се посетител и на прегледа на отговорите.
    expect(within(section).getByRole("heading", { level: 3, name: t("setup.returning.title") })).toBeInTheDocument();
    expect(within(section).getByText("Елена и Георги")).toBeInTheDocument();
    // Последната мостра е картата на влязла двойка.
    expect(within(section).getByRole("heading", { level: 3, name: t("look.setupSample.names") })).toBeInTheDocument();
    expect(within(section).getByText(t("home.mine.continue")).closest("a, button")).toBeNull();
    expect(section.querySelectorAll("form, input, select, a, button")).toHaveLength(0);
    // Мострите не повтарят id-то на поканата от началната страница.
    expect(document.getElementById("home-start")).toBeNull();
    // Горе няма търсачка: и обяснението за деня с двойка говори за поканата.
    expect(t("look.coupleHeadline")).toContain(t("home.start.title"));
    expect(document.body.textContent).not.toContain("под търсачката");
  });

  it("двойката на деня: трите примерни двойки, всяка със знака си, без връзка към сайт", () => {
    render(<LookScreen />);
    const section = document.getElementById("dvoyka") as HTMLElement;
    expect(within(section).getAllByText("Примерна двойка")).toHaveLength(3);
    for (const city of ["Пловдив", "Варна", "Велико Търново"]) {
      expect(within(section).getByText(city).parentElement).toHaveTextContent("ресторант „Примерен“");
    }
    expect(within(section).getByText("1 / 3")).toBeInTheDocument();
    expect(section.querySelectorAll("a")).toHaveLength(0);
  });
});
