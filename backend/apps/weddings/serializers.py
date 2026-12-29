import re
from datetime import date

from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from apps.core.services import country_time_zone, get_setting
from apps.directory.models import Business, City, ServiceCategory

from .models import Wedding, check_venue_choices, last_day_of_month
from .rights import Section, rights_for
from .when import SEASONS_MAX, DateForm, season_days

# Парите в профила. Вижда ги само който има право да гледа сметката.
BUDGET_FIELDS = ("budget_total", "budget_from", "reserve_percent", "venue_paid")

# Колко възможни дни може да се назоват — числото е в core.Setting; това е само резервата.
DATE_CHOICES_KEY = "wedding_date_choices_max"
DATE_CHOICES_DEFAULT = 5
ISO_DAY = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")


class TownField(serializers.SlugRelatedField):
    """Град по краткото му име. PostgreSQL не приема нулев знак и заявката би
    паднала с грешка 500, затова такъв текст се отказва преди нея."""

    def to_internal_value(self, data):
        if not isinstance(data, str) or "\x00" in data:
            self.fail("invalid")
        return super().to_internal_value(data)


class WeddingSerializer(serializers.ModelSerializer):
    city = TownField(
        slug_field="slug",
        queryset=City.objects.filter(is_active=True),
        allow_null=True,
        required=False,
    )
    venue = serializers.PrimaryKeyRelatedField(
        queryset=Business.objects.approved().filter(category=ServiceCategory.VENUE),
        allow_null=True,
        required=False,
    )
    # Дните ("2027-06-12") или сезоните ("2027-summer"); кое е позволено — в check_when.
    date_choices = serializers.ListField(
        child=serializers.CharField(max_length=20), required=False, max_length=50
    )
    guests_from = serializers.IntegerField(
        required=False, allow_null=True, min_value=1, max_value=100_000
    )
    # За сайта: колко възможни дни да предложи за попълване.
    date_choices_max = serializers.SerializerMethodField()

    class Meta:
        model = Wedding
        fields = [
            "id",
            "title",
            "date",
            "date_month_only",
            "date_form",
            "date_choices",
            "date_from",
            "date_to",
            "date_choices_max",
            "country",
            "city",
            "latitude",
            "longitude",
            "expected_guests",
            "guests_from",
            "currency",
            "budget_total",
            "budget_from",
            "reserve_percent",
            "venue",
            "layout",
            "menu",
            "venue_paid",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def get_date_choices_max(self, wedding) -> int:
        # Веднъж за целия списък, не по веднъж за всяка сватба.
        if "date_choices_max" not in self.context:
            self.context["date_choices_max"] = get_setting(DATE_CHOICES_KEY, DATE_CHOICES_DEFAULT)
        return self.context["date_choices_max"]

    def current(self, attrs, name):
        """Стойността след тази заявка: пратената или записаната."""
        if name in attrs:
            return attrs[name]
        return getattr(self.instance, name, None)

    def validate(self, attrs):
        def current(name):
            return self.current(attrs, name)

        # „От – до“ и неизбраната дата са първо: те решават каква е датата по-долу.
        self.check_when(attrs)
        self.check_range(
            attrs,
            "guests_from",
            "expected_guests",
            missing=_("Give the upper number of guests as well."),
            order=_("The lower number of guests cannot be larger than the upper one."),
        )
        self.check_range(
            attrs,
            "budget_from",
            "budget_total",
            missing=_("Give the upper amount as well."),
            order=_("The lower amount cannot be larger than the upper one."),
        )

        # Пратена е друга дата, без да е казано „само месецът“: значи е точна.
        if (
            "date" in attrs
            and "date_month_only" not in attrs
            and attrs["date"] != getattr(self.instance, "date", None)
        ):
            attrs["date_month_only"] = False
        # При „само месецът“ датата е последният му ден — още преди проверките,
        # които я гледат (действаща сватба, срокът на платеното).
        day = current("date")
        if current("date_month_only") and day:
            if day != last_day_of_month(day):
                day = attrs["date"] = last_day_of_month(day)
            self.check_month(attrs, day)

        try:
            check_venue_choices(current("venue"), current("layout"), current("menu"))
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error
        return attrs

    def today(self, attrs) -> date:
        """Днес по часовника на държавата на сватбата."""
        country = self.current(attrs, "country") or "BG"
        return timezone.now().astimezone(country_time_zone(country)).date()

    def check_month(self, attrs, last):
        """Нов месец не може да е минал: една сбъркана година прави сватбата „минала“.

        `last` е последният му ден. Вече записаният месец не се съди наново — иначе
        щом мине, формата не би записала и името.
        """
        stored = getattr(self.instance, "date", None)
        if stored and (stored.year, stored.month) == (last.year, last.month):
            return
        if last < self.today(attrs):
            message = _("A month that has passed cannot be chosen.")
            raise serializers.ValidationError({"date": [message]})

    def check_range(self, attrs, low, high, *, missing, order):
        """„От – до“: долното число върви само с горно и не е по-голямо от него.

        Проверява се, когато заявката пипа някое от двете.
        """
        if low not in attrs and high not in attrs:
            return
        bottom, top = self.current(attrs, low), self.current(attrs, high)
        if bottom is None:
            return
        name = low if low in attrs else high
        # Нула гости значи „не е казано“; нула лева бюджет е сума.
        if top is None or (high == "expected_guests" and top == 0):
            raise serializers.ValidationError({name: [missing]})
        if bottom > top:
            raise serializers.ValidationError({name: [order]})

    def check_when(self, attrs):
        """Кога е сватбата: една дата или един вид варианти.

        Пратена дата маха вариантите; пратени варианти махат датата — така и правилата на
        платената сватба виждат, че датата се сменя. Заявка, която не пипа „кога“, не се проверява.
        """
        parts = ("date_choices", "date_from", "date_to")
        sent_form = "date_form" in attrs
        sent_parts = any(name in attrs for name in parts)
        if not (sent_form or sent_parts or "date" in attrs):
            return
        if attrs.get("date") is not None and attrs.get("date_form"):
            message = _("Send either one date or the possible days, not both.")
            raise serializers.ValidationError({"date": [message]})
        if "date" in attrs and not sent_form and not sent_parts:
            attrs["date_form"] = ""
        form = attrs.get("date_form", getattr(self.instance, "date_form", "") or "")
        if not form:
            if any(attrs.get(name) for name in parts):
                message = _("Say what kind of days these are.")
                raise serializers.ValidationError({"date_form": [message]})
            return
        if attrs.get("date") is not None:
            message = _("Send either one date or the possible days, not both.")
            raise serializers.ValidationError({"date": [message]})

        # Записаното от същия вид: липсващото се взима от него, а непромененото не се
        # съди наново (минал ден от вчера не спира записа на името).
        stored = self.instance if getattr(self.instance, "date_form", "") == form else None
        today = self.today(attrs)
        if form == DateForm.PERIOD:
            self.check_period(attrs, stored, today)
            attrs["date_choices"] = []
        else:
            raw = attrs.get("date_choices", stored.date_choices if stored else [])
            check = self.check_days if form == DateForm.DATES else self.check_seasons
            attrs["date_choices"] = check(raw, stored, today)
        attrs["date"] = None
        attrs["date_month_only"] = False

    def check_days(self, raw, stored, today) -> list[str]:
        def refuse(message):
            raise serializers.ValidationError({"date_choices": [message]})

        try:
            if not all(ISO_DAY.fullmatch(value) for value in raw):
                raise ValueError
            days = sorted({date.fromisoformat(value) for value in raw})
        except ValueError:
            refuse(_("Write each day as year-month-day."))
        if len(days) < 2:
            refuse(_("Name at least two days. For a single day choose an exact date."))
        chosen = [day.isoformat() for day in days]
        if stored is not None and chosen == list(stored.date_choices):
            return chosen
        most = get_setting(DATE_CHOICES_KEY, DATE_CHOICES_DEFAULT)
        if len(days) > most:
            refuse(_("You can name at most %(number)d days.") % {"number": most})
        if days[0] < today:
            refuse(_("A day that has passed cannot be chosen."))
        return chosen

    def check_seasons(self, raw, stored, today) -> list[str]:
        def refuse(message):
            raise serializers.ValidationError({"date_choices": [message]})

        if any(season_days(code) is None for code in raw):
            refuse(_("Unknown season."))
        chosen = sorted(set(raw), key=season_days)
        if not 1 <= len(chosen) <= SEASONS_MAX:
            refuse(_("Choose between one and %(number)d seasons.") % {"number": SEASONS_MAX})
        if stored is not None and chosen == list(stored.date_choices):
            return chosen
        if any(season_days(code)[1] < today for code in chosen):
            refuse(_("A season that has passed cannot be chosen."))
        return chosen

    def check_period(self, attrs, stored, today):
        first = attrs.get("date_from", stored.date_from if stored else None)
        last = attrs.get("date_to", stored.date_to if stored else None)
        for name, value in (("date_from", first), ("date_to", last)):
            if value is None:
                message = _("Give both ends of the period.")
                raise serializers.ValidationError({name: [message]})
        if first >= last:
            message = _("The period must end after it begins.")
            raise serializers.ValidationError({"date_to": [message]})
        if stored is None or (first, last) != (stored.date_from, stored.date_to):
            if first < today:
                message = _("A day that has passed cannot be chosen.")
                raise serializers.ValidationError({"date_from": [message]})
        attrs["date_from"], attrs["date_to"] = first, last

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get("request")
        rights = rights_for(instance, getattr(request, "user", None))
        if not rights.can(Section.BUDGET):
            for name in BUDGET_FIELDS:
                data.pop(name, None)
        return data
