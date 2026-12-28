"""Заварените запитвания получават получатели.

Всяка двойка „запитване–фирма“ от старата връзка „много към много“ става ред
InquiryRecipient, а репликите и офертите отиват при своя ред. Нищо не се губи
и нищо не минава към чужда фирма:

- реплика или оферта на фирма, която не е сред избраните в запитването (така
  може да е добавена от таблото), получава свой ред за същата фирма;
- ако при една фирма има повече от една неоттеглена оферта, остава приетата
  (иначе най-новата), а другите стават „оттеглени“ — новото правило е една.

Двата случая се изписват в изхода на миграцията (в Render — в дневника на
качването). Писма не се пращат.
"""

from django.db import migrations

WITHDRAWN = "withdrawn"
ACCEPTED = "accepted"
SENT = "sent"


def fill(apps, schema_editor):
    db = schema_editor.connection.alias
    Inquiry = apps.get_model("inquiries", "Inquiry")
    Recipient = apps.get_model("inquiries", "InquiryRecipient")
    Message = apps.get_model("inquiries", "Message")
    Offer = apps.get_model("inquiries", "Offer")
    report = []
    rows = {}

    def add(inquiry_id, business_id):
        row = Recipient.objects.using(db).create(inquiry_id=inquiry_id, business_id=business_id)
        rows[inquiry_id, business_id] = row.pk
        return row.pk

    pairs = Inquiry.businesses.through.objects.using(db).order_by("inquiry_id", "business_id")
    for inquiry_id, business_id in pairs.values_list("inquiry_id", "business_id"):
        add(inquiry_id, business_id)

    def recipient_of(what, pk, inquiry_id, business_id):
        found = rows.get((inquiry_id, business_id))
        if found is None:
            found = add(inquiry_id, business_id)
            report.append(
                f"{what} {pk}: firm {business_id} was not among the firms of inquiry "
                f"{inquiry_id}; a recipient was made for it."
            )
        return found

    # С update(), за да не се сменят датите на последна промяна.
    messages = Message.objects.using(db).select_related("business").order_by("pk")
    for message in messages.iterator():
        Message.objects.using(db).filter(pk=message.pk).update(
            recipient_id=recipient_of(
                "message", message.pk, message.inquiry_id, message.business_id
            ),
            side="firm" if message.sender_id == message.business.owner_id else "couple",
        )

    offers = list(Offer.objects.using(db).order_by("created_at", "pk"))
    live = {}
    for offer in offers:
        offer.recipient_id = recipient_of("offer", offer.pk, offer.inquiry_id, offer.business_id)
        # Досега всяка оферта е била направо пратена.
        Offer.objects.using(db).filter(pk=offer.pk).update(
            recipient_id=offer.recipient_id, sent_at=offer.created_at
        )
        if offer.status != WITHDRAWN:
            live.setdefault(offer.recipient_id, []).append(offer)

    for found in live.values():
        accepted = [offer for offer in found if offer.status == ACCEPTED]
        kept = (accepted or found)[-1]
        for offer in found:
            if offer.pk != kept.pk:
                Offer.objects.using(db).filter(pk=offer.pk).update(status=WITHDRAWN)
                report.append(
                    f"offer {offer.pk} ({offer.status}) was marked as withdrawn: offer "
                    f"{kept.pk} is the one kept for the same firm and inquiry."
                )
                offer.status = WITHDRAWN

    for (inquiry_id, _business_id), pk in rows.items():
        replies = list(
            Message.objects.using(db)
            .filter(recipient_id=pk, side="firm")
            .values_list("created_at", flat=True)
        )
        theirs = [offer for offer in offers if offer.recipient_id == pk]
        states = {offer.status for offer in theirs}
        if ACCEPTED in states:
            status = ACCEPTED
        elif SENT in states:
            status = "offer"
        elif replies or theirs:
            status = "answered"
        else:
            status = "new"
        # Редът носи датата на запитването: по нея се брои колко фирми е
        # попитала сватбата за едно денонощие.
        created = Inquiry.objects.using(db).values_list("created_at", flat=True).get(pk=inquiry_id)
        Recipient.objects.using(db).filter(pk=pk).update(
            status=status,
            created_at=created,
            first_reply_at=min([*replies, *(offer.created_at for offer in theirs)], default=None),
        )

    for line in report:
        print(f"inquiries: {line}")


class Migration(migrations.Migration):

    dependencies = [("inquiries", "0003_recipient_and_offer_fields")]

    operations = [migrations.RunPython(fill, migrations.RunPython.noop)]
