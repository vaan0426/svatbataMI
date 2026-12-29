import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./maplibre", () => import("@/test/streetMap"));

import { fake } from "@/test/streetMap";

import { NEAR_MARGIN, STYLE_WAIT_MS, useStreetMap } from "./useStreetMap";

const STYLE = "https://tiles.example.org/styles/test";
const start = vi.fn();

function Stage() {
  const ref = useRef<HTMLDivElement>(null);
  const { status, street, retry } = useStreetMap(ref, { styleUrl: STYLE, start });
  return (
    <>
      <div ref={ref} data-testid="stage" />
      <p data-testid="status">{status}</p>
      <p data-testid="street">{street ? "map" : "none"}</p>
      <button type="button" onClick={retry}>
        retry
      </button>
    </>
  );
}

const status = () => screen.getByTestId("status").textContent;
/** Изчаква вноса на библиотеката и отговора на стила. */
const settle = () => act(() => vi.dynamicImportSettled());

beforeEach(() => {
  fake.reset();
  start.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("картата се зарежда чак когато мястото ѝ наближи", () => {
  it("извън екрана нищо не се тегли и не се прави", async () => {
    let near: (entries: Array<{ isIntersecting: boolean }>) => void = () => {};
    const options = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: typeof near, given: unknown) {
          near = callback;
          options(given);
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    render(<Stage />);
    await settle();
    expect(fake.maps).toHaveLength(0);
    expect(status()).toBe("loading");
    expect(options).toHaveBeenCalledWith({ rootMargin: NEAR_MARGIN });
    act(() => near([{ isIntersecting: false }]));
    await settle();
    expect(fake.maps).toHaveLength(0);
    act(() => near([{ isIntersecting: true }]));
    await settle();
    expect(fake.maps).toHaveLength(1);
    expect(disconnect).toHaveBeenCalled();
    expect(status()).toBe("ready");
  });

  it("една карта и при двойното пускане на React; маха се, щом страницата я напусне", async () => {
    const { unmount } = render(
      <StrictMode>
        <Stage />
      </StrictMode>,
    );
    await settle();
    expect(fake.maps.filter((map) => !map.removed)).toHaveLength(1);
    expect(screen.getByTestId("stage").querySelectorAll("canvas")).toHaveLength(1);
    const map = fake.map;
    unmount();
    expect(map.removed).toBe(true);
  });

  it("настройките: без завъртане, кредитът не се сгъва, превъртането не се улавя, стилът е даденият", async () => {
    render(<Stage />);
    await settle();
    const map = fake.map;
    expect(map.options).toMatchObject({
      minZoom: 5,
      maxZoom: 18,
      maxPitch: 0,
      dragRotate: false,
      renderWorldCopies: false,
      cooperativeGestures: true,
      attributionControl: false,
      maxBounds: [[19, 39], [32, 46.5]],
      fadeDuration: 300,
    });
    expect((map.options.locale as Record<string, string>)["NavigationControl.ZoomIn"]).toBe("Приближете");
    expect(map.rotationOff.sort()).toEqual(["keyboard", "touch"]);
    expect(map.controls.map(({ control, position }) => [(control as { options: unknown }).options, position])).toEqual([
      [{ compact: false }, "bottom-right"],
      [{ showCompass: false }, "top-right"],
    ]);
    expect(map.styleUrl).toBe(STYLE);
    // Стилът минава през преименуването на български.
    const layers = [{ type: "symbol", layout: { "text-field": "{name}" } }];
    expect(map.transformStyle?.(undefined, { layers })).not.toEqual({ layers });
    expect(start).toHaveBeenCalledWith(map);
  });

  it("с по-малко движение имената не се появяват плавно", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }));
    render(<Stage />);
    await settle();
    expect(fake.map.options.fadeDuration).toBe(0);
  });
});

describe("бутонът „Спрете движението“", () => {
  const stopMotion = () => document.documentElement.setAttribute("data-motion", "off");
  afterEach(() => document.documentElement.removeAttribute("data-motion"));

  const target = { center: [25, 42] as [number, number], zoom: 9 };
  const box: [[number, number], [number, number]] = [[22, 41], [28, 44]];

  it("без него движенията от кода остават плавни", async () => {
    render(<Stage />);
    await settle();
    const map = fake.map;
    for (const move of [() => map.easeTo(target), () => map.flyTo(target), () => map.fitBounds(box)]) {
      move();
      expect(map.lastMove?.animate).toBeUndefined();
    }
    expect(map.options.fadeDuration).toBe(300);
  });

  it("натиснат при отворена карта: easeTo, flyTo и fitBounds стават мигновени; пуснат — пак плавни", async () => {
    render(<Stage />);
    await settle();
    const map = fake.map;
    stopMotion();
    for (const move of [() => map.easeTo(target), () => map.flyTo(target), () => map.fitBounds(box, { animate: true })]) {
      move();
      expect(map.lastMove?.animate).toBe(false);
      map.lastMove = null;
    }
    document.documentElement.removeAttribute("data-motion");
    map.easeTo(target);
    expect(map.lastMove).toEqual(target);
  });

  it("натиснат по време на полет — картата спира веднага; след махането ѝ никой не я пипа", async () => {
    const { unmount } = render(<Stage />);
    await settle();
    const map = fake.map;
    expect(map.stops).toBe(0);
    await act(async () => stopMotion());
    expect(map.stops).toBe(1);
    unmount();
    document.documentElement.removeAttribute("data-motion");
    await act(async () => stopMotion());
    expect(map.stops).toBe(1);
  });

  it("плъзгането след пускане не продължава и не прескача", async () => {
    render(<Stage />);
    await settle();
    const map = fake.map;
    const before = { center: map.center, zoom: map.zoom };
    stopMotion();
    map.easeTo({ center: [30, 45], zoom: 12, freezeElevation: true });
    expect(map.lastMove).toEqual({ animate: false });
    expect({ center: map.center, zoom: map.zoom }).toEqual(before);
  });

  it("натиснат преди картата — имената не се появяват плавно", async () => {
    stopMotion();
    render(<Stage />);
    await settle();
    expect(fake.map.options.fadeDuration).toBe(0);
  });
});

describe("когато картата не може да се зареди", () => {
  it("браузър без WebGL", async () => {
    fake.failCreate = true;
    render(<Stage />);
    await settle();
    expect(status()).toBe("failed");
    expect(screen.getByTestId("street")).toHaveTextContent("none");
    expect(screen.getByTestId("stage")).toBeEmptyDOMElement();
  });

  it("доставчикът отказва стила; „Опитайте пак“ прави нова карта", async () => {
    fake.style = "error";
    const user = userEvent.setup();
    render(<Stage />);
    await settle();
    expect(status()).toBe("failed");
    expect(fake.maps.every((map) => map.removed)).toBe(true);
    fake.style = "load";
    await user.click(screen.getByRole("button", { name: "retry" }));
    await settle();
    expect(status()).toBe("ready");
    expect(screen.getByTestId("street")).toHaveTextContent("map");
  });

  it("стилът не идва с минути — след изчакване се казва", async () => {
    vi.useFakeTimers();
    fake.style = "silent";
    render(<Stage />);
    await settle();
    expect(status()).toBe("loading");
    act(() => void vi.advanceTimersByTime(STYLE_WAIT_MS - 1));
    expect(status()).toBe("loading");
    act(() => void vi.advanceTimersByTime(1));
    expect(status()).toBe("failed");
    expect(fake.maps.every((map) => map.removed)).toBe(true);
  });

  it("грешка след стила (една плочка) не маха картата", async () => {
    render(<Stage />);
    await settle();
    await act(async () => fake.map.fire("error", { error: new Error("tile") }));
    expect(status()).toBe("ready");
    expect(fake.map.removed).toBe(false);
  });
});
