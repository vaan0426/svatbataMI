"""Профилите и групите на екипа в таблото.

Правата дава само главният администратор. Останалите от екипа не виждат и не
сменят полетата, с които се дават права, и не пипат профилите на колегите си:
никой не вдига сам своите права.
"""

from django.contrib import admin
from django.contrib.auth.admin import GroupAdmin as DjangoGroupAdmin
from django.contrib.auth.admin import UserAdmin as DjangoUserAdmin
from django.contrib.auth.forms import (
    AdminPasswordChangeForm,
    AdminUserCreationForm,
    UserChangeForm,
)
from django.contrib.auth.models import Group
from django.utils.translation import gettext_lazy as _
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from apps.core.admin_tools import SuperuserOnly

from . import answers
from .models import User

# Полетата, с които се дават права. Вижда ги и ги сменя само главният администратор.
RIGHTS_FIELDS = {"is_superuser", "groups", "user_permissions", "role", "account_kind"}


def hidden_fields(request) -> set[str]:
    return set() if request.user.is_superuser else set(RIGHTS_FIELDS)


def without(hidden, names):
    return tuple(name for name in names if name not in hidden)


class UserAddForm(AdminUserCreationForm):
    class Meta:
        model = User
        fields = ("email", "account_kind", "role")


class UserEditForm(UserChangeForm):
    class Meta:
        model = User
        fields = "__all__"


class UserPasswordForm(AdminPasswordChangeForm):
    """Нова парола от екипа.

    На непотвърден профил маха чакащите отговори за сватба, както „нова парола“
    (services.set_new_password): може да ги е пратил друг, със своята парола, а
    новата ще потвърди имейла. Остава отметката, че ги няма: потвърждаването го казва.
    """

    def save(self, commit=True):
        if not self.user.email_verified:
            self.user.wedding_answers = answers.discarded(self.user)
        return super().save(commit=commit)


@admin.register(User)
class UserAdmin(DjangoUserAdmin):
    change_password_form = UserPasswordForm
    add_form = UserAddForm
    form = UserEditForm
    ordering = ("email",)
    list_display = (
        "email",
        "account_kind",
        "role",
        "first_name",
        "last_name",
        "email_verified_at",
        "is_active",
        "is_staff",
    )
    list_filter = ("account_kind", "role", "is_active", "is_staff")
    search_fields = ("email", "first_name", "last_name")
    # Какво е приел човекът и кога — записва се при регистрацията, не се пише.
    # Видът фирма от регистрацията е само за справка — и той не се пише.
    readonly_fields = ("terms_accepted_at", "privacy_version", "firm_kind")
    fieldsets = (
        (None, {"fields": ("email", "password")}),
        (
            _("Profile"),
            {
                "fields": (
                    "account_kind",
                    "role",
                    "firm_kind",
                    "first_name",
                    "last_name",
                    "phone",
                    "country",
                    "language",
                )
            },
        ),
        (
            _("E-mail and consent"),
            {"fields": ("email_verified_at", "terms_accepted_at", "privacy_version")},
        ),
        (
            _("Permissions"),
            {"fields": ("is_active", "is_staff", "is_superuser", "groups", "user_permissions")},
        ),
        (_("Important dates"), {"fields": ("last_login", "date_joined")}),
    )
    add_fieldsets = (
        (
            None,
            {
                "classes": ("wide",),
                "fields": (
                    "email",
                    "account_kind",
                    "role",
                    "usable_password",
                    "password1",
                    "password2",
                ),
            },
        ),
    )

    def get_fieldsets(self, request, obj=None):
        # Формата се прави от тези полета: което го няма тук, не се приема и
        # при запис, каквото и да е пратено.
        hidden = hidden_fields(request)
        if obj is not None and not self.has_change_permission(request, obj):
            # Който само гледа профила, не вижда и следа от паролата.
            hidden.add("password")
        return [
            (name, {**options, "fields": without(hidden, options["fields"])})
            for name, options in super().get_fieldsets(request, obj)
        ]

    def get_list_display(self, request):
        return without(hidden_fields(request), super().get_list_display(request))

    def get_list_filter(self, request):
        return without(hidden_fields(request), super().get_list_filter(request))

    def lookup_allowed(self, lookup, value, request):
        # Отсяването през адреса също е гледане: по скрито поле не се отсява,
        # а по паролата и по отговорите за сватбата (имена, град, бюджет) — от
        # никого, и от главния администратор: буква по буква те се познават.
        field = lookup.split("__", 1)[0]
        if field in {"password", "wedding_answers"} or field in hidden_fields(request):
            return False
        return super().lookup_allowed(lookup, value, request)

    def get_readonly_fields(self, request, obj=None):
        readonly = super().get_readonly_fields(request, obj)
        if request.user.is_superuser:
            return readonly
        # Достъп до таблото също дава само главният администратор.
        return (*readonly, "is_staff")

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        # Имейл, потвърден на ръка: паролата от регистрацията не е питана, затова
        # чакащите отговори може да ги е пратил друг. Махат се веднага, за да не
        # зависи от реда — после „нова парола“ вече не ги пипа.
        if change and form.initial.get("email_verified_at") is None and obj.email_verified:
            answers.clear(obj)

    def _is_a_colleague(self, request, obj) -> bool:
        """Профил на друг човек от екипа, отворен от някого, който не е главен администратор.

        Смяната на чужда парола би била път към чуждите права, затова такъв
        профил се променя само от главния администратор. Своя профил човек
        от екипа отваря, но без полетата за права.
        """
        if obj is None or request.user.is_superuser:
            return False
        return (obj.is_staff or obj.is_superuser) and obj.pk != request.user.pk

    def has_change_permission(self, request, obj=None):
        if self._is_a_colleague(request, obj):
            return False
        return super().has_change_permission(request, obj)

    def has_delete_permission(self, request, obj=None):
        if self._is_a_colleague(request, obj):
            return False
        return super().has_delete_permission(request, obj)


admin.site.unregister(Group)


@admin.register(Group)
class GroupAdmin(SuperuserOnly, DjangoGroupAdmin):
    """Групите носят правата на екипа: подрежда ги само главният администратор."""


# Списъкът с издадените ключове за вход идва със своя страница в таблото и на
# нея всеки дълъг ключ се вижда изцяло. С него човек влиза като клиента, без
# парола и без следа. Затова тези страници ги няма изобщо — за никого, и за
# главния администратор: ключовете се отказват с „изход отвсякъде“ или със
# смяна на паролата, не от таблото.
for token_model in (OutstandingToken, BlacklistedToken):
    if admin.site.is_registered(token_model):
        admin.site.unregister(token_model)
