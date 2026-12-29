import { t } from "@/i18n";
import type { PersonalTrack, TrackState } from "@/lib/api/tasks";
import { formatDateTime } from "@/lib/format";

// „Моят план“: пуснат ли е моят списък и какво става с общата част. Всичко идва от сървъра
// (GET …/tracks/): кой е булката и кой младоженецът екранът не гадае.

/** Пуснатият личен списък на човека; null — още не го е започнал. */
export function startedTrack(state: TrackState): PersonalTrack | null {
  const mine = state.tracks.find((row) => row.mine);
  return mine && mine.ready_at !== null ? mine.track : null;
}

/** Общата част с едно изречение: отворена, чака другия или кога се отваря сама. */
export function commonSentence(state: TrackState): string {
  if (state.common_opened_at !== null) return t("tasks.plan.common.open");
  if (!state.two_logins) return t("tasks.plan.common.opensWithMine");
  const date = formatDateTime(state.common_opens_at);
  const mine = startedTrack(state);
  if (mine) {
    // Чака се другият от моя списък.
    if (mine === "bride") {
      return date ? t("tasks.plan.common.waitsGroomUntil", { date }) : t("tasks.plan.common.waitsGroom");
    }
    return date ? t("tasks.plan.common.waitsBrideUntil", { date }) : t("tasks.plan.common.waitsBride");
  }
  if (state.tracks.some((row) => row.ready_at !== null)) {
    return date ? t("tasks.plan.common.waitsYouUntil", { date }) : t("tasks.plan.common.waitsYou");
  }
  return t("tasks.plan.common.waitsBoth");
}
