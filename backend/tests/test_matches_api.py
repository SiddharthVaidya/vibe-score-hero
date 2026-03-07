import uuid


# Match creation, admin question customization, prediction submission, and leaderboard flow tests
class TestCricketPredictionApis:
    ADMIN_PIN = "1234"

    def _create_match(self, api_client, base_url, name_prefix="TEST_Match"):
        payload = {"name": f"{name_prefix}_{uuid.uuid4().hex[:8]}"}
        response = api_client.post(
            f"{base_url}/api/matches",
            json=payload,
            headers={"x-admin-pin": self.ADMIN_PIN},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["name"] == payload["name"]
        assert data["status"] == "open"
        assert isinstance(data["id"], str)
        return data

    def test_list_matches_returns_success(self, api_client, base_url):
        response = api_client.get(f"{base_url}/api/matches")
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)

    def test_create_match_requires_admin_pin(self, api_client, base_url):
        response = api_client.post(
            f"{base_url}/api/matches",
            json={"name": f"TEST_NoPin_{uuid.uuid4().hex[:8]}"},
        )
        assert response.status_code == 401
        assert response.json()["detail"] == "Only admin can perform this action"

    def test_create_match_and_get_details(self, api_client, base_url):
        created = self._create_match(api_client, base_url, "TEST_CreateAndGet")
        match_id = created["id"]

        get_response = api_client.get(f"{base_url}/api/matches/{match_id}")
        assert get_response.status_code == 200
        detail = get_response.json()
        assert detail["id"] == match_id
        assert detail["name"] == created["name"]
        assert len(detail["questions"]) == 4

    def test_update_questions_accepts_custom_template_and_custom_keys_work_for_predictions(self, api_client, base_url):
        created = self._create_match(api_client, base_url, "TEST_CustomQuestions")
        match_id = created["id"]

        custom_questions = [
            {"label": "Winning Team", "answer_type": "text", "placeholder": "Type team"},
            {"label": "Top Scorer", "answer_type": "text", "placeholder": "Type batter"},
            {"label": "Total Sixes", "answer_type": "number", "placeholder": "Enter number"},
            {"label": "Total Wickets", "answer_type": "number", "placeholder": "Enter wickets"},
            {"label": "MVP", "answer_type": "text", "placeholder": "Type player"},
        ]

        update_response = api_client.put(
            f"{base_url}/api/matches/{match_id}/questions",
            json={"questions": custom_questions},
            headers={"x-admin-pin": self.ADMIN_PIN},
        )
        assert update_response.status_code == 200
        updated = update_response.json()
        assert len(updated["questions"]) == 5

        actual_keys = [question["key"] for question in updated["questions"]]
        assert actual_keys == [
            "winning_team",
            "top_scorer",
            "total_sixes",
            "total_wickets",
            "mvp",
        ]

        prediction_payload = {
            "participant_name": "TEST_CustomKey_Player",
            "answers": {
                "winning_team": "India",
                "top_scorer": "Kohli",
                "total_sixes": "12",
                "total_wickets": "9",
                "mvp": "Bumrah",
            },
        }
        submit_response = api_client.post(
            f"{base_url}/api/matches/{match_id}/predictions",
            json=prediction_payload,
        )
        assert submit_response.status_code == 200
        submitted = submit_response.json()
        assert submitted["answers"]["total_sixes"] == "12"
        assert submitted["answers"]["mvp"] == "Bumrah"

        list_response = api_client.get(f"{base_url}/api/matches/{match_id}/predictions")
        assert list_response.status_code == 200
        rows = list_response.json()
        assert any(row["participant_name"] == "TEST_CustomKey_Player" for row in rows)

    def test_update_questions_rejects_less_than_3_and_more_than_10(self, api_client, base_url):
        created = self._create_match(api_client, base_url, "TEST_CountValidation")
        match_id = created["id"]

        too_few = [
            {"label": "Q1", "answer_type": "text", "placeholder": "A"},
            {"label": "Q2", "answer_type": "number", "placeholder": "1"},
        ]
        response_few = api_client.put(
            f"{base_url}/api/matches/{match_id}/questions",
            json={"questions": too_few},
            headers={"x-admin-pin": self.ADMIN_PIN},
        )
        assert response_few.status_code == 422

        too_many = [
            {"label": f"Question {i}", "answer_type": "text", "placeholder": "Type"}
            for i in range(1, 12)
        ]
        response_many = api_client.put(
            f"{base_url}/api/matches/{match_id}/questions",
            json={"questions": too_many},
            headers={"x-admin-pin": self.ADMIN_PIN},
        )
        assert response_many.status_code == 422

    def test_update_questions_rejects_invalid_answer_type(self, api_client, base_url):
        created = self._create_match(api_client, base_url, "TEST_TypeValidation")
        match_id = created["id"]

        invalid_questions = [
            {"label": "Q1", "answer_type": "text", "placeholder": "Type"},
            {"label": "Q2", "answer_type": "number", "placeholder": "1"},
            {"label": "Q3", "answer_type": "boolean", "placeholder": "true"},
        ]
        response = api_client.put(
            f"{base_url}/api/matches/{match_id}/questions",
            json={"questions": invalid_questions},
            headers={"x-admin-pin": self.ADMIN_PIN},
        )
        assert response.status_code == 422

    def test_question_editing_blocked_after_first_prediction(self, api_client, base_url):
        created = self._create_match(api_client, base_url, "TEST_EditLock")
        match_id = created["id"]

        prediction_payload = {
            "participant_name": "TEST_Lock_Player",
            "answers": {
                "winner_team": "India",
                "top_performer": "Rohit",
                "max_runs": "98",
                "max_wickets": "3",
            },
        }
        submit_response = api_client.post(
            f"{base_url}/api/matches/{match_id}/predictions",
            json=prediction_payload,
        )
        assert submit_response.status_code == 200

        update_attempt = api_client.put(
            f"{base_url}/api/matches/{match_id}/questions",
            json={
                "questions": [
                    {"label": "Winning Team", "answer_type": "text", "placeholder": "Type"},
                    {"label": "Top Batter", "answer_type": "text", "placeholder": "Type"},
                    {"label": "Total Runs", "answer_type": "number", "placeholder": "Number"},
                ]
            },
            headers={"x-admin-pin": self.ADMIN_PIN},
        )
        assert update_attempt.status_code == 400
        assert update_attempt.json()["detail"] == "Questions can only be edited before first prediction"

    def test_finalize_and_results_leaderboard_still_work(self, api_client, base_url):
        created = self._create_match(api_client, base_url, "TEST_FinalizeFlow")
        match_id = created["id"]

        player_a = {
            "participant_name": "TEST_A",
            "answers": {
                "winner_team": "India",
                "top_performer": "Rohit",
                "max_runs": "100",
                "max_wickets": "4",
            },
        }
        player_b = {
            "participant_name": "TEST_B",
            "answers": {
                "winner_team": "Australia",
                "top_performer": "Warner",
                "max_runs": "90",
                "max_wickets": "3",
            },
        }
        assert api_client.post(f"{base_url}/api/matches/{match_id}/predictions", json=player_a).status_code == 200
        assert api_client.post(f"{base_url}/api/matches/{match_id}/predictions", json=player_b).status_code == 200

        finalize_payload = {
            "actual_stats": {
                "winner_team": "India",
                "top_performer": "Kohli",
                "max_runs": "101",
                "max_wickets": "4",
            }
        }
        finalize_response = api_client.post(
            f"{base_url}/api/matches/{match_id}/finalize",
            json=finalize_payload,
        )
        assert finalize_response.status_code == 200

        finalized = finalize_response.json()
        assert finalized["match_id"] == match_id
        assert finalized["winners"] == ["TEST_A"]
        assert finalized["leaderboard"][0]["participant_name"] == "TEST_A"

        results_response = api_client.get(f"{base_url}/api/matches/{match_id}/results")
        assert results_response.status_code == 200
        results = results_response.json()
        assert results["winners"] == ["TEST_A"]
