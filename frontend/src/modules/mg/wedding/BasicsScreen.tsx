import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getCities, listWeddings } from "@/lib/api";
import { todayIso } from "@/lib/format";
import { BASICS_CHOSEN_PARAM, basicsPath, routes, signInHref } from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";
import { ButtonLink, Card, ErrorState, Notice, type SelectOption } from "@/ui";

import { Head } from "../tasks/Head";
import { BasicsRows } from "./BasicsRows";
import { ChooseDate } from "./ChooseDate";
import { weddingFormValues } from "./form";
import { hasRight, pickWedding } from "./plan";
import { needsDay, whenForm, whenText } from "./when";
import { WeddingForm } from "./WeddingForm";

// „Основни данни“ на сватбата (модул MG), /moyata-svatba/osnovni-danni: формата за името,
// датата, града, гостите и бюджета. Сватбата е същата като на другите екрани (pickWedding).
// Без право на промяна, в пробния профил и с непотвърден имейл (сървърът отказва всеки запис) —
// само редовете и кратко обяснение.

function Screen({ eyebrow, lead, children }: { eyebrow?: string; lead?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-6 pb-8">
      <Head back={routes.myWedding} backLabel={t("tasks.back")} eyebrow={eyebrow} title={t("wedding.edit.title")}>
        {lead ? <p className="max-w-lead text-16 text-muted">{lead}</p> : null}
      </Head>
      {children}
    </div>
  );
}

export async function BasicsScreen({ query = {} }: { query?: Record<string, string | string[] | undefined> } = {}) {
  const session = await requireUser(basicsPath);
  // Профил за фирма: „Моята сватба“ му казва, че страницата е за двойки.
  if (session.kind === "business") redirect(routes.myWedding);
  const token = await getAccessToken();
  if (!token) redirect(signInHref(basicsPath));

  const [list, cities] = await Promise.all([listWeddings(token), getCities()]);
  if (!list.ok) {
    return (
      <Screen>
        <ErrorState retryHref={basicsPath}>{errorMessage(list, "wedding")}</ErrorState>
      </Screen>
    );
  }
  const picked = pickWedding(session.weddings, list.data.results);
  if (!picked) {
    return (
      <Screen>
        <Notice
          title={t("wedding.basics.noWedding.title")}
          action={
            <ButtonLink href={routes.myWedding} variant="quiet">
              {t("wedding.basics.noWedding.action")}
            </ButtonLink>
          }
        >
          {t("wedding.basics.noWedding.text")}
        </Notice>
      </Screen>
    );
  }

  const { wedding, me } = picked;
  const cityOptions: SelectOption[] | null = cities.ok
    ? cities.data.map((city) => ({ value: city.slug, label: city.name }))
    : null;
  const mayChange = hasRight(me, "profile:write");

  const unverified = !session.isDemo && mayChange && !session.user.email_verified;

  if (session.isDemo || !mayChange || unverified) {
    const cityName = wedding.city ? (cityOptions?.find((city) => city.value === wedding.city)?.label ?? null) : null;
    return (
      <Screen eyebrow={wedding.title}>
        <Card>
          {unverified ? <Notice tone="warning">{t("wedding.basics.unverified")}</Notice> : null}
          <BasicsRows wedding={wedding} cityName={cityName} showBudget={hasRight(me, "budget:read")} />
          {unverified ? null : (
            <p className="text-14 text-muted">{mayChange ? t("wedding.basics.demoNote") : t("wedding.edit.readOnly")}</p>
          )}
        </Card>
      </Screen>
    );
  }

  const form = whenForm(wedding);
  const today = todayIso();
  // След „Избрахме дата“: бележката е вярна само докато денят още е записан, а формата
  // започва наново (key), за да не върне старите възможни дни.
  const chosen = typeof query[BASICS_CHOSEN_PARAM] === "string" ? query[BASICS_CHOSEN_PARAM] : "";

  return (
    <Screen eyebrow={wedding.title} lead={t("wedding.edit.lead")}>
      {chosen && form === "exact" ? (
        <Notice tone="success">{t("wedding.ranges.chosen.done", { date: whenText(wedding) ?? "" })}</Notice>
      ) : null}
      {needsDay(wedding) ? (
        <ChooseDate
          key={wedding.updated_at}
          weddingId={wedding.id}
          days={form === "dates" ? (wedding.date_choices ?? []) : []}
          today={today}
        />
      ) : null}
      <Card>
        <WeddingForm
          key={chosen}
          today={today}
          mode="edit"
          weddingId={wedding.id}
          initial={weddingFormValues(wedding)}
          cityOptions={cityOptions}
          showBudget={hasRight(me, "budget:write")}
        />
      </Card>
    </Screen>
  );
}
