import { getAllergens, getBusiness, getPublicVenueHalls, getPublicVenueTerms } from "@/lib/api";
import { parseFirmId } from "@/lib/routes";

import { loadPublicMenus } from "./menusBelow";
import { VenueInfo } from "./VenueInfo";

// Какво ресторантът е въвел — за страницата, която двойките отварят (модул RES). Само за
// ресторанти и зали. Чете се без ключ; условията се пазят колкото самата страница на фирмата,
// залите и менютата не се пазят (сумите на залата и алергените).

export async function VenueSections({ rawId }: { rawId: string }) {
  const id = parseFirmId(rawId);
  if (id === null) return null;
  // Непозната фирма и грешка при зареждането ѝ се обясняват от самата страница.
  const firm = await getBusiness(id);
  if (!firm.ok || firm.data.category !== "venue") return null;

  const [halls, menus, terms, allergens] = await Promise.all([
    getPublicVenueHalls(id),
    loadPublicMenus(id),
    getPublicVenueTerms(id),
    getAllergens(),
  ]);

  return (
    <VenueInfo
      currency={firm.data.currency}
      sample={firm.data.is_demo}
      halls={halls.ok ? halls.data : []}
      menus={menus.ok ? menus.data : []}
      terms={terms.ok ? terms.data : null}
      allergens={allergens.ok ? allergens.data : null}
      failed={!halls.ok || !menus.ok || !terms.ok}
    />
  );
}
