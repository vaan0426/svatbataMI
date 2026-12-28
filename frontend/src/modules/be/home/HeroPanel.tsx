import type { ReactNode } from "react";

import { cx, Petals } from "@/ui";

// Големият мек блок горе на началната страница: розово поле, два по-плътни кръга и падащи
// листенца. На телефон розовият кръг е по-надолу, за да не минава зад дребния розов надпис.

export function HeroPanel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("relative overflow-hidden rounded-tile bg-tint-strong px-4 pt-8 sm:rounded-hero sm:px-10 sm:pt-11 lg:px-10 xl:px-16", className)}>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-28 top-1/3 size-[360px] rounded-full bg-petal-light sm:-right-40 sm:-top-52 sm:size-[640px]"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-44 -left-28 size-[320px] rounded-full bg-petal-lilac opacity-45 sm:size-[420px]"
      />
      <Petals />
      <div className="relative">{children}</div>
    </div>
  );
}
