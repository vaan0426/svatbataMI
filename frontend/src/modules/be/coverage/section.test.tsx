import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { OwnerCoverage } from "@/lib/api/coverage";

vi.mock("./actions", () => ({ saveCoverageAction: vi.fn() }));

import { CoverageSection } from "./CoverageSection";

const CITIES = [
  { slug: "sofia", name: "София" },
  { slug: "plovdiv", name: "Пловдив" },
  { slug: "varna", name: "Варна" },
];
const SAVED: OwnerCoverage = { can_choose: true, scope: "town", towns: [], own_town: { slug: "sofia", name: "София" } };

const show = (data: Partial<OwnerCoverage> = {}, writes = true, cities = CITIES) =>
  render(<CoverageSection firm={5} writes={writes} cities={cities} result={{ ok: true, data: { ...SAVED, ...data } }} />);
const box = (name: string) => screen.getByRole("checkbox", { name, hidden: true });

describe("„Къде работите“", () => {
  it("трите избора; своят град го няма сред отметките", () => {
    const { container } = show();
    expect(screen.getByRole("radio", { name: new RegExp(t("coverage.form.town")) })).toBeChecked();
    expect(screen.getAllByRole("checkbox", { hidden: true }).map((item) => item.getAttribute("value"))).toEqual(["plovdiv", "varna"]);
    expect(screen.getByText(t("coverage.form.lead"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("coverage.form.submit") })).toBeInTheDocument();
    // Списъкът с градовете се отваря само със стил, за да работи и без JavaScript.
    expect(container.querySelector("fieldset.hidden")?.className).toContain("group-has-[input[value=towns]:checked]:flex");
  });

  it("записаните градове са отметнати", () => {
    show({ scope: "towns", towns: ["varna"] });
    expect(box("Варна")).toBeChecked();
    expect(box("Пловдив")).not.toBeChecked();
  });

  it("ресторант: само изречение, без форма и без увода", () => {
    show({ can_choose: false });
    expect(screen.getByText(t("coverage.form.fixed"))).toBeInTheDocument();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText(t("coverage.form.lead"))).toBeNull();
  });

  it("без право на запис: с думи, без форма", () => {
    show({ scope: "towns", towns: ["varna", "plovdiv"] }, false);
    expect(screen.getByText("Работи в: София, Пловдив и Варна")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("чака нов град: казва се и без право на запис, но не за ресторант", () => {
    const words = t("coverage.form.townWaits", { city: "София", next: "Варна" });
    const waits = (data: Partial<OwnerCoverage>, writes: boolean) =>
      render(<CoverageSection firm={5} writes={writes} cities={CITIES} nextTown="Варна" result={{ ok: true, data: { ...SAVED, ...data } }} />);
    waits({}, false);
    expect(screen.getByText(words)).toBeInTheDocument();
    waits({ can_choose: false }, true);
    expect(screen.getAllByText(words)).toHaveLength(1);
  });

  it("не се зареди (и без градове): казва се и няма форма", () => {
    render(<CoverageSection firm={5} writes cities={CITIES} result={{ ok: false, status: 503 }} />);
    show({}, true, []);
    expect(screen.getAllByText(t("coverage.form.loadFailed"))).toHaveLength(2);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
