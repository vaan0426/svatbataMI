import type { CSSProperties } from "react";

import { cx } from "./cx";

// Слой с падащи листенца — слага се пръв в елемент с "relative overflow-hidden", а
// съдържанието след него е "relative". Само украса: не се чете и не пречи на натискането.
// Всяко листенце стои на свое място и без движение (left, top); колоната му минава през
// целия слой отгоре надолу, затова работи при всякаква височина.

const PETALS = [
  { left: 3, top: 9, size: 20, time: 13, delay: -2, fill: "fill-spot-rose" },
  { left: 24, top: 5, size: 14, time: 11, delay: -5, fill: "fill-petal-deep" },
  { left: 43, top: 14, size: 18, time: 15, delay: -7, fill: "fill-spot-lilac" },
  { left: 52, top: 70, size: 22, time: 12, delay: -1, fill: "fill-spot-rose" },
  { left: 70, top: 6, size: 16, time: 14, delay: -9, fill: "fill-spot-rose" },
  { left: 95, top: 48, size: 20, time: 10, delay: -4, fill: "fill-spot-lilac" },
  { left: 12, top: 62, size: 16, time: 16, delay: -11, fill: "fill-petal-deep" },
  { left: 34, top: 82, size: 20, time: 14, delay: -3, fill: "fill-spot-rose" },
  { left: 61, top: 34, size: 14, time: 12, delay: -8, fill: "fill-petal-deep" },
  { left: 82, top: 78, size: 18, time: 15, delay: -6, fill: "fill-spot-rose" },
  { left: 18, top: 34, size: 18, time: 13, delay: -10, fill: "fill-spot-lilac" },
  { left: 88, top: 20, size: 14, time: 11, delay: -1, fill: "fill-petal-deep" },
] as const;

export function Petals({ many = false, className }: { /** Дванайсет листенца вместо шест. */ many?: boolean; className?: string }) {
  return (
    <div aria-hidden="true" className={cx("pointer-events-none absolute inset-0 overflow-hidden opacity-60", className)}>
      {PETALS.slice(0, many ? 12 : 6).map((petal) => (
        <span
          key={petal.left}
          className="motion-fall absolute inset-y-0 block"
          style={{ left: `${petal.left}%`, "--motion-time": `${petal.time}s`, "--motion-delay": `${petal.delay}s` } as CSSProperties}
        >
          <svg
            focusable="false"
            viewBox="0 0 24 24"
            width={petal.size}
            height={petal.size}
            className={cx("motion-turn absolute left-0", petal.fill)}
            style={{ top: `${petal.top}%` }}
          >
            <path d="M12 2c5 4 7 9 0 20C5 13 7 6 12 2z" />
          </svg>
        </span>
      ))}
    </div>
  );
}
