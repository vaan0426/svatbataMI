"""Настройки на сървърната част на svatbataMI.

Всичко, което се различава между компютъра и сървъра (тайни, адреси, база
данни), идва от средата: файл backend/.env на компютъра и настройките на
услугата в Render на сървъра.
"""

import os
import sys
from datetime import timedelta
from pathlib import Path
from urllib.parse import quote, urlsplit

import dj_database_url
from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def env_bool(name: str, default: bool = False) -> bool:
    # Празна стойност („ИМЕ=“ без нищо след равното) е все едно липсва.
    value = os.environ.get(name, "").strip().lower()
    return value in {"1", "true", "yes", "on"} if value else default


def env_list(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in os.environ.get(name, default).split(",") if item.strip()]


def env_int(name: str, default: int) -> int:
    """Цяло число от средата; празно или сгрешено е все едно липсва."""
    value = os.environ.get(name, "").strip()
    return int(value) if value.isdigit() else default


def without_quotes(value: str) -> str:
    """Стойността без празното място около нея и без кавичките, в които е сложена."""
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
        value = value[1:-1].strip()
    return value


def env_text(name: str, default: str = "") -> str:
    """Текст от средата, както човек го е имал предвид. Стойност, поставена на
    ръка в настройките на Render, често идва с празно място или нов ред накрая
    или в кавички — тук те се махат, за да не се чудим защо един верен ключ не
    работи."""
    return without_quotes(os.environ.get(name, "")) or default


def env_database_url(name: str = "DATABASE_URL") -> str:
    """Връзката към базата. Neon я показва и като команда — psql 'postgresql://…';
    поставена така, от нея се взема само връзката. Нещо, което не е връзка към
    PostgreSQL, спира качването с ясно обяснение (без самата стойност — в нея е
    паролата) и на живо остава предишната версия."""
    value = env_text(name)
    if not value:
        return ""
    if value.lower().split()[0] == "psql":
        value = without_quotes(value[4:])
    looks_right = value.lower().startswith(("postgresql://", "postgres://"))
    if not looks_right or any(sign.isspace() for sign in value):
        raise ImproperlyConfigured(
            f"{name} не е връзка към база. Трябва да започва с postgresql:// и да е на един "
            "ред, без празни места — в Neon: Connect -> Connection string -> Copy. "
            "Стойността не се показва тук, защото в нея е паролата."
        )
    return value


def env_path(name: str, default: str) -> str:
    """Част от адрес във вида „нещо/“ — без наклонена черта отпред и с една отзад."""
    value = os.environ.get(name, "").strip().strip("/")
    return f"{value}/" if value else default


def env_geocoder(debug: bool) -> str:
    """Коя услуга намира мястото на фирма по адреса ѝ: „nominatim“ или „off“.

    Без настройка е включена на сървъра и изключена на компютъра (DEBUG).
    Непозната стойност спира качването с обяснение, вместо мълчаливо да
    изключи или включи търсенето.
    """
    value = env_text("GEOCODER", "off" if debug else "nominatim").lower()
    if value not in {"nominatim", "off"}:
        raise ImproperlyConfigured(
            f"GEOCODER трябва да е nominatim или off, а е „{value}“. Празно = nominatim на "
            "сървъра и off на компютъра (DEBUG=true)."
        )
    return value


def env_geocoder_url() -> str:
    """Адресът на услугата за адреси; само https, защото по него пътуват адреси на фирми."""
    value = env_text("GEOCODER_URL", "https://nominatim.openstreetmap.org").rstrip("/")
    if not value.lower().startswith("https://") or any(sign.isspace() for sign in value):
        raise ImproperlyConfigured(
            "GEOCODER_URL не е адрес на услуга. Трябва да започва с https:// и да е без "
            "празни места, например https://nominatim.openstreetmap.org"
        )
    return value


def ascii_address(url: str) -> str:
    """Адрес на сайт с кирилица („сватбатами.бг“) в латинския му вид (punycode)."""
    if url.isascii():
        return url
    parts = urlsplit(url)
    host, colon, port = parts.netloc.partition(":")
    try:
        host = host.encode("idna").decode("ascii")
    except UnicodeError:
        return url
    return parts._replace(
        netloc=f"{host}{colon}{port}", path=quote(parts.path, safe="/%")
    ).geturl()


def env_geocoder_user_agent(site_url: str) -> str:
    """Как сървърът се представя пред услугата за адреси.

    Отива в заглавка на заявка, а тя носи само латински знаци на един ред.
    Друго би проваляло всяко търсене, затова спира качването с обяснение.
    """
    value = env_text("GEOCODER_USER_AGENT", f"svatbataMI/1.0 (+{ascii_address(site_url)})")
    if not all(" " <= sign <= "~" for sign in value):
        raise ImproperlyConfigured(
            "GEOCODER_USER_AGENT може да съдържа само латински букви, цифри и знаци на "
            "един ред, без кирилица, например svatbataMI/1.0 (+https://svatbatami.example). "
            "Ако не е зададен, се сглобява от FRONTEND_URL."
        )
    return value


DEBUG = env_bool("DEBUG", False)
TESTING = len(sys.argv) > 1 and sys.argv[1] == "test"

SECRET_KEY = os.environ.get("SECRET_KEY", "")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured(
            "SECRET_KEY липсва. Задайте го в средата на сървъра или в backend/.env."
        )
    SECRET_KEY = "samo-za-probi-na-kompyutara-ne-e-tayna-0123456789"

ALLOWED_HOSTS = env_list("ALLOWED_HOSTS", "localhost,127.0.0.1")
RENDER_HOST = os.environ.get("RENDER_EXTERNAL_HOSTNAME", "")
if RENDER_HOST:
    ALLOWED_HOSTS.append(RENDER_HOST)

# Адресите на лицевата част (Vercel), които имат право да викат сървъра.
FRONTEND_ORIGINS = env_list("FRONTEND_ORIGINS", "http://localhost:3000")
CORS_ALLOWED_ORIGINS = FRONTEND_ORIGINS
# За пробните адреси, които Vercel прави за всяка промяна.
CORS_ALLOWED_ORIGIN_REGEXES = env_list("FRONTEND_ORIGIN_REGEXES")
CSRF_TRUSTED_ORIGINS = FRONTEND_ORIGINS + ([f"https://{RENDER_HOST}"] if RENDER_HOST else [])

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "whitenoise.runserver_nostatic",
    "django.contrib.staticfiles",
    "rest_framework",
    # Списъкът с издадените и с отказаните ключове за вход (за „изход отвсякъде“).
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "apps.core",
    "apps.accounts",
    "apps.directory",
    "apps.venues",
    "apps.weddings",
    "apps.guests",
    "apps.inquiries",
    "apps.deals",
    "apps.budget",
    "apps.plans",
    "apps.favourites",
]

MIDDLEWARE = [
    "apps.core.middleware.HealthCheckMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    # Брои опитите за вход в таблото на екипа („admin_login“ по-долу).
    "apps.core.middleware.AdminLoginGuardMiddleware",
    "django.middleware.locale.LocaleMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

# Адресът на таблото за екипа. На сървъра се задава друг, труден за отгатване
# (ADMIN_PATH в настройките на Render), за да не го налучкват чужди хора.
# Без него е admin/. При пробите е винаги admin/, каквото и да пише в .env.
ADMIN_PATH = "admin/" if TESTING else env_path("ADMIN_PATH", "admin/")

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# База данни: Neon (PostgreSQL) на сървъра; без DATABASE_URL — малка местна
# база за проби на компютъра.
DATABASE_URL = env_database_url()
if DATABASE_URL:
    DATABASES = {
        "default": dj_database_url.parse(DATABASE_URL, conn_max_age=600, conn_health_checks=True)
    }
    # Нужно е, когато връзката минава през събирателя на връзки на Neon.
    DATABASES["default"]["DISABLE_SERVER_SIDE_CURSORS"] = True
else:
    DATABASES = {
        "default": {"ENGINE": "django.db.backends.sqlite3", "NAME": BASE_DIR / "db.sqlite3"}
    }
    # Всяка операция (atomic) заключва за запис още в началото си и чуждият
    # запис я изчаква. Иначе SQLite отказва веднага с „database is locked“ на
    # операция, която е чела и тръгва да пише, докато друга връзка пише —
    # например нишката, търсеща мястото на фирма (apps/directory/places.py).
    DATABASES["default"]["OPTIONS"] = {"transaction_mode": "IMMEDIATE"}

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

if TESTING:
    # Истинското пазене на пароли е нарочно бавно; при пробите то само би ги бавило.
    PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

# През колко посредника (proxy) на хостинга минава всяка заявка, преди да
# стигне до сървъра. По това число се намира истинският адрес на посетителя за
# броенето на опитите: взима се толкова назад от края на X-Forwarded-For,
# колкото посредници има — това го пишат те, а не посетителят. Началото на
# същия ред идва от самия посетител и не се брои за нищо: иначе всеки би
# изключил броенето, като си измисля нов адрес за всяка заявка.
# По подразбиране 1 — последният адрес, който е записал най-близкият посредник;
# той не може да бъде подправен. Ако на сървъра посредниците са повече,
# числото се задава в Render (NUM_PROXIES), след като се види какво пристига.
# 0 = не се гледа X-Forwarded-For изобщо (сървър без посредник пред него).
# При пробите е винаги 1, каквото и да пише в .env.
NUM_PROXIES = 1 if TESTING else env_int("NUM_PROXIES", 1)

# Ключът, с който сървърът на сайта (Next.js във Vercel) се представя тук.
# Всички заявки на посетителите минават през него, затова без ключа всички
# биха делили един брояч на опитите — този на адреса на сайта. Само заявка с
# този ключ (заглавка X-Frontend-Key) може да каже чий е опитът (X-Client-IP);
# без ключа или с грешен ключ се брои както досега. Празно = никой не е
# доверен. Решава apps/core/throttling.py. При пробите е винаги празно.
FRONTEND_PROXY_KEY = "" if TESTING else os.environ.get("FRONTEND_PROXY_KEY", "").strip()

# Пробните данни: примерни фирми и пробна двойка за разглеждане на сайта
# (командата seed_demo и входът „с пробен профил“, POST /api/auth/demo-token/).
# По подразбиране са изключени. При пробите е винаги изключено.
DEMO_DATA = False if TESTING else env_bool("DEMO_DATA", False)

REST_FRAMEWORK = {
    "NUM_PROXIES": NUM_PROXIES,
    # Входът с ключ (JWT). Същият клас пази и пробния профил: влезлият с него
    # само гледа (apps/accounts/authentication.py).
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "apps.accounts.authentication.DemoAwareJWTAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    # JSON, който не пада, когато грешката повтаря непълен знак от заявката.
    "DEFAULT_RENDERER_CLASSES": ["apps.core.renderers.JSONRenderer"],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
    # Ограничение на броя заявки в минута; при пробите е изключено. Броячите
    # са от apps/core/throttling.py — единственото място, което решава кой е
    # посетителят.
    "DEFAULT_THROTTLE_CLASSES": []
    if TESTING
    else [
        "apps.core.throttling.AnonRateThrottle",
        "apps.core.throttling.UserRateThrottle",
        "apps.core.throttling.WebsiteRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "60/min",
        "user": "240/min",
        # Общите заявки на сървъра на сайта: с верния ключ, но без X-Client-IP
        # (търсене, фирма, градове, които сайтът пази за всички посетители).
        # Броят се отделно от anon и user, с висока граница — иначе един
        # посетител с много различни търсения би спрял търсачката за всички.
        "website": "3000/min",
        # Защита на входа: опитите от един адрес са броени. auth_token пази
        # входа; auth_register — регистрацията, „забравена парола“ и
        # повторното писмо за потвърждение (трите делят един брояч).
        # При пробите са изключени; една проба ги включва нарочно.
        "auth_token": None if TESTING else "10/min",
        "auth_register": None if TESTING else "20/hour",
        # Входът в таблото на екипа: същото броене, отделен брояч
        # (apps.core.middleware.AdminLoginGuardMiddleware).
        "admin_login": None if TESTING else "10/min",
        # Сигналите (POST /api/reports/): адресът е отворен и за гости, а всеки
        # сигнал праща писмо — затова са броени по посетител.
        "report": None if TESTING else "10/hour",
        # Поканата към другия от двойката: гледане и приемане на връзката и
        # изпращане (то праща писмо до адрес, написан от човек).
        "partner_look": None if TESTING else "60/min",
        "partner_accept": None if TESTING else "10/min",
        "partner_invite": None if TESTING else "20/hour",
    },
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=30),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=14),
    # Всяко подновяване дава нов дълъг ключ и отказва стария: откраднат ключ
    # не може да се ползва втори път.
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    # След смяна на паролата спират веднага и късите ключове, издадени преди нея.
    "CHECK_REVOKE_TOKEN": True,
}

# Езици и време. Времето се пази в UTC, защото платформата е за много държави.
LANGUAGE_CODE = "bg"
LANGUAGES = [("bg", "Български"), ("en", "English")]
TIME_ZONE = "UTC"
USE_I18N = True
# Преводите на проекта (засега само писмата на български): backend/locale.
LOCALE_PATHS = [BASE_DIR / "locale"]
USE_TZ = True

# Стойности по подразбиране за нова сватба и нова фирма.
DEFAULT_COUNTRY = "BG"
DEFAULT_CURRENCY = "EUR"

# По кой часовник се смята „денят на сватбата“ във всяка държава. За държава,
# която липсва тук, важи TIME_ZONE.
COUNTRY_TIME_ZONES = {"BG": "Europe/Sofia"}

# Писма. На компютъра излизат в прозореца на сървъра, при пробите остават в
# паметта, а на сървъра се пращат през пощенската услуга от средата (EMAIL_*).
# Пращат се само през apps/core/mail.py.
if TESTING:
    EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
elif DEBUG:
    EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
else:
    EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
# С env_text: празно място, нов ред или кавички около поставена стойност не
# стигат до пощенската услуга (иначе тя отказва входа с верен ключ).
EMAIL_HOST = env_text("EMAIL_HOST")
EMAIL_PORT = int(env_text("EMAIL_PORT") or 587)
EMAIL_HOST_USER = env_text("EMAIL_HOST_USER")
EMAIL_HOST_PASSWORD = env_text("EMAIL_HOST_PASSWORD")
EMAIL_USE_SSL = env_bool("EMAIL_USE_SSL", False)
EMAIL_USE_TLS = env_bool("EMAIL_USE_TLS", not EMAIL_USE_SSL)
# Пощенска услуга, която не отговаря, не бива да държи човека да чака.
EMAIL_TIMEOUT = 10
# Писмата тръгват след края на заявката, без тя да ги чака (mail.send_later):
# така времето за отговор не издава дали е пратено писмо, тоест дали има
# такъв профил. При пробите тръгват веднага, за да се виждат на място.
MAIL_IN_BACKGROUND = not TESTING
# Подателят на писмата. Само адрес (hello@example.com) получава отпред името
# на сайта, за да не идва писмото от гол адрес.
DEFAULT_FROM_EMAIL = env_text("DEFAULT_FROM_EMAIL") or "svatbataMI <no-reply@localhost>"
if "<" not in DEFAULT_FROM_EMAIL and "@" in DEFAULT_FROM_EMAIL:
    DEFAULT_FROM_EMAIL = f"svatbataMI <{DEFAULT_FROM_EMAIL}>"

# Адресът на сайта, към който водят връзките в писмата. Ако не е зададен —
# първият от адресите на лицевата част.
FRONTEND_URL = (
    env_text("FRONTEND_URL") or (FRONTEND_ORIGINS or ["http://localhost:3000"])[0]
).rstrip("/")
if not FRONTEND_URL.lower().startswith(("https://", "http://")) or any(
    sign.isspace() for sign in FRONTEND_URL
):
    # Иначе връзките в писмата (потвърждение, нова парола) излизат счупени.
    raise ImproperlyConfigured(
        "FRONTEND_URL не е адрес на сайт. Трябва да започва с https:// и да е без "
        "празни места, например https://svatbatami.example"
    )

# Мястото на фирма на картата се намира по адреса ѝ (apps/directory/places.py) —
# навън тръгват само адресът и градът на фирмата. При пробите е винаги
# изключено, а и истинската заявка отказва (apps/directory/geocoder.py).
GEOCODER = "off" if TESTING else env_geocoder(DEBUG)
GEOCODER_URL = env_geocoder_url()
# Как се представяме пред услугата (правилата ѝ го искат): името на продукта и
# адресът на сайта — без имейл и без човек.
GEOCODER_USER_AGENT = env_geocoder_user_agent(FRONTEND_URL)
# Търсенето е в отделна нишка след записа, за да не чака никой; при пробите е
# на място, за да се вижда.
PLACES_IN_BACKGROUND = not TESTING

# Коя редакция на условията и на правилата за личните данни приема човек при
# регистрация. Сменя се тук заедно със самия текст.
PRIVACY_VERSION = "2026-12"

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {
        "BACKEND": (
            "django.contrib.staticfiles.storage.StaticFilesStorage"
            if DEBUG
            else "whitenoise.storage.CompressedManifestStaticFilesStorage"
        )
    },
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = env_bool("SECURE_SSL_REDIRECT", True)
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_HSTS_SECONDS = int(os.environ.get("SECURE_HSTS_SECONDS", "3600"))

# Необработена грешка (отговор 500) се записва в дневника на сървъра и когато
# DEBUG е изключен: без това на живо остава само „500“ без причина. В записа
# влизат адресът и редовете от кода, не и съдържанието на заявката.
if not TESTING:
    LOGGING = {
        "version": 1,
        "disable_existing_loggers": False,
        "handlers": {"console": {"class": "logging.StreamHandler"}},
        "loggers": {
            "django.request": {"handlers": ["console"], "level": "ERROR", "propagate": False},
        },
    }
