import Link from "next/link";
import { notFound } from "next/navigation";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getAllergens, getVenueMenu } from "@/lib/api";
import type { Allergen, VenueDish, VenueMenu } from "@/lib/api/venues";
import { formatDateTime, formatMoney } from "@/lib/format";
import { DELETE_STEP_PARAM, DONE_PARAM, EDIT_STEP_PARAM, firmMenuHref, firmMenusHref, stepHref } from "@/lib/routes";
import { Badge, ButtonLink, Card, EmptyState, ErrorState } from "@/ui";

import { idFromPath, requireOwnVenue, venueCurrency } from "./access";
import { ConfirmAllergens } from "./ConfirmAllergens";
import { DeleteStep } from "./DeleteStep";
import { DishForm } from "./DishForm";
import { dishesFingerprint } from "./fingerprint";
import { MenuForm } from "./MenuForm";
import { COURSES, dishFormValues, menuFormValues } from "./menuFields";
import { MenusOnPage, ScreenHead, ScreenNotes } from "./parts";
import { quotedName } from "./quotedName";
import { DONE, MENU_STEP, readSteps, type Query } from "./steps";

// Едно меню (модул RES): данните му, отметката „алергените са проверени“, ястията по
// части и формата за ново ястие. Промяната и триенето са отделни стъпки на същия адрес.

const ROW_LINK = "inline-flex min-h-11 items-center px-1 font-bold underline";

/**
 * Имената на отбелязаните алергени, в реда на списъка от сървъра. Делят се с „;“, както на
 * публичната страница: някои имена сами съдържат запетая.
 */
export function allergenNames(codes: readonly string[], allergens: readonly Allergen[]): string {
  return allergens
    .filter((allergen) => codes.includes(allergen.code))
    .map((allergen) => allergen.label)
    .join("; ");
}

/**
 * Какво пише под ястието. „Няма от 14-те“ се казва само за потвърдено меню: преди това
 * празен списък значи само, че нищо не е отбелязано.
 */
function dishAllergens(dish: VenueDish, confirmed: boolean, allergens: readonly Allergen[]): string {
  if (dish.allergens.length > 0) return t("res.dishes.marked", { list: allergenNames(dish.allergens, allergens) });
  return confirmed ? t("res.dishes.noneConfirmed") : t("res.dishes.unmarked");
}

// Без списъка с алергените няма бутон за промяна: записът би изчистил отбелязаното.
function DishRow({
  dish,
  confirmed,
  allergens,
  href,
  canWrite,
}: {
  dish: VenueDish;
  confirmed: boolean;
  /** null — списъкът не се е заредил. */
  allergens: readonly Allergen[] | null;
  href: string;
  canWrite: boolean;
}) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3">
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
        <p className="text-16 font-bold [overflow-wrap:anywhere]">{dish.name}</p>
        {dish.description ? <p className="text-14 text-muted [overflow-wrap:anywhere]">{dish.description}</p> : null}
        {allergens ? <p className="text-14">{dishAllergens(dish, confirmed, allergens)}</p> : null}
      </div>
      {canWrite ? (
        <div className="-mx-1 flex gap-4">
          {allergens ? (
            <Link
              href={stepHref(href, EDIT_STEP_PARAM, dish.id)}
              prefetch={false}
              className={ROW_LINK}
              aria-label={t("res.dishes.editName", { name: quotedName(dish.name) })}
            >
              {t("res.dishes.edit")}
            </Link>
          ) : null}
          <Link
            href={stepHref(href, DELETE_STEP_PARAM, dish.id)}
            prefetch={false}
            className={`${ROW_LINK} text-error hover:text-error`}
            aria-label={t("res.dishes.deleteName", { name: quotedName(dish.name) })}
          >
            {t("res.dishes.delete")}
          </Link>
        </div>
      ) : null}
    </li>
  );
}

function AllergenState({
  firm,
  menu,
  canWrite,
  listShown,
}: {
  firm: number;
  menu: VenueMenu;
  canWrite: boolean;
  /** Зареден ли е списъкът с алергените — без него отбелязаното не се вижда и не се потвърждава. */
  listShown: boolean;
}) {
  const date = formatDateTime(menu.allergens_confirmed_at);
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="allergens-title" className="text-21">
          {t("res.allergens.title")}
        </h2>
        <Badge tone={menu.allergens_confirmed ? "success" : "warning"}>
          {menu.allergens_confirmed ? t("res.allergens.confirmed") : t("res.allergens.unconfirmed")}
        </Badge>
      </div>
      {menu.allergens_confirmed ? (
        date ? (
          <p className="text-16">
            {canWrite ? t("res.allergens.confirmedOn", { date }) : t("res.allergens.confirmedReadOnly", { date })}
          </p>
        ) : null
      ) : (
        <p className="text-16">{t("res.allergens.hidden")}</p>
      )}
      <p className="max-w-lead text-14 text-muted">{t("res.allergens.rule")}</p>
      {canWrite && !menu.allergens_confirmed ? (
        menu.items.length === 0 ? (
          <p className="text-14 font-semibold">{t("res.allergens.needDishes")}</p>
        ) : listShown ? (
          <ConfirmAllergens firm={firm} menu={menu.id} seen={dishesFingerprint(menu.items)} />
        ) : null
      ) : null}
    </Card>
  );
}

export async function MenuScreen({ rawFirm, rawMenu, query }: { rawFirm: string; rawMenu: string; query: Query }) {
  const { session, firm, token, canWrite, unverified } = await requireOwnVenue(rawFirm);
  const menuId = idFromPath(rawMenu);
  const [result, list, currency] = await Promise.all([
    getVenueMenu(token, firm.id, menuId),
    getAllergens(),
    venueCurrency(firm),
  ]);
  const here = firmMenuHref(firm.id, menuId);
  const back = { back: firmMenusHref(firm.id), backLabel: t("res.back.menus") };
  if (!result.ok) {
    if (result.status === 404) notFound();
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...back} title={t("res.pages.menu")} />
        <ErrorState retryHref={here}>{errorMessage(result)}</ErrorState>
      </div>
    );
  }
  const menu = result.data;
  const allergens = list.ok && list.data.length > 0 ? list.data : null;
  const steps = readSteps(query);
  const backHere = { back: here, backLabel: t("res.back.menu", { name: quotedName(menu.name) }) };
  const ids = { firm: firm.id, menu: menu.id };

  // Пробният профил няма стъпки за запис: адресът им показва самото меню.
  if (canWrite && steps.remove === MENU_STEP) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...backHere} title={t("res.remove.menuTitle", { name: quotedName(menu.name) })} />
        <ScreenNotes done={null} unverified={unverified} />
        <DeleteStep
          kind="menu"
          ids={ids}
          lines={[
            menu.items.length === 0
              ? t("res.remove.menuEmpty")
              : t("res.remove.menuWith", { dishes: tn("res.count.dishes", menu.items.length) }),
            t("res.remove.menuWedding"),
          ]}
          submitLabel={t("res.remove.menuSubmit")}
          cancelHref={here}
        />
      </div>
    );
  }
  if (canWrite && steps.edit === MENU_STEP) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...backHere} title={t("res.menu.editTitle")} />
        <ScreenNotes done={null} unverified={unverified} />
        <Card>
          <MenuForm mode="edit" {...ids} currency={currency} initial={menuFormValues(menu)} cancelHref={here} />
        </Card>
      </div>
    );
  }
  const removed = canWrite ? menu.items.find((dish) => String(dish.id) === steps.remove) : undefined;
  if (removed) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...backHere} title={t("res.remove.dishTitle", { name: quotedName(removed.name) })} />
        <ScreenNotes done={null} unverified={unverified} />
        <DeleteStep
          key={removed.id}
          kind="dish"
          ids={{ ...ids, dish: removed.id, was_confirmed: menu.allergens_confirmed ? 1 : 0 }}
          lines={[t("res.remove.dishWith"), ...(menu.allergens_confirmed ? [t("res.remove.dishConfirmed")] : [])]}
          submitLabel={t("res.remove.dishSubmit")}
          cancelHref={here}
        />
      </div>
    );
  }
  const edited = canWrite && allergens ? menu.items.find((dish) => String(dish.id) === steps.edit) : undefined;
  if (edited && allergens) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...backHere} title={t("res.dish.editTitle")} />
        <ScreenNotes done={null} unverified={unverified} />
        <Card>
          <DishForm
            key={edited.id}
            mode="edit"
            {...ids}
            dish={edited.id}
            allergens={allergens}
            confirmed={menu.allergens_confirmed}
            initial={dishFormValues(edited)}
            cancelHref={here}
          />
        </Card>
      </div>
    );
  }

  // „Алергените са потвърдени“ остава в адреса и след като ново ястие е свалило отметката.
  const done = query[DONE_PARAM] === DONE.confirmed && !menu.allergens_confirmed ? null : steps.done;

  const groups = COURSES.map((course) => ({ course, dishes: menu.items.filter((dish) => dish.course === course) })).filter(
    (group) => group.dishes.length > 0,
  );

  return (
    <div className="flex flex-col gap-8 pb-8">
      <ScreenHead
        {...back}
        eyebrow={t("res.pages.menu")}
        title={menu.name}
        demo={session.isDemo}
        lead={
          <>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ink">
              <span>{t("res.menu.kindLine", { kind: t(`res.menu.kinds.${menu.variant}`) })}</span>
              <span className="font-bold">
                {t("res.menus.price", { amount: formatMoney(menu.price_per_person, currency) ?? "" })}
              </span>
              <Badge tone={menu.is_active ? "outline" : "tint"}>
                {menu.is_active ? t("res.menus.active") : t("res.menus.inactive")}
              </Badge>
            </p>
            {menu.description ? <p className="mt-2 whitespace-pre-line">{menu.description}</p> : null}
            <MenusOnPage firm={firm} />
          </>
        }
        actions={
          canWrite ? (
            <>
              <ButtonLink href={stepHref(here, EDIT_STEP_PARAM, MENU_STEP)} prefetch={false} variant="quiet">
                {t("res.menu.edit")}
              </ButtonLink>
              <ButtonLink href={stepHref(here, DELETE_STEP_PARAM, MENU_STEP)} prefetch={false} variant="danger">
                {t("res.menu.delete")}
              </ButtonLink>
            </>
          ) : null
        }
      />
      <ScreenNotes done={done} unverified={unverified} />

      <section aria-labelledby="allergens-title">
        <AllergenState firm={firm.id} menu={menu} canWrite={canWrite} listShown={allergens !== null} />
      </section>

      <section aria-labelledby="dishes-title" className="flex flex-col gap-4">
        <h2 id="dishes-title" className="text-26">
          {t("res.dishes.title")}
        </h2>
        {allergens ? null : <ErrorState retryHref={here}>{t("res.allergens.failed")}</ErrorState>}
        {groups.length === 0 ? (
          <EmptyState title={t("res.dishes.emptyTitle")}>{canWrite ? t("res.dishes.emptyText") : null}</EmptyState>
        ) : (
          groups.map((group) => (
            <Card key={group.course} padding="sm">
              <h3 className="text-18 font-bold">{t(`res.dishes.groups.${group.course}`)}</h3>
              <ul className="flex flex-col divide-y divide-line">
                {group.dishes.map((dish) => (
                  <DishRow
                    key={dish.id}
                    dish={dish}
                    confirmed={menu.allergens_confirmed}
                    allergens={allergens}
                    href={here}
                    canWrite={canWrite}
                  />
                ))}
              </ul>
            </Card>
          ))
        )}
      </section>

      {canWrite && allergens ? (
        <section aria-labelledby="add-dish-title" className="flex flex-col gap-4">
          <h2 id="add-dish-title" className="text-26">
            {t("res.dish.addTitle")}
          </h2>
          <Card>
            <DishForm mode="create" {...ids} allergens={allergens} confirmed={menu.allergens_confirmed} />
          </Card>
        </section>
      ) : null}
    </div>
  );
}
