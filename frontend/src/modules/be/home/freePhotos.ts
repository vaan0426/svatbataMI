import { t, type MessageKey } from "@/i18n";

// Свободните снимки в public/photos/free (лиценз CC0; източникът на всяка е в README.md там).
// Размерът е истинският на файла — с него мястото се пази, докато снимката се зарежда.
// Дребни са (до 960 px), затова се показват в рамки, никога по цялата широчина.

export type FreePhotoName = "hands" | "bouquet" | "evening" | "cups" | "rings" | "forest" | "tree" | "embrace";

export interface FreePhoto {
  src: string;
  width: number;
  height: number;
  alt: MessageKey;
}

export const FREE_PHOTOS: Record<FreePhotoName, FreePhoto> = {
  hands: { src: "/photos/free/race-s-halki.jpg", width: 960, height: 640, alt: "home.photos.hands" },
  bouquet: { src: "/photos/free/buket-v-race.jpg", width: 960, height: 641, alt: "home.photos.bouquet" },
  evening: { src: "/photos/free/vecher-s-iskri.jpg", width: 960, height: 640, alt: "home.photos.evening" },
  cups: { src: "/photos/free/chashi-i-perli.jpg", width: 760, height: 640, alt: "home.photos.cups" },
  rings: { src: "/photos/free/halki-varhu-slanchogled.jpg", width: 960, height: 640, alt: "home.photos.rings" },
  forest: { src: "/photos/free/dvoyka-v-gorata.jpg", width: 960, height: 640, alt: "home.photos.forest" },
  tree: { src: "/photos/free/dvoyka-pod-darvo.jpg", width: 960, height: 640, alt: "home.photos.tree" },
  embrace: { src: "/photos/free/pregradka-sred-rozi.jpg", width: 960, height: 1440, alt: "home.photos.embrace" },
};

/** Готовите свойства за <Image>: адрес, размер и описание на български. */
export function freePhoto(name: FreePhotoName) {
  const { alt, ...photo } = FREE_PHOTOS[name];
  return { ...photo, alt: t(alt) };
}
