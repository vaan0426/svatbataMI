"""Общи части за таблото на екипа.

- `SuperuserOnly` — страница, която вижда само главният администратор;
- `ask_reason` — действие от списък, което иска писмена причина, преди да стане;
- `ReasonedForm` — страница на запис, която иска писмена причина при промяна
  на важните си полета.
"""

from django import forms
from django.contrib.admin import helpers
from django.template.response import TemplateResponse
from django.utils.translation import gettext_lazy as _


def is_superuser(request) -> bool:
    return request.user.is_active and request.user.is_superuser


class SuperuserOnly:
    """Слага се пред admin.ModelAdmin и пред редовете вътре в страница (inline).

    Личните данни — гости, покани, сметки, запитвания, оферти и разговори —
    не са за екипа: вижда ги само главният администратор. Право, дадено на
    човек или на група, не отваря такава страница.
    """

    def has_module_permission(self, request):
        return is_superuser(request)

    def has_view_permission(self, request, obj=None):
        return is_superuser(request)

    def has_add_permission(self, request, obj=None):
        return is_superuser(request)

    def has_change_permission(self, request, obj=None):
        return is_superuser(request)

    def has_delete_permission(self, request, obj=None):
        return is_superuser(request)


class ReasonForm(forms.Form):
    reason = forms.CharField(
        label=_("Reason"),
        # На телефон 60 знака са по-широки от екрана: полето се свива до него.
        widget=forms.Textarea(
            attrs={"rows": 4, "cols": 60, "style": "max-width: 100%; box-sizing: border-box"}
        ),
    )


class ReasonedForm(forms.ModelForm):
    """Форма в таблото с поле „Причина“ — за промените, които влизат в дневника.

    Наследникът изброява в `watched` полетата, чиято промяна иска причина.
    Причината не се пази в самия запис: страницата я предава на
    `AdminAction.record`. Когато нищо важно не е сменено, полето може да
    остане празно. За нов запис наследникът решава сам (`reason_needed`).
    """

    watched: tuple[str, ...] = ()

    reason = forms.CharField(
        label=_("Reason for this change"),
        required=False,
        widget=forms.Textarea(attrs={"rows": 3, "cols": 60}),
        help_text=_(
            "Why you are making this change. It is written in the log of the team's "
            "actions together with your name. Required when you change who, what, "
            "the dates or the money."
        ),
    )

    def watched_changes(self) -> list[str]:
        """Важните полета, които тази заявка променя.

        Сравнява се с това, което е в записа, а не със скритата „начална“
        стойност, която страницата праща заедно с формата (Django го прави
        за полета като „от кога“): нея я държи този, който праща заявката, и
        с нея би минал без причина.
        """
        changed = []
        for name in self.watched:
            if name not in self.fields:
                # Полето е само за четене на тази страница: не може да се смени.
                continue
            bound = self[name]
            if bound.field.has_changed(bound.initial, bound.data):
                changed.append(name)
        return changed

    def reason_needed(self) -> bool:
        return bool(self.watched_changes())

    def clean(self):
        cleaned = super().clean()
        if self.reason_needed() and not (cleaned.get("reason") or "").strip():
            self.add_error(
                "reason",
                _("Write why you are making this change: without a reason it is not saved."),
            )
        return cleaned


def ask_reason(modeladmin, request, queryset, *, action: str, title, note=""):
    """Писмената причина за действие от списък в таблото — без нея то не става.

    Връща (причина, None), когато човекът я е написал и потвърдил. Иначе
    връща (None, страница): междинната страница, която пита за причината;
    действието я връща като свой отговор. `action` е името на действието,
    както е записано в `actions` на страницата. `note` е изречение за
    страницата — например при кого отива причината освен в дневника.
    """
    confirmed = "apply" in request.POST
    form = ReasonForm(request.POST if confirmed else None)
    if confirmed and form.is_valid():
        return form.cleaned_data["reason"], None
    context = {
        **modeladmin.admin_site.each_context(request),
        "title": title,
        "subtitle": None,
        "opts": modeladmin.model._meta,
        "objects": queryset,
        "action": action,
        "form": form,
        "note": note,
        "action_checkbox_name": helpers.ACTION_CHECKBOX_NAME,
        "media": modeladmin.media,
    }
    return None, TemplateResponse(request, "admin/action_with_reason.html", context)
