import type { Point } from "./mercator";

// Къде стои името на града спрямо кръгчето му, за да не закрива чуждо кръгче или име (на телефон
// градовете са близо). Пробва: под кръгчето, под него на два реда, над него, над него на два реда, и
// накрая същите, преместени малко вляво или вдясно.

export interface LabelSpot {
  above: boolean;
  /** Име от две думи, написано на два реда. */
  wrap: boolean;
  /** Преместено встрани: вляво, по средата или вдясно. */
  shift: -1 | 0 | 1;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Приблизителни мерки на надписа (12 px, получер) в пиксели. */
const LETTER = 7;
const PADDING = 12;
const LINE = 16;
/** С колко пиксела се мести надписът встрани. */
export const LABEL_SHIFT = 14;

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

function labelBox(name: string, at: Point, radius: number, { above, wrap, shift }: LabelSpot): Box {
  const lines = wrap ? name.split(" ") : [name];
  const width = Math.max(...lines.map((line) => line.length)) * LETTER + PADDING;
  const height = lines.length * LINE;
  const top = above ? at.y - radius - height : at.y + radius;
  const middle = at.x + shift * LABEL_SHIFT;
  return { left: middle - width / 2, top, right: middle + width / 2, bottom: top + height };
}

/** За всеки град (по реда) — мястото с най-малко застъпване; равните се решават от реда на изброяване. */
export function placeLabels(towns: ReadonlyArray<Point & { name: string }>, radius: number): LabelSpot[] {
  // Ръбът на кръгчето може да се закачи — числото в средата не бива.
  const circles = towns.map(({ x, y }) => ({ left: x - radius + 3, top: y - radius + 3, right: x + radius - 3, bottom: y + radius - 3 }));
  const taken: Box[] = [];
  return towns.map((town, index) => {
    const wraps = town.name.includes(" ") ? [false, true] : [false];
    // Първо по средата на кръгчето; встрани — само когато по средата пречи.
    const choices = ([0, -1, 1] as const).flatMap((shift) =>
      [false, true].flatMap((above) => wraps.map((wrap) => ({ above, wrap, shift }))),
    );
    let best: LabelSpot = choices[0]!;
    let least = Infinity;
    for (const choice of choices) {
      const box = labelBox(town.name, town, radius, choice);
      const covered =
        circles.reduce((sum, circle, other) => (other === index ? sum : sum + overlap(box, circle)), 0) +
        taken.reduce((sum, label) => sum + overlap(box, label), 0);
      if (covered < least) {
        best = choice;
        least = covered;
      }
    }
    taken.push(labelBox(town.name, town, radius, best));
    return best;
  });
}
