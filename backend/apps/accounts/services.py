"""Работата около профила: регистрация, писмата за вход и изход отвсякъде.

Правилата, които важат за всичко тук:
- отговорът към непознат човек е един и същ, има ли такъв имейл или не;
- потвърден профил не се променя от нова регистрация. Регистрация, която още
  никой не е потвърдил, не е ничий профил: следващата регистрация за същия
  имейл я заменя изцяло (парола, вид, имена) — важи последната;
- имейл се потвърждава с връзката от писмото И с паролата на профила, никога
  само с връзката;
- писмата тръгват през apps/core/mail.py, след края на заявката, и никога не
  я спират.
"""

from urllib.parse import urlencode

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from apps.core import mail

from . import answers
from .models import AccountKind, User, clean_email
from .tokens import RESET_PASSWORD, VERIFY_EMAIL, lifetime_hours, make_token

# Страниците на лицевата част, към които водят връзките в писмата.
FRONTEND_PATHS = {
    VERIFY_EMAIL: "/verify-email",
    RESET_PASSWORD: "/reset-password",
}
LETTERS = {
    VERIFY_EMAIL: "verify_email",
    RESET_PASSWORD: "reset_password",
}


def link_for(user, purpose: str) -> str:
    """Връзката за писмото: страница на сайта с ключа в адреса."""
    query = urlencode({"token": make_token(user, purpose)})
    return f"{settings.FRONTEND_URL}{FRONTEND_PATHS[purpose]}?{query}"


def _send_link(user, purpose: str) -> None:
    # Писмото тръгва след края на заявката (mail.send_later): по времето за
    # отговор не личи дали е пратено, тоест дали има такъв профил.
    context = {"url": link_for(user, purpose), "hours": lifetime_hours(purpose)}
    mail.send_later(LETTERS[purpose], user.email, context, language=user.language)


def send_verification(user) -> None:
    """Писмото с връзка за потвърждаване на имейла."""
    _send_link(user, VERIFY_EMAIL)


def send_password_reset(user) -> None:
    """Писмото с връзка за нова парола."""
    _send_link(user, RESET_PASSWORD)


# Каквото човек пише за себе си при регистрация. При заменяне на непотвърдена
# регистрация всяко от тях се записва наново — и празно, ако не е подадено.
PROFILE_DEFAULTS = {
    "account_kind": AccountKind.PERSONAL,
    "role": "",
    "firm_kind": "",
    "first_name": "",
    "last_name": "",
    "phone": "",
    "country": "",
    "language": "",
    # Втора регистрация без отговори маха тези от първата.
    "wedding_answers": None,
}


def is_unclaimed_registration(user) -> bool:
    """Регистрация, която още никой не е потвърдил и към която няма нищо.

    Само такава се заменя от нова регистрация. Не се пипат, дори имейлът им
    да не е потвърден:
    - профил на човек от екипа и спрян профил;
    - профил, който не идва от регистрацията (няма записано съгласие с
      условията): направен от екипа в таблото или заварен отпреди
      потвърждаването на имейла;
    - профил, на който вече има записана сватба, фирма или достъп до чужда
      сватба.
    """
    if user.email_verified or not user.is_active or user.is_staff or user.is_superuser:
        return False
    if user.terms_accepted_at is None:
        return False
    return not (
        user.weddings.exists() or user.businesses.exists() or user.wedding_memberships.exists()
    )


def register(*, email: str, password: str, wedding: dict | None = None, **profile) -> None:
    """Прави нов профил и праща писмото за потвърждаване.

    Не връща нищо нарочно: навън не се казва дали имейлът вече е бил зает.

    - Свободен имейл: нов профил и писмо.
    - Потвърден профил: не се пипа — нито паролата, нито имената — и писмо
      няма. Не се пипа и непотвърден профил, който не е просто чакаща
      регистрация (виж is_unclaimed_registration); той само получава писмото пак.
    - Регистрация, която чака потвърждение: заменя се с новата (парола, вид,
      имена, съгласие) и писмото тръгва пак. Така чужд човек не може да
      „запази“ нечий имейл със своя парола: собственикът на пощата се
      регистрира и потвърждава със своята (виж VerifyEmailSerializer).

    `wedding` са проверени отговори за сватбата. Записват се САМО в профил,
    който тази регистрация прави или заменя — в същия INSERT или UPDATE като
    паролата. В заварен профил не влизат никога.
    """
    email = clean_email(email)
    # Винаги и преди да се търси имейлът: старите отговори се трият без
    # часовник, а работата е еднаква за всеки.
    answers.sweep()
    # Едно и също време за съгласието и за отговорите: по него се познава, че са от
    # тази регистрация (answers.packed).
    now = timezone.now()
    waiting = answers.packed(wedding, now)
    existing = User.objects.filter(email=email).first()
    if existing is None:
        try:
            with transaction.atomic():
                user = User.objects.create_user(
                    email=email,
                    password=password,
                    terms_accepted_at=now,
                    privacy_version=settings.PRIVACY_VERSION,
                    wedding_answers=waiting,
                    **profile,
                )
        except IntegrityError:
            # Двама са записали един и същ имейл в една и съща секунда.
            return
        send_verification(user)
        return
    if is_unclaimed_registration(existing):
        # Между прочитането и записа собственикът може да е потвърдил имейла:
        # редът се заключва и се проверява пак, за да не пипаме потвърден профил.
        with transaction.atomic():
            locked = User.objects.select_for_update().filter(pk=existing.pk).first()
            replaced = locked is not None and is_unclaimed_registration(locked)
            if replaced:
                _replace_registration(
                    locked, password, {**profile, "wedding_answers": waiting}, now
                )
        if replaced:
            send_verification(locked)
            return
        if locked is None:
            make_password(password)
            return
        existing = locked
    # Същата работа, както при нов профил: по времето на отговора да не личи,
    # че имейлът е зает.
    make_password(password)
    if existing.is_active and not existing.email_verified:
        # Непотвърден профил, към който вече има нещо: писмото тръгва пак,
        # но профилът не се пипа.
        send_verification(existing)


def _replace_registration(user, password: str, profile: dict, now) -> None:
    """Новата регистрация заема мястото на старата, непотвърдена.

    Смяната на паролата спира и всички входове, отворени със старата
    (виж User.save). `now` е часът на новото съгласие.
    """
    values = {**PROFILE_DEFAULTS, **profile}
    for name, value in values.items():
        setattr(user, name, value)
    user.set_password(password)
    user.terms_accepted_at = now
    user.privacy_version = settings.PRIVACY_VERSION
    # Срокът за потвърждаване тече от новата регистрация.
    user.date_joined = now
    user.save(
        update_fields=[
            *values,
            "password",
            "terms_accepted_at",
            "privacy_version",
            "date_joined",
        ]
    )


def _is_demo_email(email: str) -> bool:
    # demo.py внася този файл, затова тук внасянето е в самата функция.
    from .demo import is_demo_email

    return is_demo_email(email)


def resend_verification(email: str) -> None:
    """Праща пак писмото за потвърждаване — ако има профил, който го чака.

    До пробните имейли не тръгва нищо (отговорът към човека е същият).
    """
    if _is_demo_email(email):
        return
    user = User.objects.filter(email=clean_email(email), is_active=True).first()
    if user is not None and not user.email_verified:
        send_verification(user)


def request_password_reset(email: str) -> None:
    """Праща писмо за нова парола — ако има такъв действащ профил с парола.

    До пробните имейли не тръгва нищо (отговорът към човека е същият).
    """
    if _is_demo_email(email):
        return
    user = User.objects.filter(email=clean_email(email), is_active=True).first()
    if user is not None and user.has_usable_password():
        send_password_reset(user)


class ChangedMeanwhile(Exception):
    """Профилът е сменен или изтрит, докато се потвърждаваше."""


def confirm_email(user) -> str | None:
    """Потвърждава имейла и прави сватбата от чакащите отговори, в една транзакция.

    `user` е профилът с паролата, която току-що е проверена. Ако междувременно
    друга регистрация е сменила паролата или съгласието (а с тях и отговорите) —
    ChangedMeanwhile. Връща каквото answers.make_wedding.
    """
    with transaction.atomic():
        locked = User.objects.select_for_update().filter(pk=user.pk).first()
        if (
            locked is None
            or locked.password != user.password
            or locked.terms_accepted_at != user.terms_accepted_at
        ):
            raise ChangedMeanwhile
        if locked.email_verified:
            return None
        locked.mark_email_verified()
        return answers.make_wedding(locked)


def set_new_password(user, password: str) -> str | None:
    """Сменя паролата след връзка от писмо.

    `user` е профилът, за който ключът от писмото току-що е проверен. Редът се
    заключва и се чете наново (както в register и confirm_email): ако междувременно
    паролата е сменена (друга регистрация, друга нова парола), връзката вече не
    важи — ChangedMeanwhile. Имейл, потвърден междувременно, е потвърден: от
    отговорите му може вече да има сватба и те не се пипат.

    Който е отворил връзката, чете пощата на този имейл — затова имейлът се
    брои и за потвърден. Смяната на паролата спира всички отворени входове
    (виж User.save).

    Тук не се пита паролата от регистрацията, затова чакащите отговори за
    сватба на непотвърден профил се изхвърлят: иначе чужд човек би „подхвърлил“
    сватба на собственика на пощата. Тогава връща „expired“, както потвърждаването
    (confirm_email): „Проверете пощата“ е обещала, че ще чуе, ако вече ги няма.
    None — няма какво да се казва (и за отговори от чужда регистрация).
    """
    read = user.password
    # Отпечатъкът се смята преди заключването: малката база (SQLite) спира другите
    # записи за цялата операция.
    user.set_password(password)
    with transaction.atomic():
        locked = User.objects.select_for_update().filter(pk=user.pk).first()
        if locked is None or not locked.is_active or locked.password != read:
            raise ChangedMeanwhile
        locked.password = user.password
        # Написаната парола: от нея Django казва на правилата за пароли, че е сменена.
        locked._password = user._password
        fields = ["password"]
        outcome = None
        if not locked.email_verified:
            # Имейлът се потвърждава тук, затова отметка не остава: друга стъпка няма да я каже.
            if locked.is_personal and answers.discarded(locked):
                outcome = "expired"
            locked.email_verified_at = timezone.now()
            locked.wedding_answers = None
            fields += ["email_verified_at", "wedding_answers"]
        locked.save(update_fields=fields)
    return outcome


def logout_everywhere(user) -> int:
    """Отказва всички издадени дълги ключове за вход на човека. Връща колко са.

    Късите ключове (до 30 минути) не се пазят никъде и не могат да бъдат
    отказани един по един; след смяна на паролата спират и те
    (SIMPLE_JWT["CHECK_REVOKE_TOKEN"]).
    """
    alive = OutstandingToken.objects.filter(
        user=user, expires_at__gt=timezone.now(), blacklistedtoken__isnull=True
    )
    refused = BlacklistedToken.objects.bulk_create(
        [BlacklistedToken(token=token) for token in alive], ignore_conflicts=True
    )
    return len(refused)
