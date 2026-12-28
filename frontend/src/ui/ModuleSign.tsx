import { moduleName, MODULES, type ModuleCode } from "@/lib/modules";

import { cx } from "./cx";
import { ModuleIcon } from "./ModuleIcon";

// Знакът на модул: иконата в квадрат с цвета на модула (бялото CER — с тъмна рамка).
// Хората виждат името и иконата, не съкращението: showCode е само за /vizia.
// По подразбиране знакът е украса (aria-hidden); с labelled получава името за екранните четци.

export type ModuleSignSize = "xs" | "sm" | "md" | "lg";

const sizes: Record<ModuleSignSize, { tile: string; icon: string }> = {
  xs: { tile: "size-6 rounded-[6px]", icon: "size-4" },
  sm: { tile: "size-8 rounded-chip", icon: "size-5" },
  md: { tile: "size-12 rounded-control", icon: "size-7" },
  lg: { tile: "size-[76px] rounded-tile", icon: "size-[46px]" },
};

export interface ModuleSignProps {
  code: ModuleCode;
  size?: ModuleSignSize;
  /** Името на модула за екранните четци (иначе знакът е украса). */
  labelled?: boolean;
  /** Съкращението до знака — САМО за /vizia. */
  showCode?: boolean;
  className?: string;
}

export function ModuleSign({ code, size = "md", labelled = false, showCode = false, className }: ModuleSignProps) {
  const info = MODULES[code];
  const label = labelled ? (moduleName(code) ?? undefined) : undefined;
  const tile = (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cx(
        "inline-flex shrink-0 items-center justify-center border-2",
        sizes[size].tile,
        !showCode && className,
      )}
      style={{ backgroundColor: info.color, color: info.onColor, borderColor: info.bordered ? info.onColor : info.color }}
    >
      <ModuleIcon code={code} className={sizes[size].icon} />
    </span>
  );
  if (!showCode) return tile;
  return (
    <span className={cx("inline-flex items-center gap-3", className)}>
      {tile}
      <span
        className="rounded-control border-2 px-3.5 py-0.5 text-26 font-extrabold tracking-[0.04em]"
        style={{ backgroundColor: info.color, color: info.onColor, borderColor: info.bordered ? info.onColor : info.color }}
      >
        {code}
      </span>
    </span>
  );
}
