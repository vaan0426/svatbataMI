import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

const api = vi.hoisted(() => ({ getSiteStatus: vi.fn() }));
vi.mock("@/lib/api", () => api);
vi.mock("./actions", () => ({ demoSignInAction: vi.fn(async () => ({})) }));

import { DemoSignIn } from "./DemoSignIn";

beforeEach(() => {
  vi.clearAllMocks();
});

const couple = () => screen.queryByRole("button", { name: t("auth.signIn.demoSubmit") });
const venue = () => screen.queryByRole("button", { name: t("auth.signIn.demoVenueSubmit") });

async function show(status: { demo: boolean; demo_venue: boolean }) {
  api.getSiteStatus.mockResolvedValue({ ...status, mail: true });
  return render(<>{await DemoSignIn({ next: null })}</>);
}

/** Какъв профил праща формата на този бутон. */
const profileOf = (button: HTMLElement | null) =>
  button?.closest("form")?.querySelector<HTMLInputElement>('input[name="profile"]')?.value;

describe("пробните входове на /vhod", () => {
  it("двата се предлагат → една карта с двата бутона и честен текст над всеки", async () => {
    await show({ demo: true, demo_venue: true });
    expect(screen.getAllByRole("heading")).toHaveLength(1);
    expect(screen.getByText(t("auth.signIn.demoText"))).toBeInTheDocument();
    expect(screen.getByText(t("auth.signIn.demoVenueText"))).toBeInTheDocument();
    expect(t("auth.signIn.demoText")).toBe("Влизате в общ пробен профил на двойка. Той е само за разглеждане — нищо не се записва.");
    // Само каквото е вярно веднага след натискането: екрани, които още ги няма, не се обещават.
    expect(t("auth.signIn.demoVenueText")).toBe(
      "Влизате в общ пробен профил на примерен ресторант. Ще видите залите, менютата и условията му, както стоят "
        + "в профила на ресторанта. Той е само за разглеждане: формите за въвеждане ги няма и нищо не се записва.",
    );
    expect(t("auth.signIn.demoSubmit")).toBe("Разгледайте като двойка");
    expect(t("auth.signIn.demoVenueSubmit")).toBe("Разгледайте като ресторант");
    expect(profileOf(couple())).toBe("couple");
    expect(profileOf(venue())).toBe("venue");
  });

  it("само на двойка → без бутон за ресторант", async () => {
    await show({ demo: true, demo_venue: false });
    expect(couple()).toBeInTheDocument();
    expect(venue()).toBeNull();
    expect(screen.queryByText(t("auth.signIn.demoVenueText"))).toBeNull();
    expect(screen.queryByRole("separator")).toBeNull();
  });

  it("само на ресторант → само неговият бутон", async () => {
    await show({ demo: false, demo_venue: true });
    expect(venue()).toBeInTheDocument();
    expect(couple()).toBeNull();
  });

  it("нито един (или сървърът не отговаря) → нищо", async () => {
    api.getSiteStatus.mockResolvedValue({ demo: false, demo_venue: false, mail: true });
    expect(await DemoSignIn({ next: null })).toBeNull();
  });
});
