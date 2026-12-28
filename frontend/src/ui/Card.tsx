import type { ElementType, ReactNode } from "react";

import { cx } from "./cx";

// Карта: бяла, с тънка рамка (без сянка).
// tone: "default" — 1 px рамка; "paid" — 2 px златна рамка (платено/реклама);
// "tint" — светлолилав фон; "dark" — тъмнолилав фон с бели букви.

export type CardTone = "default" | "paid" | "tint" | "dark";

const tones: Record<CardTone, string> = {
  default: "border border-line bg-surface",
  paid: "border-2 border-gold bg-surface",
  tint: "bg-tint",
  dark: "bg-main-dark text-white",
};

export function Card({
  as: Tag = "div",
  tone = "default",
  padding = "md",
  className,
  children,
}: {
  as?: ElementType;
  tone?: CardTone;
  padding?: "none" | "sm" | "md";
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tag
      data-surface={tone === "dark" ? "dark" : undefined}
      className={cx(
        "flex flex-col gap-3 rounded-panel",
        tones[tone],
        padding === "md" && "p-5 sm:p-6",
        padding === "sm" && "p-4",
        className,
      )}
    >
      {children}
    </Tag>
  );
}
