import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import { KindChip } from "@/ui";

import { FirmPhoto } from "./FirmPhoto";

const box = () => screen.getByText(t("common.noPhoto")).parentElement?.className.split(" ") ?? [];

describe("FirmPhoto", () => {
  it("без снимка: много светло поле с рамка, не плътна подложка", () => {
    render(<FirmPhoto src={null} alt="" kind="venue" />);
    expect(box()).toEqual(expect.arrayContaining(["bg-tint", "border", "border-line", "aspect-[4/3]"]));
    expect(box()).not.toContain("bg-tint-strong");
  });

  it("без снимка: иконата е същата като в чипа за вида до нея", () => {
    const { container } = render(
      <>
        <FirmPhoto src={null} alt="" kind="venue" />
        <KindChip kind="venue" />
      </>,
    );
    const [photo, chip] = container.querySelectorAll("svg");
    expect(photo.innerHTML).toBe(chip.innerHTML);
  });

  it("в списък празното поле е по-ниско на тесен екран", () => {
    render(<FirmPhoto src={null} alt="" kind="venue" compact />);
    expect(box()).toEqual(expect.arrayContaining(["aspect-[2/1]", "sm:aspect-[4/3]"]));
    expect(box()).not.toContain("aspect-[4/3]");
  });

  it("истинската снимка остава 4:3 и в списък", () => {
    render(<FirmPhoto src="https://example.com/1.jpg" alt="Залата" kind="venue" compact />);
    const classes = screen.getByRole("img", { name: "Залата" }).className.split(" ");
    expect(classes).toContain("aspect-[4/3]");
    expect(classes).not.toContain("aspect-[2/1]");
  });
});
