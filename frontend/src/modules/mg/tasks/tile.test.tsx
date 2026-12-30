import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { WeddingRight } from "@/lib/api/types";
import { TASKS_PATH } from "@/lib/routes";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const api = vi.hoisted(() => ({
  listWeddings: vi.fn(),
  getCities: vi.fn(),
  getWeddingBudget: vi.fn(),
  getTaskSummary: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("../setup/draft", () => ({ readSetupDraft: vi.fn(async () => null) }));
vi.mock("../wedding/actions", () => ({ createWeddingAction: vi.fn(), updateWeddingAction: vi.fn() }));

import { MyWeddingScreen } from "../MyWeddingScreen";

// Плочката „Задачи“ на „Моята сватба“ води към екрана.

async function tile(rights: WeddingRight[]) {
  session.requireUser.mockResolvedValue({
    user: { email_verified: true },
    weddings: [{ id: 7, my_role: "helper", rights, features: {}, plan: null }],
    businesses: [],
    kind: "personal",
    isDemo: true,
  });
  session.getAccessToken.mockResolvedValue("at");
  api.listWeddings.mockResolvedValue({ ok: true, data: { results: [{ id: 7, title: "Е и Г", date: null, city: null }] } });
  api.getCities.mockResolvedValue({ ok: true, data: [] });
  api.getTaskSummary.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
  render(await MyWeddingScreen());
  const heading = screen.getByRole("heading", { level: 3, name: t("wedding.parts.tasks.title") });
  return within(heading.closest("article") as HTMLElement);
}

describe("плочката „Задачи“", () => {
  it("с право да гледа задачите — „Работи“ и връзка към екрана", async () => {
    const part = await tile(["tasks:read"]);
    expect(part.getByRole("link", { name: t("tasks.open") })).toHaveAttribute("href", TASKS_PATH);
    expect(part.queryByText(t("states.coming"))).toBeNull();
  });

  it("без право — без връзка", async () => {
    const part = await tile([]);
    expect(part.queryByRole("link")).toBeNull();
    expect(part.getByText(t("wedding.parts.noAccess"))).toBeInTheDocument();
  });
});
