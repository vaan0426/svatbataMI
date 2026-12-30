"""Адресите на запитванията — за двойката (вътре в сватбата) и за фирмата.

Правата са на едно място: сватбата и фирмата от адреса се проверяват от
основите в apps/core/viewsets.py (чужда = 404), разделът „запитвания“ — от
apps/weddings/rights.py. Без потвърден имейл само се гледа; пробният профил
го спира входът.
"""

from django.db.models import OuterRef, Prefetch, Subquery
from django.utils.translation import gettext_lazy as _
from rest_framework import mixins, serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.demo import is_demo_account, without_real_couples
from apps.core.permissions import IsVerifiedEmail
from apps.core.viewsets import BusinessScopedViewSet, WeddingScopedViewSet, find_or_404
from apps.deals.models import Deal, DealVersion
from apps.deals.visibility import visible_deals
from apps.weddings.rights import Section
from apps.weddings.when import when_of

from . import services
from .models import Inquiry, InquiryRecipient, Message, Offer, RecipientStatus, Side
from .serializers import (
    LARGEST_LIST,
    FirmRecipientDetailSerializer,
    FirmRecipientSerializer,
    InquiryDetailSerializer,
    InquiryListSerializer,
    NewInquirySerializer,
    NewMessageSerializer,
    OfferDraftSerializer,
)
from .visibility import visible_inquiries


def task_numbers(params) -> list[int] | None:
    """Номерата от ?task=7 или ?task=3,7,9; празно значи без отсяване.

    Най-много LARGEST_LIST положителни числа; всичко друго — 400.
    """
    value = params.get("task", "")
    if not value:
        return None
    # Над 18 цифри базата не побира числото.
    parts = value.split(",")
    if len(parts) <= LARGEST_LIST and all(
        part.isascii() and part.isdigit() and len(part) < 19 and int(part) > 0 for part in parts
    ):
        return [int(part) for part in parts]
    raise serializers.ValidationError({"task": [_("Unknown filter value.")]})


def checked(serializer_class, data, **kwargs) -> dict:
    serializer = serializer_class(data=data, **kwargs)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def with_deal(recipients, versions):
    """Adds what each conversation led to: its deal, the stage and the conversation in force.

    `versions` are the ones the reader may learn about; the latest of a conversation counts.
    """
    latest = versions.filter(offer__recipient=OuterRef("pk")).order_by("-id")
    return recipients.annotate(
        made_deal=Subquery(latest.values("deal_id")[:1]),
        deal_stage=Subquery(latest.values("deal__stage")[:1]),
        deal_recipient=Subquery(latest.values("deal__recipient_id")[:1]),
    )


class InquiryLimitsView(APIView):
    """GET /api/inquiry-limits/ — границите на запитванията, без вход.

    {"firms_per_inquiry", "firms_per_kind", "firms_per_day"}: сайтът ги пита,
    за да не предлага избор, който сървърът ще откаже. Нищо лично няма в тях.
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        return Response(services.inquiry_limits())


class CoupleInquiryViewSet(
    WeddingScopedViewSet, mixins.ListModelMixin, mixins.RetrieveModelMixin
):
    """weddings/<wedding_pk>/inquiries/ — запитванията на една сватба.

    Всяко действие по оферта и разговор връща цялото запитване.
    """

    queryset = Inquiry.objects.all()
    section = Section.INQUIRIES
    permission_classes = [IsAuthenticated, IsVerifiedEmail]

    def get_queryset(self):
        user, wedding = self.request.user, self.wedding
        recipients = InquiryRecipient.objects.select_related("business").order_by("id")
        # A deal hidden from this person says nothing here either: a shared inquiry whose deal
        # later went on from a hidden one must not tell that such a one exists.
        deals = visible_deals(user, wedding, Deal.objects.filter(wedding=wedding))
        versions = DealVersion.objects.filter(deal__in=deals.values("pk"))
        recipients = with_deal(recipients, versions)
        # Състоянието на най-новата оферта, стигнала до двойката — за `offer_declined`.
        sent = Offer.objects.filter(recipient=OuterRef("pk"), sent_at__isnull=False)
        latest = sent.order_by("-sent_at", "-id").values("status")[:1]
        recipients = recipients.annotate(last_offer_status=Subquery(latest))
        if self.action != "list":
            recipients = recipients.prefetch_related("messages", "offers")
        # Запитването по скрита задача на другия го няма: нито в списъка и
        # бройката, нито по номер — и никое действие по него.
        rows = visible_inquiries(user, wedding, super().get_queryset())
        return (
            rows.select_related("wedding", "task")
            .prefetch_related(Prefetch("recipients", queryset=recipients))
            .order_by("-created_at", "-id")
        )

    def filter_queryset(self, queryset):
        """?task= — само запитванията от тези задачи, само в списъка.

        Отсява се от вече видимите (get_queryset): чужда, липсваща и скрита задача дават
        еднакво празен списък.
        """
        if self.action != "list":
            return queryset
        numbers = task_numbers(self.request.query_params)
        return queryset if numbers is None else queryset.filter(task_id__in=numbers)

    def get_serializer_class(self):
        return InquiryListSerializer if self.action == "list" else InquiryDetailSerializer

    def create(self, request, *args, **kwargs):
        data = checked(
            NewInquirySerializer,
            request.data,
            context={"wedding": self.wedding, "user": request.user},
        )
        # Само наистина избран ден: последният ден на месец не се праща на фирма като дата,
        # а при възможни дни, период и сезони ден още няма.
        data.setdefault("event_date", when_of(self.wedding).day)
        data.setdefault("guests_count", self.wedding.expected_guests or None)
        inquiry = services.send_inquiry(
            self.wedding,
            sender=request.user,
            business_ids=data.pop("businesses"),
            **data,
        )
        return self.answer(inquiry.pk, status.HTTP_201_CREATED)

    def answer(self, inquiry_pk, code=status.HTTP_200_OK) -> Response:
        inquiry = self.get_queryset().get(pk=inquiry_pk)
        return Response(self.get_serializer(inquiry).data, status=code)

    def message(self, request, *args, **kwargs):
        inquiry = self.get_object()
        recipient = find_or_404(
            InquiryRecipient.objects.filter(inquiry=inquiry), kwargs["recipient_pk"]
        )
        text = checked(NewMessageSerializer, request.data)["text"]
        services.post_message(recipient, sender=request.user, side=Side.COUPLE, text=text)
        return self.answer(inquiry.pk, status.HTTP_201_CREATED)

    def sent_offer(self):
        """Офертата от адреса — само пратена към тази сватба; черновата я няма."""
        inquiry = self.get_object()
        offers = Offer.objects.filter(recipient__inquiry=inquiry, sent_at__isnull=False)
        return inquiry, find_or_404(offers, self.kwargs["offer_pk"])

    def accept(self, request, *args, **kwargs):
        inquiry, offer = self.sent_offer()
        services.accept_offer(offer, by=request.user)
        return self.answer(inquiry.pk)

    def decline(self, request, *args, **kwargs):
        inquiry, offer = self.sent_offer()
        services.decline_offer(offer)
        return self.answer(inquiry.pk)


class FirmInquiryViewSet(
    BusinessScopedViewSet, mixins.ListModelMixin, mixins.RetrieveModelMixin
):
    """businesses/<business_pk>/inquiries/ — получените от една фирма запитвания.

    `pk` е номерът на реда на тази фирма (InquiryRecipient). Офертата е една:
    адресите под …/offer/ пипат неоттеглената.
    """

    queryset = InquiryRecipient.objects.all()
    permission_classes = [IsAuthenticated, IsVerifiedEmail]

    def get_queryset(self):
        rows = super().get_queryset().select_related("business", "inquiry__wedding__city")
        # Пробният профил на ресторант не вижда запитване от истинска двойка.
        rows = without_real_couples(self.request.user, rows, "inquiry__wedding")
        if self.action != "list":
            rows = rows.prefetch_related("messages", "offers")
        # От чия страна е последната реплика — за `awaits_reply`.
        last = Message.objects.filter(recipient=OuterRef("pk")).order_by("-created_at", "-id")
        rows = rows.annotate(last_side=Subquery(last.values("side")[:1]))
        return with_deal(rows, DealVersion.objects.all()).order_by("-created_at", "-id")

    def get_serializer_class(self):
        if self.action == "list":
            return FirmRecipientSerializer
        return FirmRecipientDetailSerializer

    def retrieve(self, request, *args, **kwargs):
        recipient = self.get_object()
        # Пробният профил и непотвърденият имейл само гледат: нищо не се отбелязва.
        user = request.user
        if (
            recipient.status == RecipientStatus.NEW
            and user.email_verified
            and not is_demo_account(user)
        ):
            services.mark_seen(recipient)
        return Response(self.get_serializer(recipient).data)

    def answer(self, recipient_pk, code=status.HTTP_200_OK) -> Response:
        recipient = self.get_queryset().get(pk=recipient_pk)
        return Response(self.get_serializer(recipient).data, status=code)

    def message(self, request, *args, **kwargs):
        recipient = self.get_object()
        text = checked(NewMessageSerializer, request.data)["text"]
        services.post_message(recipient, sender=request.user, side=Side.FIRM, text=text)
        return self.answer(recipient.pk, status.HTTP_201_CREATED)

    def create_offer(self, request, *args, **kwargs):
        recipient = self.get_object()
        services.create_offer(recipient, checked(OfferDraftSerializer, request.data))
        return self.answer(recipient.pk, status.HTTP_201_CREATED)

    def change_offer(self, request, *args, **kwargs):
        recipient = self.get_object()
        fields = checked(OfferDraftSerializer, request.data, partial=True)
        services.change_offer(recipient, fields)
        return self.answer(recipient.pk)

    def send(self, request, *args, **kwargs):
        recipient = self.get_object()
        services.send_offer(recipient)
        return self.answer(recipient.pk)

    def withdraw(self, request, *args, **kwargs):
        recipient = self.get_object()
        services.withdraw_offer(recipient)
        return self.answer(recipient.pk)

    def decline(self, request, *args, **kwargs):
        recipient = self.get_object()
        services.decline_inquiry(recipient)
        return self.answer(recipient.pk)
