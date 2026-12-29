"use client";

import { useEffect, useState, useSyncExternalStore, type FocusEvent, type ReactNode } from "react";

import { t } from "@/i18n";
import { cx, IconButton } from "@/ui";

// Смяната на двойките на деня — единственото тук, което работи в браузъра. Самите двойки идват
// готови от сървъра. Сменят се сами на около шест секунди; спират, докато мишката или фокусът
// е върху тях, и щом човек сам избере двойка. При „по-малко движение“ и след „Спрете движението“
// в долната лента не се сменят сами.
// Всички са една върху друга, затова блокът е с еднаква височина и страницата не подскача.

export const TURN_MS = 6000;

const CALM = "(prefers-reduced-motion: reduce)";
const calmQuery = () => (typeof window.matchMedia === "function" ? window.matchMedia(CALM) : null);

/** Бутонът „Спрете движението“: признакът на <html> тук само се чете. */
const stopped = () => document.documentElement.dataset.motion === "off";

function watchCalm(onChange: () => void): () => void {
  const query = calmQuery();
  query?.addEventListener("change", onChange);
  const root = new MutationObserver(onChange);
  root.observe(document.documentElement, { attributeFilter: ["data-motion"] });
  return () => {
    query?.removeEventListener("change", onChange);
    root.disconnect();
  };
}

/** Дали човекът е поискал по-малко движение; докато не знаем — смятаме, че да. */
function useCalm(): boolean {
  return useSyncExternalStore(
    watchCalm,
    () => stopped() || (calmQuery()?.matches ?? true),
    () => true,
  );
}

export interface CoupleSlideItem {
  id: string;
  /** „Мария и Георги“ — за надписите на бутоните. */
  names: string;
  content: ReactNode;
}

export function CoupleSlider({ slides }: { slides: readonly CoupleSlideItem[] }) {
  const [index, setIndex] = useState(0);
  const [chosen, setChosen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const calm = useCalm();
  const total = slides.length;
  const moving = total > 1 && !chosen && !hovered && !focused && !calm;

  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(() => setIndex((current) => (current + 1) % total), TURN_MS);
    return () => clearInterval(timer);
  }, [moving, total]);

  const choose = (next: number) => {
    setChosen(true);
    setIndex((next + total) % total);
  };
  const onBlur = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
  };
  const current = slides[index];
  // Обявява се само избраното от човека — смяната от само себе си не прекъсва четенето.
  const news =
    chosen && current ? t("home.couples.announce", { names: current.names, number: index + 1, total }) : "";

  return (
    <section
      aria-label={t("home.couples.label")}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={onBlur}
    >
      <div className="grid grid-cols-[minmax(0,1fr)]">
        {slides.map((slide, position) => {
          const shown = position === index;
          return (
            <div
              key={slide.id}
              // Скритата двойка не се чете и не се стига с клавиатурата.
              inert={!shown}
              aria-hidden={!shown}
              className={cx(
                "col-start-1 row-start-1 min-w-0 transition-[opacity,visibility]",
                shown ? "visible opacity-100 delay-150 duration-500" : "invisible opacity-0 duration-200",
              )}
            >
              {slide.content}
            </div>
          );
        })}
      </div>
      {total > 1 ? (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-6 lg:justify-start">
          <div className="flex items-center gap-3">
            <IconButton name="back" label={t("home.couples.previous")} onClick={() => choose(index - 1)} />
            <span className="min-w-11 text-center text-16 font-extrabold text-main">
              {t("home.couples.counter", { number: index + 1, total })}
            </span>
            <IconButton name="arrow" label={t("home.couples.next")} onClick={() => choose(index + 1)} />
          </div>
          <div className="flex flex-wrap items-center justify-center">
            {slides.map((slide, position) => (
              <button
                key={slide.id}
                type="button"
                aria-label={t("home.couples.show", { names: slide.names })}
                aria-current={position === index ? "true" : undefined}
                onClick={() => choose(position)}
                className="grid size-11 place-items-center rounded-full"
              >
                <span
                  aria-hidden="true"
                  className={cx("h-3 rounded-full border-2 border-main", position === index ? "w-[30px] bg-main" : "w-3 bg-surface")}
                />
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <p aria-live="polite" className="sr-only">
        {news}
      </p>
    </section>
  );
}
