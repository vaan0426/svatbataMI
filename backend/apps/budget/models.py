"""Редовете в сметката на сватбата."""

from decimal import Decimal

from django.db import models

from apps.core.models import TimeStamped, money_field
from apps.directory.models import ServiceCategory
from apps.inquiries.models import Offer
from apps.weddings.models import Wedding


class BudgetLine(TimeStamped):
    """Един разход: украса, музика, снимки, рокля и т.н.

    Залата и храната не се пишат тук — те се смятат сами от избраната
    подредба, меню и броя гости (виж services.summarize).
    """

    wedding = models.ForeignKey(Wedding, on_delete=models.CASCADE, related_name="budget_lines")
    category = models.CharField(max_length=16, choices=ServiceCategory.choices)
    title = models.CharField(max_length=160)
    planned = money_field(default=0)
    agreed = money_field(default=0)
    paid = money_field(default=0)
    due_date = models.DateField(null=True, blank=True)
    # Приетата оферта, от която идва договорената цена.
    offer = models.OneToOneField(
        Offer, null=True, blank=True, on_delete=models.SET_NULL, related_name="budget_line"
    )

    class Meta:
        ordering = ["category", "id"]

    @property
    def amount(self) -> Decimal:
        """Колко ще струва този ред: договореното, а докато няма такова — плануваното."""
        return self.agreed if self.agreed > 0 else self.planned

    def __str__(self):
        return f"{self.wedding}: {self.title}"
