import type { ElementType, ReactNode } from "react";

import { cx } from "./cx";

// Карта: бяла, с тънка рамка и мека сянка върху кремавата страница.
// tone: "default" — 1 px рамка; "paid" — 2 px златна рамка (платено/реклама);
// "tint" — светла подложка в цвета на темата, без сянка.

export type CardTone = "default" | "paid" | "tint";

const tones: Record<CardTone, string> = {
  default: "border border-line bg-surface shadow-card",
  paid: "border-2 border-gold bg-surface shadow-card",
  tint: "border border-line bg-tint",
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
      className={cx(
        "flex flex-col gap-3 rounded-panel",
        tones[tone],
        padding === "md" && "p-5 sm:p-6",
        padding === "sm" && "p-4 sm:p-5",
        className,
      )}
    >
      {children}
    </Tag>
  );
}
