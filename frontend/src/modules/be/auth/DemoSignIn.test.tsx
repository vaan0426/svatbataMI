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

describe("пробният вход на /vhod", () => {
  it("сървърът казва demo: true → карта с честния текст и бутона", async () => {
    api.getSiteStatus.mockResolvedValue({ demo: true, mail: true });
    render(<>{await DemoSignIn({ next: null })}</>);
    expect(screen.getByText(t("auth.signIn.demoText"))).toBeInTheDocument();
    expect(t("auth.signIn.demoText")).toBe("Влизате в общ пробен профил на двойка. Той е само за разглеждане — нищо не се записва.");
    expect(screen.getByRole("button", { name: t("auth.signIn.demoSubmit") })).toBeInTheDocument();
  });

  it("demo: false (или сървърът не отговаря) → нищо", async () => {
    api.getSiteStatus.mockResolvedValue({ demo: false, mail: true });
    expect(await DemoSignIn({ next: null })).toBeNull();
  });
});
