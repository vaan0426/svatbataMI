import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FavouriteMark } from "@/lib/api/favourites";

// Един и същи рутер при всяко чертане, както в Next.
const navigation = vi.hoisted(() => {
  const refresh = vi.fn();
  const replace = vi.fn();
  return { params: new URLSearchParams(), path: "/tarsene", refresh, replace, router: { refresh, replace } };
});
vi.mock("next/navigation", () => ({
  useSearchParams: () => navigation.params,
  usePathname: () => navigation.path,
  useRouter: () => navigation.router,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch ?? "auto")} {...rest}>
      {children}
    </a>
  ),
}));
const actions = vi.hoisted(() => ({ heartAction: vi.fn() }));
vi.mock("./actions", () => actions);

import { FavouritesLink } from "./FavouritesLink";
import { Heart } from "./Heart";
import { HeartsProvider } from "./HeartsProvider";
import type { HeartsState } from "./state";

const mark = (overrides: Partial<FavouriteMark> = {}): FavouriteMark => ({
  id: 31,
  business: 7,
  is_private: false,
  has_note: false,
  ...overrides,
});

async function show(state: HeartsState, children: React.ReactNode = <Heart firm={7} name="Липите" />) {
  const view = await act(async () =>
    render(
      <Suspense>
        <HeartsProvider hearts={Promise.resolve(state)}>{children}</HeartsProvider>
      </Suspense>,
    ),
  );
  return view;
}

const couple = (...marks: FavouriteMark[]): HeartsState => ({ mode: "couple", wedding: 4, marks });
const field = (form: HTMLElement, name: string) => form.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;
const form = () => screen.getByRole("button").closest("form") as HTMLElement;

beforeEach(() => {
  navigation.params = new URLSearchParams();
  navigation.path = "/tarsene";
  navigation.refresh.mockReset();
  navigation.replace.mockReset();
  actions.heartAction.mockReset();
});
afterEach(cleanup);

describe("Heart", () => {
  it("без доставчик и без право — нищо", async () => {
    const view = render(<Heart firm={7} name="Липите" />);
    expect(view.container).toBeEmptyDOMElement();
    view.unmount();
    const none = await show({ mode: "none" });
    expect(none.container).toHaveTextContent("");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("двойка без тази фирма: бутон „Добавете в любими“, който праща сватбата и фирмата", async () => {
    await show(couple(mark({ business: 8 })));
    const button = screen.getByRole("button", { name: "Добавете в любими: Липите" });
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect([field(form(), "wedding"), field(form(), "business")]).toEqual(["4", "7"]);
    expect(field(form(), "favourite")).toBeUndefined();
    expect(field(form(), "task")).toBeUndefined();
  });

  it("задачата от адреса отива с добавянето", async () => {
    navigation.params = new URLSearchParams("zadacha=12");
    await show(couple());
    expect(field(form(), "task")).toBe("12");
  });

  it("след успех опреснява екрана от браузъра; след отказ казва защо и не опреснява", async () => {
    actions.heartAction.mockResolvedValue({ ok: true });
    await show(couple());
    await act(async () => void fireEvent.click(screen.getByRole("button")));
    expect(actions.heartAction).toHaveBeenCalledTimes(1);
    expect(navigation.refresh).toHaveBeenCalledTimes(1);
    // Първо рутерът научава адреса, който е пред човека, без да мърда екрана.
    expect(navigation.replace).toHaveBeenCalledWith(window.location.pathname + window.location.search, { scroll: false });
    expect(navigation.replace.mock.invocationCallOrder[0]!).toBeLessThan(navigation.refresh.mock.invocationCallOrder[0]!);
    cleanup();
    navigation.refresh.mockReset();
    actions.heartAction.mockResolvedValue({ ok: false, message: "Не стана." });
    await show(couple());
    await act(async () => void fireEvent.click(screen.getByRole("button")));
    expect(screen.getByRole("alert")).toHaveTextContent("Не стана.");
    expect(navigation.refresh).not.toHaveBeenCalled();
  });

  it("в любими: натиснат бутон, който маха този ред (без задачата)", async () => {
    navigation.params = new URLSearchParams("zadacha=12");
    await show(couple(mark()));
    expect(screen.getByRole("button", { name: "В любими: Липите" })).toHaveAttribute("aria-pressed", "true");
    expect(field(form(), "favourite")).toBe("31");
    expect(field(form(), "task")).toBeUndefined();
  });

  it("скритият ред казва „само за вас“", async () => {
    await show(couple(mark({ is_private: true })));
    expect(screen.getByRole("button", { name: "В любими · само за вас: Липите" })).toBeInTheDocument();
  });

  it("с бележка — връзка към реда, не бутон, за да не се изгуби написаното", async () => {
    await show(couple(mark({ has_note: true })));
    expect(screen.queryByRole("button")).toBeNull();
    const link = screen.getByRole("link", { name: "В любими: Липите" });
    expect(link).toHaveAttribute("href", "/moyata-svatba/lyubimi#lyubima-31");
    expect(link).toHaveAttribute("data-prefetch", "false");
  });

  it("с два реда за фирмата — връзка към този с бележката; „само за вас“ само когато и двата са скрити", async () => {
    await show(couple(mark({ id: 1 }), mark({ id: 2, is_private: true, has_note: true })));
    expect(screen.getByRole("link", { name: "В любими: Липите" })).toHaveAttribute("href", "/moyata-svatba/lyubimi#lyubima-2");
  });

  it("без вход: към входа и обратно при същата фирма, с филтрите, избора и задачата", async () => {
    navigation.params = new URLSearchParams("city=sofia&izbrani=venue.3&zadacha=5");
    await show({ mode: "visitor" });
    const link = screen.getByRole("link", { name: /^Добавете в любими\s*· след вход: Липите$/ });
    expect(link).toHaveAttribute(
      "href",
      "/vhod?next=" + encodeURIComponent("/tarsene?city=sofia&izbrani=venue.3&zadacha=5#rezultat-7"),
    );
    expect(link).toHaveAttribute("data-prefetch", "false");
  });

  it("без вход на страницата на фирма: връщане на нея, без котва", async () => {
    navigation.path = "/firmi/7";
    await show({ mode: "visitor" });
    expect(screen.getByRole("link")).toHaveAttribute("href", "/vhod?next=%2Ffirmi%2F7");
  });

  it("двойка без сватба: връзка към „Любими“", async () => {
    await show({ mode: "noWedding" });
    expect(screen.getByRole("link", { name: "Добавете в любими: Липите" })).toHaveAttribute("href", "/moyata-svatba/lyubimi");
  });

  it("пробният профил: знак с думи при неговите, нищо при другите, никъде бутон", async () => {
    await show({ mode: "demo", marks: [mark({ is_private: true })] }, <Heart firm={7} name="Липите" />);
    expect(screen.getByText(/В любими · само за вас/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    cleanup();
    const other = await show({ mode: "demo", marks: [mark()] }, <Heart firm={99} name="Друга" />);
    expect(other.container).toHaveTextContent("");
  });
});

describe("Heart — бележка, написана след отварянето на страницата", () => {
  const press = async () => act(async () => void fireEvent.click(screen.getByRole("button")));

  it("не я маха: опреснява, казва защо и води към реда с избора и задачата", async () => {
    navigation.params = new URLSearchParams("izbrani=venue.3&zadacha=5");
    actions.heartAction.mockResolvedValue({ ok: false, noted: 31 });
    const view = await show(couple(mark()));
    await press();
    expect(navigation.refresh).toHaveBeenCalledTimes(1);
    const words = /Към тази фирма вече има бележка, затова не я махнахме\./;
    expect(screen.getByRole("alert")).toHaveTextContent(words);
    const href = "/moyata-svatba/lyubimi?izbrani=venue.3&zadacha=5#lyubima-31";
    const open = screen.getByRole("link", { name: "Отворете я в „Любими“: Липите" });
    expect(open).toHaveAttribute("href", href);
    expect(open).toHaveFocus();
    // Новите марки носят бележката: на мястото на бутона идва връзка, а изречението остава.
    await act(async () =>
      view.rerender(
        <Suspense>
          <HeartsProvider hearts={Promise.resolve(couple(mark({ has_note: true })))}>
            <Heart firm={7} name="Липите" />
          </HeartsProvider>
        </Suspense>,
      ),
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("link", { name: "В любими: Липите" })).toHaveAttribute("href", href);
    expect(screen.getByRole("alert")).toHaveTextContent(words);
  });
});

describe("Heart — избраните и задачата в адреса", () => {
  it("връзката към реда ги носи", async () => {
    navigation.params = new URLSearchParams("zadacha=12&izbrani=venue.3");
    await show(couple(mark({ has_note: true })));
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/moyata-svatba/lyubimi?izbrani=venue.3&zadacha=12#lyubima-31",
    );
  });

  it("„Любими: N“ също", async () => {
    navigation.params = new URLSearchParams("category=venue&zadacha=12&izbrani=venue.3");
    await show(couple(mark()), <FavouritesLink />);
    expect(screen.getByRole("link", { name: "Любими: 1" })).toHaveAttribute(
      "href",
      "/moyata-svatba/lyubimi?izbrani=venue.3&zadacha=12",
    );
  });
});

describe("Heart до бутона за запитване (страницата на фирма)", () => {
  const WORDS = /Запитване оттук ще се вижда и от двамата/;
  const page = <Heart firm={7} name="Липите" warnShared />;

  it("скрит любим и без задача — казва, че запитването няма да е скрито", async () => {
    await show(couple(mark({ is_private: true })), page);
    expect(screen.getByText(WORDS)).toBeInTheDocument();
    cleanup();
    await show(couple(mark({ is_private: true, has_note: true })), page);
    expect(screen.getByText(WORDS)).toBeInTheDocument();
  });

  it("не го казва: общ ред, без ред, от задача, в картите на търсенето и в пробния профил", async () => {
    const hidden = mark({ is_private: true });
    // Пробният профил няма бутон за запитване на страницата — изречението няма за какво да е.
    await show({ mode: "demo", marks: [hidden] }, page);
    expect(screen.queryByText(WORDS)).toBeNull();
    cleanup();
    for (const marks of [[], [mark()], [hidden, mark({ id: 32 })]]) {
      await show(couple(...marks), page);
      expect(screen.queryByText(WORDS)).toBeNull();
      cleanup();
    }
    await show(couple(hidden));
    expect(screen.queryByText(WORDS)).toBeNull();
    cleanup();
    navigation.params = new URLSearchParams("zadacha=12");
    await show(couple(hidden), page);
    expect(screen.queryByText(WORDS)).toBeNull();
  });
});

describe("FavouritesLink", () => {
  it("за двойка: „Любими: N“ по редовете, които тя вижда", async () => {
    await show(couple(mark(), mark({ id: 32, business: 8 })), <FavouritesLink />);
    expect(screen.getByRole("link", { name: "Любими: 2" })).toHaveAttribute("href", "/moyata-svatba/lyubimi");
    cleanup();
    await show({ mode: "demo", marks: [] }, <FavouritesLink />);
    expect(screen.getByRole("link", { name: "Любими: 0" })).toBeInTheDocument();
  });

  it("за посетител, без сватба и без право — няма", async () => {
    for (const state of [{ mode: "visitor" }, { mode: "noWedding" }, { mode: "none" }] as HeartsState[]) {
      await show(state, <FavouritesLink />);
      expect(screen.queryByRole("link"), state.mode).toBeNull();
      cleanup();
    }
  });
});
