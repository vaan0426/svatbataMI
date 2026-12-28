// Правило: всеки вид фирма има своя икона „Линия с цвят“ — един вид, една икона навсякъде.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { CATEGORY_KEYS, categoryLabel } from "@/lib/categories";
import { SRC } from "@/test/files";

import { Icon, IconButton, IconPad } from "./Icon";
import { KIND_DRAWINGS } from "./kindDrawings";
import { KindChip } from "./KindChip";
import { KindIcon, KindTile } from "./KindIcon";
import { SIGN_DRAWINGS, SIGN_NAMES } from "./signDrawings";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const markup = (kind: string) => renderToStaticMarkup(<KindIcon kind={kind} />);

describe("иконите на видовете фирми", () => {
  it("всеки ключ на ServiceCategory от сървъра има рисунка", () => {
    const models = readFileSync(join(SRC, "..", "..", "backend", "apps", "directory", "models.py"), "utf-8");
    const body = /class ServiceCategory\([^]*?(?=\nclass )/.exec(models)?.[0] ?? "";
    const onServer = [...body.matchAll(/^ {4}[A-Z_]+ = "([a-z_]+)"/gm)].map((found) => found[1]);
    expect(onServer.length).toBeGreaterThanOrEqual(24);
    expect(Object.keys(KIND_DRAWINGS).sort()).toEqual([...onServer].sort());
  });

  it("два различни вида нямат една и съща рисунка; всяка е с петно цвят", () => {
    const drawn = CATEGORY_KEYS.map((key) => renderToStaticMarkup(<>{KIND_DRAWINGS[key].art}</>));
    expect(new Set(drawn).size).toBe(CATEGORY_KEYS.length);
    for (const [index, art] of drawn.entries()) expect(art, CATEGORY_KEYS[index]).toMatch(/fill-spot-/);
  });

  it("непознат вид получава иконата и името на „Други“", () => {
    expect(markup("нещо-ново")).toBe(markup("other"));
    render(<KindTile kind="нещо-ново" />);
    expect(screen.getByText(categoryLabel("other"))).toBeInTheDocument();
  });

  it("плочката и чипът показват същата рисунка, а четците чуват само името", () => {
    render(
      <>
        <KindTile kind="cake" href="/tarsene?category=cake" />
        <KindChip kind="cake" href="/x" />
      </>,
    );
    const links = screen.getAllByRole("link", { name: categoryLabel("cake") });
    expect(links).toHaveLength(2);
    const [tile, chip] = links.map((link) => link.querySelector("svg"));
    expect(tile?.innerHTML).toBe(chip?.innerHTML);
    for (const link of links) expect(link.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("общите знаци", () => {
  it("всеки знак има рисунка и е само украса", () => {
    expect(Object.keys(SIGN_DRAWINGS).sort()).toEqual([...SIGN_NAMES].sort());
    for (const name of SIGN_NAMES) {
      const { container, unmount } = render(<Icon name={name} />);
      expect(container.querySelector("svg"), name).toHaveAttribute("aria-hidden", "true");
      unmount();
    }
    const { container } = render(<IconPad name="date" />);
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
  });

  it("два знака не са една и съща рисунка; всеки, освен стрелките и „затваряне“, е с цвят", () => {
    const drawn = SIGN_NAMES.map((name) => renderToStaticMarkup(<>{SIGN_DRAWINGS[name].art}</>));
    expect(new Set(drawn).size).toBe(SIGN_NAMES.length);
    const plain = SIGN_NAMES.filter((_, index) => !/fill-spot-|stroke-success/.test(drawn[index]));
    expect(plain).toEqual(["arrow", "back", "close"]);
  });

  it("бутонът само с икона се казва с думи и се натиска", async () => {
    const onClick = vi.fn();
    render(<IconButton name="favourite" label="Запазете" onClick={onClick} />);
    const button = screen.getByRole("button", { name: "Запазете" });
    expect(button).toHaveAttribute("type", "button");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });
});
