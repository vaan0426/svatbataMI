import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LegalPlaceholder } from "../legal/LegalPlaceholder";

import { CouplePlans } from "./CouplePlans";
import { couplePlan } from "./plans";
import { FirmsInvite, HowItWorks } from "./sections";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("CouplePlans", () => {
  // Думите на собственика (решено от водещия): нищо изпуснато. Готови са търсенето, исканията на оферти и базовите разходи —
  // всичко друго носи „(предстои)“ до името си.
  // Списъкът за фирмите е на /za-firmi (образецът тук има само двата панела за двойките).
  it("думите на собственика; всичко, което още не е готово, е „(предстои)“; без нито една цена", () => {
    const { container } = render(<CouplePlans />);
    const coming = [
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
    // Екранът „Разходи“ вече работи: базовите разходи не са „предстои“.
    expect(screen.getByText("Базови разходи").closest("li")).not.toHaveTextContent("предстои");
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
