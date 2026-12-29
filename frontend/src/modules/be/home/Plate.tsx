import type { ReactNode } from "react";

import { cx } from "@/ui";

// Бялата карта горе на началната страница — една и съща за поканата (StartBlock) и за картите
// накратко (BriefCard). Съдържанието ѝ се подрежда по нейната широчина (@container).

/** id на заглавието в картата: на страницата тя е една. */
export const PLATE_TITLE_ID = "home-start";

/** Тихата връзка в картата. */
export const quietLink = "inline-flex min-h-11 items-center text-14 font-bold text-link underline";

export function Plate({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("@container relative rounded-tile bg-surface p-5 shadow-float sm:p-7", className)}>{children}</div>;
}
