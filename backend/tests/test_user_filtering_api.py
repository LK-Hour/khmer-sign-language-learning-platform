"""
Tests for user filtering query parameters and self-action prevention.
Validates Requirements: 2.1, 2.2, 2.3, 2.4, 3.4, 4.4
"""
import uuid


class TestUserFiltering:
    """Test GET /users/ with q, account_type, and is_active query parameters."""

    def _create_users(self, client, seed_user):
        """Create a set of test users with varied attributes."""
        users = [
            {
                "username": f"alice_{uuid.uuid4().hex[:8]}",
                "email": f"alice_{uuid.uuid4().hex[:8]}@example.com",
                "password": "SecurePass123!",
                "display_name": "Alice Johnson",
                "account_type": "student",
                "auth_provider": "email",
                "is_guest": False,
            },
            {
                "username": f"bob_{uuid.uuid4().hex[:8]}",
                "email": f"bob_{uuid.uuid4().hex[:8]}@example.com",
                "password": "SecurePass123!",
                "display_name": "Bob Smith",
                "account_type": "admin",
                "auth_provider": "email",
                "is_guest": False,
            },
            {
                "username": f"charlie_{uuid.uuid4().hex[:8]}",
                "email": f"charlie_{uuid.uuid4().hex[:8]}@example.com",
                "password": "SecurePass123!",
                "display_name": "Charlie Brown",
                "account_type": "student",
                "auth_provider": "email",
                "is_guest": False,
            },
            {
                "username": f"guest_{uuid.uuid4().hex[:8]}",
                "email": f"guest_{uuid.uuid4().hex[:8]}@example.com",
                "password": "SecurePass123!",
                "display_name": "Guest User",
                "account_type": "guest",
                "auth_provider": "email",
                "is_guest": True,
            },
        ]
        created = []
        for u in users:
            user = seed_user(u)
            created.append((u, {"id": str(user.id), "is_active": user.is_active}))
        return created

    def _get_admin_token(self, client, users_data):
        """Get an admin token from the created users."""
        for user_data, _ in users_data:
            if user_data["account_type"] == "admin":
                resp = client.post(
                    "/api/auth/login/email",
                    json={"email": user_data["email"], "password": user_data["password"]},
                )
                return resp.json()["access_token"]
        return None

    def test_filter_by_search_text_display_name(self, client, seed_user):
        """Requirement 2.1: q matches against display_name."""
        users_data = self._create_users(client, seed_user)
        token = self._get_admin_token(client, users_data)

        response = client.get(
            "/api/users/?q=Alice",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 200
        data = response.json()
        assert len(data) >= 1
        assert all("alice" in u["display_name"].lower() for u in data)

    def test_filter_by_search_text_email(self, client, seed_user):
        """Requirement 2.1: q matches against email."""
        users_data = self._create_users(client, seed_user)
        token = self._get_admin_token(client, users_data)

        # Search by a part of email - use a known prefix
        target_email = users_data[0][0]["email"]
        email_prefix = target_email.split("@")[0]

        response = client.get(
            f"/api/users/?q={email_prefix}",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 200
        data = response.json()
        assert len(data) >= 1
        assert any(email_prefix in u["email"] for u in data)

    def test_filter_by_account_type(self, client, seed_user):
        """Requirement 2.2: account_type filters by role."""
        users_data = self._create_users(client, seed_user)
        token = self._get_admin_token(client, users_data)

        response = client.get(
            "/api/users/?account_type=student",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 200
        data = response.json()
        assert len(data) >= 2
        assert all(u["account_type"] == "student" for u in data)

    def test_filter_by_account_type_admin(self, client, seed_user):
        """Requirement 2.2: account_type filters by admin role."""
        users_data = self._create_users(client, seed_user)
        token = self._get_admin_token(client, users_data)

        response = client.get(
            "/api/users/?account_type=admin",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 200
        data = response.json()
        assert len(data) >= 1
        assert all(u["account_type"] == "admin" for u in data)

    def test_filter_by_is_active_true(self, client, seed_user):
        """Requirement 2.3: is_active filters by status."""
        users_data = self._create_users(client, seed_user)
        token = self._get_admin_token(client, users_data)

        response = client.get(
            "/api/users/?is_active=true",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 200
        data = response.json()
        assert all(u["is_active"] is True for u in data)

    def test_filter_by_is_active_false(self, client, seed_user):
        """Requirement 2.3: is_active=false returns inactive users."""
        users_data = self._create_users(client, seed_user)
        token = self._get_admin_token(client, users_data)

        # Deactivate the first student
        student_id = users_data[0][1]["id"]
        client.delete(
            f"/api/users/{student_id}",
            headers={"Authorization": f"Bearer {token}"},
        )

        response = client.get(
            "/api/users/?is_active=false",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 200
        data = response.json()
        assert len(data) >= 1
        assert all(u["is_active"] is False for u in data)

    def test_combined_filters_and_logic(self, client, seed_user):
        """Requirement 2.4: multiple filters applied using AND logic."""
        users_data = self._create_users(client, seed_user)
        token = self._get_admin_token(client, users_data)

        response = client.get(
            "/api/users/?account_type=student&is_active=true",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 200
        data = response.json()
        assert all(
            u["account_type"] == "student" and u["is_active"] is True
            for u in data
        )

    def test_combined_search_and_account_type(self, client, seed_user):
        """Requirement 2.4: search text + account_type filter uses AND."""
        users_data = self._create_users(client, seed_user)
        token = self._get_admin_token(client, users_data)

        response = client.get(
            "/api/users/?q=Alice&account_type=student",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 200
        data = response.json()
        assert all(
            "alice" in u["display_name"].lower() and u["account_type"] == "student"
            for u in data
        )

    def test_search_is_case_insensitive(self, client, seed_user):
        """q parameter should be case-insensitive."""
        users_data = self._create_users(client, seed_user)
        token = self._get_admin_token(client, users_data)

        response = client.get(
            "/api/users/?q=alice",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 200
        data = response.json()
        assert len(data) >= 1
        assert all("alice" in u["display_name"].lower() or "alice" in (u.get("email") or "").lower() for u in data)

    def test_no_filters_returns_all(self, client, seed_user):
        """Without filters, all users are returned."""
        users_data = self._create_users(client, seed_user)
        token = self._get_admin_token(client, users_data)

        response = client.get(
            "/api/users/",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 200
        data = response.json()
        # Should have at least the 4 created users
        assert len(data) >= 4


class TestSelfActionPrevention:
    """Test self-action prevention on PUT account_type and DELETE."""

    def test_admin_cannot_change_own_role(self, client, test_admin_data, seed_user):
        """Requirement 3.4: admin cannot change their own account_type."""
        seed_user(test_admin_data)
        admin_token = client.post(
            "/api/auth/login/email",
            json={"email": test_admin_data["email"], "password": test_admin_data["password"]},
        ).json()["access_token"]

        # Get admin's user id
        me_response = client.get(
            "/api/auth/login/me",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        admin_id = me_response.json()["id"]

        # Try to change own role
        response = client.put(
            f"/api/users/{admin_id}",
            json={"account_type": "student"},
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert response.status_code == 403
        assert "Cannot change your own role" in response.json()["detail"]

    def test_admin_cannot_deactivate_own_account(self, client, test_admin_data, seed_user):
        """Requirement 4.4: admin cannot deactivate their own account."""
        seed_user(test_admin_data)
        admin_token = client.post(
            "/api/auth/login/email",
            json={"email": test_admin_data["email"], "password": test_admin_data["password"]},
        ).json()["access_token"]

        # Get admin's user id
        me_response = client.get(
            "/api/auth/login/me",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        admin_id = me_response.json()["id"]

        # Try to delete (deactivate) own account
        response = client.delete(
            f"/api/users/{admin_id}",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert response.status_code == 403
        assert "Cannot deactivate your own account" in response.json()["detail"]

    def test_admin_can_change_other_user_role(self, client, test_admin_data, test_user_data, seed_user):
        """Admin can change another user's role (should still work)."""
        seed_user(test_admin_data)
        admin_token = client.post(
            "/api/auth/login/email",
            json={"email": test_admin_data["email"], "password": test_admin_data["password"]},
        ).json()["access_token"]

        user = seed_user(test_user_data)
        user_id = str(user.id)

        response = client.put(
            f"/api/users/{user_id}",
            json={"account_type": "admin"},
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert response.status_code == 200
        assert response.json()["account_type"] == "admin"

    def test_admin_can_deactivate_other_user(self, client, test_admin_data, test_user_data, seed_user):
        """Admin can deactivate another user's account (should still work)."""
        seed_user(test_admin_data)
        admin_token = client.post(
            "/api/auth/login/email",
            json={"email": test_admin_data["email"], "password": test_admin_data["password"]},
        ).json()["access_token"]

        user = seed_user(test_user_data)
        user_id = str(user.id)

        response = client.delete(
            f"/api/users/{user_id}",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert response.status_code == 200
        assert response.json()["is_active"] is False

    def test_admin_can_update_own_display_name(self, client, test_admin_data, seed_user):
        """Admin can update their own non-role fields."""
        seed_user(test_admin_data)
        admin_token = client.post(
            "/api/auth/login/email",
            json={"email": test_admin_data["email"], "password": test_admin_data["password"]},
        ).json()["access_token"]

        me_response = client.get(
            "/api/auth/login/me",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        admin_id = me_response.json()["id"]

        response = client.put(
            f"/api/users/{admin_id}",
            json={"display_name": "Updated Admin Name"},
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert response.status_code == 200
        assert response.json()["display_name"] == "Updated Admin Name"
