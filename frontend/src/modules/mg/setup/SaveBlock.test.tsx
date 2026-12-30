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

  it.each([
    [true, true, "sentTitle", "sentText"],
    [true, false, "sentTitle", "sentLettersOff"],
    ["old", true, "changedTitle", "changedText"],
    ["old", false, "changedTitle", "changedText"],
  ] as const)("вече пратени (%s, писма: %s): води към писмото и не кани към нова регистрация", (sent, letters, title, text) => {
    render(
      <SaveBlock answers={{ ...EMPTY_ANSWERS, city: "ruse" }} today="2026-12-29" citySlugs={["ruse"]} letters={letters} sent={sent} />,
    );
    expect(screen.getByRole("heading", { name: t(`answers.block.${title}`) })).toBeInTheDocument();
    expect(screen.getByText(t(`answers.block.${text}`))).toBeInTheDocument();
    expect(screen.getByText(t("answers.block.sent"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("nav.pages.checkEmail") })).toHaveAttribute("href", "/proveri-poshtata");
    expect(screen.getByRole("button", { name: t("answers.block.signIn") })).toBeInTheDocument();
    // „Само на устройството“ вече не е вярно, а втора регистрация не е следващата стъпка.
    for (const key of ["title", "text", "lettersOff", "action", "moves", "pressed"] as const) {
      expect(screen.queryByText(t(`answers.block.${key}`))).toBeNull();
    }
    const other = screen.queryByRole("button", { name: t("answers.block.otherEmail") });
    if (letters) expect(other).not.toHaveClass("bg-gold");
    else expect(other).toBeNull();
  });

  it.each([true, "old"] as const)("пратени непълни (%s): не кани да се допълват тук — няма да влязат в изпратеното", (sent) => {
    render(
      <SaveBlock answers={{ ...EMPTY_ANSWERS, guestsFrom: 80 }} today="2026-12-29" citySlugs={["ruse"]} letters sent={sent} />,
    );
    for (const key of ["answers.block.skippedTitle", "answers.skipped.guestsTo", "answers.block.nothing"] as const) {
      expect(screen.queryByText(t(key))).toBeNull();
    }
  });

  it("пратени: не твърди, че имейлът още не е потвърден — може да е станало на друго устройство", () => {
    for (const key of ["sentText", "sentLettersOff"] as const) {
      expect(t(`answers.block.${key}`)).toMatch(/ако още не сте|още не сте/i);
      expect(t(`answers.block.${key}`)).toContain("Ако сте го потвърдили, влезте в профила си.");
    }
  });

  it("без писма: не обещава докога стоят и кога писмата ще тръгнат", () => {
    expect(t("answers.block.lettersOff")).not.toMatch(/дотогава|ще работи|започне/i);
  });

  it("натиснато, но недовършено: казва, че още не са запазени", () => {
    render(
      <SaveBlock answers={{ ...EMPTY_ANSWERS, city: "ruse" }} today="2026-12-29" citySlugs={["ruse"]} letters pressed />,
    );
    expect(screen.getByText(/Отговорите още не са запазени/)).toBeInTheDocument();
  });

  it("казва предварително какво няма да се запази", () => {
    block({ guestsFrom: 80 });
    expect(screen.getByText(t("answers.skipped.guestsTo"))).toBeInTheDocument();
    expect(screen.getByText(t("answers.block.nothing"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t("answers.block.action") })).toBeNull();
  });
});

describe("след „не се пазят“", () => {
  it.each([true, false])("писма %s: предлага запазването наново и не твърди „само на това устройство“", (letters) => {
    const { container } = render(
      <SaveBlock answers={{ ...EMPTY_ANSWERS, city: "ruse" }} today="2026-12-29" citySlugs={["ruse"]} letters={letters} sent="past" pressed />,
    );
    expect(screen.getByRole("heading", { name: t("answers.block.title") })).toBeInTheDocument();
    expect(container).not.toHaveTextContent("само на това устройство, ");
    expect(container).not.toHaveTextContent(t("answers.block.moves"));
    expect(container).not.toHaveTextContent(t("answers.block.pressed"));
    expect(container).not.toHaveTextContent("Стоят само на това устройство");
    // Нищо за чакащи в профила: сървърът току-що е казал, че не се пазят.
    expect(container).not.toHaveTextContent(t("answers.block.sent"));
    expect(screen.queryByRole("link", { name: t("nav.pages.checkEmail") })).toBeNull();
    expect(screen.queryByRole("button", { name: t("answers.block.action") }) !== null).toBe(letters);
  });
});

