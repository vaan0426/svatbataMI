import { categoryOf } from "@/lib/categories";

import { Chip } from "./Chip";
import { ModuleSign } from "./ModuleSign";

// Вид фирма като чип: малкият знак на модула + етикетът („Ресторанти“).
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
    <Chip href={href} selected={selected} className={className} icon={<ModuleSign code={category.module} size="xs" />}>
      {category.label}
    </Chip>
  );
}
