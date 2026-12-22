from rest_framework import generics, permissions

from .serializers import MeSerializer, RegisterSerializer


class RegisterView(generics.CreateAPIView):
    """Нов профил: младоженци, ресторант, доставчик или агенция."""

    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    serializer_class = RegisterSerializer


class MeView(generics.RetrieveUpdateAPIView):
    """Профилът на влезлия човек — по него лицевата част избира кой екран да покаже."""

    serializer_class = MeSerializer

    def get_object(self):
        return self.request.user
