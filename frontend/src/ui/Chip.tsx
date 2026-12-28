import Link from "next/link";
import type { ReactNode } from "react";

import { cx } from "./cx";

// Чип-пилюла, 44 px висок. Избран: тъмнолилав с бели букви; иначе бял с рамка.
// С href е връзка (филтри в адреса); с onClick — бутон (в Client Component); иначе — само текст.

export interface ChipProps {
  children: ReactNode;
  selected?: boolean;
  href?: string;
  onClick?: () => void;
  /** Нещо пред текста — например <ModuleSign size="xs" />. */
  icon?: ReactNode;
  className?: string;
}

export function chipClasses(selected = false, interactive = true, className?: string): string {
  return cx(
    "inline-flex min-h-11 items-center gap-2 rounded-full border px-[18px] text-14 font-semibold no-underline",
    selected ? "border-main-dark bg-main-dark text-white hover:text-white" : "border-line-strong bg-surface text-ink hover:text-ink",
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
