// @vitest-environment node
import { describe, expect, it } from "vitest";

import { shortDescription } from "./summary";

describe("краткото описание", () => {
  it("взима първото изречение", () => {
    expect(shortDescription("Зала с голяма градина край реката. Имаме и паркинг за гостите.")).toBe(
      "Зала с голяма градина край реката.",
    );
  });

  it("точка след съкращение не е край на изречение", () => {
    expect(shortDescription("Намираме се в гр. София, на ул. Раковски, до парка. Заповядайте.")).toBe(
      "Намираме се в гр. София, на ул. Раковски, до парка.",
    );
  });

  it("твърде кратко първо изречение не стига", () => {
    expect(shortDescription("Здравейте! Ние сме семеен ресторант с градина.")).toBe(
      "Здравейте! Ние сме семеен ресторант с градина.",
    );
  });

  it("дълъг текст се реже на дума, около 140 знака, с многоточие", () => {
    const long = `${"сватбено тържество, ".repeat(20)}край`;
    const short = shortDescription(long);
    expect(short.length).toBeLessThanOrEqual(141);
    expect(short).toMatch(/(сватбено|тържество)\u2026$/);
  });

  it("една безкрайна дума също се реже; празното остава празно", () => {
    expect(shortDescription("а".repeat(400))).toBe(`${"а".repeat(140)}\u2026`);
    expect(shortDescription("  \n ")).toBe("");
    expect(shortDescription(null)).toBe("");
    expect(shortDescription("Кратко")).toBe("Кратко");
  });
});
