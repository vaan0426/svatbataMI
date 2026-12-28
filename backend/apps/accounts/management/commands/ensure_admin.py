"""Главният администратор от настройките ADMIN_EMAIL и ADMIN_PASSWORD.

    python manage.py ensure_admin

Пуска се при всяко качване на нова версия (build.sh), след миграциите.
- Липсва ли едното от двете — не прави нищо.
- Има ли вече главен администратор с този имейл — не го пипа изобщо (нито
  паролата, нито правата): паролата се сменя от самия човек или от таблото.
- Има ли регистрация с този имейл, която никой не е потвърдил
  (services.is_unclaimed_registration) — тя не е ничий профил: трие се и на
  нейното място се прави главният администратор. Иначе чужд човек, който се е
  регистрирал пръв с този имейл, би попречил администраторът да се появи.
- Има ли истински профил с този имейл, който не е главен администратор —
  командата спира с обяснение и не го пипа.
- Иначе прави профил с потвърден имейл, достъп до таблото и всички права.
Паролата не се показва и не се записва никъде: нито в отговора, нито в
дневниците. Парола, която не минава правилата за пароли, не се приема.
Не се приема и парола с празно място, нов ред или кавички около нея — така
идва, когато е поставена невнимателно, а после с „истинската“ не се влиза и
поправката в настройките не помага (готов администратор не се пипа).
"""

import os

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.db import transaction
from django.utils import timezone
from django.utils.translation import gettext as _

from apps.accounts.models import User, clean_email
from apps.accounts.services import is_unclaimed_registration

EMAIL_VARIABLE = "ADMIN_EMAIL"
PASSWORD_VARIABLE = "ADMIN_PASSWORD"


class Command(BaseCommand):
    help = (
        "Creates the main administrator from ADMIN_EMAIL and ADMIN_PASSWORD when there is "
        "no such account yet. Replaces only an unconfirmed registration with that e-mail."
    )

    def handle(self, *args, **options):
        email = clean_email(os.environ.get(EMAIL_VARIABLE, ""))
        password = os.environ.get(PASSWORD_VARIABLE, "")
        if not email or not password:
            self.stdout.write(
                _("ADMIN_EMAIL or ADMIN_PASSWORD is not set: no administrator was created.")
            )
            return
        try:
            validate_email(email)
        except ValidationError:
            raise CommandError(
                _("ADMIN_EMAIL is not a valid e-mail address: no administrator was created.")
            ) from None

        existing = User.objects.filter(email=email).first()
        if existing is not None and existing.is_superuser:
            self.stdout.write(
                _("The account %(email)s already exists: it was left as it is.")
                % {"email": email}
            )
            return
        if existing is not None and not is_unclaimed_registration(existing):
            raise CommandError(
                _(
                    "The account %(email)s exists but is not the main administrator. It was "
                    "left as it is and no administrator was created. Use another ADMIN_EMAIL, "
                    "or give this account the rights in the admin panel."
                )
                % {"email": email}
            )

        if password != password.strip() or (password[0] == password[-1] and password[0] in "\"'"):
            raise CommandError(
                _(
                    "ADMIN_PASSWORD starts or ends with a space, a new line or a quotation "
                    "mark: no administrator was created. Enter it again without them."
                )
            )
        candidate = User(email=email)
        try:
            validate_password(password, user=candidate)
        except ValidationError as error:
            # Съобщенията на правилата не съдържат самата парола.
            raise CommandError(
                _("ADMIN_PASSWORD does not follow the password rules: %(rules)s")
                % {"rules": " ".join(error.messages)}
            ) from None

        with transaction.atomic():
            if existing is not None:
                # Непотвърдена регистрация на този имейл: не е ничий профил.
                existing.delete()
                self.stdout.write(
                    _(
                        "An unconfirmed registration with %(email)s was removed to make room "
                        "for the main administrator."
                    )
                    % {"email": email}
                )
            User.objects.create_superuser(
                email=email, password=password, email_verified_at=timezone.now()
            )
        self.stdout.write(
            _("The main administrator %(email)s was created.") % {"email": email}
        )
