from django.urls import path

from .views import CoupleInquiryViewSet, FirmInquiryViewSet, InquiryLimitsView

COUPLE = "weddings/<int:wedding_pk>/inquiries/"
FIRM = "businesses/<int:business_pk>/inquiries/"


def couple(route: str, name: str, **actions):
    return path(COUPLE + route, CoupleInquiryViewSet.as_view(actions), name=f"wedding-{name}")


def firm(route: str, name: str, **actions):
    return path(FIRM + route, FirmInquiryViewSet.as_view(actions), name=f"business-{name}")


urlpatterns = [
    path("inquiry-limits/", InquiryLimitsView.as_view(), name="inquiry-limits"),
    couple("", "inquiry-list", get="list", post="create"),
    couple("<int:pk>/", "inquiry-detail", get="retrieve"),
    couple(
        "<int:pk>/recipients/<int:recipient_pk>/messages/", "inquiry-message", post="message"
    ),
    couple("<int:pk>/offers/<int:offer_pk>/accept/", "offer-accept", post="accept"),
    couple("<int:pk>/offers/<int:offer_pk>/decline/", "offer-decline", post="decline"),
    firm("", "inquiry-list", get="list"),
    firm("<int:pk>/", "inquiry-detail", get="retrieve"),
    firm("<int:pk>/messages/", "inquiry-message", post="message"),
    firm("<int:pk>/offer/", "offer", post="create_offer", patch="change_offer"),
    firm("<int:pk>/offer/send/", "offer-send", post="send"),
    firm("<int:pk>/offer/withdraw/", "offer-withdraw", post="withdraw"),
    firm("<int:pk>/decline/", "inquiry-decline", post="decline"),
]
