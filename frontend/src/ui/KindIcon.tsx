import Link from "next/link";
import type { CSSProperties } from "react";

import { categoryOf } from "@/lib/categories";

import { cx } from "./cx";
import { DrawingPad, type IconSize } from "./Icon";
import { KIND_DRAWINGS } from "./kindDrawings";

// Иконата на вид фирма. Един вид = един цвят, една икона, едно име навсякъде: ключът минава
// през categoryOf, затова непознат вид получава и името, и неутралната икона на „Други“.

export function KindIcon({ kind, size = "sm", className }: { kind: string; size?: IconSize; className?: string }) {
  return <DrawingPad drawing={KIND_DRAWINGS[categoryOf(kind).key]} size={size} className={className} />;
}

/**
 * Плочка на вид фирма: голямата икона и името под нея. С href е връзка и се повдига при
 * посочване. order разделя във времето лекото кимване на иконите, за да не мърдат заедно.
 */
export function KindTile({ kind, href, order = 0, className }: { kind: string; href?: string; order?: number; className?: string }) {
  const { label } = categoryOf(kind);
  const box = cx(
    "flex h-full flex-col items-center gap-3 rounded-panel bg-surface px-1.5 pb-5 sm:px-2.5 pt-6 text-center text-14 font-bold text-ink shadow-card sm:text-16 lg:text-14 xl:text-16",
    className,
  );
  const content = (
    <>
      <span className="motion-nod" style={{ "--motion-delay": `${1 + order * 1.1}s` } as CSSProperties}>
        <KindIcon kind={kind} size="lg" />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
    </>
  );
  if (!href) return <div className={cx("motion-host", box)}>{content}</div>;
  return (
    <Link href={href} className={cx("motion-lift no-underline hover:text-main", box)}>
      {content}
    </Link>
  );
}
