"""Примерните данни на ресторантите: зали, подредби на масите, менюта и условия.

Правят се от seed_demo за всеки примерен ресторант (виж apps/accounts/demo.py —
RES се записва там от venues/apps.py) и падат заедно с фирмата. Ресторантите са
нарочно различни, за да има какво да отсеят търсачката по гости, по цена, по
градина и по паркинг.

Второ пускане не сменя нищо. Променен ред се връща както е описан тук, а това,
което го няма тук, се маха. Редовете се разпознават по име (масите — по
надписа) и се променят на място: сватба, избрала подредба или меню, ги запазва.
Менюта с `confirmed=False` остават без отметката „алергените са проверени“.
"""

from dataclasses import dataclass
from decimal import Decimal

from apps.core.services import get_setting
from apps.directory.models import VenueFacts

from .models import (
    CorkageUnit,
    Course,
    Hall,
    HallLayout,
    HallTable,
    Menu,
    MenuItem,
    MenuVariant,
    TableShape,
    TermChoice,
    VenueTerms,
)
from .services import computed_facts, confirm_allergens, refresh_search_facts

# --- Ястията --------------------------------------------------------------------------


def _dish(course: str, name: str, *allergens: str) -> tuple:
    return (course, name, list(allergens))


ST, MA, DS, DR, OT = Course.STARTER, Course.MAIN, Course.DESSERT, Course.DRINKS, Course.OTHER

# Алергените са в реда на списъка с 14-те (apps.core.allergens).
DISHES = {
    # предястия
    "shopska": _dish(ST, "Шопска салата", "milk"),
    "greek": _dish(ST, "Салата с домати, краставици и маслини"),
    "caprese": _dish(ST, "Моцарела с домати и босилеково песто", "milk", "nuts"),
    "greens": _dish(ST, "Зелена салата с орехи и горчичен дресинг", "nuts", "mustard"),
    "beet": _dish(ST, "Салата от печено цвекло и козе сирене", "milk"),
    "platter": _dish(ST, "Плато от сухи мезета и сирена", "milk", "sulphites"),
    "banitsa": _dish(ST, "Баничка със сирене", "gluten", "eggs", "milk"),
    "kashkaval": _dish(ST, "Паниран кашкавал", "gluten", "eggs", "milk"),
    "peppers": _dish(ST, "Печени чушки с чесън и магданоз"),
    "hummus": _dish(ST, "Хумус с препечен хляб", "gluten", "sesame"),
    "fish_soup": _dish(ST, "Рибена чорба", "fish", "celery"),
    "chicken_soup": _dish(ST, "Пилешка супа с фиде", "gluten", "eggs", "celery"),
    "pumpkin_soup": _dish(ST, "Крем супа от тиква", "milk", "celery"),
    "lentil_soup": _dish(ST, "Супа от леща", "celery"),
    "mussels": _dish(ST, "Миди в бяло вино", "milk", "sulphites", "molluscs"),
    "shrimp": _dish(ST, "Скариди на тиган с чесново масло", "crustaceans", "milk"),
    # основни
    "chicken": _dish(MA, "Пилешко филе със сметанов сос и картофено пюре", "milk"),
    "pork": _dish(MA, "Свински врат на скара с печени зеленчуци"),
    "veal": _dish(MA, "Бавно печено телешко с гъбен сос", "milk", "celery"),
    "lamb": _dish(MA, "Печено агнешко с ориз", "celery"),
    "trout": _dish(MA, "Пъстърва на фурна с лимон", "fish"),
    "sea_bream": _dish(MA, "Ципура на скара със зеленчуци", "fish"),
    "sausage": _dish(MA, "Домашна наденица с лютеница", "mustard"),
    "risotto": _dish(MA, "Ризото с горски гъби и пармезан", "milk", "celery"),
    "pasta": _dish(MA, "Паста с печени зеленчуци и песто", "gluten", "milk", "nuts"),
    "stuffed": _dish(MA, "Пълнени чушки с ориз и зеленчуци", "celery"),
    "sarmi": _dish(MA, "Постни сарми с ориз"),
    "beans": _dish(MA, "Боб на фурна", "celery"),
    "tofu": _dish(MA, "Тофу на скара със сусам и зеленчуци", "soy", "sesame"),
    "kid_bites": _dish(MA, "Пилешки хапки с пържени картофи", "gluten", "eggs"),
    "kid_pasta": _dish(MA, "Спагети с доматен сос", "gluten"),
    "kid_meatballs": _dish(MA, "Кюфтенца с картофено пюре", "gluten", "eggs", "milk"),
    # десерти
    "cake": _dish(DS, "Сватбена торта", "gluten", "eggs", "milk"),
    "baklava": _dish(DS, "Баклава", "gluten", "milk", "nuts"),
    "panna_cotta": _dish(DS, "Панакота с горски плодове", "milk"),
    "fruit": _dish(DS, "Сезонни плодове"),
    "ice_cream": _dish(DS, "Сладолед", "eggs", "soy", "milk"),
    "crumble": _dish(DS, "Ябълков сладкиш с овесени ядки", "gluten"),
    "pumpkin": _dish(DS, "Печена тиква с орехи и мед", "nuts"),
    # напитки и друго
    "water": _dish(DR, "Минерална вода"),
    "soft": _dish(DR, "Безалкохолни напитки"),
    "juice": _dish(DR, "Натурален сок"),
    "lemonade": _dish(DR, "Домашна лимонада"),
    "wine": _dish(DR, "Бяло и червено вино", "sulphites"),
    "rakia": _dish(DR, "Ракия"),
    "bread": _dish(OT, "Топла питка", "gluten", "eggs", "milk"),
}


# --- Какво има всеки ресторант -------------------------------------------------------


@dataclass(frozen=True)
class MenuPlan:
    name: str
    price: Decimal
    dishes: tuple[str, ...]
    description: str
    variant: str = MenuVariant.STANDARD
    confirmed: bool = True


@dataclass(frozen=True)
class LayoutPlan:
    name: str
    shape: str
    per_table: int
    tables: int
    head_seats: int

    @property
    def capacity(self) -> int:
        return self.per_table * self.tables + self.head_seats


@dataclass(frozen=True)
class HallPlan:
    name: str
    description: str
    layouts: tuple[LayoutPlan, ...]
    rental_price: Decimal = Decimal("0.00")
    min_spend: Decimal | None = None
    # Виждат ли двойките двете суми; без него — „при запитване“.
    prices_public: bool = False


@dataclass(frozen=True)
class RestaurantPlan:
    halls: tuple[HallPlan, ...]
    menus: tuple[MenuPlan, ...]
    terms: dict
    garden: bool = False
    parking: bool = False


def _round(per_table: int, tables: int, head: int = 10, name: str = "") -> LayoutPlan:
    name = name or f"Кръгли маси по {per_table}"
    return LayoutPlan(name, TableShape.ROUND, per_table, tables, head)


def _long(per_table: int, tables: int, head: int) -> LayoutPlan:
    return LayoutPlan("Дълги маси", TableShape.RECTANGLE, per_table, tables, head)


def _classic(price: str, **extra) -> MenuPlan:
    dishes = ("shopska", "chicken_soup", "chicken", "pork", "cake", "water", "soft", "wine")
    text = "Салата, супа, две основни ястия, торта и напитки."
    return MenuPlan("Меню „Класика“", Decimal(price), dishes, text, **extra)


def _festive(price: str, **extra) -> MenuPlan:
    dishes = (
        "bread", "caprese", "kashkaval", "veal", "trout",
        "cake", "baklava", "wine", "rakia", "water",
    )  # fmt: skip
    text = "Празнична вечеря с телешко и риба, два десерта и напитки."
    return MenuPlan("Меню „Празник“", Decimal(price), dishes, text, **extra)


def _full(price: str, **extra) -> MenuPlan:
    dishes = (
        "platter", "greens", "shrimp", "veal", "lamb",
        "cake", "panna_cotta", "wine", "rakia", "water",
    )  # fmt: skip
    text = "Пълна вечер: мезета, топло предястие, две основни ястия и десерти."
    return MenuPlan("Меню „Пълна вечер“", Decimal(price), dishes, text, **extra)


def _sea(price: str, **extra) -> MenuPlan:
    dishes = ("greek", "fish_soup", "mussels", "sea_bream", "panna_cotta", "wine", "water")
    text = "Морско меню с рибена чорба, миди и риба на скара."
    return MenuPlan("Морско меню", Decimal(price), dishes, text, **extra)


def _home(price: str, **extra) -> MenuPlan:
    dishes = ("banitsa", "peppers", "sausage", "pork", "baklava", "rakia", "water")
    text = "Домашни български ястия."
    return MenuPlan("Домашно меню", Decimal(price), dishes, text, **extra)


def _child(price: str, **extra) -> MenuPlan:
    dishes = ("kid_bites", "kid_pasta", "kid_meatballs", "ice_cream", "fruit", "juice", "lemonade")
    text = "За малките гости."
    return MenuPlan("Детско меню", Decimal(price), dishes, text, MenuVariant.CHILD, **extra)


def _vegetarian(price: str, **extra) -> MenuPlan:
    dishes = ("beet", "pumpkin_soup", "risotto", "pasta", "crumble", "fruit", "lemonade")
    text = "Без месо и без риба."
    return MenuPlan(
        "Вегетарианско меню", Decimal(price), dishes, text, MenuVariant.VEGETARIAN, **extra
    )


def _vegan(price: str, **extra) -> MenuPlan:
    dishes = ("hummus", "lentil_soup", "tofu", "stuffed", "fruit", "lemonade")
    text = "Само растителни продукти."
    return MenuPlan("Веган меню", Decimal(price), dishes, text, MenuVariant.VEGAN, **extra)


def _fasting(price: str, **extra) -> MenuPlan:
    dishes = ("peppers", "lentil_soup", "sarmi", "beans", "pumpkin", "water")
    text = "Постни ястия."
    return MenuPlan("Постно меню", Decimal(price), dishes, text, MenuVariant.FASTING, **extra)


def _terms(drinks, cake, catering, days, kitchen, *, corkage=None, unit="", fee=None) -> dict:
    """Всички отговори на ресторанта; сумите — само при „срещу такса“."""
    return {
        "own_drinks": drinks,
        "corkage_unit": unit,
        "corkage_fee": Decimal(corkage) if corkage else None,
        "outside_cake": cake,
        "outside_catering": catering,
        "outside_food_fee": Decimal(fee) if fee else None,
        "final_count_days": days,
        "has_kitchen": kitchen,
    }


NO, FREE, FEE, ASK = TermChoice.NOT_ALLOWED, TermChoice.FREE, TermChoice.FEE, TermChoice.ASK
BOTTLE, GUEST = CorkageUnit.PER_BOTTLE, CorkageUnit.PER_GUEST

# Име на фирмата (както в CATALOGUE на accounts/demo.py) -> какво има в нея.
RESTAURANTS = {
    # Пробният профил на ресторант управлява този — с най-пълните данни.
    "Примерен ресторант „Липите“": RestaurantPlan(
        halls=(
            HallPlan(
                "Голямата зала",
                "Светла зала с дансинг и изход към градината.",
                (_round(10, 19), _round(8, 19, 8, "Маси по 8 с широк дансинг")),
                min_spend=Decimal("4000.00"),
                prices_public=True,
            ),
            HallPlan(
                "Малката зала",
                "За по-тесен кръг или за обяда на следващия ден.",
                (_long(12, 4, 12), _round(6, 7, 6)),
                rental_price=Decimal("250.00"),
                prices_public=True,
            ),
        ),
        menus=(
            _classic("48.00"),
            _festive("62.00"),
            _vegetarian("50.00", confirmed=False),
            _child("26.00"),
        ),
        terms=_terms(FEE, FREE, NO, 14, True, corkage="3.00", unit=BOTTLE),
        garden=True,
        parking=True,
    ),
    "Примерна зала „Бялата роза“": RestaurantPlan(
        halls=(
            HallPlan(
                "Бялата зала",
                "Голяма зала със сцена за оркестър.",
                (_round(10, 34), _round(8, 34, 8)),
                rental_price=Decimal("600.00"),
                min_spend=Decimal("9000.00"),
            ),
        ),
        menus=(_classic("58.00"), _full("74.00"), _child("30.00")),
        terms=_terms(NO, FEE, FEE, 10, True, fee="150.00"),
        parking=True,
    ),
    "Примерен ресторант „Тепетата“": RestaurantPlan(
        halls=(
            HallPlan("Зала „Тепета“", "С гледка към стария град.", (_round(10, 11),)),
            HallPlan("Зала с камината", "Уютна малка зала.", (_long(8, 4, 8),)),
        ),
        menus=(_home("42.00"), _festive("55.00")),
        terms=_terms(FREE, FREE, ASK, 7, True),
        garden=True,
    ),
    "Примерен ресторант „Морски бряг“": RestaurantPlan(
        halls=(HallPlan("Морска зала", "Близо до брега.", (_round(8, 10),)),),
        menus=(_sea("55.00", confirmed=False), _festive("66.00", confirmed=False)),
        terms=_terms(FEE, ASK, NO, 14, True, corkage="5.00", unit=GUEST),
        garden=True,
    ),
    "Примерна зала „Чайката“": RestaurantPlan(
        halls=(
            HallPlan(
                "Панорамна зала",
                "Високи прозорци към залива.",
                (_round(10, 25),),
                rental_price=Decimal("500.00"),
                min_spend=Decimal("7500.00"),
            ),
        ),
        menus=(_full("68.00"), _vegetarian("70.00"), _child("32.00")),
        terms=_terms(NO, FEE, NO, 14, True, fee="100.00"),
        parking=True,
    ),
    "Примерен ресторант „Пясъка“": RestaurantPlan(
        halls=(HallPlan("Лятна зала", "Отваря се към двора.", (_round(10, 15),)),),
        menus=(_classic("39.00"), _sea("52.00"), _child("22.00")),
        terms=_terms(FREE, FREE, FEE, 7, True, fee="200.00"),
        garden=True,
        parking=True,
    ),
    "Примерен ресторант „Дунавски кът“": RestaurantPlan(
        halls=(HallPlan("Речна зала", "Малка зала край реката.", (_round(6, 9, 6),)),),
        menus=(_home("35.00", confirmed=False), _festive("46.00", confirmed=False)),
        terms=_terms(FREE, FREE, FREE, 5, True),
    ),
    "Примерна зала „Липова алея“": RestaurantPlan(
        halls=(
            HallPlan(
                "Градинска зала",
                "Зала сред градина с липи.",
                (_round(10, 13),),
                rental_price=Decimal("400.00"),
            ),
        ),
        menus=(_classic("45.00"), _vegan("47.00")),
        terms=_terms(FEE, FREE, FREE, 10, False, corkage="2.50", unit=BOTTLE),
        garden=True,
    ),
    "Примерен ресторант „Кайлъка“": RestaurantPlan(
        halls=(
            HallPlan(
                "Горска зала",
                "Дървен таван и изход към поляната.",
                (_round(10, 21), _long(12, 14, 12)),
                min_spend=Decimal("3500.00"),
            ),
        ),
        menus=(_classic("37.00"), _festive("49.00"), _fasting("38.00"), _child("20.00")),
        terms=_terms(FREE, FREE, ASK, 7, True),
        garden=True,
        parking=True,
    ),
    "Примерен ресторант „Старата крепост“": RestaurantPlan(
        halls=(
            HallPlan(
                "Каменна зала",
                "Сводове от камък и свещи по стените.",
                (_round(8, 9, 8),),
                rental_price=Decimal("350.00"),
            ),
        ),
        menus=(_full("75.00"), _vegetarian("76.00")),
        terms=_terms(NO, NO, NO, 21, True),
    ),
    "Примерна зала „Боровете“": RestaurantPlan(
        halls=(HallPlan("Борова зала", "Тиха зала сред боровете.", (_round(10, 9),)),),
        menus=(_classic("52.00"), _festive("64.00")),
        terms=_terms(ASK, FEE, NO, 14, True, fee="80.00"),
        parking=True,
    ),
}


def offers(firm_name: str) -> tuple[tuple[str, Decimal], ...]:
    """Услугите на фирмата в търсачката: всичките ѝ менюта за възрастни с цената
    на човек (без детското). Най-евтиното и най-скъпото са краищата на „Цени“ на
    фирмата, а най-евтиното е и куверт „от“ в търсенето."""
    plan = RESTAURANTS.get(firm_name)
    if plan is None:
        return ()
    adult = (menu for menu in plan.menus if menu.variant != MenuVariant.CHILD)
    return tuple((menu.name, menu.price) for menu in adult)


# --- Подредбата на масите ------------------------------------------------------------

# Колко място заема една маса на схемата (ширина, дължина) и по колко на ред.
CELL = {TableShape.ROUND: (300, 300), TableShape.RECTANGLE: (450, 220)}
PER_ROW = {TableShape.ROUND: 6, TableShape.RECTANGLE: 3}
MARGIN = 100
# Над масите стои масата на младоженците и пред нея — дансингът.
FIRST_ROW = 450
HEAD_WIDTH = 360
HEAD_LABEL = "Младоженци"


def hall_size(layouts) -> tuple[int, int]:
    """Ширината и дължината на залата: да побира всяка своя подредба."""
    width, length = 800, 800
    for layout in layouts:
        cell_w, cell_l = CELL[layout.shape]
        columns = min(layout.tables, PER_ROW[layout.shape])
        rows = -(-layout.tables // PER_ROW[layout.shape])
        width = max(width, columns * cell_w + 2 * MARGIN)
        length = max(length, FIRST_ROW + rows * cell_l + MARGIN)
    return width, length


def tables_of(layout: LayoutPlan, width: int) -> dict[str, dict]:
    """Надпис -> полетата на масата: масата на младоженците и номерата по редове."""
    cell_w, cell_l = CELL[layout.shape]
    head = {
        "shape": TableShape.RECTANGLE,
        "seats": layout.head_seats,
        "x_cm": (width - HEAD_WIDTH) // 2,
        "y_cm": MARGIN,
        "rotation_deg": 0,
        "is_head": True,
    }
    found = {HEAD_LABEL: head}
    for index in range(layout.tables):
        row, column = divmod(index, PER_ROW[layout.shape])
        found[str(index + 1)] = {
            "shape": layout.shape,
            "seats": layout.per_table,
            "x_cm": MARGIN + column * cell_w,
            "y_cm": FIRST_ROW + row * cell_l,
            "rotation_deg": 0,
            "is_head": False,
        }
    return found


# --- Записването ---------------------------------------------------------------------


def _differing(row, values: dict) -> list[str]:
    """Слага стойностите върху реда и връща имената на сменените полета."""
    changed = [name for name, value in values.items() if getattr(row, name) != value]
    for name in changed:
        setattr(row, name, values[name])
    return changed


def _by_name(rows, key: str = "name") -> tuple[dict, list]:
    """Редовете по име и излишните с вече срещнато име (базата не пази всички имена)."""
    found, doubles = {}, []
    for row in rows:
        if getattr(row, key) in found:
            doubles.append(row)
        else:
            found[getattr(row, key)] = row
    return found, doubles


def _delete(rows) -> bool:
    for row in rows:
        row.delete()
    return bool(rows)


def _sync_tables(layout: HallLayout, wanted: dict[str, dict]) -> bool:
    existing = {table.label: table for table in layout.tables.all()}
    new, changed, fields = [], [], set()
    for label, values in wanted.items():
        table = existing.pop(label, None)
        if table is None:
            new.append(HallTable(layout=layout, label=label, **values))
            continue
        different = _differing(table, values)
        if different:
            changed.append(table)
            fields.update(different)
    # bulk_create и bulk_update не известяват никого: фактите ги опреснява fill().
    HallTable.objects.bulk_create(new)
    if changed:
        HallTable.objects.bulk_update(changed, sorted(fields))
    removed = _delete(list(existing.values()))
    return bool(new or changed or removed)


def _sync_halls(firm, plan: RestaurantPlan) -> bool:
    limit = get_setting("layouts_per_hall", 0)
    existing, doubles = _by_name(
        Hall.objects.filter(business=firm).prefetch_related("layouts__tables").order_by("id")
    )
    changed = _delete(doubles)
    for hall_plan in plan.halls:
        layouts = hall_plan.layouts[:limit]
        width, length = hall_size(hall_plan.layouts)
        values = {
            "description": hall_plan.description,
            "rental_price": hall_plan.rental_price,
            "min_spend": hall_plan.min_spend,
            "prices_public": hall_plan.prices_public,
            "width_cm": width,
            "length_cm": length,
        }
        hall = existing.pop(hall_plan.name, None)
        if hall is None:
            hall = Hall.objects.create(business=firm, name=hall_plan.name, **values)
            changed = True
        elif different := _differing(hall, values):
            hall.save(update_fields=[*different, "updated_at"])
            changed = True
        old = {layout.name: layout for layout in hall.layouts.all()}
        # Излишните подредби първо: иначе залата би минала границата за миг.
        names = {layout.name for layout in layouts}
        changed |= _delete([old.pop(name) for name in list(old) if name not in names])
        for layout_plan in layouts:
            layout = old.get(layout_plan.name)
            if layout is None:
                layout = HallLayout.objects.create(hall=hall, name=layout_plan.name)
                changed = True
            changed |= _sync_tables(layout, tables_of(layout_plan, width))
    changed |= _delete(list(existing.values()))
    return changed


def _sync_dishes(menu: Menu, plan: MenuPlan) -> bool:
    existing, doubles = _by_name(menu.items.all())
    changed = _delete(doubles)
    for order, key in enumerate(plan.dishes, start=1):
        course, name, allergens = DISHES[key]
        values = {"course": course, "description": "", "order": order, "allergens": allergens}
        item = existing.pop(name, None)
        # Един по един: записът на ястие сваля отметката на менюто (signals.py).
        if item is None:
            MenuItem.objects.create(menu=menu, name=name, **values)
            changed = True
        elif _differing(item, values):
            item.save()
            changed = True
    changed |= _delete(list(existing.values()))
    return changed


def _sync_menus(firm, plan: RestaurantPlan) -> bool:
    existing, doubles = _by_name(
        Menu.objects.filter(business=firm).prefetch_related("items").order_by("id")
    )
    changed = _delete(doubles)
    for menu_plan in plan.menus:
        values = {
            "description": menu_plan.description,
            "price_per_person": menu_plan.price,
            "variant": menu_plan.variant,
            "is_active": True,
        }
        menu = existing.pop(menu_plan.name, None)
        if menu is None:
            menu = Menu.objects.create(business=firm, name=menu_plan.name, **values)
            changed = True
        elif different := _differing(menu, values):
            menu.save(update_fields=[*different, "updated_at"])
            changed = True
        if _sync_dishes(menu, menu_plan):
            changed = True
            menu.refresh_from_db(fields=["allergens_confirmed_at"])
        if menu_plan.confirmed and menu.allergens_confirmed_at is None:
            confirm_allergens(menu)
            changed = True
        elif not menu_plan.confirmed and menu.allergens_confirmed_at is not None:
            menu.allergens_confirmed_at = None
            menu.save(update_fields=["allergens_confirmed_at", "updated_at"])
            changed = True
    changed |= _delete(list(existing.values()))
    return changed


def _sync_terms(firm, plan: RestaurantPlan) -> bool:
    terms = VenueTerms.objects.filter(business=firm).first()
    if terms is None:
        VenueTerms.objects.create(business=firm, **plan.terms)
        return True
    different = _differing(terms, plan.terms)
    if different:
        terms.save(update_fields=[*different, "updated_at"])
    return bool(different)


def fill(firm) -> bool:
    """Прави данните на един примерен ресторант или ги връща както са описани.
    Връща дали е сменено нещо."""
    plan = RESTAURANTS.get(firm.name)
    if plan is None:
        return False
    halls = _sync_halls(firm, plan)
    menus = _sync_menus(firm, plan)
    terms = _sync_terms(firm, plan)
    amenities = {"has_garden": plan.garden, "has_parking": plan.parking}
    wanted = {**computed_facts(firm), **amenities}
    facts = VenueFacts.objects.filter(business=firm).first()
    stale = facts is None or any(getattr(facts, name) != value for name, value in wanted.items())
    if halls or menus or stale:
        refresh_search_facts(firm.pk, **amenities)
    return halls or menus or terms or stale
