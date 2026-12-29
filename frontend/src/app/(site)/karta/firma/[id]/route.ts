import { mapFirmResponse } from "@/modules/be/map/firmResponse";

// Подробностите за една фирма за балончето на картата — не е страница. Модул: BE.
export async function GET(_request: Request, context: RouteContext<"/karta/firma/[id]">) {
  const { id } = await context.params;
  return mapFirmResponse(id);
}
