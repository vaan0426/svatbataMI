"""Началните готови набори за България: „булка“, „младоженец“ и „общи“.

Само данни: текстът е такъв, какъвто го вижда двойката. Сроковете са по
обичайна практика — предложение, не правило. За документите и сроковете на
гражданския и църковния брак не се пише число: пита се общината и църквата.
Без цени и без обещания.

Редът в набора е редът на показване. Ключът на ред не се сменя: по него се
познава дали сватбата вече го има.
"""

from . import task_kinds as kinds

COUNTRY = "BG"


def row(key, title, *, before=0, after=0, **extra) -> dict:
    """Един ред: ключ, текст, колко дни преди или след сватбата и останалото."""
    return {"key": key, "title": title, "days_before": before, "days_after": after, **extra}


def decision(key, title, **extra) -> dict:
    return row(key, title, kind="decision", **extra)


def firm(key, title, category="", **extra) -> dict:
    return row(key, title, kind="firm", category=category, **extra)


def paper(key, title, **extra) -> dict:
    return row(key, title, kind="paper", **extra)


def payment(key, title, **extra) -> dict:
    return row(key, title, kind="payment", **extra)


COMMON = [
    decision("common.budget", "Уточнете общата сума за сватбата и кой какво поема", before=365),
    decision("common.guest_estimate", "Направете първи списък с гостите", before=330),
    decision("common.kumove", "Поканете кумовете", before=330),
    firm("common.venue", "Изберете ресторант и запазете датата", kinds.VENUE, before=365),
    firm("common.dj", "Изберете диджей или музика за тържеството", kinds.DJ, before=270),
    firm("common.host", "Решете дали ще имате водещ и го изберете", kinds.HOST, before=270),
    firm("common.photo", "Изберете фотограф", kinds.PHOTO, before=270),
    firm(
        "common.video",
        "Решете дали ще имате видеозаснемане и изберете екип",
        kinds.VIDEO,
        before=270,
    ),
    paper(
        "common.civil_documents",
        "Проверете в общината какви документи и срокове са нужни за гражданския брак",
        before=180,
    ),
    firm("common.decor", "Изберете декорация на залата и на ритуала", kinds.DECOR, before=120),
    firm("common.invitations", "Изберете покани и ги поръчайте", kinds.INVITATIONS, before=135),
    firm("common.rings", "Изберете и поръчайте халките", before=105),
    firm("common.cake", "Изберете сватбена торта и сладки", kinds.CAKE, before=90),
    firm("common.transport", "Уговорете превоз за вас и за гостите", kinds.TRANSPORT, before=90),
    row("common.send_invitations", "Раздайте поканите", before=75),
    firm("common.favours", "Поръчайте подаръчета за гостите", kinds.GIFTS, before=75),
    decision("common.kumove_gift", "Изберете подаръци за кумовете и родителите", before=45),
    decision("common.menu", "Уточнете менюто и напитките с ресторанта", before=30),
    decision(
        "common.seating",
        "Разпределете гостите по масите и подгответе картичките с местата",
        before=14,
    ),
    row(
        "common.final_count",
        "Дайте окончателния брой гости на ресторанта и на фирмите",
        before=14,
    ),
    decision(
        "common.programme",
        "Уточнете часовете за деня и ги потвърдете с фирмите и участниците",
        before=10,
    ),
    payment(
        "common.pay_balances",
        "Пригответе остатъците за плащане и решете кой носи тях, халките и документите",
        before=3,
    ),
    row(
        "common.thank_you",
        "Благодарете на гостите и на близките, които помогнаха",
        after=7,
        stage="after",
    ),
    paper(
        "common.name_papers",
        "Проверете дали се налага смяна на лични документи след брака",
        after=14,
        stage="after",
    ),
    paper(
        "common.church_documents",
        "Попитайте в църквата какво е нужно за венчавката и кога да отидете",
        before=150,
        condition="church",
    ),
    row(
        "common.church_candles",
        "Подгответе венчалните свещи и уточнете кой ги носи",
        before=10,
        condition="church",
    ),
    paper(
        "common.offsite_permit",
        "Попитайте общината и мястото какво е нужно за изнесен ритуал",
        before=150,
        condition="offsite",
    ),
]

BRIDE = [
    firm("bride.dress_salon", "Разгледайте салони и запишете първа проба на рокля",
         kinds.DRESS, before=270, default_private=True),
    firm("bride.dress_order", "Изберете и поръчайте булчинската рокля",
         kinds.DRESS, before=210, default_private=True),
    decision("bride.maid_of_honour", "Изберете коя от близките ще ви помага в деня", before=180),
    row("bride.shoes", "Купете обувки за сватбата и ги разносете",
        before=90, default_private=True),
    decision("bride.accessories", "Изберете воал, бижута и бельо за роклята",
             before=90, default_private=True),
    firm("bride.makeup_artist", "Изберете гримьор", kinds.MAKEUP_HAIR, before=150),
    firm("bride.hairdresser", "Изберете фризьор за прическата", kinds.MAKEUP_HAIR, before=150),
    firm("bride.bouquet", "Изберете флорист и булчински букет", kinds.FLOWERS, before=105),
    row("bride.skin_care", "Запишете часове за грижа за лицето и косата", before=75),
    row("bride.party", "Уговорете моминското парти с приятелките", before=45),
    row("bride.trial_makeup", "Направете пробен грим и прическа", before=42),
    row("bride.fitting", "Идете на последна проба на роклята", before=10, default_private=True),
    row("bride.surprise", "Подгответе изненада или писмо за младоженеца",
        before=14, default_private=True),
    row("bride.day_bag", "Пригответе чанта за деня: конци, лепенки, резервен чорапогащник",
        before=5),
    row("bride.pickup_dress", "Вземете роклята", before=3, default_private=True),
    firm("bride.manicure", "Направете маникюр и педикюр", kinds.MANICURE, before=1),
    row("bride.morning", "Уточнете къде и кога ще се приготвяте сутринта",
        before=7, stage="event"),
    row("bride.rest", "Наспете се и хапнете преди тръгване", stage="event"),
    row("bride.dress_after", "Дайте роклята за почистване или съхранение",
        after=14, stage="after", default_private=True),
    row("bride.return_dress", "Върнете роклята под наем в уговорения срок",
        after=2, stage="after", condition="rented_dress", default_private=True),
    decision("bride.bridesmaids_dresses", "Уговорете роклите на шаферките",
             before=150, condition="has_bridesmaids"),
]

GROOM = [
    decision("groom.best_man", "Изберете кой от близките ще ви помага в деня", before=180),
    firm("groom.suit", "Изберете костюм", kinds.SUIT, before=120),
    row("groom.shoes", "Купете обувки за сватбата и ги разносете", before=75),
    row("groom.shirt", "Купете риза, вратовръзка или папийонка и колан", before=60),
    row("groom.suit_match", "Съгласувайте цветовете на костюма с декорацията", before=60),
    row("groom.party", "Уговорете ергенското парти с приятелите", before=45),
    firm("groom.boutonniere", "Поръчайте бутониера за костюма", kinds.FLOWERS, before=30),
    row("groom.bouquet_pickup", "Уточнете кога и откъде ще вземете булчинския букет", before=14),
    row("groom.surprise", "Подгответе изненада или писмо за булката",
        before=14, default_private=True),
    row("groom.speech", "Подгответе няколко думи за наздравицата", before=14),
    row("groom.fitting", "Идете на последна проба на костюма", before=10),
    firm("groom.barber", "Запишете час при фризьор или бръснар", kinds.MAKEUP_HAIR, before=7),
    row("groom.car", "Уточнете колата и пътя за вземането на булката", before=7),
    row("groom.pickup_suit", "Вземете костюма", before=3),
    row("groom.pockets", "Пригответе дребни пари за обичаите при вземането на булката",
        before=2),
    row("groom.morning", "Уточнете къде и кога ще се приготвяте сутринта",
        before=7, stage="event"),
    row("groom.collect_bouquet", "Вземете булчинския букет и тръгнете навреме", stage="event"),
    row("groom.suit_after", "Дайте костюма на химическо чистене", after=14, stage="after"),
    row("groom.return_suit", "Върнете костюма под наем в уговорения срок",
        after=2, stage="after", condition="rented_suit"),
]

# Набор -> чия е задачата -> редовете.
SETS = (
    ("common", "both", COMMON),
    ("bride", "bride", BRIDE),
    ("groom", "groom", GROOM),
)


def load_templates(model) -> None:
    """Добавя началните образци, които липсват; заварените не пипа.

    `model` е TaskTemplate — от миграцията (apps.get_model) или от кода.
    """
    for values in template_rows():
        model.objects.get_or_create(country=values["country"], key=values["key"], defaults=values)


def template_rows() -> list[dict]:
    """Всички редове като стойности за полетата на TaskTemplate."""
    found = []
    for set_code, track, rows in SETS:
        for position, values in enumerate(rows, start=1):
            found.append(
                {
                    "country": COUNTRY,
                    "set_code": set_code,
                    "track": track,
                    "order": position * 10,
                    **values,
                }
            )
    return found
