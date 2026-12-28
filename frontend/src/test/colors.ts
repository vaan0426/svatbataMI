// Помощ за пробите на цветовете: знаците от @theme в globals.css и контрастът по WCAG 2.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { SRC } from "./files";

/** Стиловете без коментарите. */
export const CSS = readFileSync(join(SRC, "app", "globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** --color-… декларациите в тялото на един блок. */
export function colorDeclarations(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const match of body.matchAll(/--color-([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    out.set(match[1] ?? "", (match[2] ?? "").trim());
  }
  return out;
}

/** Цветовете на основната визия. */
export function baseColors(): Map<string, string> {
  return colorDeclarations(/@theme\s*\{([^}]*)\}/.exec(CSS)?.[1] ?? "");
}

/** Светлотата на цвета: 0 — черно, 1 — бяло. */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** (L1 + 0,05) / (L2 + 0,05). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Цветовете, които CSS познава по име (без transparent и currentColor): и те са „цвят на ръка“. */
const NAMED_COLORS = new Set(
  (
    "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood " +
    "cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray " +
    "darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen " +
    "darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue " +
    "firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew " +
    "hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan " +
    "lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray " +
    "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue " +
    "mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred " +
    "midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid " +
    "palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple " +
    "rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue " +
    "slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white " +
    "whitesmoke yellow yellowgreen"
  ).split(" "),
);

/** Имената на цветове в една стойност („black“, „linear-gradient(navy, …)“) — без имената на знаците. */
export function namedColors(value: string): string[] {
  const words = value.replace(/--[\w-]+/g, " ").replace(/_/g, " ").toLowerCase().match(/(?<![\w.-])[a-z]+(?![\w(.-])/g);
  return (words ?? []).filter((word) => NAMED_COLORS.has(word));
}
