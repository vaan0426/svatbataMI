"""GET и PUT /api/businesses/<номер>/coverage/ — докъде работи фирмата, за този,
който я управлява. Правилата са в coverage.py."""

from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.permissions import IsVerifiedEmail
from apps.core.viewsets import BusinessScopedViewSet, find_or_404

from . import coverage
from .models import Business, CoverageScope


class CoverageSerializer(serializers.Serializer):
    scope = serializers.ChoiceField(choices=CoverageScope.choices)
    # Гледа се само при „избрани градове“.
    towns = serializers.ListField(
        child=serializers.SlugField(), required=False, default=list, max_length=200
    )


def answer(business_id) -> Response:
    """Изборът, прочетен наново: изключените градове и своят град ги няма."""
    businesses = Business.objects.select_related("city", "coverage")
    business = find_or_404(businesses, business_id)
    reach = coverage.reach_of(business)
    others = reach["towns"][1:] if reach else []
    return Response(
        {
            "can_choose": reach is not None,
            "scope": reach["scope"] if reach else str(CoverageScope.TOWN),
            # При „цялата страна“ градовете не се изброяват: не са избирани един по един.
            "towns": [town.slug for town in others]
            if reach and reach["scope"] == CoverageScope.TOWNS
            else [],
            "own_town": {"slug": business.city.slug, "name": business.city.name},
        }
    )


class CoverageViewSet(BusinessScopedViewSet):
    serializer_class = CoverageSerializer
    permission_classes = [IsAuthenticated, IsVerifiedEmail]

    def get_object(self):
        # Адресът няма списък с редове: OPTIONS пита за обекта заради PUT и без това пада.
        return self.business

    def retrieve(self, request, **kwargs):
        return answer(self.business.pk)

    def replace(self, request, **kwargs):
        # towns не се проверяват, когато изборът не е „избрани градове“.
        data = request.data
        if hasattr(data, "get") and data.get("scope") != CoverageScope.TOWNS:
            data = {"scope": data.get("scope")}
        body = self.get_serializer(data=data)
        body.is_valid(raise_exception=True)
        coverage.set_reach(request.user, self.business.pk, **body.validated_data)
        return answer(self.business.pk)
