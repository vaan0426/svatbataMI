"""Как отговорите на /api/ стават текст."""

from rest_framework import renderers


class JSONRenderer(renderers.JSONRenderer):
    """JSON с истински букви, който не пада, когато отговорът повтаря непълен знак.

    Половин знак (самотен заместващ код, "\\ud800" в тялото на заявката) не може да
    се запише като UTF-8, а DRF повтаря непознатата стойност в грешката си: вместо 400
    се получаваше 500. Само такъв отговор се пише с кодове (\\uXXXX) вместо букви.
    """

    def render(self, data, accepted_media_type=None, renderer_context=None):
        try:
            return super().render(data, accepted_media_type, renderer_context)
        except UnicodeEncodeError:
            escaped = renderers.JSONRenderer()
            escaped.ensure_ascii = True
            return escaped.render(data, accepted_media_type, renderer_context)
