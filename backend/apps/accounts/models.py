"""Хората в платформата. Входът е с имейл, не с потребителско име.

Профилът е един от два вида — личен или служебен (`account_kind`). Видът се
избира при регистрацията и след това го сменя само екипът. Какво може човек,
не идва от „ролята“ му, а от това какво притежава: сватби
(`Wedding.objects.visible_to`) и фирми (`Business.objects.managed_by`).
"""

from django.contrib.auth.hashers import check_password
from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.core.serializers.json import DjangoJSONEncoder
from django.db import models, transaction
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.core.models import validate_country


class AccountKind(models.TextChoices):
    PERSONAL = "personal", _("Personal")
    BUSINESS = "business", _("Business")


class Role(models.TextChoices):
    """Подсказка от регистрацията: какъв екран да посрещне човека.

    Не дава права и по нея не се решава нищо. Видът услуга на една фирма идва
    от самата фирма (Business.category), не оттук.
    """

    COUPLE = "couple", _("Couple")
    VENUE = "venue", _("Restaurant / venue")
    VENDOR = "vendor", _("Vendor")
    AGENCY = "agency", _("Wedding agency")
    ADMIN = "admin", _("Administrator")


# Гостите нямат профил: отварят поканата си с лична връзка (виж apps.guests).

# С кой вид профил върви всяка подсказка. Служи само за проверка при
# регистрация, че двете не си противоречат. Видът на профила никога не се
# извежда оттук: казва се изрично (account_kind), иначе профилът е личен.
HINTS_OF_KIND = {
    AccountKind.PERSONAL: {Role.COUPLE},
    AccountKind.BUSINESS: {Role.VENUE, Role.VENDOR, Role.AGENCY},
}


def hint_fits_kind(role, kind) -> bool:
    """Върви ли подсказката с този вид профил."""
    return role in HINTS_OF_KIND.get(kind, ())


def clean_email(email: str) -> str:
    return (email or "").strip().lower()


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create_user(self, email, password, **extra):
        email = clean_email(email)
        if not email:
            raise ValueError("Имейлът е задължителен.")
        # Видът на профила не се извежда от подсказката (role): без изрично
        # казан вид профилът е личен (стойността по подразбиране на полето).
        user = self.model(email=email, **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra):
        extra.setdefault("is_staff", False)
        extra.setdefault("is_superuser", False)
        return self._create_user(email, password, **extra)

    def create_superuser(self, email, password=None, **extra):
        extra["is_staff"] = True
        extra["is_superuser"] = True
        extra.setdefault("role", Role.ADMIN)
        return self._create_user(email, password, **extra)

    def get_by_natural_key(self, email):
        return self.get(email=clean_email(email))


class User(AbstractUser):
    username = None
    email = models.EmailField(_("email address"), unique=True)
    # Двете нови задължителни полета имат стойност и в самата база (db_default):
    # докато се качва нова версия, старата още прави профили и не ги познава.
    account_kind = models.CharField(
        _("account kind"),
        max_length=8,
        choices=AccountKind.choices,
        default=AccountKind.PERSONAL,
        db_default=AccountKind.PERSONAL,
    )
    # Само подсказка от регистрацията; празно = не е казано.
    role = models.CharField(
        _("role"), max_length=16, choices=Role.choices, default=Role.COUPLE, blank=True
    )
    # Само подсказка: точният вид фирма (ServiceCategory), казан при регистрация
    # на профил за фирма; празно = не е казан. По него сайтът избира вида в „Нова
    # фирма“ и цвета, докато фирма още няма. Не дава права и не решава нищо.
    firm_kind = models.CharField(
        _("kind of firm said at registration"), max_length=16, blank=True, db_default=""
    )
    phone = models.CharField(_("phone"), max_length=32, blank=True)
    country = models.CharField(
        _("country"), max_length=2, blank=True, validators=[validate_country]
    )
    language = models.CharField(_("language"), max_length=8, blank=True)

    # Празно = имейлът още не е потвърден и профилът само разглежда.
    email_verified_at = models.DateTimeField(_("email verified at"), null=True, blank=True)
    # Кога човекът е приел условията и коя редакция (settings.PRIVACY_VERSION).
    terms_accepted_at = models.DateTimeField(_("terms accepted at"), null=True, blank=True)
    privacy_version = models.CharField(
        _("privacy policy version"), max_length=16, blank=True, db_default=""
    )

    # Отговорите за сватбата, пратени с регистрацията: {"wedding": {...},
    # "agreed": "..."} чакат потвърждаването на имейла („agreed“ казва от коя
    # регистрация са), {"saved": true} — сватбата е направена и бележката още не
    # е скрита; {"expired": true} — чакали са твърде дълго и са изтрити, или
    # екипът е казал изобщо да не се пазят. Лични данни: чете и пише ги само
    # accounts/answers.py; в таблото, дневника и писмата не влизат.
    wedding_answers = models.JSONField(
        null=True, blank=True, editable=False, encoder=DjangoJSONEncoder
    )

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    objects = UserManager()

    def save(self, *args, **kwargs):
        self.email = clean_email(self.email)
        update_fields = kwargs.get("update_fields")

        def saved(field):
            return update_fields is None or field in update_fields

        # Паролата и „активен“, както са в базата преди този запис. За нов
        # профил и за запис само на други полета не се пита.
        before = None
        if not self._state.adding and (saved("password") or saved("is_active")):
            stored = type(self)._base_manager.filter(pk=self.pk)
            before = stored.values_list("password", "is_active").first()

        super().save(*args, **kwargs)

        if before is not None:
            old_password, was_active = before
            new_password = saved("password") and old_password != self.password
            switched_off = saved("is_active") and was_active and not self.is_active
            if new_password or switched_off:
                # Нова парола или спрян профил: всички отворени входове спират.
                from .services import logout_everywhere

                logout_everywhere(self)

    def check_password(self, raw_password):
        """Като на Django, но подновеният отпечатък се записва само върху прочетената парола.

        Django записва наново отпечатъка, щом е остарял. Ако междувременно друга
        регистрация е заела профила, това би върнало старата парола върху новата —
        и първият човек би влязъл при данните на втория.
        """
        read = self.password

        def rehash(raw):
            self.set_password(raw)
            # Не е смяна на паролата: правилата за парола не се питат пак.
            self._password = None
            with transaction.atomic():
                stored = type(self)._base_manager.select_for_update().filter(pk=self.pk)
                if stored.values_list("password", flat=True).first() == read:
                    self.save(update_fields=["password"])

        return check_password(raw_password, read, rehash)

    @property
    def is_personal(self) -> bool:
        return self.account_kind == AccountKind.PERSONAL

    @property
    def is_business(self) -> bool:
        return self.account_kind == AccountKind.BUSINESS

    @property
    def email_verified(self) -> bool:
        return self.email_verified_at is not None

    def mark_email_verified(self) -> None:
        """Отбелязва имейла като потвърден. Втори път не сменя нищо."""
        if self.email_verified_at is None:
            self.email_verified_at = timezone.now()
            self.save(update_fields=["email_verified_at"])

    def __str__(self):
        return self.email
