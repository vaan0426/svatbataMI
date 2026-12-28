"""Списъкът с 14-те алергена — един за цялата платформа (RES, KET, MG).

Това са групите от Приложение II на Регламент (ЕС) 1169/2011, в неговия ред.
В базата се пазят само кодовете; имената за хората са тук и в django.po.
Нов код или друг ред не се измисля: списъкът е по закона.
"""

from django.core.exceptions import ValidationError
from django.utils.translation import gettext_lazy as _

ALLERGENS = (
    ("gluten", _("Cereals containing gluten")),
    ("crustaceans", _("Crustaceans")),
    ("eggs", _("Eggs")),
    ("fish", _("Fish")),
    ("peanuts", _("Peanuts")),
    ("soy", _("Soybeans")),
    ("milk", _("Milk")),
    ("nuts", _("Nuts")),
    ("celery", _("Celery")),
    ("mustard", _("Mustard")),
    ("sesame", _("Sesame seeds")),
    ("sulphites", _("Sulphur dioxide and sulphites")),
    ("lupin", _("Lupin")),
    ("molluscs", _("Molluscs")),
)

ALLERGEN_CODES = tuple(code for code, _label in ALLERGENS)


def clean_allergens(codes) -> list[str]:
    """Проверява списък от кодове и го връща, нареден като списъка с 14-те.

    Отказва (ValidationError) всичко, което не е списък от низове, непознат код
    и код, пратен два пъти. Празният списък е „нищо не е отбелязано“.
    """
    if not isinstance(codes, (list, tuple)) or not all(isinstance(code, str) for code in codes):
        raise ValidationError(_("Allergens are a list of codes."), code="not_a_list")
    unknown = [code for code in codes if code not in ALLERGEN_CODES]
    if unknown:
        raise ValidationError(
            _("Unknown allergens: %(codes)s."),
            code="unknown_allergen",
            params={"codes": ", ".join(unknown)},
        )
    if len(set(codes)) != len(codes):
        raise ValidationError(_("Each allergen is marked only once."), code="duplicate_allergen")
    return [code for code in ALLERGEN_CODES if code in codes]


def allergens_with_labels(codes=ALLERGEN_CODES) -> list[dict]:
    """Кодовете с имената им на езика в момента, в реда на списъка.
    Без аргумент — всичките 14."""
    wanted = clean_allergens(codes)
    return [{"code": code, "label": str(label)} for code, label in ALLERGENS if code in wanted]
