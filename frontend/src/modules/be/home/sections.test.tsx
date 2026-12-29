import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { City } from "@/lib/api/types";
import { openCategories } from "@/lib/categories";

import { LegalPlaceholder } from "../legal/LegalPlaceholder";

import { CouplePlans } from "./CouplePlans";
import { couplePlan } from "./plans";
import { CityList, FirmsInvite, HowItWorks, KindCards } from "./sections";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const city = (slug: string, name: string, business_count: number): City => ({
  slug,
  name,
  name_en: slug,
  country: "BG",
  latitude: 0,
  longitude: 0,
  business_count,
});

describe("KindCards", () => {
  it("всеки вид води към търсенето по него", () => {
    render(<KindCards kinds={openCategories()} />);
    expect(screen.getAllByRole("link")).toHaveLength(21);
    expect(screen.getByRole("link", { name: "Кетъринг" })).toHaveAttribute("href", "/tarsene?category=catering");
    expect(screen.queryByRole("link", { name: "Винарни" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ресторанти" })).toHaveAttribute("href", "/tarsene?category=venue");
  });
});

describe("CityList", () => {
  it("бройката фирми; град без фирми го казва и не е връзка", () => {
    render(<CityList cities={[city("sofia", "София", 8), city("ruse", "Русе", 0), city("varna", "Варна", 1)]} />);
    expect(screen.getByRole("link", { name: /София/ })).toHaveAttribute("href", "/tarsene?city=sofia");
    expect(screen.getByText("8 фирми")).toBeInTheDocument();
    expect(screen.getByText("1 фирма")).toBeInTheDocument();
    expect(screen.getByText("Още няма фирми")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Русе/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Фирмите тепърва се записват/)).not.toBeInTheDocument();
  });

  it("всички празни — казва го направо", () => {
    render(<CityList cities={[city("sofia", "София", 0)]} />);
    expect(screen.getByText(/Фирмите тепърва се записват/)).toBeInTheDocument();
  });

  it("без списък — спокойна грешка с „Опитайте пак“", () => {
    render(<CityList cities={null} />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Опитайте пак" })).toHaveAttribute("href", "/");
  });
});

describe("CouplePlans", () => {
  // Думите на собственика (решено от водещия): нищо изпуснато. Готови са търсенето и исканията на оферти —
  // всичко друго носи „(предстои)“ до името си.
  // Списъкът за фирмите е на /za-firmi (образецът тук има само двата панела за двойките).
  it("думите на собственика; всичко, което още не е готово, е „(предстои)“; без нито една цена", () => {
    const { container } = render(<CouplePlans />);
    const coming = [
      "Базови разходи",
      "Детайлни разходи",
      "Схеми на залата и настаняване",
      "AI украса на ресторанта",
      "Детайлен списък с гости",
      "Картички и покани",
      "AI проба на рокля и костюм",
    ];
    for (const text of coming) {
      const item = screen.getByText(text).closest("li") as HTMLElement;
      expect(item, text).toHaveTextContent(`${text}(предстои)`);
    }
    const search = screen.getByText("Търсене").closest("li") as HTMLElement;
    expect(search).not.toHaveTextContent("предстои");
    expect(screen.getByText("Искане на оферти").closest("li")).not.toHaveTextContent("предстои");
    expect(screen.getAllByText("(предстои)")).toHaveLength(coming.length);
    expect(screen.getByRole("heading", { name: "Безплатно за двойките" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Платен пакет за сватбата" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/завинаги/);
    expect(screen.getByText("Една такса за сватбата — важи до деня на сватбата.")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\d|€/);
  });

  it("всяка възможност има своя икона", () => {
    render(<CouplePlans />);
    const items = screen.getAllByRole("listitem");
    const plan = couplePlan();
    expect(items).toHaveLength(plan.free.length + plan.paid.length);
    for (const item of items) expect(item.querySelector("svg"), item.textContent ?? "").not.toBeNull();
  });
});

describe("HowItWorks и поканата към фирмите", () => {
  it("три стъпки с h3; картинките са само украса", () => {
    render(<HowItWorks />);
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
      "Търсите",
      "Разглеждате",
      "Планирате",
    ]);
    expect(screen.queryAllByRole("img")).toHaveLength(0);
  });

  it("поканата води към „За фирми“, а снимките ѝ имат описание", () => {
    render(<FirmsInvite />);
    expect(screen.getByRole("link", { name: "Вижте какво предстои за фирмите" })).toHaveAttribute("href", "/za-firmi");
    for (const photo of screen.getAllByRole("img")) expect(photo.getAttribute("alt")).toMatch(/[а-я]{4}/);
  });
});

describe("LegalPlaceholder", () => {
  it("честна заготовка без измислен текст", () => {
    render(<LegalPlaceholder title="Условия за ползване" preparing="Условията за ползване се подготвят с адвокат." />);
    expect(screen.getByRole("heading", { level: 1, name: "Условия за ползване" })).toBeInTheDocument();
    expect(screen.getByText("Условията за ползване се подготвят с адвокат.")).toBeInTheDocument();
    expect(screen.getByText(/преди сайтът да отвори за истинско ползване/)).toBeInTheDocument();
  });
});
