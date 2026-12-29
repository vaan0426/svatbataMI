import { getBusiness, getWeddingBudget } from "@/lib/api";
import type { BudgetLine, Task, WeddingBudgetWithLines } from "@/lib/api/tasks";

// Какво трябва на редовете, за да покажат избраната фирма и цената. Цената идва от разходите,
// които сървърът дава на този човек (скрит ред на другия го няма там); заявката носи ключа му и
// не се пази. Името на фирмата от сайта е публично — от страницата ѝ.

export interface FirmName {
  id: number;
  name: string;
  city: string;
  /** Видът на фирмата — изборът за задача приема само фирма от нейния вид. */
  category: string;
  isDemo: boolean;
}

export interface Costs {
  currency: string;
  /** Редът в разходите за всяка задача, която има такъв. */
  byTask: ReadonlyMap<number, BudgetLine>;
}

export interface FirmData {
  /** null — разходите не се виждат от този човек или не се заредиха. */
  costs: Costs | null;
  /** Номер на фирма → името ѝ; null — вече не се показва (404); липсва — не се е заредило. */
  names: ReadonlyMap<number, FirmName | null>;
}

export async function loadCosts(token: string, wedding: number): Promise<Costs | null> {
  const result = await getWeddingBudget(token, wedding);
  if (!result.ok) return null;
  const budget = result.data as WeddingBudgetWithLines;
  const byTask = new Map<number, BudgetLine>();
  for (const line of budget.lines ?? []) if (line.task !== null) byTask.set(line.task, line);
  return { currency: budget.currency, byTask };
}

/** null — фирмата вече не се показва; undefined — отговорът не дойде, нищо не се твърди. */
export async function loadFirmName(id: number): Promise<FirmName | null | undefined> {
  const result = await getBusiness(id);
  if (!result.ok) return result.status === 404 ? null : undefined;
  const { name, city, category, is_demo } = result.data;
  return { id, name, city: city.name, category, isDemo: is_demo };
}

/** Пита се само когато някой ред има вид фирма или вече избрана фирма. */
export async function loadFirmData(token: string, wedding: number, tasks: Task[], canSeeCosts: boolean): Promise<FirmData> {
  const concerned = tasks.filter((task) => task.category || task.business || task.outside_firm);
  const ids = [...new Set(concerned.flatMap((task) => (task.business ? [task.business] : [])))];
  const [costs, firms] = await Promise.all([
    canSeeCosts && concerned.length > 0 ? loadCosts(token, wedding) : null,
    Promise.all(ids.map(loadFirmName)),
  ]);
  const names = new Map<number, FirmName | null>();
  ids.forEach((id, index) => {
    const firm = firms[index];
    if (firm !== undefined) names.set(id, firm);
  });
  return { costs, names };
}
