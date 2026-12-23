"""Основи за адресите „вътре в сватба“ и „вътре във фирма“.

    class TaskViewSet(WeddingScopedViewSet, mixins.ListModelMixin, mixins.CreateModelMixin):
        queryset = Task.objects.all()
        serializer_class = TaskSerializer
        section = Section.TASKS          # задължително
        feature = None                   # или ключ на платена част, напр. "seating"

    # адрес: weddings/<wedding_pk>/tasks/

Преди всяко действие (в `initial`) вървят три проверки, винаги в този ред:

1. Намира се сватбата (фирмата) от адреса. Ако човекът няма никакъв достъп
   до нея — 404, все едно я няма.
2. Има ли право в раздела (`section`): за гледане или за промяна според
   заявката — иначе 403.
3. Отворена ли е платената част (`feature`) —
   `access_for(...).require(feature, write=...)`, иначе 403 с код feature_locked.

След тях наследникът има `self.wedding`, `self.rights` и `self.access`
(съответно `self.business` и `self.access`). Списъкът вече е отсят до тази
сватба, а всеки запис — нов или променен — остава в нея, каквото и да е
пратено в заявката.

Основата стои първа сред родителите на класа, преди mixin-ите от DRF (иначе
класът изобщо не се зарежда). Самата тя не отваря нито едно действие:
наследникът добавя само тези, които му трябват.
"""

from functools import cached_property

from django.core.exceptions import ImproperlyConfigured, ObjectDoesNotExist, ValidationError
from django.http import Http404
from rest_framework import mixins, viewsets
from rest_framework.exceptions import NotFound

from apps.directory.models import Business
from apps.plans.services import access_for
from apps.weddings.models import Wedding
from apps.weddings.rights import rights_for

from .permissions import IsBusinessManager, IsWeddingMember, is_write


def find_or_404(queryset, pk):
    """Редът с този номер; иначе 404 с един и същ отговор, каквато и да е причината."""
    try:
        return queryset.get(pk=pk)
    except (ObjectDoesNotExist, TypeError, ValueError, ValidationError):
        raise NotFound() from None


class ScopedViewSet(viewsets.GenericViewSet):
    """Общото между двете основи. Не се наследява направо."""

    # Разделът на сватбата, който адресът пази (apps.weddings.rights.Section).
    # Фирмите още нямат раздели — ще дойдат с екипите на фирмите.
    section = None
    # Ключ на платена част (plans.Feature.key); None = адресът не е зад плащане.
    feature = None

    # Проверката, която намира сватбата или фирмата и пита за правото.
    scope_permission = None
    # Полето на модела, което сочи към сватбата или фирмата. Може и през друг
    # модел ("inquiry__wedding") — тогава наследникът сам пише записването.
    scope_field = None

    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__(**kwargs)
        # С mixin-ите на DRF отпред записът би минал покрай закачането за
        # сватбата (фирмата). По-добре класът да не тръгне, отколкото това.
        if (
            cls.perform_create is mixins.CreateModelMixin.perform_create
            or cls.perform_update is mixins.UpdateModelMixin.perform_update
        ):
            raise ImproperlyConfigured(
                f"{cls.__name__}: сложете основата (…ScopedViewSet) първа сред родителите, "
                "преди mixin-ите за създаване и промяна."
            )

    def get_scope(self):
        """Сватбата или фирмата от адреса; 404, ако човекът няма достъп до нея."""
        raise NotImplementedError

    def get_permissions(self):
        # Проверката за сватбата (фирмата) е винаги първа и не изчезва, ако
        # наследник напише свой permission_classes.
        return [self.scope_permission(), *super().get_permissions()]

    def initial(self, request, *args, **kwargs):
        # Вход, после 404 / 403 от проверката по-горе.
        super().initial(request, *args, **kwargs)
        if self.feature:
            self.access.require(self.feature, write=is_write(request))

    def get_queryset(self):
        return super().get_queryset().filter(**{self.scope_field: self.get_scope()})

    def perform_create(self, serializer):
        serializer.save(**{self.scope_field: self.get_scope()})

    def perform_update(self, serializer):
        # И при промяна: редът не може да бъде преместен в друга сватба (фирма).
        serializer.save(**{self.scope_field: self.get_scope()})

    def get_object(self):
        # Всяко „няма такова“ тук звучи еднакво — и за липсващ ред, и за ред
        # от чужда сватба (фирма).
        try:
            return super().get_object()
        except Http404:
            raise NotFound() from None

    def check_object_permissions(self, request, obj):
        # Втора преграда, ако наследник пренапише get_queryset и забрави да
        # отсее: ред от друга сватба (фирма) все едно го няма.
        *path, last = self.scope_field.split("__")
        holder = obj
        for name in path:
            holder = getattr(holder, name)
        if getattr(holder, f"{last}_id") != self.get_scope().pk:
            raise NotFound()
        super().check_object_permissions(request, obj)


class WeddingScopedViewSet(ScopedViewSet):
    """Адрес вътре в сватба: weddings/<wedding_pk>/..."""

    scope_permission = IsWeddingMember
    scope_field = "wedding"
    wedding_url_kwarg = "wedding_pk"

    @cached_property
    def wedding(self):
        return find_or_404(
            Wedding.objects.visible_to(self.request.user), self.kwargs[self.wedding_url_kwarg]
        )

    def get_wedding(self):
        return self.wedding

    def get_scope(self):
        return self.wedding

    @cached_property
    def rights(self):
        """Правата на влезлия човек в тази сватба (apps.weddings.rights)."""
        return rights_for(self.wedding, self.request.user)

    @cached_property
    def access(self):
        """Какво е отворено за тази сватба от платеното (apps.plans.services)."""
        return access_for(wedding=self.wedding)


class BusinessScopedViewSet(ScopedViewSet):
    """Адрес вътре във фирма, за хората, които я управляват: businesses/<business_pk>/..."""

    scope_permission = IsBusinessManager
    scope_field = "business"
    business_url_kwarg = "business_pk"

    @cached_property
    def business(self):
        return find_or_404(
            Business.objects.managed_by(self.request.user), self.kwargs[self.business_url_kwarg]
        )

    def get_business(self):
        return self.business

    def get_scope(self):
        return self.business

    @cached_property
    def access(self):
        """Какво е отворено за тази фирма от платеното (apps.plans.services)."""
        return access_for(business=self.business)
