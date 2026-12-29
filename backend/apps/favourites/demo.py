"""Примерните любими на пробната двойка — за да има какво да се разгледа в пробния профил.

Вика се от apps/accounts/demo.py (seed_demo) след подготовката на сватбата. Прави се
само в пробната сватба и само когато тя няма никакви любими. Всичко минава през
услугите — без заобикаляне на граница или на правило; фирма, която двойките не виждат,
просто липсва. Падат заедно със сватбата („--remove“).
"""

from apps.accounts.demo import WEDDING_TITLE, is_sample_wedding
from apps.directory.models import Business
from apps.inquiries.services import Refused
from apps.weddings.privacy import track_of

from . import services

# (име на примерна фирма от CATALOGUE, бележка, скрита ли е от другия). По реда на
# добавяне: последните излизат най-отгоре в своя вид.
SAMPLES = (
    ("Примерен ресторант „Липите“", "", False),
    ("Примерна зала „Бялата роза“", "", False),
    (
        "Примерно фото студио „Светлина“",
        "Харесахме снимките им на открито. Да попитаме за албума.",
        False,
    ),
    (
        "Примерен фотограф „Миг“",
        "От Пловдив са — да уточним колко струва пътуването до София.",
        False,
    ),
    ("Примерно цветарско ателие „Иглика“", "", False),
    ("Примерна сладкарница „Ванилия“", "", False),
    ("Примерен салон за рокли „Дантела“", "Изненада: да видя пробната в събота.", True),
)


def ensure(couple) -> bool:
    """Добавя примерните любими, ако пробната сватба няма никакви. True — добавени са."""
    wedding = couple.weddings.filter(title=WEDDING_TITLE).order_by("pk").first()
    if wedding is None or not is_sample_wedding(wedding) or wedding.favourites.exists():
        return False
    can_hide = track_of(wedding, couple) is not None
    made = False
    for name, note, hidden in SAMPLES:
        firm = Business.objects.approved().filter(name=name, is_demo=True).first()
        # Без свой списък скрит ред няма как да се направи — а общ би издал изненадата.
        if firm is None or (hidden and not can_hide):
            continue
        try:
            row, _new = services.add(wedding, couple, firm)
        except Refused:
            # Екипът е сложил по-малка граница.
            break
        if note or hidden:
            services.change(row, couple, note=note, is_private=hidden)
        made = True
    return made
