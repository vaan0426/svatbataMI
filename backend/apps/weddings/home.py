"""Началният екран на сватбата: какво е свършено, какво гори и какво няма човек."""

from datetime import timedelta

from apps.directory.models import ServiceCategory

from .models import CLOSED_STATUSES, TaskStatus

# „Тази седмица“: днес и следващите шест дни.
WEEK_DAYS = 7


def week_end(today):
    return today + timedelta(days=WEEK_DAYS - 1)


def kind_status(statuses: list[str]) -> str:
    """Едно състояние за един вид фирма от състоянията на задачите му."""
    wanted = [status for status in statuses if status != TaskStatus.SKIPPED]
    if not wanted:
        return TaskStatus.SKIPPED
    if all(status == TaskStatus.DONE for status in wanted):
        return TaskStatus.DONE
    if TaskStatus.WAITING in wanted:
        return TaskStatus.WAITING
    if TaskStatus.DOING in wanted or TaskStatus.DONE in wanted:
        return TaskStatus.DOING
    return TaskStatus.TODO


def summarize_tasks(queryset, today) -> dict:
    """Сборът за задачите в `queryset` (вече отсети до това, което човекът вижда).

    Ред „не ни трябва“ не влиза в „общо“. Без човек, закъснели и „тази седмица“
    се броят само отворените.
    """
    total = done = overdue = this_week = without_person = 0
    by_category: dict[str, list[str]] = {}
    for status, due_date, person, category in queryset.values_list(
        "status", "due_date", "person_id", "category"
    ):
        if category:
            by_category.setdefault(category, []).append(status)
        if status == TaskStatus.SKIPPED:
            continue
        total += 1
        done += status == TaskStatus.DONE
        if status in CLOSED_STATUSES:
            continue
        without_person += person is None
        if due_date is not None:
            overdue += due_date < today
            this_week += today <= due_date <= week_end(today)

    # Редът на видовете е този в търсачката; непознат вид — накрая, по име.
    order = {value: position for position, value in enumerate(ServiceCategory.values)}
    kinds = [
        {
            "category": category,
            "status": kind_status(statuses),
            "done": statuses.count(TaskStatus.DONE),
            "total": sum(status != TaskStatus.SKIPPED for status in statuses),
        }
        for category, statuses in sorted(
            by_category.items(), key=lambda item: (order.get(item[0], len(order)), item[0])
        )
    ]
    return {
        "total": total,
        "done": done,
        "overdue": overdue,
        "this_week": this_week,
        "without_person": without_person,
        "kinds": kinds,
    }
