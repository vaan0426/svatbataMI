"""„Кога“ е сватбата: точна дата, само месец, няколко възможни дни, период, сезони или още нищо.

`Wedding.date` пази точен ден или последния ден на известен месец (date_month_only). Няколко
дни, период и сезони НИКОГА не влизат в нея: те са в date_form, date_choices, date_from и
date_to. Сезоните са описани само тук. Нов читател на датата пита `when_of(wedding)`: `day`
има стойност само когато денят наистина е избран.
"""

import re
from calendar import monthrange
from dataclasses import dataclass
from datetime import date

from django.db import models
from django.utils.translation import gettext_lazy as _


class DateForm(models.TextChoices):
    """Видът на вариантите, докато няма една дата. Празно — датата е ясна или нищо не е казано."""

    DATES = "dates", _("Several possible days")
    PERIOD = "period", _("A period")
    SEASONS = "seasons", _("Seasons")


# Най-много толкова сезона се избират заедно — толкова са сезоните в една година.
SEASONS_MAX = 4
# Сезон -> първият и последният му месец. Зимата свършва в следващата година.
SEASON_MONTHS = {"spring": (3, 5), "summer": (6, 8), "autumn": (9, 11), "winter": (12, 2)}
SEASON_CODE = re.compile(r"([0-9]{4})-(spring|summer|autumn|winter)")
# Извън тези години датата не може да се сметне (или е очевидна грешка).
SEASON_YEARS = range(1900, 9999)


def season_days(code) -> tuple[date, date] | None:
    """Първият и последният ден на „2027-summer“; None — не е сезон. „2027-winter“ почва декември."""
    match = SEASON_CODE.fullmatch(str(code))
    if match is None or int(match[1]) not in SEASON_YEARS:
        return None
    year, (first_month, last_month) = int(match[1]), SEASON_MONTHS[match[2]]
    end_year = year + 1 if last_month < first_month else year
    return (
        date(year, first_month, 1),
        date(end_year, last_month, monthrange(end_year, last_month)[1]),
    )


@dataclass(frozen=True)
class When:
    """Кога е сватбата, за всеки, който чете датата.

    form: „exact“, „month“, „dates“, „period“, „seasons“ или „unknown“.
    day: избраният ден — само при „exact“; последният ден на месеца НЕ е избран ден.
    choices: възможните дни (date) или кодовете на сезоните.
    first, last: най-ранният и най-късният възможен ден.
    """

    form: str
    day: date | None = None
    choices: tuple = ()
    first: date | None = None
    last: date | None = None


def when_of(wedding) -> When:
    if wedding.date_form:
        choices = tuple(wedding.date_choices)
        if wedding.date_form == DateForm.DATES:
            choices = tuple(date.fromisoformat(day) for day in choices)
        return When(
            str(wedding.date_form), None, choices, wedding.date_from, wedding.date_to
        )
    day = wedding.date
    if day is None:
        return When("unknown")
    if wedding.date_month_only:
        return When("month", None, (), day.replace(day=1), day)
    return When("exact", day, (), day, day)
