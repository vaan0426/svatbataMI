import { categoryOf } from "@/lib/categories";

import { Chip } from "./Chip";
import { cx } from "./cx";
import { KindIcon } from "./KindIcon";

// Вид фирма като чип: иконата на вида + етикетът („Ресторанти“).
// С href е връзка (например към търсенето с този вид); selected — избран филтър.

export function KindChip({
  kind,
  href,
  selected,
  className,
}: {
  /** Ключът от сървъра: "venue", "photo" …; непознат → „Други“. */
  kind: string;
  href?: string;
  selected?: boolean;
  className?: string;
}) {
  const category = categoryOf(kind);
  return (
    <Chip href={href} selected={selected} className={cx("motion-host", className)} icon={<KindIcon kind={category.key} size="xs" className="-ml-2" />}>
      {category.label}
    </Chip>
  );
}
