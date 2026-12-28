"""Чия е уговорката: обща или скрита на единия от двойката.

Тук се казва само от чий скрит списък е едно запитване. Кой какво вижда,
решават inquiries/visibility.py и visibility.py до този файл.
"""

from apps.budget.services import private_of_task


def track_of(inquiry) -> str:
    """От чий скрит списък е запитването; празно — споделено.

    `private_of` на запитването помни скритото и след изтриването на задачата.
    """
    of_the_task = private_of_task(inquiry.task) if inquiry.task else ""
    return of_the_task or inquiry.private_of
