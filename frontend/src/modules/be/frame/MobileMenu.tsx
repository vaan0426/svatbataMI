"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { t } from "@/i18n";

// Менюто на телефон: бутон „Меню“, който отваря връзките под лентата.
// Ползва <details>, затова работи и без JavaScript; затваря се сам след смяна на страницата.
// Под 360 px (без самите 360) бутонът е по-стегнат, за да остане отстъпът отдясно като този пред
// логото; при отворено меню под 380 px думата „Затворете“ не се побира и остава само кръстчето (името на
// бутона се чете пак).

export function MobileMenu({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <details key={pathname} className="group lg:hidden">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-line-control bg-surface px-4 max-[360px]:gap-1.5 max-[360px]:px-3 text-14 font-bold text-ink [&::-webkit-details-marker]:hidden">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M4 7h16M4 12h16M4 17h16" className="group-open:hidden" />
          <path d="M6 6l12 12M18 6L6 18" className="hidden group-open:block" />
        </svg>
        <span className="group-open:hidden">{t("nav.menu")}</span>
        <span className="hidden group-open:inline max-[380px]:sr-only">{t("nav.closeMenu")}</span>
      </summary>
      <div className="absolute inset-x-0 top-full z-20 rounded-b-tile border-b border-line bg-surface px-4 pb-5 pt-3 shadow-float">{children}</div>
    </details>
  );
}
