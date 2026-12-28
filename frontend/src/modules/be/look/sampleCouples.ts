import { t } from "@/i18n";
import type { CoupleOfTheDay } from "@/lib/api/types";
import { todayIso } from "@/lib/format";

import { FREE_PHOTOS } from "../home/freePhotos";

// Трите примерни двойки — само за мострата на /vizia. На началната страница те не излизат
// никога: тя взема двойките единствено от getCouplesOfTheDay(). Датата е днешната, защото
// блокът казва „Днес се женят“; без връзка към сайт, защото такъв сайт няма. Снимките са по
// две-три, за да се види, че блокът работи с различен брой.

export function sampleCouples(): CoupleOfTheDay[] {
  const date = todayIso();
  const place = t("look.coupleSamples.place");
  return [
    {
      id: 1,
      first_name: t("look.coupleSamples.maria"),
      second_name: t("look.coupleSamples.georgi"),
      date,
      city: t("look.coupleSamples.plovdiv"),
      place,
      photos: [FREE_PHOTOS.forest.src, FREE_PHOTOS.bouquet.src, FREE_PHOTOS.evening.src],
    },
    {
      id: 2,
      first_name: t("look.coupleSamples.desislava"),
      second_name: t("look.coupleSamples.petar"),
      date,
      city: t("look.coupleSamples.varna"),
      place,
      photos: [FREE_PHOTOS.tree.src, FREE_PHOTOS.rings.src],
    },
    {
      id: 3,
      first_name: t("look.coupleSamples.iva"),
      second_name: t("look.coupleSamples.aleksandar"),
      date,
      city: t("look.coupleSamples.velikoTarnovo"),
      place,
      photos: [FREE_PHOTOS.embrace.src, FREE_PHOTOS.hands.src],
    },
  ];
}
