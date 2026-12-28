// Иконите на дванайсетте модула — същите като docs/moduli-ikoni/<код>.svg.
// Всички са 24×24, без запълване, с линия 1.8 и заоблени краища; рисуват се с
// currentColor. Пробата src/lib/modules.test.ts сравнява всяка икона с файла ѝ.
// Имената на атрибутите са като в SVG файла (stroke-width), а не като в React.

import type { ModuleCode } from "./modules";

export interface IconNode {
  tag: "path" | "circle" | "rect" | "g";
  attrs: Record<string, string>;
  children?: readonly IconNode[];
}

/** Общите атрибути на <svg> във всеки файл с икона (без width, height и color). */
export const ICON_SVG_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "1.8",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
} as const;

const path = (d: string): IconNode => ({ tag: "path", attrs: { d } });

export const MODULE_ICONS: Record<ModuleCode, readonly IconNode[]> = {
  FE: [
    path(
      "M12 3a9 9 0 1 0 0 18c1.2 0 2-.9 2-2 0-.6-.2-1-.6-1.4-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.1-4-7.5-9-7.5z",
    ),
    { tag: "circle", attrs: { cx: "7.6", cy: "11.8", r: "1", fill: "currentColor", stroke: "none" } },
    { tag: "circle", attrs: { cx: "10.2", cy: "7.8", r: "1", fill: "currentColor", stroke: "none" } },
    { tag: "circle", attrs: { cx: "14.6", cy: "7.6", r: "1", fill: "currentColor", stroke: "none" } },
  ],
  BE: [
    { tag: "circle", attrs: { cx: "12", cy: "12", r: "2.8" } },
    { tag: "circle", attrs: { cx: "12", cy: "12", r: "6.4" } },
    {
      tag: "g",
      attrs: { "stroke-width": "2.6", "stroke-linecap": "square" },
      children: [
        path(
          "M12 3.6v.6M12 19.8v.6M3.6 12h.6M19.8 12h.6M6.06 6.06l.42.42M17.52 17.52l.42.42M6.06 17.94l.42-.42M17.52 6.48l.42-.42",
        ),
      ],
    },
  ],
  MG: [
    { tag: "circle", attrs: { cx: "8.8", cy: "14.2", r: "5.4" } },
    { tag: "circle", attrs: { cx: "15.2", cy: "14.2", r: "5.4" } },
    path("M8.8 8.8 7.2 6.2 8.8 4l1.6 2.2z"),
  ],
  RES: [
    { tag: "circle", attrs: { cx: "12", cy: "12", r: "3.4" } },
    path("M2.8 3.5v4a1.7 1.7 0 0 0 3.4 0v-4"),
    path("M4.5 3.5v17"),
    path("M20 20.5v-17c-1.6 1.2-2.6 3.6-2.6 7.5H20"),
  ],
  DJ: [
    path("M4.2 15v-3a7.8 7.8 0 0 1 15.6 0v3"),
    { tag: "rect", attrs: { x: "2.8", y: "14", width: "4.6", height: "6.8", rx: "1.6" } },
    { tag: "rect", attrs: { x: "16.6", y: "14", width: "4.6", height: "6.8", rx: "1.6" } },
  ],
  AG: [
    { tag: "rect", attrs: { x: "3", y: "7.5", width: "18", height: "12.5", rx: "2" } },
    path("M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5"),
    path("M3 13h18"),
    path("M12 12v2"),
  ],
  MAG: [
    path("M9 3v3.5L7.5 9l2 2.5L5 21h14l-4.5-9.5 2-2.5L15 6.5V3"),
    path("M9 6.5c1.2 1.2 4.8 1.2 6 0"),
    path("M9.5 11.5h5"),
  ],
  FV: [
    path("M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"),
    { tag: "circle", attrs: { cx: "12", cy: "13.6", r: "3.4" } },
  ],
  PC: [
    { tag: "rect", attrs: { x: "4", y: "11", width: "16", height: "9.5", rx: "1" } },
    { tag: "rect", attrs: { x: "3", y: "7.5", width: "18", height: "3.5", rx: "1" } },
    path("M12 7.5v13"),
    path("M12 7.5C10.6 4.2 7 4.3 7.5 6.2c.3 1.1 2.5 1.3 4.5 1.3zM12 7.5c1.4-3.3 5-3.2 4.5-1.3-.3 1.1-2.5 1.3-4.5 1.3z"),
  ],
  AP: [
    path("M7.2 3h3v4l1.8 2.8V20a1 1 0 0 1-1 1H6.4a1 1 0 0 1-1-1V9.8L7.2 7z"),
    path("M5.4 13.5H12"),
    path("M17.6 3.2v2M17.6 9v2M14 7.1h2M19.2 7.1h2M15.2 4.7l1.1 1.1M18.9 8.4l1.1 1.1M20 4.7l-1.1 1.1M16.3 8.4l-1.1 1.1"),
  ],
  KET: [
    path("M3 11.5h18v1.5a6.5 6.5 0 0 1-6.5 6.5h-5A6.5 6.5 0 0 1 3 13z"),
    path("M1.5 11.5H3M21 11.5h1.5"),
    path("M9 3.5c-1 1.3 1 2.2 0 3.8M13 3.5c-1 1.3 1 2.2 0 3.8"),
  ],
  CER: [
    path("M5 21V11a7 7 0 0 1 14 0v10"),
    path("M3 21h18"),
    path("M12 17.4l-2.6-2.5a1.75 1.75 0 0 1 2.6-2.3 1.75 1.75 0 0 1 2.6 2.3z"),
  ],
};
