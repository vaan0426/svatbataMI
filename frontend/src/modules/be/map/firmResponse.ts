import { getBusiness, getMapPoints } from "@/lib/api";
import { parseFirmId } from "@/lib/routes";

import { bubbleDetails } from "./details";

// Отговорът на адреса на сайта /karta/firma/<номер>: подробностите за балончето. Чете
// пазения отговор за фирмата (със същия етикет firm-<номер> като страницата ѝ), затова
// промяна от фирмата се вижда скоро. Нищо за влезлия човек — отговорът е един за всички.
//
// Дали фирмата още се показва, се пита първо по списъка на картата. Next.js пази само
// отговорите 200: след скриване старият отговор за фирмата остава, колкото работи сайтът,
// а списъкът винаги е 200 и се обновява около минута.

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

export async function mapFirmResponse(rawId: string): Promise<Response> {
  const id = parseFirmId(rawId);
  if (id === null) return Response.json({}, { status: 404, headers: HEADERS });
  const points = await getMapPoints();
  if (!points.ok) return Response.json({}, { status: 503, headers: HEADERS });
  if (!points.data.firms.some((firm) => firm.id === id)) return Response.json({}, { status: 404, headers: HEADERS });
  const result = await getBusiness(id);
  // Нито кодът, нито съобщението на сървъра стигат до браузъра: само „няма я“ или „не стана“.
  if (!result.ok) return Response.json({}, { status: result.status === 404 ? 404 : 503, headers: HEADERS });
  return Response.json(bubbleDetails(result.data), { headers: HEADERS });
}
