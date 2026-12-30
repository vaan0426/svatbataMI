"""Писмата на платформата — пращат се само оттук.

    from apps.core import mail

    mail.send("verify_email", "maria@example.com", {"url": "https://…", "hours": 48})

Всяко писмо има два образеца в apps/core/templates/mail/: `<ключ>.subject.txt`
(заглавието) и `<ключ>.body.txt` (текстът). Кои писма има — виж TEMPLATES;
ново писмо се добавя там и с двата си образеца.

Какво обещава `send`:
- никога не хвърля грешка към този, който го вика: връща True, ако писмото е
  тръгнало, и False, ако не е;
- за всеки опит оставя ред в core.EmailLog — кое писмо, до кого, тръгнало ли
  е и каква е грешката. Текстът на писмото и връзката в него не се записват.

Езикът на писмото е езикът на получателя (User.language): английски само
при „en“; при „bg“, празно или непознато — езикът на сайта (LANGUAGE_CODE,
български). Преводите са в backend/locale.

До домейна на пробните профили (SAMPLE_DOMAIN) не се пише: такова писмо не
тръгва, не чака ред и не оставя следа в дневника. Там няма кой да го прочете, а
грешните адреси развалят името на подателя.

`can_send()` казва дали сървърът изобщо може да праща писма (GET /api/status/).

От заявка на посетител писмото се праща със `send_later`: то тръгва след края
на заявката и тя не го чака. Така бавна пощенска услуга не държи човека, а
времето за отговор не издава дали изобщо е пратено писмо (тоест дали има
профил с този имейл).
"""

import logging
import threading

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.mail import EmailMessage
from django.core.mail.message import sanitize_address
from django.core.validators import validate_email
from django.db import connections, transaction
from django.template.loader import render_to_string
from django.utils import translation

from .models import EmailLog, EmailStatus

logger = logging.getLogger(__name__)

TEMPLATES = (
    "verify_email",
    "reset_password",
    "paid_part_on",
    # Решенията на екипа за страницата на фирма (apps/directory/approval.py).
    "firm_approved",
    "firm_returned",
    "firm_hidden",
    # Решенията за ново име, град или адрес на одобрена фирма.
    "firm_change_approved",
    "firm_change_returned",
    # Сигналите (apps/core/reports.py): получен, решен — до подалия и до фирмата.
    "report_received",
    "report_decision",
    "report_decision_firm",
    # Запитванията и офертите (apps/inquiries/letters.py).
    "inquiry_new",
    "offer_new",
    "offer_decided",
    "business_decision",
    # Сделките (apps/deals/letters.py): двойката и фирмата.
    "deal_new",
    "deal_cancelled",
    "deal_cancelled_firm",
    # Отбелязана сума чака потвърждението на другата страна.
    "deal_mark",
    "deal_mark_firm",
    # Поканата към другия от двойката и „поканата ви е приета“ (apps/weddings/partner.py).
    "partner_invitation",
    "partner_joined",
)

# Пощенски услуги, които не пращат писма до никого: показват ги в прозореца,
# пазят ги във файл или ги изхвърлят.
NOT_SENDING_BACKENDS = frozenset(
    {
        "django.core.mail.backends.console.EmailBackend",
        "django.core.mail.backends.filebased.EmailBackend",
        "django.core.mail.backends.dummy.EmailBackend",
    }
)
SMTP_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
# Домейнът на резервния подател от настройките: от него писмо не стига до никого.
NO_SENDER_DOMAIN = "localhost"

# Домейнът само за пробните профили (apps/accounts/demo.py).
SAMPLE_DOMAIN = "svatbatami.example"

ERROR_MAX_LENGTH = 500
# По-късите стойности (език, брой часове) не са тайна и не се търсят в грешките.
SECRET_MIN_LENGTH = 8


def can_send() -> bool:
    """Може ли сървърът наистина да праща писма.

    Не може при услуга, която не праща до никого (на компютъра писмата само се
    показват в прозореца), и при SMTP, на който липсва нещо от нужното:
    адресът на пощенската услуга (EMAIL_HOST), името и ключът за вход в нея
    (EMAIL_HOST_USER, EMAIL_HOST_PASSWORD) и истински подател
    (DEFAULT_FROM_EMAIL — виж has_real_sender). Така адресът на услугата може
    да се въведе предварително, без сайтът да обещава писма, които няма да
    тръгнат. При пробите писмата остават в паметта — там се броят за пратени.
    """
    backend = settings.EMAIL_BACKEND
    if backend in NOT_SENDING_BACKENDS:
        return False
    if backend == SMTP_BACKEND:
        needed = (settings.EMAIL_HOST, settings.EMAIL_HOST_USER, settings.EMAIL_HOST_PASSWORD)
        if not all((value or "").strip() for value in needed):
            return False
        return has_real_sender()
    return True


def has_real_sender() -> bool:
    """Истински адрес ли е подателят (DEFAULT_FROM_EMAIL): „име@домейн.нещо“,
    сам или като „Име <адрес>“, на един ред. Резервният подател на „localhost“
    и стойност без адрес не са — с тях писмата не тръгват или не стигат."""
    sender = (settings.DEFAULT_FROM_EMAIL or "").strip()
    if "\n" in sender or "\r" in sender:
        return False
    try:
        # Както го чете самата поща при пращане: име със запетая или двоеточие
        # извън кавички например проваля всяко писмо.
        sanitize_address(sender, settings.DEFAULT_CHARSET)
    except Exception:
        # Каквато и да е грешката — с този подател писмо няма да тръгне.
        return False
    if "<" in sender or ">" in sender:
        # „Име <адрес>“: точно една двойка скоби и нищо след тях.
        if sender.count("<") != 1 or sender.count(">") != 1 or not sender.endswith(">"):
            return False
        sender = sender[sender.index("<") + 1 : -1]
    try:
        validate_email(sender)
    except ValidationError:
        return False
    return sender.rpartition("@")[2].lower() != NO_SENDER_DOMAIN


def is_sample_address(to: str) -> bool:
    """Адрес на пробен профил ли е (каквито и да са буквите)."""
    return str(to or "").strip().rpartition("@")[2].lower() == SAMPLE_DOMAIN


def letter_language(language: str) -> str:
    """Езикът, на който излиза писмото: този на получателя, ако е познат; иначе
    езикът на сайта (LANGUAGE_CODE)."""
    return language if language in dict(settings.LANGUAGES) else settings.LANGUAGE_CODE


def send(template_key: str, to: str, context: dict | None = None, *, language: str = "") -> bool:
    """Праща писмото `template_key` до `to`. Връща дали е тръгнало.

    `language` е езикът на получателя (User.language); без него или с
    непознат език писмото е на езика на сайта (виж letter_language).
    """
    if is_sample_address(to):
        return False
    if template_key not in TEMPLATES:
        return _record(template_key, to, EmailStatus.FAILED, "unknown template")
    context = dict(context or {})
    try:
        subject, body = _render(template_key, context, language)
    except Exception as error:
        # Само видът на грешката: описанието ѝ може да повтори данните на
        # писмото, а там е връзката.
        return _record(template_key, to, EmailStatus.FAILED, f"render: {type(error).__name__}")
    try:
        accepted = EmailMessage(subject, body, to=[to]).send()
    except Exception as error:
        reason = _without_secrets(f"send: {type(error).__name__}: {error}", context)
        return _record(template_key, to, EmailStatus.FAILED, reason)
    if not accepted:
        # Без получател пощата мълчаливо не праща нищо.
        return _record(template_key, to, EmailStatus.FAILED, "send: nothing was sent")
    return _record(template_key, to, EmailStatus.SENT)


def send_later(
    template_key: str, to: str, context: dict | None = None, *, language: str = ""
) -> None:
    """Праща писмото, без заявката да го чака. Не връща нищо.

    Писмото тръгва в отделна нишка, след като текущата операция към базата
    приключи успешно (ако бъде отказана, писмо няма). Дали е тръгнало, се
    вижда в core.EmailLog. При пробите (MAIL_IN_BACKGROUND = False) тръгва
    веднага, на място.
    """
    if is_sample_address(to):
        return
    # Езикът се решава сега, по получателя — не по езика на заявката.
    language = letter_language(language)
    context = dict(context or {})
    if not settings.MAIL_IN_BACKGROUND:
        send(template_key, to, context, language=language)
        return
    transaction.on_commit(lambda: _start(template_key, to, context, language))


def _start(template_key: str, to: str, context: dict, language: str) -> None:
    threading.Thread(
        target=_send_and_close,
        args=(template_key, to, context, language),
        name=f"mail-{template_key}",
    ).start()


def _send_and_close(template_key: str, to: str, context: dict, language: str) -> None:
    try:
        send(template_key, to, context, language=language)
    except Exception:
        # `send` не хвърля; това е само за да не умре нишката без следа.
        logger.exception("Писмото %s не можа да се прати извън заявката.", template_key)
    finally:
        # Нишката си е отворила своя връзка към базата за дневника — затваря я.
        connections.close_all()


def _without_secrets(text: str, context: dict) -> str:
    """Грешките на пощата носят отговора на пощенската услуга, не писмото. За
    всеки случай от тях се маха всичко, което е подадено за самото писмо."""
    for value in context.values():
        if isinstance(value, str) and len(value) >= SECRET_MIN_LENGTH:
            text = text.replace(value, "[…]")
    return text


def _render(template_key: str, context: dict, language: str) -> tuple[str, str]:
    with translation.override(letter_language(language)):
        subject = render_to_string(f"mail/{template_key}.subject.txt", context)
        body = render_to_string(f"mail/{template_key}.body.txt", context)
    # Заглавието е един ред, каквото и да има в образеца.
    return " ".join(subject.split()), body.strip() + "\n"


def _record(template_key: str, to: str, status: str, error: str = "") -> bool:
    sent = status == EmailStatus.SENT
    if not sent:
        logger.warning("Писмото %s не тръгна: %s", template_key, error[:ERROR_MAX_LENGTH])
    try:
        # В своя малка операция: ако записът не успее, не разваля работата на
        # този, който праща писмото.
        with transaction.atomic():
            EmailLog.objects.create(
                template_key=str(template_key)[:40],
                recipient=str(to)[:254],
                status=status,
                error=error[:ERROR_MAX_LENGTH],
            )
    except Exception:
        logger.exception("Писмото %s не можа да се запише в дневника.", template_key)
    return sent
