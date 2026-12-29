import { BORDERS_PATH, COAST_PATH, OUTLINE_PATH } from "./geometry";
import type { View } from "./view";

// Самата рисунка: сушата, тънките линии между областите и брегът в меко морско. Само украса —
// всичко, което се чете или натиска, е отгоре ѝ. Линиите остават тънки и отблизо. Отблизо брегът
// и границата на страната не се чертаят: рисунката е едра и фирма край морето би излязла „в него“.

export function MapDrawing({ view, close }: { view: View; close: boolean }) {
  return (
    <div className="absolute inset-0 overflow-hidden rounded-card">
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
        className="size-full"
        fill="none"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path
          d={OUTLINE_PATH}
          className={close ? "fill-page" : "fill-surface stroke-line-strong"}
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
        <path d={BORDERS_PATH} className="stroke-line-strong" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
        {close ? null : <path d={COAST_PATH} className="stroke-spot-sky" strokeWidth="3" vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  );
}
