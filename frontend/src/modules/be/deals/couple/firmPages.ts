import { getBusiness } from "@/lib/api";

// Отговорът за сделката не казва дали страницата на фирмата се вижда от двойките. Пита се
// публичният ѝ адрес (общ за всички и пазен около минута): само видима фирма отговаря.

export interface FirmPage {
  /** Примерна фирма — носи знака си. */
  demo: boolean;
}

/** Фирмите с видима публична страница, по номер; за останалите няма връзка. */
export async function visibleFirmPages(ids: readonly number[]): Promise<Map<number, FirmPage>> {
  const unique = [...new Set(ids)];
  const results = await Promise.all(unique.map((id) => getBusiness(id)));
  const pages = new Map<number, FirmPage>();
  results.forEach((result, index) => {
    const id = unique[index];
    if (result.ok && id !== undefined) pages.set(id, { demo: result.data.is_demo });
  });
  return pages;
}
