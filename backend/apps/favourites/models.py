"""„Любими“: фирмите, които двойката си пази.

Редът е на сватбата, не на човека: двамата виждат един общ списък. Всеки от тях може да
държи до общия ред и свой скрит („изненада“) — затова един човек вижда най-много два реда
за една фирма. Кой какво вижда, решава само apps/weddings/privacy.py; фирмата никога не
научава, че е в нечии любими — от нея няма връзка към тези редове (related_name="+").
"""

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.models import TimeStamped
from apps.directory.models import Business
from apps.weddings.models import PERSONAL_TRACKS, TaskTrack, Wedding

# Най-дългата бележка към фирма.
NOTE_MAX = 500


class Favourite(TimeStamped):
    """Една фирма в любимите на една сватба — в общия списък или в скрития на единия."""

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="favourites")
    business = models.ForeignKey(Business, on_delete=models.CASCADE, related_name="+")
    # Кой я е добавил: само той може да я скрие от другия.
    added_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    track = models.CharField(max_length=8, choices=TaskTrack.choices, default=TaskTrack.BOTH)
    is_private = models.BooleanField(default=False)
    note = models.CharField(max_length=NOTE_MAX, blank=True, default="")

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["wedding", "business", "track"], name="one_favourite_per_list"
            ),
            # Скрит е точно редът от личен списък: общият не може да е скрит, а редът
            # в личен списък е там само за да е скрит.
            models.CheckConstraint(
                condition=(
                    Q(is_private=True, track__in=PERSONAL_TRACKS)
                    | Q(is_private=False, track=TaskTrack.BOTH)
                ),
                name="favourite_private_only_in_own_list",
            ),
        ]

    def __str__(self):
        # Без имена: редът може да е изненада, а таблото изрежда редовете при триене.
        return f"#{self.pk}"
