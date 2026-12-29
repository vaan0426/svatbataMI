import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getCategories, getCities } from "@/lib/api";
import { categoryOf, offeredKinds } from "@/lib/categories";
import { newFirmPath, routes } from "@/lib/routes";
import { requireUser } from "@/lib/session";
import { ButtonLink, Card, ErrorState, Notice } from "@/ui";

import { NewFirmForm } from "./NewFirmForm";
import { ScreenHead } from "./parts";

// „Нова фирма“ (модул BE): фирмата се записва като чернова. Само фирмен профил с потвърден
// имейл; пробният профил не вписва.

export async function NewFirmScreen() {
  const session = await requireUser(newFirmPath);
  const head = (lead?: string) => <ScreenHead title={t("firmPage.pages.new")} lead={lead} demo={false} />;

  if (session.kind === "personal") {
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head()}
        <Notice
          title={t("firmHome.personal.title")}
          action={
            <ButtonLink href={routes.myWedding} variant="quiet">
              {t("firmHome.personal.link")}
            </ButtonLink>
          }
        >
          {t("firmHome.personal.text")}
        </Notice>
      </div>
    );
  }
  if (session.isDemo) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head()}
        <Notice>{t("firmPage.create.demo")}</Notice>
      </div>
    );
  }
  if (!session.user.email_verified) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head()}
        <Notice tone="warning">{t("firmPage.list.unverified")}</Notice>
      </div>
    );
  }

  const [kinds, cities] = await Promise.all([getCategories(), getCities()]);
  if (!kinds.ok || !cities.ok) {
    const failure = !kinds.ok ? kinds : !cities.ok ? cities : null;
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head()}
        <ErrorState retryHref={newFirmPath}>{failure ? errorMessage(failure) : null}</ErrorState>
      </div>
    );
  }

  const offered = offeredKinds(kinds.data);
  const kindOptions = offered.map((key) => ({ value: key, label: categoryOf(key).label }));
  // Казаният при регистрацията вид; без него общата подсказка познава само залите и агенциите.
  // Вид, който вече не се предлага, не се избира.
  const { role, firm_kind: said } = session.user;
  const hint = said || (role === "venue" || role === "agency" ? role : "");
  const preselected = offered.includes(hint) ? hint : "";

  return (
    <div className="flex flex-col gap-6 pb-8">
      {head(t("firmPage.create.lead"))}
      <Card className="max-w-2xl">
        <NewFirmForm
          kinds={kindOptions}
          cities={cities.data.map((city) => ({ value: city.slug, label: city.name }))}
          kind={preselected}
        />
      </Card>
    </div>
  );
}
