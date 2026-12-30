// @vitest-environment node
// Кога „Регистрация“ предлага да вземе отговорите за сватбата.
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ lettersAreSent: vi.fn() }));
vi.mock("@/lib/api", () => api);
vi.mock("@/lib/session", () => ({ redirectIfSignedIn: vi.fn() }));
vi.mock("@/modules/be/auth/AuthScreens", () => ({ RegisterScreen: () => null }));
const draft = vi.hoisted(() => ({ readDraftToSave: vi.fn() }));
vi.mock("@/modules/mg/setup/draft", () => draft);

import RegisterPage from "./page";

const offered = async (query: Record<string, string> = {}) => {
  const page = await RegisterPage({ params: Promise.resolve({}), searchParams: Promise.resolve(query) });
  return (page.props as { withAnswers: boolean }).withAnswers;
};

beforeEach(() => {
  vi.clearAllMocks();
  api.lettersAreSent.mockResolvedValue(true);
  draft.readDraftToSave.mockResolvedValue({ city: "ruse" });
});

describe("/registracia и отговорите за сватбата", () => {
  it("поискани преди малко и писмата работят: с отметка; за фирма — без", async () => {
    expect(await offered()).toBe(true);
    expect(await offered({ kind: "business" })).toBe(false);
  });

  it("без писма (и през „Вход“) няма отметка и обещание", async () => {
    api.lettersAreSent.mockResolvedValue(false);
    expect(await offered()).toBe(false);
  });

  it("без поискани отговори сървърът не се пита за писмата", async () => {
    draft.readDraftToSave.mockResolvedValue(null);
    expect(await offered()).toBe(false);
    expect(api.lettersAreSent).not.toHaveBeenCalled();
  });
});
