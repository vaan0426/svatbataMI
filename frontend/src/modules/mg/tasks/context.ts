import { getCategories, getTrackState } from "@/lib/api";
import type { Task, TrackState } from "@/lib/api/tasks";
import { categoryLabel, isCategoryKey, openCategories } from "@/lib/categories";
import type { SelectOption } from "@/ui";

// Какво трябва на формата за задача: видовете фирми и личните списъци.

/** Видовете фирми, които сайтът показва днес; вече избраният вид на задачата остава в списъка. */
export async function kindOptions(current = ""): Promise<SelectOption[]> {
  const result = await getCategories();
  const keys = result.ok
    ? result.data.filter((option) => option.is_open && isCategoryKey(option.value)).map((option) => option.value)
    : openCategories().map((category) => category.key as string);
  if (current && !keys.includes(current)) keys.push(current);
  return keys.map((key) => ({ value: key, label: categoryLabel(key) }));
}

export interface FormContext {
  kinds: SelectOption[];
  tracks: TrackState | null;
  myTrack: TrackState["my_track"];
  defaultHidden: boolean;
}

/**
 * Какво трябва на формата: видовете фирми и личните списъци — кой е на човека и кой е зает.
 * Пита се за всеки, който може да пише: и кумът не мести задача от зает личен списък.
 */
export async function formContext(token: string, wedding: number, category = ""): Promise<FormContext> {
  const [kinds, tracks] = await Promise.all([kindOptions(category), getTrackState(token, wedding)]);
  const state = tracks.ok ? tracks.data : null;
  return {
    kinds,
    tracks: state,
    myTrack: state?.my_track ?? null,
    defaultHidden: state?.default_private === true,
  };
}

/**
 * Защо списъкът на задачата не се сменя от тук (иначе undefined). Чуждият зает личен списък мести
 * само собственикът му; а ако личните списъци не се прочетат, скрит ред не бива да стане видим.
 */
export function keptList(task: Task, context: FormContext): "bride" | "groom" | "other" | undefined {
  if (task.track === "both") return undefined;
  if (!context.tracks) return "other";
  if (task.track === context.myTrack) return undefined;
  const taken = context.tracks?.tracks.some((row) => row.track === task.track && row.ready_at !== null);
  return taken ? task.track : undefined;
}
