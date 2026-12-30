"""Какво приемат и връщат адресите на собственика за страницата на фирмата му.

Фирмата идва от адреса, никога от заявката. Видът, състоянието, собственикът,
валутата, знакът „примерна“ и откъде е точката на картата (place_source) не се
приемат отникъде тук — пратени в заявката, те се пренебрегват.
"""

from decimal import Decimal

from django.core.validators import URLValidator
from django.db.models import Q
from rest_framework import serializers
from rest_framework.fields import empty

from . import approval, owner_page, page_changes, places
from .models import (
    Business,
    BusyDate,
    City,
    PageChangeState,
    PriceUnit,
    ServiceCategory,
    ServicePackage,
)
from .serializers import BusinessPhotoSerializer
from .views import shown_kinds

# Колко дълго описание побира страницата и една услуга.
DESCRIPTION_MAX = 5000
NOTE_MAX = BusyDate._meta.get_field("note").max_length


def _moment(value) -> str:
    return serializers.DateTimeField().to_representation(value)


class NewFirmSerializer(serializers.Serializer):
    """Нова фирма: име, вид и град. Вид може да е само отворен, град — включен."""

    name = serializers.CharField(max_length=160)
    city = serializers.SlugRelatedField(
        slug_field="slug", queryset=City.objects.filter(is_active=True)
    )

    def get_fields(self):
        fields = super().get_fields()
        opened = set(shown_kinds())
        fields["category"] = serializers.ChoiceField(
            choices=[(value, label) for value, label in ServiceCategory.choices if value in opened]
        )
        return fields


class PinNumberField(serializers.FloatField):
    """Едно от двете числа на точката; празното поле на формата значи „няма точка“."""

    def __init__(self, **kwargs):
        super().__init__(allow_null=True, **kwargs)

    def validate_empty_values(self, data):
        if isinstance(data, str) and not data.strip():
            data = None
        return super().validate_empty_values(data)


class OwnerPageChangeSerializer(serializers.Serializer):
    """Полетата, които собственикът сменя сам. Праща се само сменяното.

    Точката на картата (latitude и longitude) идва винаги като двойка. Дали
    остава, пада или се търси по адреса, решава правилото в Business.save().
    """

    name = serializers.CharField(max_length=160)
    city = serializers.SlugRelatedField(slug_field="slug", queryset=City.objects.all())
    address = serializers.CharField(max_length=255, allow_blank=True)
    description = serializers.CharField(max_length=DESCRIPTION_MAX, allow_blank=True)
    phone = serializers.CharField(max_length=32, allow_blank=True)
    # Сайтът на фирмата става връзка на публичната ѝ страница: само http и https.
    website = serializers.URLField(
        max_length=200, allow_blank=True, validators=[URLValidator(schemes=["http", "https"])]
    )
    price_from = serializers.DecimalField(
        max_digits=12, decimal_places=2, min_value=0, allow_null=True
    )
    price_to = serializers.DecimalField(
        max_digits=12, decimal_places=2, min_value=0, allow_null=True
    )
    latitude = PinNumberField()
    longitude = PinNumberField()

    def validate(self, attrs):
        given = {name for name in ("latitude", "longitude") if name in attrs}
        if not given:
            return attrs
        latitude, longitude = attrs.get("latitude"), attrs.get("longitude")
        code = None
        if len(given) == 1:
            # Само едното число би оставило половин точка, дори и когато е празно.
            code = "place_incomplete"
        else:
            # Формата праща точката с всеки запис. Непреместена не се проверява:
            # при нов град или адрес тя така или иначе пада, а стара точка не
            # бива да пречи да се смени името. При чакаща промяна формата показва
            # новия град и новата точка.
            waiting = page_changes.waiting_for(self.instance)
            now = page_changes.wanted(self.instance, waiting)
            if page_changes.pin_touched(self.instance, now, latitude, longitude):
                code = places.check_pin(attrs.get("city") or now.city, latitude, longitude)
        if code:
            # На полето стои самият код: думите за хората са на сайта (i18n/errors.ts).
            raise serializers.ValidationError({"latitude": [code]}, code=code)
        return attrs

    def get_fields(self):
        fields = super().get_fields()
        # Изключен град не се избира наново, но фирма, която вече е в него,
        # може да запази страницата си, без да го сменя.
        current = getattr(self.instance, "city_id", None)
        kept = Q(is_active=True) | Q(pk=current)
        # И градът от чакащата промяна: формата го праща обратно.
        waiting = page_changes.waiting_for(self.instance) if self.instance else None
        if waiting is not None and waiting.city_id:
            kept |= Q(pk=waiting.city_id)
        fields["city"].queryset = City.objects.filter(kept)
        return fields


class OwnerCitySerializer(serializers.ModelSerializer):
    class Meta:
        model = City
        # Центърът: без точка картата в екрана на фирмата се отваря край него.
        fields = ["slug", "name", "latitude", "longitude"]


class OwnerPageSerializer(serializers.ModelSerializer):
    """Страницата, както я вижда собственикът: полетата, състоянието ѝ, причината
    на екипа, какво още липсва и какво може да се направи с нея."""

    city = OwnerCitySerializer(read_only=True)
    place_by_address = serializers.SerializerMethodField()
    place_reason = serializers.SerializerMethodField()
    has_location = serializers.SerializerMethodField()
    is_listed = serializers.SerializerMethodField()
    decision = serializers.SerializerMethodField()
    missing = serializers.SerializerMethodField()
    can_submit = serializers.SerializerMethodField()
    can_delete = serializers.SerializerMethodField()
    photos = BusinessPhotoSerializer(many=True, read_only=True)
    menu_price_from = serializers.SerializerMethodField()
    sent_for_check = serializers.SerializerMethodField()
    change = serializers.SerializerMethodField()
    change_withdrawn = serializers.SerializerMethodField()

    class Meta:
        model = Business
        fields = [
            "id",
            "name",
            "category",
            "city",
            "address",
            "description",
            "phone",
            "website",
            "currency",
            "price_from",
            "price_to",
            "has_location",
            # Точката на картата и откъде е — само тук, не и в публичните отговори.
            "latitude",
            "longitude",
            "place_source",
            "place_by_address",
            "place_reason",
            "status",
            "is_listed",
            "submitted_at",
            "decision",
            "missing",
            "can_submit",
            "can_delete",
            "photos",
            "menu_price_from",
            "is_demo",
            "sent_for_check",
            "change",
            "change_withdrawn",
        ]
        read_only_fields = fields

    def get_has_location(self, business):
        return business.latitude is not None and business.longitude is not None

    def get_place_by_address(self, business):
        return places.looks_up(business)

    def get_place_reason(self, business):
        """Защо адресът не е дал място: "no_number" или празно."""
        return places.place_state(business)["reason"]

    def get_is_listed(self, business):
        return Business.objects.approved().filter(pk=business.pk).exists()

    def get_decision(self, business):
        row = approval.last_reason(business)
        if row is None:
            return None
        return {"reason": row.reason, "decided_at": _moment(row.created_at)}

    def _missing(self, business) -> list[str]:
        if not hasattr(business, "_missing_for_approval"):
            business._missing_for_approval = owner_page.missing_for_approval(business)
        return business._missing_for_approval

    def get_missing(self, business):
        return self._missing(business)

    def get_can_submit(self, business):
        return owner_page.can_submit(business, self._missing(business))

    def get_can_delete(self, business):
        return owner_page.can_delete(business)

    def get_menu_price_from(self, business):
        price = owner_page.menu_price_from(business)
        return None if price is None else f"{price:.2f}"

    def get_sent_for_check(self, business):
        return self.context.get("sent_for_check", False)

    def get_change(self, business):
        """Новото, което чака или е върнато; полетата горе остават тези, които
        се виждат сега."""
        change = page_changes.change_of(business)
        if change is None:
            return None
        now = page_changes.wanted(business, change)
        decision = None
        if change.state == PageChangeState.RETURNED:
            row = approval.last_change_reason(business)
            if row is not None:
                decision = {
                    "reason": row.reason,
                    "decided_at": _moment(row.created_at),
                }
        return {
            "state": change.state,
            "fields": page_changes.changed_fields(business, change),
            "name": now.name,
            "address": now.address,
            "city": OwnerCitySerializer(now.city).data,
            # Само точка за новия адрес или град.
            "latitude": change.latitude if now.moves_place else None,
            "longitude": change.longitude if now.moves_place else None,
            "moves_place": now.moves_place,
            "place_reason": page_changes.place_reason(business, change),
            "sent_at": _moment(change.sent_at),
            "decision": decision,
        }

    def get_change_withdrawn(self, business):
        return self.context.get("change_withdrawn", False)


class PriceOrOnRequestField(serializers.DecimalField):
    """Цена или изрично null („при запитване“). Празен текст е грешка, а не null:
    иначе недописана цена мълчаливо би станала „при запитване“."""

    def get_value(self, dictionary):
        return dictionary.get(self.field_name, empty)

    def validate_empty_values(self, data):
        if isinstance(data, str) and not data.strip():
            self.fail("invalid")
        return super().validate_empty_values(data)


class OwnerPackageSerializer(serializers.ModelSerializer):
    """Услуга, както я държи фирмата — и скритата. price: null — „при запитване“."""

    # Задължителна при нова услуга: „при запитване“ се казва изрично.
    price = PriceOrOnRequestField(
        max_digits=12, decimal_places=2, min_value=Decimal("0"), allow_null=True
    )
    # Само при цена; без нея се изчиства (ServicePackage.save).
    unit = serializers.ChoiceField(choices=PriceUnit.choices, required=False)

    description = serializers.CharField(
        max_length=DESCRIPTION_MAX, allow_blank=True, required=False
    )

    class Meta:
        model = ServicePackage
        fields = ["id", "name", "description", "price", "unit", "is_active"]

    def to_representation(self, package):
        data = super().to_representation(package)
        # Само в отговора на записа, който е изтрил цена (owner_page.change_package).
        if getattr(package, "price_removed", False):
            data["price_removed"] = True
        return data


class MoveSerializer(serializers.Serializer):
    STEPS = {"earlier": -1, "later": 1}

    direction = serializers.ChoiceField(choices=list(STEPS))


class BusyWindowSerializer(serializers.Serializer):
    """?from=…&to=… — и двете по желание."""

    def get_fields(self):
        # „from“ не може да е име на поле в кода.
        return {
            "from": serializers.DateField(required=False),
            "to": serializers.DateField(required=False),
        }


class BusyRangeSerializer(serializers.Serializer):
    date_from = serializers.DateField()
    # Без него се отбелязва само един ден.
    date_to = serializers.DateField(required=False)
    note = serializers.CharField(max_length=NOTE_MAX, allow_blank=True, required=False)


class BusyNoteSerializer(serializers.Serializer):
    # Без него бележката на вече зает ден остава каквато е.
    note = serializers.CharField(max_length=NOTE_MAX, allow_blank=True, required=False)


class BusyDateSerializer(serializers.ModelSerializer):
    """Зает ден с личната бележка на фирмата — само за нея."""

    class Meta:
        model = BusyDate
        fields = ["date", "note"]
        read_only_fields = fields
