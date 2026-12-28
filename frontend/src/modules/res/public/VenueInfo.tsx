import { t, tn } from "@/i18n";
import type { Allergen, PublicDish, PublicHall, PublicMenu, VenueTerms } from "@/lib/api/venues";
import { formatAmount, formatMoney } from "@/lib/format";
import { Card, Container, Notice } from "@/ui";

import { COURSES } from "../menuFields";
import { termSentences } from "./termsSentences";

// Разделите „Зали“, „Менюта“ и „Условия“ на страницата на ресторанта — без връзка със сървъра.
// Раздел без данни го няма. Алергени се показват само при потвърдено меню, а наемът и
// минималната консумация на залата — само ако ресторантът е разрешил.

export interface VenueInfoProps {
  currency: string;
  /** Примерна фирма: данните са измислени и не бива да пише, че ги е въвел ресторант. */
  sample: boolean;
  halls: PublicHall[];
  menus: PublicMenu[];
  terms: VenueTerms | null;
  /** 14-те алергена с имената им; null — списъкът не се е заредил. */
  allergens: Allergen[] | null;
  /** Нещо от горното не се е заредило — различно е от „ресторантът не го е въвел“. */
  failed: boolean;
}

/**
 * Наемът и минималната консумация. Сумите се пишат само при изрично разрешение
 * (prices_on_request е false); иначе — „при запитване“. Нулева минимална консумация не е условие.
 */
function HallPriceLines({ hall, currency }: { hall: PublicHall; currency: string }) {
  if (hall.prices_on_request !== false) return <p className="text-14">{t("res.public.pricesOnRequest")}</p>;
  const rent = formatMoney(hall.rental_price, currency);
  const free = formatAmount(hall.rental_price) === "0";
  const minSpend = formatAmount(hall.min_spend) === "0" ? null : formatMoney(hall.min_spend, currency);
  return (
    <div className="flex flex-col gap-1 text-14 font-semibold">
      {rent ? <p>{free ? t("res.hall.noRent") : t("res.public.hallRent", { amount: rent })}</p> : null}
      {minSpend ? <p>{t("res.hall.minSpendLine", { amount: minSpend })}</p> : null}
    </div>
  );
}

function HallCard({ hall, currency }: { hall: PublicHall; currency: string }) {
  // Подредба без маси още няма какво да каже.
  const layouts = hall.layouts.filter((layout) => layout.capacity > 0);
  return (
    <Card as="li" padding="sm">
      <h3 className="font-sans text-18 font-bold [overflow-wrap:anywhere]">{hall.name}</h3>
      {hall.description.trim() ? (
        <p className="whitespace-pre-line text-14 text-muted [overflow-wrap:anywhere]">{hall.description.trim()}</p>
      ) : null}
      {layouts.length > 0 ? (
        <ul className="flex flex-col gap-1 text-16">
          {layouts.map((layout) => (
            <li key={layout.id} className="[overflow-wrap:anywhere]">
              {t("res.public.layoutSeats", { name: layout.name, seats: tn("res.count.seats", layout.capacity) })}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="border-t border-line pt-2">
        <HallPriceLines hall={hall} currency={currency} />
      </div>
    </Card>
  );
}

/**
 * Имената на алергените на ястията от едно потвърдено меню; null — не могат да се покажат.
 * Непълен списък не се показва: по-добре нищо, отколкото пропуснат алерген.
 */
function dishAllergens(items: PublicDish[], allergens: Allergen[] | null): Map<number, string[]> | null {
  if (allergens === null) return null;
  const labels = new Map(allergens.map((item) => [item.code, item.label]));
  const names = new Map<number, string[]>();
  for (const dish of items) {
    const own = dish.allergens?.map((code) => labels.get(code));
    if (!own || own.some((label) => label === undefined)) return null;
    names.set(dish.id, own as string[]);
  }
  return names;
}

function MenuCard({ menu, currency, allergens }: { menu: PublicMenu; currency: string; allergens: Allergen[] | null }) {
  const confirmed = menu.allergens_confirmed && menu.items.every((dish) => dish.allergens !== null);
  const names = confirmed ? dishAllergens(menu.items, allergens) : null;
  return (
    <Card as="li" padding="sm">
      <div className="flex flex-col gap-1">
        <h3 className="font-sans text-18 font-bold [overflow-wrap:anywhere]">{menu.name}</h3>
        <p className="flex flex-wrap items-baseline gap-x-3 text-14">
          <span className="text-muted">{t(`res.menu.kinds.${menu.variant}`)}</span>
          <span className="text-16 font-extrabold text-main">
            {t("res.menus.price", { amount: formatMoney(menu.price_per_person, currency) ?? "" })}
          </span>
        </p>
      </div>
      {menu.description.trim() ? (
        <p className="whitespace-pre-line text-14 text-muted [overflow-wrap:anywhere]">{menu.description.trim()}</p>
      ) : null}
      {!confirmed ? (
        <p className="rounded-control bg-warning-bg p-3 text-14 font-semibold text-warning">
          {t("res.public.unconfirmed")}
        </p>
      ) : names === null ? (
        <p className="rounded-control bg-warning-bg p-3 text-14 font-semibold text-warning">
          {t("res.public.allergensFailed")}
        </p>
      ) : null}
      {COURSES.map((course) => {
        const dishes = menu.items.filter((dish) => dish.course === course);
        if (dishes.length === 0) return null;
        return (
          <div key={course} className="flex flex-col gap-2 border-t border-line pt-3">
            <h4 className="text-13 font-bold uppercase tracking-[0.12em] text-muted">{t(`res.dishes.groups.${course}`)}</h4>
            <ul className="flex flex-col gap-3">
              {dishes.map((dish) => {
                const own = names?.get(dish.id);
                return (
                  <li key={dish.id} className="flex flex-col gap-0.5 [overflow-wrap:anywhere]">
                    <span className="text-16 font-semibold">{dish.name}</span>
                    {dish.description.trim() ? <span className="text-14 text-muted">{dish.description.trim()}</span> : null}
                    {own ? (
                      // Имената сами съдържат запетаи („Зърнени култури, съдържащи глутен“) — делят се с „;“.
                      <span className="text-13 text-muted">
                        {own.length > 0 ? t("res.public.allergens", { list: own.join("; ") }) : t("res.public.noAllergens")}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </Card>
  );
}

export function VenueInfo({ currency, sample, halls, menus, terms, allergens, failed }: VenueInfoProps) {
  const sentences = terms ? termSentences(terms, currency) : [];
  const anything = halls.length > 0 || menus.length > 0 || sentences.length > 0;
  if (!anything && !failed) return null;

  return (
    <Container className="flex flex-col gap-8 pb-12">
      {failed ? <Notice tone="warning">{t("res.public.failed")}</Notice> : null}
      {anything ? (
        <p className="border-t border-line pt-4 text-14 text-muted">
          {sample ? t("res.public.sample") : t("res.public.source")}
        </p>
      ) : null}

      {halls.length > 0 ? (
        <section aria-labelledby="venue-halls" className="flex flex-col gap-3">
          <h2 id="venue-halls" className="text-21">
            {t("res.public.halls")}
          </h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {halls.map((hall) => (
              <HallCard key={hall.id} hall={hall} currency={currency} />
            ))}
          </ul>
        </section>
      ) : null}

      {menus.length > 0 ? (
        <section aria-labelledby="venue-menus" className="flex flex-col gap-3">
          <h2 id="venue-menus" className="text-21">
            {t("res.public.menus")}
          </h2>
          <ul className="grid items-start gap-3 md:grid-cols-2">
            {menus.map((menu) => (
              <MenuCard key={menu.id} menu={menu} currency={currency} allergens={allergens} />
            ))}
          </ul>
        </section>
      ) : null}

      {sentences.length > 0 ? (
        <section aria-labelledby="venue-terms" className="flex flex-col gap-3">
          <h2 id="venue-terms" className="text-21">
            {t("res.public.terms")}
          </h2>
          <Card padding="sm" className="max-w-2xl">
            <ul className="flex list-disc flex-col gap-2 pl-5 text-16">
              {sentences.map((sentence) => (
                <li key={sentence}>{sentence}</li>
              ))}
            </ul>
          </Card>
        </section>
      ) : null}
    </Container>
  );
}
