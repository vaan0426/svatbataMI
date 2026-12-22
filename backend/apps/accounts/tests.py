from django.test import TestCase
from rest_framework.test import APITestCase

from .models import Role, User

PASSWORD = "Dobra-parola-2026"


class UserModelTests(TestCase):
    def test_login_is_email_and_it_is_stored_lowercase(self):
        user = User.objects.create_user(email=" Maria@Example.COM ", password=PASSWORD)
        self.assertEqual(user.email, "maria@example.com")
        self.assertEqual(user.role, Role.COUPLE)
        self.assertEqual(User.objects.get_by_natural_key("MARIA@example.com"), user)

    def test_superuser_gets_admin_role(self):
        admin = User.objects.create_superuser(email="boss@example.com", password=PASSWORD)
        self.assertTrue(admin.is_staff and admin.is_superuser)
        self.assertEqual(admin.role, Role.ADMIN)

    def test_business_roles(self):
        self.assertTrue(User(role=Role.VENUE).is_business)
        self.assertFalse(User(role=Role.COUPLE).is_business)


class AuthApiTests(APITestCase):
    def register(self, **overrides):
        data = {"email": "Zala@Example.com", "password": PASSWORD, "role": "venue"}
        data.update(overrides)
        return self.client.post("/api/auth/register/", data, format="json")

    def test_register_login_and_read_own_profile(self):
        response = self.register()
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["email"], "zala@example.com")
        self.assertNotIn("password", response.data)

        response = self.client.post(
            "/api/auth/token/", {"email": "ZALA@example.com", "password": PASSWORD}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['access']}")

        response = self.client.get("/api/auth/me/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["role"], "venue")

    def test_role_cannot_be_changed_through_profile(self):
        user = User.objects.create_user(email="a@example.com", password=PASSWORD)
        self.client.force_authenticate(user)
        response = self.client.patch(
            "/api/auth/me/", {"role": "admin", "first_name": "Ана"}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        user.refresh_from_db()
        self.assertEqual(user.role, Role.COUPLE)
        self.assertEqual(user.first_name, "Ана")

    def test_cannot_register_as_admin(self):
        self.assertEqual(self.register(role="admin").status_code, 400)

    def test_weak_password_is_rejected(self):
        self.assertEqual(self.register(password="12345678").status_code, 400)

    def test_same_email_twice_is_rejected(self):
        self.assertEqual(self.register().status_code, 201)
        self.assertEqual(self.register(email="zala@example.com").status_code, 400)

    def test_profile_needs_login(self):
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)


class AdminTests(TestCase):
    def test_admin_can_open_add_user_page(self):
        admin = User.objects.create_superuser(email="boss@example.com", password=PASSWORD)
        self.client.force_login(admin)
        self.assertEqual(self.client.get("/admin/accounts/user/add/").status_code, 200)
        self.assertEqual(self.client.get("/admin/accounts/user/").status_code, 200)
