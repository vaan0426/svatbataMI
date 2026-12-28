import { createElement, type ReactNode } from "react";

import { ICON_SVG_ATTRS, MODULE_ICONS, type IconNode } from "@/lib/moduleIcons";
import type { ModuleCode } from "@/lib/modules";

// Иконата на модул като <svg> в currentColor (цветът идва от text-…).

function reactName(name: string): string {
  return name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function renderNode(node: IconNode, key: number): ReactNode {
  const props: Record<string, string | number> = { key };
  for (const [name, value] of Object.entries(node.attrs)) props[reactName(name)] = value;
  return createElement(node.tag, props, node.children?.map(renderNode));
}

export function ModuleIcon({ code, className, title }: { code: ModuleCode; className?: string; title?: string }) {
  const { viewBox, fill, stroke } = ICON_SVG_ATTRS;
  return (
    <svg
      viewBox={viewBox}
      fill={fill}
      stroke={stroke}
      strokeWidth={ICON_SVG_ATTRS["stroke-width"]}
      strokeLinecap={ICON_SVG_ATTRS["stroke-linecap"]}
      strokeLinejoin={ICON_SVG_ATTRS["stroke-linejoin"]}
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
    >
      {MODULE_ICONS[code].map(renderNode)}
    </svg>
  );
}
