import type { ReactNode } from "react";

import { cx } from "./cx";

// Снимка в рамка „полароид“: бял кант, лек наклон, кратък ръкописен надпис (една-две думи).
// Снимката или рисунката се подава като дете и изпълва полето; <img> иска свой alt.

const tilts = { left: "-rotate-6", right: "rotate-3", none: "" } as const;

export function Polaroid({
  caption,
  tilt = "left",
  sway = false,
  className = "w-44",
  children,
}: {
  caption?: ReactNode;
  tilt?: keyof typeof tilts;
  /** Леко полюшване — най-много една-две рамки на екран. */
  sway?: boolean;
  /** Широчината на рамката. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <figure className={cx("rounded-photo bg-surface p-2 pb-1 shadow-photo", tilts[tilt], sway && "motion-sway", className)}>
      <div className="grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-[6px] bg-tint-strong [&>img]:size-full [&>img]:object-cover">
        {children}
      </div>
      {caption ? <figcaption className="pt-0.5 text-center font-script text-18 text-main sm:text-21">{caption}</figcaption> : null}
    </figure>
  );
}
