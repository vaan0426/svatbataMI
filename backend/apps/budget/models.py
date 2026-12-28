"""Редовете в сметката на сватбата."""

from decimal import Decimal

from django.db import models

from apps.core.models import TimeStamped, money_field
from apps.directory.models import ServiceCategory
from apps.inquiries.models import Offer
from apps.weddings.models import PERSONAL_TRACKS, Task, TaskTrack, Wedding


class BudgetLine(TimeStamped):
    """Един разход: украса, музика, снимки, рокля и т.н.

    Залата и храната не се пишат тук — те се смятат сами от избраната
    подредба, меню и броя гости (виж services.summarize).

    Кой вижда реда, решава weddings/privacy.py — по `track` и `is_private`
    долу; за цял списък — services.visible_lines.
    """

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="budget_lines")
    category = models.CharField(max_length=16, choices=ServiceCategory.choices)
    title = models.CharField(max_length=160)
    planned = money_field(default=0)
    agreed = money_field(default=0)
    paid = money_field(default=0)
    due_date = models.DateField(null=True, blank=True)
    # Задачата, от която идва редът; за една задача — най-много един ред.
    task = models.OneToOneField(
        Task, null=True, blank=True, on_delete=models.SET_NULL, related_name="budget_line"
    )
    # Чий е скритият ред: „bride“, „groom“ или празно — споделен. Следва задачата
    # (services.sync_task_line) и остава, ако тя бъде изтрита.
    private_of = models.CharField(
        max_length=8,
        blank=True,
        default="",
        db_default="",
        editable=False,
        choices=[(track, track.label) for track in PERSONAL_TRACKS],
    )
    # Приетата оферта, от която идва договорената цена.
    offer = models.OneToOneField(
        Offer, null=True, blank=True, on_delete=models.SET_NULL, related_name="budget_line"
    )

    class Meta:
        ordering = ["category", "id"]

    @property
    def track(self) -> str:
        return self.private_of or TaskTrack.BOTH

    @property
    def is_private(self) -> bool:
        return bool(self.private_of)

    @property
    def amount(self) -> Decimal:
        """Колко ще струва този ред: договореното, а докато няма такова — плануваното."""
        return self.agreed if self.agreed > 0 else self.planned

    def __str__(self):
        return f"{self.wedding}: {self.title}"
