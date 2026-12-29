import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Curtain } from "@/ui";

import { LegalPlaceholder } from "../legal/LegalPlaceholder";

import { CouplePlans } from "./CouplePlans";
import { couplePlan } from "./plans";
import { FirmsInvite, HowItWorks } from "./sections";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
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
    expect(screen.getByRole("link", { name: "Вижте какво получават фирмите" })).toHaveAttribute("href", "/za-firmi");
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

// steps: всеки прозорец на „Как работи“ е една връзка към своята страница.
describe("HowItWorks: живите прозорци", () => {
  const WINDOWS = [
    { title: "Търсите", action: "Към търсенето", href: "/tarsene/po-grad" },
    { title: "Разглеждате", action: "Към всички фирми", href: "/tarsene" },
    { title: "Планирате", action: "Към планирането", href: "/zapochnete" },
  ];

  it("текстовете казват какво пита сайтът днес: „Търсите“ и „Планирате“ без обещание за вход", () => {
    render(<HowItWorks />);
    expect(
      screen.getByText("Казвате къде, кога и колко гости ще са, или търсите направо по град и вид фирма."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Отговаряте на няколко въпроса: къде, какъв бюджет, колко гости и кога. Може и без профил."),
    ).toBeInTheDocument();
  });

  it("три връзки в номериран списък — по една на стъпка, с ясно име и действие под текста", () => {
    render(<HowItWorks />);
    const items = screen.getByRole("list").querySelectorAll(":scope > li");
    expect(screen.getByRole("list").tagName).toBe("OL");
    expect(items).toHaveLength(3);
    expect(screen.getAllByRole("link")).toHaveLength(3);
    WINDOWS.forEach(({ title, action, href }, index) => {
      const link = screen.getByRole("link", { name: `${title} ${action}` });
      expect(link).toHaveAttribute("href", href);
      // Целият прозорец е връзката: картинката, номерът, заглавието и текстът са вътре в нея.
      expect(items[index]).toContainElement(link);
      expect(link.querySelector("svg")).not.toBeNull();
      expect(link).toHaveTextContent(String(index + 1));
      expect(link.querySelector("h3")?.textContent).toBe(title);
      expect(link).toHaveAccessibleDescription(link.querySelector("p")?.textContent ?? "");
      expect(link.querySelector("a, button, input")).toBeNull();
      // Оживява при посочване и при фокус с клавиатурата (globals.css).
      expect(link).toHaveClass("motion-lift", "motion-window");
    });
  });

  // „Всяка страница“ след „в списък“ се четеше като страниците на списъка с резултатите.
  it("„Разглеждате“ казва чия е страницата — на всяка фирма, не на списъка", () => {
    render(<HowItWorks />);
    expect(screen.getByRole("link", { name: "Разглеждате Към всички фирми" })).toHaveAccessibleDescription(
      "Виждате всички фирми в списък или на карта. Страницата на всяка фирма показва посоченото от нея.",
    );
  });
});

// steps: след натискане пада завесата с думите на точно този прозорец.
describe("HowItWorks: завесата", () => {
  afterEach(() => void window.removeEventListener("click", stay));
  const stay = (event: Event) => event.preventDefault();

  it.each([
    ["Търсите Към търсенето", "Започвам търсенето…"],
    ["Разглеждате Към всички фирми", "Започвам разглеждането…"],
    ["Планирате Към планирането", "Започвам планирането…"],
  ])("%s → „%s“", (name, text) => {
    window.addEventListener("click", stay);
    render(
      <>
        <HowItWorks />
        <Curtain />
      </>,
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("link", { name }));
    expect(screen.getByRole("status").textContent).toBe(text);
  });
});
