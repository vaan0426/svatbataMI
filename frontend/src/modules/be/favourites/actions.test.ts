// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ addFavourite: vi.fn(), changeFavourite: vi.fn(), removeFavourite: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
class Redirected extends Error {
  constructor(readonly href: string) {
    super(href);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (href: string) => {
    throw new Redirected(href);
  },
}));

import { changeFavouriteAction, heartAction, removeFavouriteAction } from "./actions";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

async function redirected(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (error) {
    if (error instanceof Redirected) return error.href;
    throw error;
  }
  throw new Error("no redirect");
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue({ ok: true, data: null });
  cache.refresh.mockReset();
  session.getSession.mockResolvedValue({ isDemo: false });
  session.getAccessToken.mockResolvedValue("token");
});

describe("без вход и с пробен профил", () => {
  const all = [
    () => heartAction({}, form({ wedding: "4", business: "7" })),
    () => heartAction({}, form({ wedding: "4", favourite: "31" })),
    () => removeFavouriteAction({}, form({ wedding: "4", favourite: "31" })),
    () => changeFavouriteAction({}, form({ wedding: "4", favourite: "31", note: "x" })),
  ];

  it("нищо не стига до сървъра", async () => {
    session.getSession.mockResolvedValue(null);
    for (const run of all) expect((await run()).message).toBe("Влезте в профила си, за да продължите.");
    session.getSession.mockResolvedValue({ isDemo: true });
    for (const run of all) expect((await run()).message).toMatch(/пробния профил/);
    for (const fn of Object.values(api)) expect(fn).not.toHaveBeenCalled();
    expect(cache.refresh).not.toHaveBeenCalled();
  });
});

describe("heartAction", () => {
  it("добавя с задачата от адреса; екрана опреснява самото сърце, не действието", async () => {
    expect(await heartAction({}, form({ wedding: "4", business: "7", task: "12" }))).toEqual({ ok: true });
    expect(api.addFavourite).toHaveBeenCalledWith("token", 4, 7, 12);
    // refresh() тук връща търсенето най-горе, когато в адреса има избрани фирми.
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("с номер на ред — маха го; вече махнат също е успех", async () => {
    api.removeFavourite.mockResolvedValue({ ok: false, status: 404 });
    expect(await heartAction({}, form({ wedding: "4", business: "7", favourite: "31" }))).toEqual({ ok: true });
    // Без потвърждение: ред с бележка не се трие.
    expect(api.removeFavourite).toHaveBeenCalledWith("token", 4, 31, { onlyWithoutNote: true });
    expect(api.addFavourite).not.toHaveBeenCalled();
  });

  it("редът междувременно е получил бележка — казва кой ред, без да хвърля грешка", async () => {
    api.removeFavourite.mockResolvedValue({ ok: false, status: 400, code: "favourite_has_note" });
    const state = await heartAction({}, form({ wedding: "4", business: "7", favourite: "31" }));
    expect(state).toEqual({ ok: false, noted: 31 });
  });

  it("сгрешени номера не стигат до сървъра", async () => {
    const wrong: Record<string, string>[] = [{}, { wedding: "4" }, { wedding: "4", business: "x" }, { wedding: "4", favourite: "0" }];
    for (const fields of wrong) {
      expect((await heartAction({}, form(fields))).ok).toBe(false);
    }
    expect(api.addFavourite).not.toHaveBeenCalled();
    expect(api.removeFavourite).not.toHaveBeenCalled();
  });

  it("отказите са с наши думи", async () => {
    const answers = [
      [{ ok: false, status: 400, code: "favourites_full", detail: "server words" }, /най-многото любими/],
      [{ ok: false, status: 400, fieldErrors: { business: ["server words"] } }, /вече не може да се добави/],
      [{ ok: false, status: 400, fieldErrors: { task: ["server words"] } }, /вече я няма/],
      [{ ok: false, status: 403, code: "email_not_verified" }, /потвърдете имейла/],
      [{ ok: false, status: 0, code: "unreachable" }, /Сървърът се събужда/],
    ] as const;
    for (const [answer, words] of answers) {
      api.addFavourite.mockResolvedValue(answer);
      const state = await heartAction({}, form({ wedding: "4", business: "7" }));
      expect(state.ok).toBe(false);
      expect(state.message).toMatch(words);
      expect(state.message).not.toContain("server words");
    }
    expect(cache.refresh).not.toHaveBeenCalled();
  });
});

describe("removeFavouriteAction", () => {
  it("маха и връща в списъка с бележка; 404 също е махната", async () => {
    for (const answer of [{ ok: true, data: null }, { ok: false, status: 404 }]) {
      api.removeFavourite.mockResolvedValue(answer);
      const href = await redirected(removeFavouriteAction({}, form({ wedding: "4", favourite: "31" })));
      expect(href).toMatch(/^\/moyata-svatba\/lyubimi\?gotovo=mahnata&hod=/);
    }
  });

  it("избраните за запитване остават, без махнатата фирма", async () => {
    const data = { wedding: "4", favourite: "31", business: "7", izbrani: "venue.7.9" };
    expect(await redirected(removeFavouriteAction({}, form(data)))).toMatch(/&izbrani=venue\.9&hod=/);
    expect(await redirected(removeFavouriteAction({}, form({ ...data, izbrani: "venue.7" })))).not.toMatch(/izbrani/);
    expect(await redirected(removeFavouriteAction({}, form({ ...data, izbrani: "глупости" })))).not.toMatch(/izbrani/);
  });

  it("направо от реда не трие бележка; потвърдената стъпка я трие", async () => {
    await redirected(removeFavouriteAction({}, form({ wedding: "4", favourite: "31", unnoted: "1" })));
    expect(api.removeFavourite).toHaveBeenLastCalledWith("token", 4, 31, { onlyWithoutNote: true });
    await redirected(removeFavouriteAction({}, form({ wedding: "4", favourite: "31" })));
    expect(api.removeFavourite).toHaveBeenLastCalledWith("token", 4, 31, { onlyWithoutNote: false });
  });

  it("появила се бележка — към стъпката, която я показва и пита, с избора и задачата", async () => {
    api.removeFavourite.mockResolvedValue({ ok: false, status: 400, code: "favourite_has_note" });
    const data = { wedding: "4", favourite: "31", business: "7", unnoted: "1", izbrani: "venue.7", zadacha: "12" };
    expect(await redirected(removeFavouriteAction({}, form(data)))).toBe(
      "/moyata-svatba/lyubimi?iztrivane=31&izbrani=venue.7&zadacha=12",
    );
    expect(cache.refresh).toHaveBeenCalled();
  });

  it("задачата от адреса остава след махането", async () => {
    const data = { wedding: "4", favourite: "31", business: "7", zadacha: "12" };
    expect(await redirected(removeFavouriteAction({}, form(data)))).toMatch(/\?gotovo=mahnata&zadacha=12&hod=/);
    expect(await redirected(removeFavouriteAction({}, form({ ...data, zadacha: "глупости" })))).not.toMatch(/zadacha/);
  });

  it("друг отказ остава на екрана", async () => {
    api.removeFavourite.mockResolvedValue({ ok: false, status: 500 });
    const state = await removeFavouriteAction({}, form({ wedding: "4", favourite: "31" }));
    expect(state.ok).toBe(false);
    expect(cache.refresh).not.toHaveBeenCalled();
  });
});

describe("changeFavouriteAction", () => {
  const sent = (extra: Record<string, string> = {}) => form({ wedding: "4", favourite: "31", note: "  Звънни\r\nим ", ...extra });

  it("праща бележката и кой вижда, после казва „Запазено“ при реда", async () => {
    const href = await redirected(changeFavouriteAction({}, sent({ who: "mine" })));
    expect(api.changeFavourite).toHaveBeenCalledWith("token", 4, 31, { note: "Звънни\nим", is_private: true });
    expect(href).toMatch(/\?gotovo=zapisana&red=31&hod=/);
    await redirected(changeFavouriteAction({}, sent({ who: "both" })));
    expect(api.changeFavourite).toHaveBeenLastCalledWith("token", 4, 31, { note: "Звънни\nим", is_private: false });
  });

  it("станала скрита, фирмата излиза от избраните; иначе изборът остава", async () => {
    const choice = { business: "7", izbrani: "venue.7.9" };
    expect(await redirected(changeFavouriteAction({}, sent({ ...choice, who: "mine" })))).toMatch(/izbrani=venue\.9&/);
    expect(await redirected(changeFavouriteAction({}, sent({ ...choice, who: "both" })))).toMatch(/izbrani=venue\.7\.9&/);
  });

  it("задачата от адреса остава след записа и при вече махнат ред", async () => {
    expect(await redirected(changeFavouriteAction({}, sent({ zadacha: "12", who: "mine" })))).toMatch(/&zadacha=12&hod=/);
    api.changeFavourite.mockResolvedValue({ ok: false, status: 404 });
    expect(await redirected(changeFavouriteAction({}, sent({ zadacha: "12" })))).toMatch(/lipsva&zadacha=12&hod=/);
  });

  it("без избор за видимостта тя не се праща", async () => {
    await redirected(changeFavouriteAction({}, sent()));
    expect(api.changeFavourite).toHaveBeenCalledWith("token", 4, 31, { note: "Звънни\nим" });
  });

  it("дълга бележка и непознат избор не стигат до сървъра", async () => {
    const long = await changeFavouriteAction({}, sent({ note: "а".repeat(501) }));
    expect(long.fieldErrors?.note).toMatch(/500/);
    expect((await changeFavouriteAction({}, sent({ who: "all" }))).ok).toBe(false);
    expect(api.changeFavourite).not.toHaveBeenCalled();
  });

  it("вече махнат ред — обратно в списъка с обяснение", async () => {
    api.changeFavourite.mockResolvedValue({ ok: false, status: 404 });
    expect(await redirected(changeFavouriteAction({}, sent()))).toMatch(/gotovo=lipsva/);
  });

  it("„не може да се скрие“ и „вече е в списъка“ — с наши думи, попълненото остава", async () => {
    for (const [code, words] of [["cannot_hide", /само този, който я е добавил/], ["already_in_list", /вече е в този списък/]] as const) {
      api.changeFavourite.mockResolvedValue({ ok: false, status: 400, code, detail: "server words" });
      const state = await changeFavouriteAction({}, sent({ who: "mine" }));
      expect(state.message).toMatch(words);
      expect(state.values).toEqual({ note: "Звънни\nим", who: "mine" });
    }
  });
});
