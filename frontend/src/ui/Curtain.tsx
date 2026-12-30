"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ComponentProps, type CSSProperties, type MouseEvent } from "react";

import { motionStopped } from "@/lib/motion";

import { cx } from "./cx";

// Завесата между страниците: кремава повърхност, въртящи се цветчета и кратък текст. Това е
// ЕДИНСТВЕНОТО изключение от „движението е само украса и нищо не го чака“ — по искане на
// собственика (пази го src/test/rules/motion.test.ts). Заявката за новата страница тръгва при
// самото натискане; завесата само покрива чакането. Движенията са в globals.css.

/** Толкова стои най-малко, за да се видят цветчетата. */
export const CURTAIN_MIN_MS = 1100;
/** След толкова се маха и без да е дошла нова страница. */
export const CURTAIN_SAFETY_MS = 10_000;
/** Колко трае избледняването (същото като .motion-fade). */
export const CURTAIN_FADE_MS = 300;

const OPEN = "svatbatami:curtain";
/** „Зарежда се“ на цяла страница (PageSkeleton): докато го има, страницата още не е дошла. */
const PAGE_SKELETON = "[data-page-skeleton]";
/**
 * Заглавието в съдържанието — всяка страница, и тази с грешка, има такова. Без него адресът може
 * вече да е нов, а страницата още празна: когато сървърът пренасочва, рутерът спира за миг там.
 */
const PAGE_CONTENT = "main h1";

/** Обикновено натискане в същия раздел на браузъра: без клавиш и не с друг бутон на мишката. */
function isPlainPress(event: MouseEvent<HTMLAnchorElement>): boolean {
  const target = event.currentTarget.getAttribute("target");
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) &&
    (!target || target === "_self")
  );
}

/** Човекът е поискал по-малко движение — от устройството или от бутона на сайта. */
function movementOff(): boolean {
  if (motionStopped()) return true;
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Връзка, която спуска завесата с текста starting. Иначе е обикновен Link: без JavaScript,
 * с Ctrl или със средния бутон и при изключени движения се държи като всяка друга връзка.
 */
export function CurtainLink({ starting, onClick, ...props }: ComponentProps<typeof Link> & { starting: string }) {
  return (
    <Link
      {...props}
      onClick={(event) => {
        onClick?.(event);
        if (isPlainPress(event) && !movementOff()) {
          window.dispatchEvent(new CustomEvent<string>(OPEN, { detail: starting }));
        }
      }}
    />
  );
}

const BLOSSOMS = [
  { size: "size-9", fill: "fill-spot-lilac", time: "3.6s" },
  { size: "size-12", fill: "fill-petal-light", time: "2.8s" },
  { size: "size-16", fill: "fill-spot-rose", time: "3.2s" },
  { size: "size-12", fill: "fill-petal-gold", time: "2.5s" },
  { size: "size-9", fill: "fill-spot-lilac", time: "3s" },
] as const;

/** Пет цветчета „линия с цвят“, всяко се върти със своя скорост — само украса. */
function Blossoms() {
  return (
    <div aria-hidden="true" className="flex items-center justify-center gap-3 sm:gap-5">
      {BLOSSOMS.map((blossom, index) => (
        <svg
          key={index}
          focusable="false"
          viewBox="-24 -24 48 48"
          className={cx("motion-spin shrink-0", blossom.size)}
          style={{ "--motion-time": blossom.time } as CSSProperties}
        >
          {[0, 72, 144, 216, 288].map((angle) => (
            <path
              key={angle}
              d="M0-3C-9-6-13-13-9-19C-6-23-2-22 0-19C2-22 6-23 9-19C13-13 9-6 0-3z"
              transform={`rotate(${angle})`}
              className={cx("stroke-petal-line", blossom.fill)}
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          ))}
          <circle r="6" className="fill-spot-gold stroke-icon" strokeWidth="1.6" />
        </svg>
      ))}
    </div>
  );
}

/**
 * Самата завеса. Стои веднъж в основната рамка (app/layout.tsx), за да преживее смяната на
 * страницата. Маха се, когато новият адрес е дошъл със съдържанието си (има заглавие и няма
 * „зарежда се“) и е минало най-малкото време; „назад“ я маха веднага. Не взема фокуса; щом
 * избледнява, не лови натискания.
 */
export function Curtain() {
  const pathname = usePathname();
  const shownPath = useRef(pathname);
  const [veil, setVeil] = useState<{ text: string; from: string; at: number } | null>(null);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    shownPath.current = pathname;
  }, [pathname]);

  useEffect(() => {
    const open = (event: Event) => {
      setLeaving(false);
      setVeil({ text: (event as CustomEvent<string>).detail, from: shownPath.current, at: Date.now() });
    };
    const drop = () => {
      setVeil(null);
      setLeaving(false);
    };
    // Страницата, върната от паметта на браузъра, идва такава, каквато е оставена.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) drop();
    };
    window.addEventListener(OPEN, open);
    window.addEventListener("popstate", drop);
    window.addEventListener("pageshow", restored);
    return () => {
      window.removeEventListener(OPEN, open);
      window.removeEventListener("popstate", drop);
      window.removeEventListener("pageshow", restored);
    };
  }, []);

  // Предпазителят: каквото и да стане, завесата не остава.
  useEffect(() => {
    if (!veil) return;
    const timer = setTimeout(() => setLeaving(true), CURTAIN_SAFETY_MS);
    return () => clearTimeout(timer);
  }, [veil]);

  // Новият адрес е тук: чакаме остатъка от най-малкото време и съдържанието на страницата.
  useEffect(() => {
    if (!veil || pathname === veil.from) return;
    let timer: ReturnType<typeof setTimeout>;
    const left = () => veil.at + CURTAIN_MIN_MS - Date.now();
    const check = () => {
      const arrived = !document.querySelector(PAGE_SKELETON) && document.querySelector(PAGE_CONTENT) !== null;
      if (left() <= 0 && arrived) setLeaving(true);
      else timer = setTimeout(check, Math.max(left(), 100));
    };
    timer = setTimeout(check, Math.max(left(), 0));
    return () => clearTimeout(timer);
  }, [veil, pathname]);

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => {
      setVeil(null);
      setLeaving(false);
    }, CURTAIN_FADE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  // Обвивката с role="status" стои винаги, за да бъде прочетен текстът, щом се появи.
  return (
    <div role="status">
      {veil ? (
        <div
          className={cx(
            "motion-veil motion-fade fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-page px-4 text-center",
            leaving && "pointer-events-none opacity-0",
          )}
        >
          <Blossoms />
          <p className="font-display text-26 font-semibold text-balance text-main sm:text-34">{veil.text}</p>
        </div>
      ) : null}
    </div>
  );
}
