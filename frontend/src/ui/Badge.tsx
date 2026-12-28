import type { ReactNode } from "react";

import { cx } from "./cx";

// Малка значка. tone:
// "gold" — „Реклама“, „Платено“; "dark" — „Одобрена“, „избран“; "outline" — „Безплатно“;
// "tint" — цена/сума; "success" | "warning" | "error" — състояния.
// shape: "pill" (по подразбиране) или "box" (правоъгълна, 8 px, за цени).

export type BadgeTone = "gold" | "dark" | "outline" | "tint" | "success" | "warning" | "error";

const tones: Record<BadgeTone, string> = {
  gold: "bg-gold text-ink",
  dark: "bg-main-dark text-white",
  outline: "border-[1.5px] border-main-dark bg-surface text-main-dark",
  tint: "bg-tint text-ink",
  success: "bg-success-bg text-success",
  warning: "bg-warning-bg text-warning",
  error: "bg-error-bg text-error",
};

export function Badge({
  tone = "tint",
  shape = "pill",
  className,
  children,
}: {
  tone?: BadgeTone;
  shape?: "pill" | "box";
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 text-12 font-extrabold",
        shape === "pill" ? "rounded-full px-3 py-1" : "rounded-chip px-3 py-1 text-13 font-semibold",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
