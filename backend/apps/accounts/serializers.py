from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ObjectDoesNotExist
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.serializers import TokenRefreshSerializer

from apps.core.models import validate_country
from apps.directory.views import shown_kinds

from .demo import is_demo_email
from .models import AccountKind, Role, User, clean_email, hint_fits_kind
from .tokens import RESET_PASSWORD, VERIFY_EMAIL, BadToken, read_token

# Подсказките, които човек може да даде при регистрация. Администратор не се
# става с регистрация — прави го само екипът.
HINT_ROLES = [choice for choice in Role.choices if choice[0] != Role.ADMIN]

# Подсказка според точния вид фирма; всеки друг вид е доставчик.
HINT_OF_FIRM_KIND = {"venue": Role.VENUE, "agency": Role.AGENCY}

# Кодове, не изречения: думите са в сайта (FIELD_CODE_KEYS в src/i18n/errors.ts).
FIRM_KIND_BUSINESS_ONLY = "firm_kind_business_only"
FIRM_KIND_NOT_OFFERED = "firm_kind_not_offered"

BAD_LINK = _("This link is not valid any more. Ask for a new one.")
WRONG_PASSWORD = _(
    "This is not the password this account was registered with. "
    "Register again or ask for a new password."
)
# Отказите за отговорите са кодове, не изречения: думите са на сайта, а
# написаното от човека не се връща.
ANSWERS_REFUSED = "wedding_answers_refused"
ANSWERS_PERSONAL_ONLY = "wedding_answers_personal_only"
RESERVED_EMAIL = _("This e-mail address cannot be used for an account. Use your own e-mail.")


class DemoTokenSerializer(serializers.Serializer):
    """Кой пробен профил: на двойката (както винаги) или на ресторанта."""

    profile = serializers.ChoiceField(choices=("couple", "venue"), default="couple")


class CleanEmailField(serializers.EmailField):
    """Имейл, изчистен както се пази (clean_email), преди да се провери.

    Малките букви може да са по-дълги от написаното („İ“ става два знака): границата
    от 254 знака и видът на имейла се съдят по това, което ще влезе в базата.
    """

    def __init__(self, **kwargs):
        kwargs.setdefault("max_length", 254)
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        return clean_email(super().to_internal_value(data))


def check_password_rules(password: str, user) -> None:
    """Правилата за парола от настройките; грешките излизат при полето password."""
    try:
        validate_password(password, user=user)
    except DjangoValidationError as error:
        raise serializers.ValidationError({"password": error.messages}) from error


class RegisterSerializer(serializers.Serializer):
    """Нов профил. Приема се само изброеното тук: никой не си дава сам
    администратор, достъп до таблото или потвърден имейл."""

    email = CleanEmailField()
    password = serializers.CharField(
        write_only=True, max_length=128, trim_whitespace=False, style={"input_type": "password"}
    )
    # Видът се казва изрично — личен или служебен. Не се извежда от подсказката.
    account_kind = serializers.ChoiceField(choices=AccountKind.choices)
    # Само подсказка за първия екран; не решава нищо.
    role = serializers.ChoiceField(choices=HINT_ROLES, required=False)
    # Точният вид фирма — също само подсказка, само за профил за фирма.
    firm_kind = serializers.CharField(required=False, allow_blank=True)
    first_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=32, required=False, allow_blank=True)
    country = serializers.CharField(
        max_length=2, required=False, allow_blank=True, validators=[validate_country]
    )
    language = serializers.CharField(max_length=8, required=False, allow_blank=True)
    accept_terms = serializers.BooleanField(write_only=True)
    # Отговорите на въпросите за сватбата — по желание.
    wedding = serializers.DictField(
        required=False,
        allow_null=True,
        write_only=True,
        error_messages={"not_a_dict": ANSWERS_REFUSED},
    )

    def validate_wedding(self, value):
        # Преди да се търси имейлът: отказът е еднакъв за свободен и за зает.
        if value is None:
            return None
        from apps.weddings import from_answers

        try:
            return from_answers.cleaned(value)
        except serializers.ValidationError:
            raise serializers.ValidationError(ANSWERS_REFUSED) from None

    def validate_email(self, value):
        # Тук нарочно не се проверява дали имейлът е зает: отговорът е един и
        # същ и в двата случая (виж services.register).
        if is_demo_email(value):
            # Домейнът е запазен за пробните профили (apps/accounts/demo.py).
            raise serializers.ValidationError(RESERVED_EMAIL)
        return value

    def validate_accept_terms(self, value):
        if not value:
            raise serializers.ValidationError(
                _("You need to accept the terms and the privacy policy to create an account.")
            )
        return value

    def validate(self, attrs):
        role = attrs.get("role")
        kind = attrs["account_kind"]
        if kind != AccountKind.PERSONAL and attrs.get("wedding") is not None:
            raise serializers.ValidationError({"wedding": [ANSWERS_PERSONAL_ONLY]})
        if role is not None and not hint_fits_kind(role, kind):
            raise serializers.ValidationError(
                {"role": _("This does not match the kind of account you chose.")}
            )
        firm_kind = attrs.get("firm_kind", "")
        if firm_kind:
            if kind != AccountKind.BUSINESS:
                raise serializers.ValidationError({"firm_kind": [FIRM_KIND_BUSINESS_ONLY]})
            # Същото правило, по което „Нова фирма“ приема вид (NewFirmSerializer).
            if firm_kind not in shown_kinds():
                raise serializers.ValidationError({"firm_kind": [FIRM_KIND_NOT_OFFERED]})
            # Казаният вид тежи повече от общата подсказка.
            role = HINT_OF_FIRM_KIND.get(firm_kind, Role.VENDOR)
        attrs["firm_kind"] = firm_kind
        if role is None:
            role = Role.COUPLE if kind == AccountKind.PERSONAL else ""
        attrs["role"] = role
        attrs.pop("accept_terms")

        # Правилата за парола се проверяват спрямо написаното в заявката, не
        # спрямо базата — така отговорът не издава нищо за чужд профил.
        names = {name: attrs.get(name, "") for name in ("email", "first_name", "last_name")}
        check_password_rules(attrs["password"], User(**names))
        return attrs


class ProfileSerializer(serializers.ModelSerializer):
    """Собственият профил: променят се само имената, телефонът, държавата и езикът."""

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "account_kind",
            "role",
            "firm_kind",
            "first_name",
            "last_name",
            "phone",
            "country",
            "language",
        ]
        read_only_fields = ["id", "email", "account_kind", "role", "firm_kind"]

    def update(self, instance, validated_data):
        # Записват се само подадените полета: промяна на името не връща
        # обратно парола, сменена междувременно от друго устройство.
        for name, value in validated_data.items():
            setattr(instance, name, value)
        instance.save(update_fields=list(validated_data))
        return instance


class EmailSerializer(serializers.Serializer):
    email = CleanEmailField()


class TokenSerializer(serializers.Serializer):
    """Ключът от връзка в писмо. След проверката човекът е в `self.user`."""

    purpose = None
    token = serializers.CharField(max_length=512)

    def validate_token(self, value):
        try:
            self.user = read_token(value, self.purpose)
        except BadToken:
            raise serializers.ValidationError(BAD_LINK, code="invalid_token") from None
        return value


class VerifyEmailSerializer(TokenSerializer):
    """Потвърждаване на имейла: ключът от писмото и паролата на профила.

    Само връзката не стига. Писмото стига до пощата и когато регистрацията е
    направена от чужд човек с негова парола; ако връзката потвърждаваше сама,
    собственикът на пощата би потвърдил профил, в който влиза другият.
    С паролата потвърждава само този, който е направил регистрацията и чете
    пощата. Който не я знае, се регистрира отново или иска нова парола.
    """

    purpose = VERIFY_EMAIL
    password = serializers.CharField(
        write_only=True, max_length=128, trim_whitespace=False, style={"input_type": "password"}
    )

    def validate(self, attrs):
        if not self.user.check_password(attrs["password"]):
            raise serializers.ValidationError(
                {"password": WRONG_PASSWORD}, code="wrong_password"
            )
        return attrs


class PasswordResetConfirmSerializer(TokenSerializer):
    purpose = RESET_PASSWORD
    password = serializers.CharField(
        write_only=True, max_length=128, trim_whitespace=False, style={"input_type": "password"}
    )

    def validate(self, attrs):
        check_password_rules(attrs["password"], self.user)
        return attrs


class RefreshSerializer(TokenRefreshSerializer):
    """Подновяване на входа. Ключ на изтрит профил е просто невалиден ключ
    (отговор 401), а не грешка на сървъра."""

    def validate(self, attrs):
        try:
            return super().validate(attrs)
        except ObjectDoesNotExist:
            raise AuthenticationFailed(
                self.error_messages["no_active_account"], "no_active_account"
            ) from None
