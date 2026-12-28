import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

import { SiteFooter } from "./SiteFooter";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("SiteFooter", () => {
  it("името на марката ползва само --color-brand, за да не се сменя с темата", () => {
    render(<SiteFooter />);
    const classes = screen.getByText(t("brand.name")).className.split(" ");
    expect(classes).toContain("text-brand");
    expect(classes).not.toContain("text-main");
  });
});
