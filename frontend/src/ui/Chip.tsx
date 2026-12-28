import Link from "next/link";
import type { ReactNode } from "react";

import { cx } from "./cx";

// Чип-пилюла, 44 px висок. Избран: светла подложка, по-дебела рамка и букви в цвета на
// акцента; иначе бял с тънка рамка.
// С href е връзка (филтри в адреса); с onClick — бутон (в Client Component); иначе — само текст.

export interface ChipProps {
  children: ReactNode;
  selected?: boolean;
  href?: string;
  onClick?: () => void;
  /** Нещо пред текста — например <KindIcon size="xs" />. */
  icon?: ReactNode;
  className?: string;
}

export function chipClasses(selected = false, interactive = true, className?: string): string {
  return cx(
    "inline-flex min-h-11 items-center gap-2 rounded-full text-14 font-semibold no-underline",
    selected
      ? "border-2 border-main bg-tint px-[17px] text-main hover:text-main"
      : "border border-line-strong bg-surface px-[18px] text-ink hover:text-ink",
    interactive && "motion-nudge",
    interactive && !selected && "hover:border-main",
    className,
  );
}

export function Chip({ children, selected = false, href, onClick, icon, className }: ChipProps) {
  if (href) {
    return (
      <Link href={href} aria-current={selected ? "true" : undefined} className={chipClasses(selected, true, className)}>
        {icon}
        {children}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" aria-pressed={selected} onClick={onClick} className={chipClasses(selected, true, className)}>
        {icon}
        {children}
      </button>
    );
  }
  return (
    <span className={chipClasses(selected, false, className)}>
      {icon}
      {children}
    </span>
  );
}
