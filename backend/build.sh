#!/usr/bin/env bash
# Стъпките, които Render изпълнява при всяко качване на нова версия.
set -o errexit

pip install -r requirements.txt
python manage.py collectstatic --no-input
# Един ред в дневника: истинската база (DATABASE_URL) ли се ползва, или малкият
# временен файл, в който нищо не се пази. Показва само вида на базата.
python manage.py show_database
python manage.py migrate --no-input
# Двете стъпки по-долу не са нужни, за да тръгне сървърът. Ако някоя не успее
# (например сгрешен ADMIN_EMAIL или слаба ADMIN_PASSWORD), в дневника на Render
# остават причината и ред „... failed“, а качването продължава.
#
# Главният администратор от ADMIN_EMAIL и ADMIN_PASSWORD — само ако още го
# няма; на мястото на непотвърдена регистрация със същия имейл.
python manage.py ensure_admin || echo "ensure_admin failed (the reason is above); the deploy goes on without it."
# Примерните фирми и пробната двойка следват DEMO_DATA: включено — правят се,
# изключено — махат се (и от търсачката).
python manage.py seed_demo --sync || echo "seed_demo failed (the reason is above); the deploy goes on without it."
