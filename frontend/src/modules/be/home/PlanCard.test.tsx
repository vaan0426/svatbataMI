import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlanCard } from "./PlanCard";

describe("PlanCard", () => {
  it("ключалката и точката стоят до текста: той и „(предстои)“ са в една обвивка", () => {
    render(
      <PlanCard
        title="За фирмите"
        free={[{ id: "a", label: "Снимки", coming: true }]}
        paid={[{ id: "b", label: "Реклами в сайта и в други платформи", coming: true }]}
      />,
    );
    for (const item of screen.getAllByRole("listitem")) {
      expect(item.className.split(" ")).not.toContain("flex-wrap");
      // Само две неща в реда: знакът и текстът, който сам се пренася до него.
      expect(item.children).toHaveLength(2);
      expect(item.children[1]).toHaveTextContent("(предстои)");
    }
  });
});
