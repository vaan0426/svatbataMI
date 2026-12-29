import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { dictionary, t } from "@/i18n";
import { planStartHref } from "@/lib/routes";

vi.mock("next/link", () => ({
  default: ({ children, prefetch, ...rest }: React.ComponentProps<"a"> & { prefetch?: boolean }) => (
    <a data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

import { StartBlock, StartBlockSkeleton } from "./StartBlock";

const FIELDS = "form, input, select, textarea, button";

describe("поканата „Започнете да планирате своята сватба“", () => {
  it("поканата и страницата с въпросите носят едно и също име", () => {
    expect(dictionary.setup.metaTitle).toBe(dictionary.home.start.title);
  });

  it("четирите неща са с думите и в реда на въпросите и не са връзки", () => {
    render(<StartBlock />);
    const words = screen.getAllByRole("listitem").map((item) => item.textContent);
    expect(words).toEqual(["Къде", "Бюджет", "Гости", "Кога"]);
    expect(words).toEqual(Object.values(dictionary.setup.rows).slice(0, 4));
    expect(screen.getByRole("list").querySelector("a, button")).toBeNull();
  });

  it("първото за натискане е златният бутон; нищо измислено и никакви вътрешни думи", () => {
    const { container } = render(<StartBlock />);
    const [first, second] = screen.getAllByRole("link");
    expect(first).toHaveTextContent("Започнете планирането");
    expect(first).toHaveAttribute("href", planStartHref());
    expect(first).toHaveClass("bg-gold");
    expect(second).toHaveTextContent("Търсете направо");
    expect(container.querySelectorAll(FIELDS)).toHaveLength(0);
    expect(container.textContent).not.toMatch(/конфигуратор|роля|\d|€|профил/i);
  });

  it("мострата не води никъде и има свое id", () => {
    const { container } = render(<StartBlock sample={{ titleId: "mostra" }} />);
    expect(container.querySelectorAll(`a, ${FIELDS}`)).toHaveLength(0);
    expect(screen.getByRole("heading", { level: 3, name: t("home.start.title") })).toHaveAttribute("id", "mostra");
  });

  it("докато се чака: празна карта без текст за четците и без нищо за натискане", () => {
    const { container } = render(<StartBlockSkeleton />);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(container.querySelectorAll(`[aria-hidden="true"] a, ${FIELDS}`)).toHaveLength(0);
  });

  it("без JavaScript на мястото на празната карта е самата покана с обикновена връзка към въпросите", () => {
    const html = renderToStaticMarkup(<StartBlockSkeleton />);
    const page = document.createElement("div");
    page.innerHTML = /<noscript>([\s\S]*)<\/noscript>/.exec(html)?.[1] ?? "";
    expect(page.querySelector("h2")).toHaveTextContent(t("home.start.title"));
    expect(page.querySelector('a[href="/zapochnete"]')).toHaveTextContent("Започнете планирането");
    expect(page.querySelector('a[href="/tarsene"]')).not.toBeNull();
    expect(page.querySelectorAll(FIELDS)).toHaveLength(0);
  });
});
