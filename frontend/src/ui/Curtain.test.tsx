import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Curtain, CURTAIN_FADE_MS, CURTAIN_MIN_MS, CURTAIN_SAFETY_MS, CurtainLink } from "./Curtain";
import { PageSkeleton } from "./Skeleton";

// Завесата между страниците. next/link тук е истинският; адресът идва от подменения usePathname.
const navigation = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.path }));

const TEXT = "Започвам търсенето…";
/** jsdom не отваря страници: спираме само това, след като сайтът е видял натискането. */
const stay = (event: Event) => event.preventDefault();

/**
 * Какво стои под адреса: готова страница (със заглавие), „зарежда се“, заглавие с още чакаща част
 * или нищо — както в мига, в който сървърът пренасочва.
 */
type Shown = "page" | "loading" | "partial" | "empty";

function Site({ shown = "page", target }: { shown?: Shown; target?: string }) {
  return (
    <>
      <CurtainLink href="/tarsene" starting={TEXT} target={target}>
        link
      </CurtainLink>
      <main>
        {shown === "page" || shown === "partial" ? <h1>heading</h1> : null}
        {shown === "loading" || shown === "partial" ? <PageSkeleton /> : null}
      </main>
      <Curtain />
    </>
  );
}

const press = (init?: MouseEventInit) => fireEvent.click(screen.getByRole("link"), init);
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const veil = () => screen.queryByText(TEXT)?.parentElement ?? null;

function open(props: Parameters<typeof Site>[0] = {}) {
  const view = render(<Site {...props} />);
  /** Новата страница е дошла: адресът е друг. */
  const arrive = (path = "/tarsene", next: Parameters<typeof Site>[0] = props) => {
    navigation.path = path;
    view.rerender(<Site {...next} />);
  };
  return { ...view, arrive };
}

beforeEach(() => {
  vi.useFakeTimers();
  navigation.path = "/";
  document.documentElement.removeAttribute("data-motion");
  window.addEventListener("click", stay);
});

afterEach(() => {
  window.removeEventListener("click", stay);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("кога се спуска", () => {
  it("при обикновено натискане: текстът се чете от екранен четец, цветчетата са само украса", () => {
    const { container } = open();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    press();
    expect(screen.getByRole("status")).toHaveTextContent(TEXT);
    const flowers = container.querySelectorAll("svg.motion-spin");
    expect(flowers.length).toBeGreaterThanOrEqual(3);
    expect(flowers.length).toBeLessThanOrEqual(5);
    for (const flower of flowers) expect(flower.closest("[aria-hidden='true']")).not.toBeNull();
    expect(veil()).toHaveClass("fixed", "inset-0", "bg-page");
    expect(veil()).not.toHaveClass("pointer-events-none");
  });

  it("не взема фокуса", () => {
    open();
    screen.getByRole("link").focus();
    press();
    expect(screen.getByRole("link")).toHaveFocus();
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
    ["Meta", { metaKey: true }],
    ["средния бутон", { button: 1 }],
    ["десния бутон", { button: 2 }],
  ])("не се спуска с %s", (_name, init) => {
    open();
    press(init);
    expect(veil()).toBeNull();
  });

  it("не се спуска, когато връзката отваря нов раздел", () => {
    open({ target: "_blank" });
    press();
    expect(veil()).toBeNull();
  });

  it("не се спуска при по-малко движение от устройството", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }));
    open();
    press();
    expect(veil()).toBeNull();
  });

  it("не се спуска при спрени движения на сайта (data-motion=\"off\")", () => {
    document.documentElement.setAttribute("data-motion", "off");
    open();
    press();
    expect(veil()).toBeNull();
  });
});

describe("кога се вдига", () => {
  it("новата страница е дошла веднага — пак стои най-малкото време, после избледнява", () => {
    const { arrive } = open();
    press();
    arrive();
    wait(CURTAIN_MIN_MS - 1);
    expect(veil()).not.toHaveClass("opacity-0");
    wait(1);
    // Щом избледнява, не лови натискания.
    expect(veil()).toHaveClass("opacity-0", "pointer-events-none");
    wait(CURTAIN_FADE_MS);
    expect(veil()).toBeNull();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("най-малкото време е минало, но страницата я няма — чака я", () => {
    const { arrive } = open();
    press();
    wait(CURTAIN_MIN_MS + 2000);
    expect(veil()).not.toHaveClass("opacity-0");
    arrive();
    wait(0);
    expect(veil()).toHaveClass("opacity-0");
    wait(CURTAIN_FADE_MS);
    expect(veil()).toBeNull();
  });

  it.each([
    ["само „зарежда се“", "loading"],
    ["заглавие и още „зарежда се“", "partial"],
  ] as const)("новият адрес показва %s — чака самата страница", (_name, shown) => {
    const { arrive } = open();
    press();
    arrive("/tarsene", { shown });
    wait(CURTAIN_MIN_MS + 1000);
    expect(veil()).not.toHaveClass("opacity-0");
    arrive("/tarsene", { shown: "page" });
    wait(100);
    expect(veil()).toHaveClass("opacity-0");
  });

  it("пренасочване на сървъра: празният междинен адрес не я вдига, чака съдържанието на крайната страница", () => {
    const { arrive } = open();
    press();
    // Най-малкото време вече е минало, когато сървърът отговори.
    wait(CURTAIN_MIN_MS + 900);
    arrive("/registracia", { shown: "empty" });
    wait(100);
    expect(veil()).not.toHaveClass("opacity-0");
    arrive("/moyata-svatba", { shown: "loading" });
    wait(1700);
    expect(veil()).not.toHaveClass("opacity-0");
    arrive("/moyata-svatba", { shown: "page" });
    wait(100);
    expect(veil()).toHaveClass("opacity-0");
  });

  it("страницата не идва — предпазителят я маха", () => {
    open();
    press();
    wait(CURTAIN_SAFETY_MS - 1);
    expect(veil()).not.toHaveClass("opacity-0");
    wait(1);
    expect(veil()).toHaveClass("opacity-0");
    wait(CURTAIN_FADE_MS);
    expect(veil()).toBeNull();
  });

  it("„назад“ я маха веднага, а следващото натискане пак я спуска", () => {
    const { arrive } = open();
    press();
    arrive();
    act(() => void window.dispatchEvent(new PopStateEvent("popstate")));
    expect(veil()).toBeNull();
    arrive("/");
    expect(veil()).toBeNull();
    press();
    expect(veil()).not.toBeNull();
    wait(CURTAIN_MIN_MS + 500);
    // Отброяването е от новото натискане: страницата още я няма.
    expect(veil()).not.toHaveClass("opacity-0");
  });

  it("страница, върната от паметта на браузъра (pageshow), идва без завеса", () => {
    open();
    press();
    const shown = (persisted: boolean) => {
      const event = new Event("pageshow");
      Object.defineProperty(event, "persisted", { value: persisted });
      act(() => void window.dispatchEvent(event));
    };
    // Първото зареждане (не е от паметта) не пречи на вече натиснатото.
    shown(false);
    expect(veil()).not.toBeNull();
    shown(true);
    expect(veil()).toBeNull();
  });
});
