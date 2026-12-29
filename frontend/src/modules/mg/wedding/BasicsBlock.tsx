import { t } from "@/i18n";
import type { MeWedding, Wedding } from "@/lib/api/types";
import { basicsPath } from "@/lib/routes";
import { ButtonLink, Card } from "@/ui";

import { BasicsRows } from "./BasicsRows";
import { hasRight } from "./plan";

// Блокът „Основни данни“ веднага под горната част на „Моята сватба“: днешните данни като
// редове и „Променете“ към страницата им. Котвата #edit-title е тук — към нея водят
// „Разходи“ и „Гости“. Без право на промяна (кум, родител) няма връзка, а обяснение.
// Пробният профил вижда същото; на страницата формата не се показва.

export function BasicsBlock({
  wedding,
  me,
  cityName,
}: {
  wedding: Wedding;
  me: MeWedding | null;
  cityName: string | null;
}) {
  const mayChange = hasRight(me, "profile:write");
  return (
    <section aria-labelledby="edit-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="edit-title" className="scroll-mt-4 text-26">
          {t("wedding.edit.title")}
        </h2>
        {mayChange ? (
          <ButtonLink href={basicsPath} prefetch={false} variant="quiet" aria-describedby="edit-title">
            {t("wedding.basics.change")}
          </ButtonLink>
        ) : null}
      </div>
      <Card>
        <BasicsRows wedding={wedding} cityName={cityName} showBudget={hasRight(me, "budget:read")} />
        {mayChange ? null : <p className="text-14 text-muted">{t("wedding.edit.readOnly")}</p>}
      </Card>
    </section>
  );
}
