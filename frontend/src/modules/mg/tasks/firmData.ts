import { getBusiness, getWeddingBudget, listInquiries } from "@/lib/api";
import type { InquirySummary } from "@/lib/api/inquiries";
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
  /** The inquiries sent from each task, newest first. */
  inquiries: ReadonlyMap<number, SentInquiry[]>;
  /** false — не всички запитвания на тези задачи са прочетени и екранът го казва. */
  inquiriesComplete: boolean;
}

export type SentInquiry = Pick<InquirySummary, "id" | "created_at">;

/** Най-много толкова страници по 20 за задачите на един екран: повече не се очакват. */
const INQUIRY_PAGES = 10;

interface SentInquiries {
  byTask: Map<number, SentInquiry[]>;
  complete: boolean;
}

/**
 * Запитванията, пратени от тези задачи. The server leaves out the inquiries of tasks this person
 * does not see. Каквото е прочетено преди неуспешна страница, остава.
 */
async function loadSentInquiries(token: string, wedding: number, tasks: number[]): Promise<SentInquiries> {
  const byTask = new Map<number, SentInquiry[]>();
  for (let page = 1; page <= INQUIRY_PAGES; page++) {
    const result = await listInquiries(token, wedding, page, tasks);
    if (!result.ok) break;
    for (const { id, created_at, task } of result.data.results) {
      if (task !== null) byTask.set(task, [...(byTask.get(task) ?? []), { id, created_at }]);
    }
    if (!result.data.next) return { byTask, complete: true };
  }
  return { byTask, complete: false };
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

/**
 * Разходите и имената се питат само когато някой ред има вид фирма или вече избрана фирма;
 * запитванията — за всички показани задачи (видът на задача може и да е махнат после).
 */
export async function loadFirmData(
  token: string,
  wedding: number,
  tasks: Task[],
  { canSeeCosts, canSeeInquiries }: { canSeeCosts: boolean; canSeeInquiries: boolean },
): Promise<FirmData> {
  const concerned = tasks.filter((task) => task.category || task.business || task.outside_firm);
  const ids = [...new Set(concerned.flatMap((task) => (task.business ? [task.business] : [])))];
  const nothing: SentInquiries = { byTask: new Map(), complete: true };
  const shown = tasks.map((task) => task.id);
  const [costs, sent, firms] = await Promise.all([
    canSeeCosts && concerned.length > 0 ? loadCosts(token, wedding) : null,
    canSeeInquiries && shown.length > 0 ? loadSentInquiries(token, wedding, shown) : nothing,
    Promise.all(ids.map(loadFirmName)),
  ]);
  const names = new Map<number, FirmName | null>();
  ids.forEach((id, index) => {
    const firm = firms[index];
    if (firm !== undefined) names.set(id, firm);
  });
  return { costs, names, inquiries: sent.byTask, inquiriesComplete: sent.complete };
}
