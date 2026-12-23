"""Началните числа на платформата.

Това са предложения: всяко се сменя от екипа в таблото (Core → Settings),
без промяна в кода. Тук са само за да тръгне нова база с тях.
"""

from django.db import migrations

SETTINGS = [
    # (ключ, число, описание)
    (
        "guest_page_days_after",
        30,
        "Days after the wedding during which the guests' personal page stays open.",
    ),
    (
        "business_guest_access_days",
        30,
        "Days after the wedding during which a business keeps access to anything about the guests.",
    ),
    (
        "guest_contacts_delete_days",
        30,
        "Days after the wedding after which guests' phones, e-mails and food notes are erased.",
    ),
    (
        "guest_data_delete_days",
        90,
        "Days after the wedding after which guests' names, answers and tables are erased; "
        "only the counts remain.",
    ),
    (
        "inactive_wedding_months",
        12,
        "Months without a wedding date or without a login after which the couple is warned "
        "and the guests are erased.",
    ),
    (
        "inquiry_contact_anonymise_months",
        6,
        "Months after which the contact details kept with an inquiry are anonymised.",
    ),
    (
        "client_anonymise_months_after_wedding",
        12,
        "Months after the wedding after which a business's client record is anonymised.",
    ),
    (
        "inquiry_recipients_max",
        5,
        "Most businesses in one inquiry. The same for everyone; it is not for sale.",
    ),
    (
        "inquiry_per_category_per_wedding",
        10,
        "Most businesses of one kind of service that a wedding may ask.",
    ),
    (
        "inquiry_recipients_per_day",
        15,
        "Most businesses a wedding may ask in one day.",
    ),
    (
        "ad_slots_per_page",
        3,
        "Places in the advert strip above the search results.",
    ),
    (
        "photos_per_business",
        40,
        "Most photos on a business page. The same for everyone; it is not for sale.",
    ),
    (
        "layouts_per_hall",
        3,
        "Most seating layouts for one hall. The same for everyone; it is not for sale.",
    ),
    (
        "guests_per_wedding",
        300,
        "Most guests in the list of one wedding.",
    ),
    (
        "unanswered_nudge_hours",
        48,
        "Hours after which a business is reminded of an inquiry it has not answered.",
    ),
    (
        "availability_dates_per_visitor_day",
        10,
        "How many dates a visitor may check for availability in one day.",
    ),
    (
        "phone_reveals_per_visitor_day",
        10,
        "How many times a visitor may press “Show the phone” in one day. "
        "Provisional number: none has been agreed yet — confirm or change it.",
    ),
    (
        "ai_source_delete_hours",
        24,
        "Hours after which the photo a person uploaded for an AI picture is deleted.",
    ),
    (
        "programme_share_days_after",
        3,
        "Days after the wedding after which the link to the day programme stops working.",
    ),
    (
        "print_file_days",
        14,
        "Days during which a print shop can download the file for printing.",
    ),
    # Числата на плащането.
    (
        "provisional_access_hours",
        48,
        "Hours of full access after the couple presses “I paid”, while the team checks "
        "the payment.",
    ),
    (
        "after_wedding_view_days",
        90,
        "Days after the end of the wedding package during which everything stays open "
        "for viewing and download.",
    ),
    (
        "unverified_account_delete_days",
        7,
        "Days after which an account with an unconfirmed e-mail is deleted.",
    ),
    (
        "package_cutoff_hour",
        12,
        "The hour (0–23, by the clock of the wedding's country) at which the wedding "
        "package closes on the day after the wedding.",
    ),
    (
        "max_date_changes",
        2,
        "How many times a couple may move the date of a paid wedding on their own. "
        "Further changes are made by the team.",
    ),
]


def add_settings(apps, schema_editor):
    Setting = apps.get_model("core", "Setting")
    for key, value, description in SETTINGS:
        Setting.objects.get_or_create(
            key=key, defaults={"value_int": value, "description": description}
        )


class Migration(migrations.Migration):
    dependencies = [("core", "0001_initial")]

    operations = [migrations.RunPython(add_settings, migrations.RunPython.noop)]
