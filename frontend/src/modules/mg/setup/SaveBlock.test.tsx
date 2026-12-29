import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

vi.mock("./saveActions", () => ({ saveToProfileAction: vi.fn() }));

import { EMPTY_ANSWERS } from "./answers";
import { SaveBlock } from "./SaveBlock";

const block = (answers: object, letters = true) =>
  render(<SaveBlock answers={{ ...EMPTY_ANSWERS, ...answers }} today="2026-12-29" citySlugs={["ruse"]} letters={letters} />);

describe("„Запазете отговорите в профил“", () => {
  it("с писма: бутон към регистрацията и тих вход", () => {
    block({ city: "ruse" });
    expect(screen.getByRole("button", { name: t("answers.block.action") })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("answers.block.signIn") })).toBeInTheDocument();
  });

  it("без писма: честно изречение и никакъв бутон за регистрация", () => {
    block({ city: "ruse" }, false);
    expect(screen.queryByRole("button", { name: t("answers.block.action") })).toBeNull();
    expect(screen.getByText(t("answers.block.lettersOff"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("answers.block.signIn") })).toBeInTheDocument();
  });

  it.each([true, false])("вече пратени (писма: %s): не твърди, че са само на устройството", (letters) => {
    render(
      <SaveBlock answers={{ ...EMPTY_ANSWERS, city: "ruse" }} today="2026-12-29" citySlugs={["ruse"]} letters={letters} sent />,
    );
    expect(screen.getByText(t("answers.block.sent"))).toBeInTheDocument();
    expect(screen.queryByText(t("answers.block.moves"))).toBeNull();
    expect(screen.queryByText(t("answers.block.pressed"))).toBeNull();
  });

  it("казва предварително какво няма да се запази", () => {
    block({ guestsFrom: 80 });
    expect(screen.getByText(t("answers.skipped.guestsTo"))).toBeInTheDocument();
    expect(screen.getByText(t("answers.block.nothing"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t("answers.block.action") })).toBeNull();
  });
});
