import { t } from "@/i18n";
import { Container, PageSkeleton } from "@/ui";

/**
 * „Зарежда се“ само на търсенето — то чака сървъра за градовете и фирмите.
 * Нарочно не е за цялата група (site): там <Suspense> над страницата би започнал отговора
 * с 200 преди notFound() или redirect() — тогава непозната фирма нямаше да дава 404,
 * а влязъл човек на /vhod нямаше да получи истинско пренасочване (виж loading.md, „Status codes“).
 *
 * Без JavaScript съдържанието, което идва след това, не се подрежда и сивите блокове биха стояли
 * завинаги: скриват се, а на тяхно място стои ред с обяснение — като при картата на началната
 * страница (HomeMapSkeleton). Важи и за /tarsene/po-grad.
 */
export default function Loading() {
  return (
    <Container>
      <div className="noscript:hidden">
        <PageSkeleton />
      </div>
      <noscript>
        <p className="my-8 rounded-panel border border-line bg-surface p-4 text-center text-14 font-semibold shadow-card sm:p-6">
          {t("search.noScript")}
        </p>
      </noscript>
    </Container>
  );
}
