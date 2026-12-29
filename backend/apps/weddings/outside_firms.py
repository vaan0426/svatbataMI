"""Фирмите, вписани на ръка: кой ги вижда, кога е същата фирма и списъкът за екипа.

    visible_firms(wedding, user)      # вписаните фирми, които този човек вижда
    find_or_create(task, user, …)     # фирмата за тази задача
    suggested()                       # за екипа: име, вид, град и колко сватби

Писма и покани оттук не тръгват.
"""

from dataclasses import dataclass

from apps.accounts.demo import without_sample_couples

from .models import OutsideFirm, Task
from .privacy import filter_visible

# По тези три неща две вписвания са една и съща фирма.
SAME_BY = ("name", "category", "city")


def clean_text(text: str) -> str:
    """Без празно място отпред, отзад и по две отвътре."""
    return " ".join(text.split())


def folded(text: str) -> str:
    """За сравняване: главни и малки букви са едно и също, и на кирилица."""
    return clean_text(text).casefold()


def visible_firms(wedding, user):
    """Вписаните фирми, които стоят на задача, която този човек вижда.

    Фирма от скрита задача на другия я няма; фирма, свалена от всички задачи,
    не се предлага на никого.
    """
    tasks = filter_visible(user, Task.objects.filter(wedding=wedding))
    return OutsideFirm.objects.filter(
        wedding=wedding, pk__in=tasks.values("outside_firm_id")
    ).order_by("name", "id")


def scope_of(task) -> str:
    """Кой вижда задачата: всички в сватбата или само собственикът на списъка."""
    return task.track if task.is_private else ""


def find_or_create(task, user, *, name: str, category: str, city: str, **contacts) -> OutsideFirm:
    """Вписаната фирма за тази задача: вече вписаната или нова.

    Същата е, когато съвпадат името, видът и градът и всичките ѝ задачи се
    виждат от същите хора като тази. Иначе телефонът и бележката от скрита
    задача щяха да излязат на споделена (и обратно). Казаните `contacts`
    (phone, website, note) се записват; неказаните остават.
    """
    details = {"name": clean_text(name), "category": category, "city": clean_text(city)}
    wanted = {key: folded(details[key]) for key in SAME_BY}
    scope = scope_of(task)
    firms = OutsideFirm.objects.filter(wedding_id=task.wedding_id).prefetch_related("tasks")
    for firm in firms.order_by("id"):
        if any(folded(getattr(firm, key)) != wanted[key] for key in SAME_BY):
            continue
        rows = firm.tasks.all()
        if rows and all(scope_of(row) == scope for row in rows):
            for key, value in contacts.items():
                setattr(firm, key, value)
            firm.save(update_fields=[*contacts, "updated_at"])
            return firm
    return OutsideFirm.objects.create(
        wedding_id=task.wedding_id, created_by=user, **details, **contacts
    )


@dataclass(frozen=True)
class SuggestedFirm:
    """Ред за списъка „Предложени фирми“. Нарочно без сватба, двойка и връзки с тях."""

    name: str
    category: str
    city: str
    # Колко сватби са вписали тази фирма.
    weddings: int


def suggested() -> list[SuggestedFirm]:
    """Вписаните от двойките фирми, най-често вписваните най-отпред — за екипа (BE).

    Излизат само името, видът, градът и броят сватби. Телефонът, сайтът и
    бележката остават в сватбата. Вписаното в пробната сватба не е предложение.
    """
    spelled: dict[tuple, tuple] = {}
    weddings: dict[tuple, set] = {}
    firms = without_sample_couples(OutsideFirm.objects.all(), "wedding")
    rows = firms.order_by("id").values_list(*SAME_BY, "wedding_id")
    for name, category, city, wedding in rows:
        key = (folded(name), category, folded(city))
        # Както е написана първия път.
        spelled.setdefault(key, (name, category, city))
        weddings.setdefault(key, set()).add(wedding)
    order = sorted(spelled, key=lambda key: (-len(weddings[key]), key))
    return [SuggestedFirm(*spelled[key], len(weddings[key])) for key in order]
