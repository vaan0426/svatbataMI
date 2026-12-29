import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { BusinessListItem, IsoDateTime } from "./types";

// „Любими“ на двойката (модул BE; backend/apps/favourites). Всичко тук е лично: носи ключа за
// достъп и не се пази. Кой ред вижда човекът (и скритите), решава само сървърът.

/** Един ред от „Любими“ с фирмата, както я вижда търсенето. */
export interface Favourite {
  id: number;
  business: BusinessListItem;
  note: string;
  /** Скрит ред: вижда го само гледащият. */
  is_private: boolean;
  /** Може ли гледащият да го скрие или покаже. */
  can_hide: boolean;
  /** Разговорът с тази фирма, ако вече е питана в запитване, което гледащият вижда. */
  asked: { inquiry: number; recipient: number } | null;
  created_at: IsoDateTime;
}

/** Колкото трябва на сърцата в търсенето и на страницата на фирма. */
export interface FavouriteMark {
  id: number;
  /** Номерът на фирмата. */
  business: number;
  is_private: boolean;
  has_note: boolean;
}

export interface FavouriteChange {
  note?: string;
  is_private?: boolean;
}

const favouritesUrl = (wedding: number, tail = ""): string =>
  `/api/weddings/${encodeURIComponent(String(wedding))}/favourites/${tail}`;

const one = (favourite: number): string => `${encodeURIComponent(String(favourite))}/`;

/** GET /api/weddings/<id>/favourites/ — цял списък, новите отгоре. */
export function listFavourites(token: string, wedding: number): Promise<ApiResult<Favourite[]>> {
  return api<Favourite[]>({ path: favouritesUrl(wedding), token });
}

/** GET /api/weddings/<id>/favourites/marks/ */
export function listFavouriteMarks(token: string, wedding: number): Promise<ApiResult<FavouriteMark[]>> {
  return api<FavouriteMark[]>({ path: favouritesUrl(wedding, "marks/"), token });
}

/** POST /api/weddings/<id>/favourites/ — 201 нов ред, 200 — вече е там. `task` е задачата, от която се търси. */
export function addFavourite(
  token: string,
  wedding: number,
  business: number,
  task?: number | null,
): Promise<ApiResult<Favourite>> {
  return api<Favourite>({
    method: "POST",
    path: favouritesUrl(wedding),
    token,
    body: task ? { business, task } : { business },
  });
}

/** PATCH /api/weddings/<id>/favourites/<номер>/ */
export function changeFavourite(
  token: string,
  wedding: number,
  favourite: number,
  change: FavouriteChange,
): Promise<ApiResult<Favourite>> {
  return api<Favourite>({ method: "PATCH", path: favouritesUrl(wedding, one(favourite)), token, body: change });
}

/**
 * DELETE /api/weddings/<id>/favourites/<номер>/ — 204. С `onlyWithoutNote` сървърът не трие ред с
 * бележка (код favourite_has_note) — за натискане без потвърждение.
 */
export function removeFavourite(
  token: string,
  wedding: number,
  favourite: number,
  { onlyWithoutNote = false }: { onlyWithoutNote?: boolean } = {},
): Promise<ApiResult<null>> {
  // През query, а не в пътя: към пътя се долепя "/" и флагът би станал „1/“.
  const query = onlyWithoutNote ? { without_note: 1 } : undefined;
  return api<null>({ method: "DELETE", path: favouritesUrl(wedding, one(favourite)), query, token });
}
