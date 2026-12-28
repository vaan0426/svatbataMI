"""Преводите: от django.po (текст) прави django.mo (каквото чете Django).

    python manage.py compile_translations           # прави .mo до всеки .po в LOCALE_PATHS
    python manage.py compile_translations --check   # само казва дали .mo е като .po

Вграденото „compilemessages“ на Django иска програмата msgfmt (GNU gettext),
която на Windows и в Render я няма. Тук същото е направено с няколко реда
Python, без нова зависимост. Файлът .mo се качва в GitHub заедно с .po;
проба в apps/core/tests_mail.py следи двата да не се разминават.

Разбира това, което ползваме: msgctxt, msgid, msgid_plural, msgstr и
msgstr[N], продължение на реда в кавички и бележки (#). Преводи с белег
„fuzzy“ и празни преводи не влизат в .mo (както при msgfmt).
"""

import ast
import struct
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils.translation import gettext as _

MO_MAGIC = 0x950412DE


def _unquote(text: str) -> str:
    text = text.strip()
    if not (len(text) >= 2 and text[0] == '"' and text[-1] == '"'):
        raise ValueError(text)
    return ast.literal_eval(text)


def parse_po(text: str) -> dict[str, str]:
    """Преводите от .po: ключ (както е в .mo) -> превод."""
    catalog: dict[str, str] = {}
    entry: dict[str, str] = {}
    fuzzy = False
    last = None

    def finish():
        nonlocal entry, fuzzy, last
        if "msgid" in entry:
            key = entry["msgid"]
            if "msgid_plural" in entry:
                key += "\0" + entry["msgid_plural"]
                forms = sorted(name for name in entry if name.startswith("msgstr["))
                value = "\0".join(entry[name] for name in forms)
            else:
                value = entry.get("msgstr", "")
            if "msgctxt" in entry:
                key = entry["msgctxt"] + "\x04" + key
            translated = value.replace("\0", "")
            if translated and (not fuzzy or key == ""):
                catalog[key] = value
        entry, fuzzy, last = {}, False, None

    for number, raw in enumerate(text.splitlines(), start=1):
        line = raw.strip()
        try:
            if not line:
                finish()
            elif line.startswith("#"):
                if line.startswith("#,") and "fuzzy" in line:
                    fuzzy = True
            elif line.startswith('"'):
                if last is None:
                    raise ValueError(line)
                entry[last] += _unquote(line)
            else:
                name, _space, rest = line.partition(" ")
                has_msgstr = any(key.startswith("msgstr") for key in entry)
                if name in ("msgctxt", "msgid") and (name in entry or has_msgstr):
                    finish()
                entry[name] = _unquote(rest)
                last = name
        except (ValueError, SyntaxError) as error:
            raise CommandError(f"line {number}: {raw}") from error
    finish()
    return catalog


def build_mo(catalog: dict[str, str]) -> bytes:
    """Файлът .mo в обикновения вид на gettext (без таблица за търсене)."""
    keys = sorted(catalog)
    ids = [key.encode("utf-8") for key in keys]
    strs = [catalog[key].encode("utf-8") for key in keys]
    count = len(keys)
    header_size = 7 * 4
    ids_table = header_size
    strs_table = ids_table + count * 8
    data_start = strs_table + count * 8
    tables, data = [], b""
    for group in (ids, strs):
        table = []
        for item in group:
            table.append((len(item), data_start + len(data)))
            data += item + b"\0"
        tables.append(table)
    out = struct.pack("<7I", MO_MAGIC, 0, count, ids_table, strs_table, 0, data_start)
    for table in tables:
        for length, offset in table:
            out += struct.pack("<2I", length, offset)
    return out + data


def po_files() -> list[Path]:
    found = []
    for folder in settings.LOCALE_PATHS:
        found.extend(sorted(Path(folder).glob("*/LC_MESSAGES/*.po")))
    return found


class Command(BaseCommand):
    help = "Compiles every .po file in LOCALE_PATHS to .mo without GNU gettext."

    def add_arguments(self, parser):
        parser.add_argument(
            "--check", action="store_true", help="Only say whether every .mo matches its .po."
        )

    def handle(self, *args, check=False, **options):
        stale = []
        for po in po_files():
            mo = po.with_suffix(".mo")
            wanted = build_mo(parse_po(po.read_text(encoding="utf-8")))
            if mo.exists() and mo.read_bytes() == wanted:
                continue
            if check:
                stale.append(str(mo))
                continue
            mo.write_bytes(wanted)
            self.stdout.write(_("Written: %(file)s") % {"file": mo})
        if stale:
            raise CommandError(
                _("These files do not match their .po: %(files)s") % {"files": ", ".join(stale)}
            )
