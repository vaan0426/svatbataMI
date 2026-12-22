#!/usr/bin/env bash
# Стъпките, които Render изпълнява при всяко качване на нова версия.
set -o errexit

pip install -r requirements.txt
python manage.py collectstatic --no-input
python manage.py migrate --no-input
