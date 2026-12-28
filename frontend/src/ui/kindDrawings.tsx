import type { ReactNode } from "react";

import type { CategoryKey } from "@/lib/categories";

// Рисунките на видовете фирми — стил „Линия с цвят“ (избор на собственика, 28.12.2026):
// поле 24×24, линия 1.5 в currentColor, заоблени краища и едно меко петно цвят. Двайсет са от
// образеца; винарни, борси за напитки, пиро ефекти и „Други“ са нарисувани в същия стил.
// Един вид = една икона навсякъде. Нов ключ в CATEGORY_KEYS без рисунка спира typecheck и
// пробата KindIcon.test.tsx.

export type DrawingTone = "rose" | "peach" | "lilac" | "sage" | "gold" | "sky";
export type DrawingBlob = "a" | "b" | "c" | "d";
/** Какво прави иконата при посочване: полюшва се, подскача, пулсира, рисува се. */
export type DrawingMotion = "wiggle" | "hop" | "pulse" | "draw";

export interface Drawing {
  /** Цветът на петното под иконата. */
  tone: DrawingTone;
  /** Формата на петното. */
  blob: DrawingBlob;
  motion: DrawingMotion;
  art: ReactNode;
}

export const KIND_DRAWINGS: Record<CategoryKey, Drawing> = {
  venue: {
    tone: "rose",
    blob: "a",
    motion: "hop",
    art: (
      <>
        <path className="fill-spot-rose" d="M5 17a7 7 0 0 1 14 0z" stroke="none" />
        <path d="M3.5 17h17M5 17a7 7 0 0 1 14 0M12 10V8M10.5 8h3M5 20h14" />
      </>
    ),
  },
  decor: {
    tone: "gold",
    blob: "b",
    motion: "pulse",
    art: (
      <>
        <path d="M2 3.5c6 4 14 4 20 0" />
        <path className="fill-spot-rose" d="M4 4.7l3.6 1.4-2.4 3.8zM16.4 6.1L20 4.7l-1.2 5.2z" />
        <path className="fill-spot-gold" d="M10.2 6.5h3.6L12 10.6z" />
        <ellipse className="fill-spot-gold" cx="7" cy="14.4" rx="2.8" ry="3.3" />
        <ellipse className="fill-spot-rose" cx="17" cy="14.4" rx="2.8" ry="3.3" />
        <path d="M7 17.7c-1.2 1.2 1 2.2 0 3.6M17 17.7c-1.2 1.2 1 2.2 0 3.6" />
      </>
    ),
  },
  dj: {
    tone: "sky",
    blob: "c",
    motion: "wiggle",
    art: (
      <>
        <rect className="fill-spot-sky" x="3" y="14" width="4" height="6" rx="1.5" />
        <rect className="fill-spot-sky" x="17" y="14" width="4" height="6" rx="1.5" />
        <path d="M5 14v-1a7 7 0 0 1 14 0v1" />
      </>
    ),
  },
  singer: {
    tone: "rose",
    blob: "d",
    motion: "wiggle",
    art: (
      <>
        <rect className="fill-spot-rose" x="9" y="3" width="6" height="10" rx="3" />
        <path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6" />
      </>
    ),
  },
  orchestra: {
    tone: "gold",
    blob: "a",
    motion: "hop",
    art: (
      <>
        <circle className="fill-spot-gold" cx="6.5" cy="17" r="2.5" />
        <circle className="fill-spot-gold" cx="16.5" cy="15" r="2.5" />
        <path d="M9 17V6l10-2v11M9 9.5l10-2" />
      </>
    ),
  },
  singer_orchestra: {
    tone: "lilac",
    blob: "b",
    motion: "wiggle",
    art: (
      <>
        <path className="fill-spot-lilac" d="M6.2 9.8h2.9l3.4 10.7H2.5z" />
        <circle cx="7.7" cy="6" r="2.5" />
        <path className="fill-current" d="M5.2 6.2C3.6 5.2 3.8 3 5.6 2.9c1.5-.9 4.3-.4 4.6 2.6-1.9 0-3.2-.5-4-1.5-.1 1-.4 1.7-1 2.2z" strokeWidth=".8" />
        <path d="M9.3 10.3l3.4.2.3-3.5" />
        <circle className="fill-current" cx="13.1" cy="5.5" r="1.1" />
        <path d="M16.9 18V10.5l4.2-1v7.3" />
        <circle className="fill-current" cx="15.7" cy="18" r="1.2" />
        <circle className="fill-current" cx="19.9" cy="16.8" r="1.2" />
      </>
    ),
  },
  host: {
    tone: "sky",
    blob: "c",
    motion: "hop",
    art: (
      <>
        <path className="fill-spot-sky" d="M13 3.5h6.5A1.5 1.5 0 0 1 21 5v3.5a1.5 1.5 0 0 1-1.5 1.5h-3L14 12v-2h-1a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 13 3.5z" />
        <circle cx="7.5" cy="9" r="2.9" />
        <path d="M2 20.5v-1a5.5 5.5 0 0 1 11 0v1" />
        <path className="fill-current" d="M7.5 18.3L5 16.9v2.8zM7.5 18.3l2.5-1.4v2.8z" strokeWidth=".8" />
      </>
    ),
  },
  dress: {
    tone: "rose",
    blob: "d",
    motion: "draw",
    art: (
      <>
        <path className="fill-spot-rose" d="M9 4.8l3 1.7 3-1.7-.8 5.4L19 20c-4.5 1.7-9.5 1.7-14 0l4.8-9.8z" />
        <path d="M9 4.8V2.8M15 4.8V2.8M9.8 10.2h4.4M10.8 13l-1.5 6M13.2 13l1.5 6" />
      </>
    ),
  },
  suit: {
    tone: "lilac",
    blob: "a",
    motion: "wiggle",
    art: (
      <>
        <path className="fill-spot-lilac" d="M8.5 3.5L4 6 3 20.5h18L20 6l-4.5-2.5z" />
        <path className="fill-surface" d="M8.5 3.5L12 15l3.5-11.5z" />
        <path className="fill-current" d="M9 4.6l3 1.6 3-1.6v4l-3-1.6-3 1.6z" />
        <path d="M8.5 3.5L7.6 8.4l1.5.6L12 15l2.9-6 1.5-.6-.9-4.9M7 12v8.5M17 12v8.5M12 17.8h.01" />
      </>
    ),
  },
  makeup_hair: {
    tone: "rose",
    blob: "b",
    motion: "wiggle",
    art: (
      <>
        <path className="fill-spot-rose" d="M4.5 10.5V6L8.5 3.5v7z" />
        <path d="M3.8 10.5h5.4V14H3.8zM2.8 14h7.4v6.5H2.8z" />
        <path d="M15.5 3.5h-1a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h1zM15.5 4.5h5.5M15.5 8.2h5.5M15.5 12h5.5M15.5 15.8h5.5M15.5 19.5h5.5" />
      </>
    ),
  },
  manicure: {
    tone: "lilac",
    blob: "c",
    motion: "draw",
    art: (
      <>
        <path className="fill-surface" d="M3 15V8.6a1.3 1.3 0 0 1 2.6 0V5.6a1.3 1.3 0 0 1 2.6 0V6a1.3 1.3 0 0 1 2.6 0v3a1.3 1.3 0 0 1 2.6 0V16c0 2.2-1.2 3-1.6 5H5.2c-.3-2-2.2-3.4-2.2-6z" />
        <path d="M5.6 8.6v4.4M8.2 6v7M10.8 9v4" />
        <path className="stroke-petal-heart" d="M4.3 8.5v1.6M6.9 5.6v1.8M9.5 6v1.8M12.1 9v1.6" strokeWidth="1.5" />
        <rect className="fill-spot-rose" x="15" y="14" width="6.5" height="7" rx="1.5" />
        <rect className="fill-spot-lilac" x="16.8" y="6.5" width="2.9" height="7.5" rx="1" />
      </>
    ),
  },
  photo: {
    tone: "peach",
    blob: "d",
    motion: "pulse",
    art: (
      <>
        <circle className="fill-spot-peach" cx="12" cy="13.5" r="3.2" stroke="none" />
        <path d="M4 8.5h3.2L8.8 6h6.4l1.6 2.5H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1z" />
        <circle cx="12" cy="13.5" r="3.2" />
      </>
    ),
  },
  video: {
    tone: "lilac",
    blob: "a",
    motion: "pulse",
    art: (
      <>
        <path className="fill-spot-lilac" d="M8 9.5v5l4-2.5z" stroke="none" />
        <rect x="3" y="6" width="13" height="12" rx="2.5" />
        <path d="M16 10.5l5-3v9l-5-3M8 9.5v5l4-2.5z" />
      </>
    ),
  },
  gifts: {
    tone: "gold",
    blob: "b",
    motion: "hop",
    art: (
      <>
        <path className="fill-spot-gold" d="M10.3 8.5h3.4v12h-3.4z" stroke="none" />
        <path d="M4.5 12.5h15v8h-15zM3 8.5h18v4H3zM10.3 8.5v12M13.7 8.5v12" />
        <path className="fill-spot-gold" d="M12 8.5C8.5 8.5 6.6 7 7.2 5.2 8 3.2 11 4.5 12 8.5zM12 8.5c3.5 0 5.4-1.5 4.8-3.3C16 3.2 13 4.5 12 8.5z" />
      </>
    ),
  },
  flowers: {
    tone: "sage",
    blob: "c",
    motion: "wiggle",
    art: (
      <>
        <path className="fill-spot-rose" d="M12 14c-3 0-5-2.5-5-6l2.5 1.5L12 5l2.5 4.5L17 8c0 3.5-2 6-5 6z" />
        <path d="M12 14v7M12 18c-1.5-1.5-3-2-4.5-1.5M12 20c1.5-1.5 3-2 4.5-1.5" />
      </>
    ),
  },
  invitations: {
    tone: "peach",
    blob: "d",
    motion: "draw",
    art: (
      <>
        <path d="M6 13V4.3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1V13" />
        <path className="fill-spot-peach" d="M12 11.6L9.2 8.8a1.85 1.85 0 0 1 2.8-2.4 1.85 1.85 0 0 1 2.8 2.4z" />
        <path d="M6 8.4L3 10.6V19a1.5 1.5 0 0 0 1.5 1.5h15A1.5 1.5 0 0 0 21 19v-8.4l-3-2.2M3 10.8l9 5.7 9-5.7" />
      </>
    ),
  },
  agency: {
    tone: "sage",
    blob: "a",
    motion: "draw",
    art: (
      <>
        <rect x="5" y="4.5" width="14" height="16.5" rx="2" />
        <path d="M9.5 4.5V3h5v1.5" />
        <path className="fill-spot-rose" d="M12 17l-3-3a2 2 0 0 1 3-2.6A2 2 0 0 1 15 14z" />
      </>
    ),
  },
  catering: {
    tone: "peach",
    blob: "b",
    motion: "wiggle",
    art: (
      <>
        <path className="fill-spot-peach" d="M4 10.5h9.5a4.75 4.75 0 0 1-9.5 0z" />
        <path d="M7 7.8c-1-1.3 1-2.3 0-3.8M10.5 7.8c-1-1.3 1-2.3 0-3.8" />
        <path d="M15.8 6h4.4c.4 3-.4 5-2.2 5s-2.6-2-2.2-5zM18 11v5" />
        <path d="M2 16.2h20l-1.6 3.3H3.6z" />
      </>
    ),
  },
  cake: {
    tone: "peach",
    blob: "c",
    motion: "hop",
    art: (
      <>
        <path className="fill-spot-peach" d="M4 16h16v4.5H4zM9 7.8h6v3.7H9z" />
        <path className="fill-surface" d="M6.5 11.5h11V16h-11z" />
        <path className="fill-spot-rose" d="M12 7.6L9.9 5.5a1.35 1.35 0 0 1 2.1-1.7 1.35 1.35 0 0 1 2.1 1.7z" />
        <path d="M6.5 13q1.4 1.5 2.75 0t2.75 0 2.75 0 2.75 0M2.5 20.5h19" />
      </>
    ),
  },
  transport: {
    tone: "sky",
    blob: "d",
    motion: "hop",
    art: (
      <>
        <path className="fill-spot-sky" d="M3.5 18v-3.5a2 2 0 0 1 1.7-2l1.3-.2L8.3 9a1.5 1.5 0 0 1 1.3-.8h4.2a1.5 1.5 0 0 1 1.2.6l2.6 3.5 2.2.6a1.6 1.6 0 0 1 1.2 1.6V18z" />
        <path className="fill-surface" d="M6.5 12.3h11.1L15 8.8a1.5 1.5 0 0 0-1.2-.6H9.6A1.5 1.5 0 0 0 8.3 9z" />
        <path d="M11.8 8.2v4.1" />
        <circle className="fill-surface" cx="7.3" cy="18" r="2" />
        <circle className="fill-surface" cx="16.7" cy="18" r="2" />
        <path d="M5 7.5L3.2 5.7A1.2 1.2 0 0 1 5 4.1a1.2 1.2 0 0 1 1.8 1.6z" />
      </>
    ),
  },
  winery: {
    tone: "lilac",
    blob: "a",
    motion: "wiggle",
    art: (
      <>
        <path d="M6.5 3h3v5.2c1.8 1 2.5 2.3 2.5 4.3V20a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-7.5c0-2 .7-3.3 2.5-4.3z" />
        <path className="fill-spot-lilac" d="M4 12.8h8v4.7H4z" />
        <path className="fill-spot-rose" d="M14.7 10.3h5.6c.2 2.7-.7 4.2-2.8 4.2s-3-1.5-2.8-4.2z" stroke="none" />
        <path d="M15 7.5h5c.8 4.3-.2 7-2.5 7s-3.3-2.7-2.5-7zM17.5 14.5V21M15.3 21h4.4" />
      </>
    ),
  },
  drinks_trade: {
    tone: "sky",
    blob: "b",
    motion: "hop",
    art: (
      <>
        <path d="M4.5 12.5V9l1-1.5V4h2v3.5l1 1.5v3.5M10 12.5V9l1-1.5V4h2v3.5l1 1.5v3.5M15.5 12.5V9l1-1.5V4h2v3.5l1 1.5v3.5" />
        <path className="fill-spot-sky" d="M3 12.5h18l-1 8H4z" />
        <path d="M9.5 16.5h5" />
      </>
    ),
  },
  pyro: {
    tone: "gold",
    blob: "c",
    motion: "pulse",
    art: (
      <>
        <path className="fill-spot-peach" d="M8.5 16.5h7l1 4.5h-9z" />
        <path d="M12 13.5V8.5M9.5 13.8L7.3 10M14.5 13.8l2.2-3.8" />
        <circle className="fill-spot-gold" cx="12" cy="4.8" r="1.7" />
        <circle className="fill-spot-gold" cx="5.7" cy="7.3" r="1.7" />
        <circle className="fill-spot-gold" cx="18.3" cy="7.3" r="1.7" />
        <path d="M4 12.8h.01M20 12.8h.01M8.6 4.5h.01M15.4 4.5h.01" strokeWidth="2" />
      </>
    ),
  },
  other: {
    tone: "lilac",
    blob: "d",
    motion: "pulse",
    art: (
      <>
        <rect x="4" y="4" width="6.8" height="6.8" rx="2" />
        <rect className="fill-spot-lilac" x="13.2" y="4" width="6.8" height="6.8" rx="2" />
        <rect className="fill-spot-lilac" x="4" y="13.2" width="6.8" height="6.8" rx="2" />
        <path d="M16.6 20l-3-3a1.9 1.9 0 0 1 3-2.3 1.9 1.9 0 0 1 3 2.3z" />
      </>
    ),
  },
};
