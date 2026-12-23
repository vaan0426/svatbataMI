"""Кой какво може в една сватба — решава се тук и никъде другаде.

    rights = rights_for(wedding, user)
    rights.my_role                      # "owner" | "partner" | "helper"; None = няма достъп
    rights.can(Section.GUESTS)          # може ли да гледа гостите
    rights.can(Section.GUESTS, write=True)   # може ли да ги променя
    rights.guest_side                   # ако не е None: гостите само от тази страна
    rights.as_list()                    # ["profile:read", "tasks:read", ...]

Правата не се пазят в базата. Идват от набора на човека
(`WeddingMember.preset`) и таблицата по-долу:

- собственикът и другият от двойката — всичко; сватбата трие само собственикът;
- кум или кума — гледа и променя гостите, настаняването, поканите и задачите,
  гледа профила; сметката и запитванията не вижда;
- родител — гледа и променя гостите само от своята страна, гледа задачите и
  профила; нищо друго;
- „само гледа“ — профила и задачите.

Тук се гледа единствено чия е сватбата и кой е поканен в нея. Това, че човек
притежава фирма или е от екипа, не му дава нищо в чужда сватба.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from enum import StrEnum
from types import MappingProxyType

from .models import OWN_SIDES, MemberPreset, WeddingMember


class Section(StrEnum):
    """Разделите на сватбата, за които се дава право поотделно."""

    PROFILE = "profile"
    BUDGET = "budget"
    GUESTS = "guests"
    SEATING = "seating"
    INVITATIONS = "invitations"
    TASKS = "tasks"
    INQUIRIES = "inquiries"


# Какъв е човекът за сватбата.
OWNER = "owner"
PARTNER = "partner"
HELPER = "helper"

# Колко може в един раздел. Който променя, може и да гледа.
READ = "read"
WRITE = "write"

EVERYTHING = MappingProxyType(dict.fromkeys(Section, WRITE))
NOTHING = MappingProxyType({})

# Набор -> раздел -> колко. Раздел, който липсва, е затворен.
PRESET_RIGHTS = {
    MemberPreset.PARTNER: EVERYTHING,
    MemberPreset.KUM: {
        Section.PROFILE: READ,
        Section.GUESTS: WRITE,
        Section.SEATING: WRITE,
        Section.INVITATIONS: WRITE,
        Section.TASKS: WRITE,
    },
    MemberPreset.PARENT: {
        Section.PROFILE: READ,
        Section.GUESTS: WRITE,
        Section.TASKS: READ,
    },
    MemberPreset.VIEWER: {
        Section.PROFILE: READ,
        Section.TASKS: READ,
    },
}

# Наборите, които виждат гостите само от своята страна.
OWN_SIDE_ONLY = {MemberPreset.PARENT}


@dataclass(frozen=True, eq=False)
class WeddingRights:
    """Правата на един човек в една сватба. Без достъп всичко е „не“."""

    my_role: str | None = None
    preset: str | None = None
    # Страната, до която са ограничени гостите; None = няма ограничение.
    # Адресите за гостите отсяват по нея: Guest.side == guest_side.
    guest_side: str | None = None
    # Раздел -> READ или WRITE; само за четене.
    levels: Mapping = NOTHING

    @property
    def is_member(self) -> bool:
        """Има ли изобщо достъп до сватбата (собственик или поканен)."""
        return self.my_role is not None

    @property
    def is_couple(self) -> bool:
        """Един от двамата: собственикът или другият от двойката."""
        return self.my_role in (OWNER, PARTNER)

    @property
    def can_delete_wedding(self) -> bool:
        return self.my_role == OWNER

    def can(self, section, write: bool = False) -> bool:
        """Може ли да гледа раздела, а с `write=True` — да го променя. Непознат раздел — не."""
        level = self.levels.get(section)
        return level == WRITE or (level == READ and not write)

    def as_list(self) -> list[str]:
        """Всичко позволено като кратък списък — за адреса „кой съм аз“."""
        allowed = []
        for section in Section:
            if self.can(section):
                allowed.append(f"{section.value}:{READ}")
            if self.can(section, write=True):
                allowed.append(f"{section.value}:{WRITE}")
        return allowed


NO_RIGHTS = WeddingRights()


def rights_of_member(member: WeddingMember) -> WeddingRights:
    """Правата на поканен човек според набора му."""
    levels = dict(PRESET_RIGHTS.get(member.preset, {}))
    guest_side = None
    if member.preset in OWN_SIDE_ONLY:
        if member.side in OWN_SIDES:
            guest_side = member.side
        else:
            # Без ясна страна няма „своя страна“ — тогава гости не се виждат.
            levels.pop(Section.GUESTS, None)
    my_role = PARTNER if member.preset == MemberPreset.PARTNER else HELPER
    return WeddingRights(my_role, member.preset, guest_side, MappingProxyType(levels))


def rights_for(wedding, user) -> WeddingRights:
    """Какво може този човек в тази сватба. Най-много една заявка към базата."""
    if user is None or not user.is_authenticated:
        return NO_RIGHTS
    if wedding.owner_id == user.pk:
        return WeddingRights(OWNER, None, None, EVERYTHING)
    member = WeddingMember.objects.filter(wedding=wedding, user=user).first()
    return rights_of_member(member) if member else NO_RIGHTS
