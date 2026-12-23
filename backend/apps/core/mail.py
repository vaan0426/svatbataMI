"""Писмата на платформата — пращат се само оттук.

    from apps.core import mail

    mail.send("verify_email", "maria@example.com", {"url": "https://…", "hours": 48})

Всяко писмо има два образеца в apps/core/templates/mail/: `<ключ>.subject.txt`
(заглавието) и `<ключ>.body.txt` (текстът). Писмата засега са три — виж
TEMPLATES; ново писмо се добавя там и с двата си образеца.

Какво обещава `send`:
- никога не хвърля грешка към този, който го вика: връща True, ако писмото е
  тръгнало, и False, ако не е;
- за всеки опит оставя ред в core.EmailLog — кое писмо, до кого, тръгнало ли
  е и каква е грешката. Текстът на писмото и връзката в него не се записват.

От заявка на посетител писмото се праща със `send_later`: то тръгва след края
на заявката и тя не го чака. Така бавна пощенска услуга не държи човека, а
времето за отговор не издава дали изобщо е пратено писмо (тоест дали има
профил с този имейл).
"""

import logging
import threading

from django.conf import settings
from django.core.mail import EmailMessage
from django.db import connections, transaction
from django.template.loader import render_to_string
from django.utils import translation

from .models import EmailLog, EmailStatus

logger = logging.getLogger(__name__)

TEMPLATES = ("verify_email", "reset_password", "paid_part_on")

ERROR_MAX_LENGTH = 500
# По-късите стойности (език, брой часове) не са тайна и не се търсят в грешките.
SECRET_MIN_LENGTH = 8


def send(template_key: str, to: str, context: dict | None = None, *, language: str = "") -> bool:
    """Праща писмото `template_key` до `to`. Връща дали е тръгнало.

    `language` е езикът на получателя (User.language); без него писмото е
    на езика на заявката.
    """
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
    # Езикът на заявката се взима сега: в другата нишка него вече го няма.
    language = language or translation.get_language() or ""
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
    known = language in dict(settings.LANGUAGES)
    with translation.override(language if known else translation.get_language()):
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
