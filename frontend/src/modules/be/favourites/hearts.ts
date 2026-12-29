import "server-only";

import { listFavouriteMarks } from "@/lib/api";
import { getAccessToken, getSessionState } from "@/lib/session";

import { readerGate, writeBlock } from "../inquiries/access";

import type { HeartsState } from "./state";

// Една заявка за всички сърца на страницата, колкото и карти да има. Входът се чете веднъж за
// заявката (getSessionState), а личният отговор не се пази — пазените резултати от търсенето
// остават общи за всички. Нищо тук не хвърля: без отговор просто няма сърце.

const NONE: HeartsState = { mode: "none" };

export async function loadHearts(): Promise<HeartsState> {
  const state = await getSessionState();
  if (state.status === "signed-out") return { mode: "visitor" };
  if (state.status !== "signed-in") return NONE;
  const { session } = state;
  const gate = readerGate(session);
  if (gate.status === "noWedding") return session.isDemo ? NONE : { mode: "noWedding" };
  if (gate.status !== "ok") return NONE;
  const [wedding] = gate.weddings;
  const block = writeBlock(session, wedding);
  if (block === "unverified" || block === "rights") return NONE;
  const token = await getAccessToken();
  if (!token) return NONE;
  const result = await listFavouriteMarks(token, wedding.id);
  if (!result.ok) return NONE;
  return block === "demo" ? { mode: "demo", marks: result.data } : { mode: "couple", wedding: wedding.id, marks: result.data };
}
