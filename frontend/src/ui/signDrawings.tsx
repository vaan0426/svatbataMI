import type { Drawing } from "./kindDrawings";

// Общите знаци на сайта в същия стил като видовете фирми. Първите осем са от образеца;
// останалите са нарисувани по него. Стрелките и „затваряне“ са само линия, без петно.

export const SIGN_NAMES = [
  "search",
  "favourite",
  "date",
  "place",
  "guests",
  "budget",
  "seating",
  "photos",
  "profile",
  "phone",
  "mail",
  "clock",
  "lock",
  "check",
  "info",
  "warning",
  "error",
  "arrow",
  "back",
  "close",
  "offer",
  "tasks",
  "inquiry",
  "page",
  "names",
] as const;
export type SignName = (typeof SIGN_NAMES)[number];

export const SIGN_DRAWINGS: Record<SignName, Drawing> = {
  search: {
    tone: "sky",
    blob: "a",
    motion: "wiggle",
    art: (
      <>
        <circle className="fill-spot-sky" cx="10.5" cy="10.5" r="6.5" />
        <path d="M15.3 15.3L20.5 20.5" />
        <path className="stroke-surface" d="M7.3 10.5a3.2 3.2 0 0 1 3.2-3.2" />
      </>
    ),
  },
  favourite: {
    tone: "rose",
    blob: "b",
    motion: "pulse",
    art: (
      <>
        <path className="fill-spot-rose" d="M12 20.5l-7.8-7.8A5 5 0 0 1 12 6.5a5 5 0 0 1 7.8 6.2z" />
        <path className="stroke-surface" d="M6.3 9.8a2.5 2.5 0 0 1 1.7-1.5" />
      </>
    ),
  },
  date: {
    tone: "lilac",
    blob: "c",
    motion: "hop",
    art: (
      <>
        <path className="fill-spot-lilac" d="M3.5 9.8V7A1.5 1.5 0 0 1 5 5.5h14A1.5 1.5 0 0 1 20.5 7v2.8z" stroke="none" />
        <rect x="3.5" y="5.5" width="17" height="15" rx="1.8" />
        <path d="M3.5 9.8h17M8 3.5v3.8M16 3.5v3.8" />
        <path className="fill-current" d="M12 18.3l-2.5-2.5a1.65 1.65 0 0 1 2.5-2.1 1.65 1.65 0 0 1 2.5 2.1z" strokeWidth="1" />
      </>
    ),
  },
  place: {
    tone: "peach",
    blob: "d",
    motion: "hop",
    art: (
      <>
        <path className="fill-spot-peach" d="M12 19.5s-6-5.4-6-10.2a6 6 0 0 1 12 0c0 4.8-6 10.2-6 10.2z" />
        <circle className="fill-surface" cx="12" cy="9.3" r="2.2" />
        <path d="M7.5 18.3c-2 .4-3.3 1-3.3 1.6 0 1 3.5 1.6 7.8 1.6s7.8-.6 7.8-1.6c0-.6-1.3-1.2-3.3-1.6" />
      </>
    ),
  },
  guests: {
    tone: "sage",
    blob: "a",
    motion: "pulse",
    art: (
      <>
        <circle cx="4.7" cy="10" r="2" />
        <circle cx="19.3" cy="10" r="2" />
        <path d="M1.5 19v-1.2A3.3 3.3 0 0 1 5 14.6M22.5 19v-1.2a3.3 3.3 0 0 0-3.5-3.2" />
        <path className="fill-spot-sage" d="M7.3 19.5v-1.2a4.7 4.7 0 0 1 9.4 0v1.2z" />
        <circle className="fill-spot-sage" cx="12" cy="7.7" r="3" />
      </>
    ),
  },
  budget: {
    tone: "gold",
    blob: "b",
    motion: "wiggle",
    art: (
      <>
        <circle className="fill-spot-gold" cx="9.2" cy="6" r="2.7" />
        <circle className="fill-spot-gold" cx="14.8" cy="5.2" r="2.7" />
        <rect className="fill-surface" x="3" y="8.5" width="17" height="12" rx="2" />
        <path className="fill-spot-gold" d="M15.5 12.3H21v4.4h-5.5a2.2 2.2 0 0 1 0-4.4z" />
        <path d="M16 14.5h.01" strokeWidth="2" />
      </>
    ),
  },
  seating: {
    tone: "sage",
    blob: "c",
    motion: "draw",
    art: (
      <>
        <path className="fill-spot-sage" d="M8 10.5h8l1 5.5H7z" />
        <path d="M6.8 10.5h10.4M12 16v4.5M9.5 20.5h5" />
        <path d="M2.5 6.5v14M2.5 14.3h2.7v6.2M21.5 6.5v14M21.5 14.3h-2.7v6.2" />
        <path d="M12 10.5V8" />
        <path className="fill-spot-sage" d="M12 8C9.6 8.2 8.3 7 8.3 4.8 10.7 4.8 12 5.9 12 8zM12 8c2.4.2 3.7-1 3.7-3.2C13.3 4.8 12 5.9 12 8z" />
      </>
    ),
  },
  photos: {
    tone: "peach",
    blob: "d",
    motion: "draw",
    art: (
      <>
        <path d="M6.5 6.5V5A1.5 1.5 0 0 1 8 3.5h11.5A1.5 1.5 0 0 1 21 5v9.5a1.5 1.5 0 0 1-1.5 1.5H18" />
        <rect className="fill-surface" x="3" y="7" width="15" height="13.5" rx="1.5" />
        <path className="fill-spot-peach" d="M3.8 18.5l4-4.5 3 3 2.2-2.2 4.2 4v.7a1 1 0 0 1-1 1H4.8a1 1 0 0 1-1-1z" stroke="none" />
        <path d="M3 18.8l4.8-5 3 3.2 2.2-2.3 5 4.6" />
        <circle className="fill-current" cx="13.2" cy="10.8" r=".9" stroke="none" />
      </>
    ),
  },
  profile: {
    tone: "lilac",
    blob: "a",
    motion: "wiggle",
    art: (
      <>
        <circle className="fill-spot-lilac" cx="12" cy="8" r="3.6" />
        <path d="M5 20.5v-.8a7 7 0 0 1 14 0v.8" />
      </>
    ),
  },
  phone: {
    tone: "sage",
    blob: "b",
    motion: "wiggle",
    art: (
      <>
        <path className="fill-spot-sage" d="M6.7 3.5h2.8l1.6 4.1-2.1 1.7a12.5 12.5 0 0 0 5.7 5.7l1.7-2.1 4.1 1.6v2.8a2.2 2.2 0 0 1-2.4 2.2A16.8 16.8 0 0 1 4.5 5.9a2.2 2.2 0 0 1 2.2-2.4z" />
      </>
    ),
  },
  mail: {
    tone: "peach",
    blob: "c",
    motion: "draw",
    art: (
      <>
        <path className="fill-spot-peach" d="M3.8 7.2L12 13.4l8.2-6.2z" stroke="none" />
        <rect x="3" y="5.5" width="18" height="13.5" rx="2" />
        <path d="M3.8 7.2L12 13.4l8.2-6.2" />
      </>
    ),
  },
  clock: {
    tone: "sky",
    blob: "d",
    motion: "pulse",
    art: (
      <>
        <circle className="fill-spot-sky" cx="12" cy="12" r="8.5" />
        <path d="M12 7.3V12l3.2 2" />
      </>
    ),
  },
  lock: {
    tone: "gold",
    blob: "a",
    motion: "pulse",
    art: (
      <>
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        <rect className="fill-spot-gold" x="5" y="11" width="14" height="9.5" rx="2" />
        <path d="M12 15v1.8" />
      </>
    ),
  },
  check: {
    tone: "sage",
    blob: "b",
    motion: "pulse",
    art: (
      <>
        <circle className="fill-spot-sage" cx="12" cy="12" r="8.5" />
        <path d="M8 12.3l2.8 2.8L16 9.5" />
      </>
    ),
  },
  info: {
    tone: "lilac",
    blob: "c",
    motion: "pulse",
    art: (
      <>
        <circle className="fill-spot-lilac" cx="12" cy="12" r="8.5" />
        <path d="M12 11.3v4.9" />
        <path d="M12 8h.01" strokeWidth="2" />
      </>
    ),
  },
  warning: {
    tone: "gold",
    blob: "d",
    motion: "wiggle",
    art: (
      <>
        <path className="fill-spot-gold" d="M10.7 4.6a1.5 1.5 0 0 1 2.6 0l7.3 12.9a1.5 1.5 0 0 1-1.3 2.2H4.7a1.5 1.5 0 0 1-1.3-2.2z" />
        <path d="M12 9.5v4.3" />
        <path d="M12 16.7h.01" strokeWidth="2" />
      </>
    ),
  },
  error: {
    tone: "rose",
    blob: "a",
    motion: "wiggle",
    art: (
      <>
        <circle className="fill-spot-rose" cx="12" cy="12" r="8.5" />
        <path d="M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6" />
      </>
    ),
  },
  arrow: {
    tone: "rose",
    blob: "b",
    motion: "hop",
    art: (
      <>
        <path d="M5 12h14M13 6l6 6-6 6" />
      </>
    ),
  },
  back: {
    tone: "rose",
    blob: "c",
    motion: "hop",
    art: (
      <>
        <path d="M19 12H5M11 6l-6 6 6 6" />
      </>
    ),
  },
  close: {
    tone: "rose",
    blob: "d",
    motion: "pulse",
    art: (
      <>
        <path d="M6 6l12 12M18 6L6 18" />
      </>
    ),
  },
  offer: {
    tone: "rose",
    blob: "c",
    motion: "draw",
    art: (
      <>
        <path d="M6 3.5h8.5L18 7v7.5M6 3.5v17h6" />
        <path d="M14.5 3.5V7H18M9 10h6M9 13.5h4" />
        <path className="stroke-success" d="M14 19.2l2 2 4.5-4.7" strokeWidth="2" />
      </>
    ),
  },
  tasks: {
    tone: "lilac",
    blob: "b",
    motion: "draw",
    art: (
      <>
        <rect className="fill-spot-lilac" x="3.5" y="3.8" width="4.6" height="4.6" rx="1.2" />
        <rect className="fill-spot-lilac" x="3.5" y="9.8" width="4.6" height="4.6" rx="1.2" />
        <rect className="fill-surface" x="3.5" y="15.8" width="4.6" height="4.6" rx="1.2" />
        <path d="M4.7 6.1l1 1 1.7-2M4.7 12.1l1 1 1.7-2" />
        <path d="M11.5 6.1h9M11.5 12.1h9M11.5 18.1h5.5" />
      </>
    ),
  },
  inquiry: {
    tone: "rose",
    blob: "d",
    motion: "pulse",
    art: (
      <>
        <path className="fill-spot-rose" d="M6 4.5h12A2.5 2.5 0 0 1 20.5 7v7a2.5 2.5 0 0 1-2.5 2.5h-6L7.7 20.3v-3.8H6A2.5 2.5 0 0 1 3.5 14V7A2.5 2.5 0 0 1 6 4.5z" />
        <path d="M7.8 9h8.4M7.8 12.3h5" />
      </>
    ),
  },
  page: {
    tone: "sky",
    blob: "a",
    motion: "draw",
    art: (
      <>
        <rect x="3.5" y="4" width="17" height="16.5" rx="2" />
        <path d="M3.5 8.5h17" />
        <path d="M6.3 6.3h.01M8.8 6.3h.01" strokeWidth="2" />
        <rect className="fill-spot-sky" x="6.5" y="11.3" width="5" height="6" rx="1" />
        <path d="M14.3 12.3h3.2M14.3 16.3h3.2" />
      </>
    ),
  },
  names: {
    tone: "rose",
    blob: "b",
    motion: "draw",
    art: (
      <>
        <path d="M5 8l1.6-3.2a1.5 1.5 0 0 1 1.3-.8h8.2a1.5 1.5 0 0 1 1.3.8L19 8" />
        <rect className="fill-surface" x="3" y="8" width="18" height="12.5" rx="1.8" />
        <path className="fill-spot-rose" d="M12 15.6l-2.7-2.7a1.8 1.8 0 0 1 2.7-2.3 1.8 1.8 0 0 1 2.7 2.3z" />
        <path d="M7.5 18h9" />
      </>
    ),
  },
};
