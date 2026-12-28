import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

import { ForFirmsScreen } from "./ForFirmsScreen";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("ForFirmsScreen (/za-firmi)", () => {
  it("казва направо, че страницата на фирмата още не е отворена — без обещание и без измислен адрес", () => {
    render(<ForFirmsScreen />);
    const join = screen.getByRole("heading", { level: 2, name: t("forFirms.join.title") }).closest("section") as HTMLElement;
    expect(within(join).getByRole("status")).toHaveTextContent(t("forFirms.join.notOpen"));
    expect(document.body.textContent).not.toMatch(/Пишете ни|ще ви пишем|как да се включите/i);
    expect(document.body.textContent).not.toMatch(/@/);
    expect(screen.getByText(t("forFirms.cta.text"))).toBeInTheDocument();
  });

  it("третата стъпка („Предстои“) е h3 като другите две, не нов раздел", () => {
    render(<ForFirmsScreen />);
    const steps = document.querySelector("ol") as HTMLElement;
    const headings = within(steps).getAllByRole("heading");
    expect(headings.map((heading) => heading.tagName)).toEqual(["H3", "H3", "H3"]);
    expect(headings[2]).toHaveTextContent(t("forFirms.join.page.title"));
  });

  it("регистрацията за фирма води към /registracia с избран профил за фирма", () => {
    render(<ForFirmsScreen />);
    for (const link of screen.getAllByRole("link", { name: t("forFirms.cta.register") })) {
      expect(link).toHaveAttribute("href", "/registracia?kind=business");
    }
  });
});
