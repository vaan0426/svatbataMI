import { MAP_HEIGHT, MAP_WIDTH, PROJECTION } from "./geometry";
import type { Point } from "./project";

// Коя част от рисунката се вижда (viewBox) — цялата страна или един град отблизо.

export interface View {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export const WHOLE_VIEW: View = { x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT };

/** Най-тясното приближаване (в единици на рисунката; около 3 км) — за една фирма или за съвсем близки. */
export const MIN_VIEW_WIDTH = 6;
/** Каква част от сцената заемат най-крайните значки; останалото е поле около тях. */
const FILL = 0.7;

/** Колко километра е една единица от рисунката (един градус ширина е около 111,2 км). */
const KM_PER_UNIT = 111.2 / PROJECTION.ky;
/** Докъде от центъра фирмата е „в града“; по-далечна не участва в приближаването. */
export const TOWN_RADIUS_KM = 10;

/** Разстоянието по права линия между две точки от рисунката. */
export const kmBetween = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y) * KM_PER_UNIT;

/**
 * Точките, по които се приближава градът: тези край центъра му. Една зала на 30 км иначе
 * свива всички останали в ъгъла. Ако край центъра няма нито една, взимат се всички.
 */
export function nearTown(centre: Point, points: readonly Point[]): Point[] {
  const near = points.filter((point) => kmBetween(centre, point) <= TOWN_RADIUS_KM);
  return near.length > 0 ? near : [...points];
}

/** Изгледът към един град: центърът му и точките на фирмите му, с поле; aspect = ширина / височина. */
export function townView(centre: Point, points: readonly Point[], aspect: number): View {
  const all = [centre, ...points];
  const xs = all.map((point) => point.x);
  const ys = all.map((point) => point.y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const width = Math.min(MAP_WIDTH, Math.max(MIN_VIEW_WIDTH, (right - left) / FILL, ((bottom - top) / FILL) * aspect));
  const height = width / aspect;
  return { x: (left + right - width) / 2, y: (top + bottom - height) / 2, width, height };
}

/** Къде пада точка от рисунката върху сцена с този размер (в пиксели). */
export function toStage(point: Point, view: View, stage: Size): Point {
  // Като preserveAspectRatio="xMidYMid meet": един мащаб и по двете оси, в средата.
  const scale = Math.min(stage.width / view.width, stage.height / view.height);
  return {
    x: (stage.width - view.width * scale) / 2 + (point.x - view.x) * scale,
    y: (stage.height - view.height * scale) / 2 + (point.y - view.y) * scale,
  };
}
