import type { Point } from "./mercator";
import type { Bounds } from "./spread";

// Къде стои балончето спрямо значката, за да не излиза от картата (бялата карта на раздела).

export interface Placement {
  left: number;
  top: number;
  /** above/below — с опашка към значката; over — не се побира нито горе, нито долу. */
  side: "above" | "below" | "over";
  /** Къде по ширината на балончето е опашката. */
  tail: number;
}

/** Най-близо до ъгъла, докъдето стига опашката (радиусът на балончето). */
const TAIL_MARGIN = 28;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * anchor е връхчето на значката, mark — височината ѝ над него, gap — мястото за опашката.
 * Балончето стои над значката; ако горе не се побира — под нея; ако и там не — откъм по-широката
 * страна, прибрано в границите. Настрани се измества, докато опашката пак сочи значката.
 */
export function placeBubble(
  anchor: Point,
  size: { width: number; height: number },
  bounds: Bounds,
  { mark, gap }: { mark: number; gap: number },
): Placement {
  const left = clamp(anchor.x - size.width / 2, bounds.left, bounds.right - size.width);
  const tail = clamp(anchor.x - left, TAIL_MARGIN, size.width - TAIL_MARGIN);
  const above = anchor.y - mark - gap - size.height;
  const below = anchor.y + gap;
  if (above >= bounds.top) return { left, top: above, side: "above", tail };
  if (below + size.height <= bounds.bottom) return { left, top: below, side: "below", tail };
  const roomAbove = anchor.y - mark - bounds.top;
  const roomBelow = bounds.bottom - anchor.y;
  const top = clamp(roomAbove >= roomBelow ? above : below, bounds.top, bounds.bottom - size.height);
  return { left, top, side: "over", tail };
}
