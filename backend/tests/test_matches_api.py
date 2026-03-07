import uuid


# Match management, prediction submission, finalization, and results retrieval API tests
class TestCricketPredictionApis:
    def test_list_matches_returns_success(self, api_client, base_url):
        response = api_client.get(f"{base_url}/api/matches")
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)

    def test_create_match_and_get_details(self, api_client, base_url):
        match_name = f"TEST_Match_{uuid.uuid4().hex[:8]}"
        create_response = api_client.post(f"{base_url}/api/matches", json={"name": match_name})

        assert create_response.status_code == 200
        created = create_response.json()
        assert created["name"] == match_name
        assert created["status"] == "open"
        assert isinstance(created["id"], str)

        match_id = created["id"]
        get_response = api_client.get(f"{base_url}/api/matches/{match_id}")
        assert get_response.status_code == 200
        detail = get_response.json()
        assert detail["id"] == match_id
        assert detail["name"] == match_name
        assert len(detail["questions"]) == 4

    def test_prediction_validation_missing_required_fields(self, api_client, base_url):
        match_name = f"TEST_Validation_{uuid.uuid4().hex[:8]}"
        create_response = api_client.post(f"{base_url}/api/matches", json={"name": match_name})
        match_id = create_response.json()["id"]

        invalid_payload = {
            "participant_name": "TEST_Player",
            "answers": {
                "winner_team": "India",
                "top_performer": "Virat",
                "max_runs": "88"
            }
        }
        response = api_client.post(
            f"{base_url}/api/matches/{match_id}/predictions",
            json=invalid_payload,
        )
        assert response.status_code == 400
        assert "Missing answer for" in response.json()["detail"]

    def test_submit_prediction_and_list_updates(self, api_client, base_url):
        match_name = f"TEST_Prediction_{uuid.uuid4().hex[:8]}"
        create_response = api_client.post(f"{base_url}/api/matches", json={"name": match_name})
        match_id = create_response.json()["id"]

        payload = {
            "participant_name": "TEST_Alice",
            "answers": {
                "winner_team": "India",
                "top_performer": "Kohli",
                "max_runs": "95",
                "max_wickets": "4"
            }
        }
        submit_response = api_client.post(f"{base_url}/api/matches/{match_id}/predictions", json=payload)

        assert submit_response.status_code == 200
        submitted = submit_response.json()
        assert submitted["participant_name"] == "TEST_Alice"
        assert submitted["answers"]["max_runs"] == "95"

        list_response = api_client.get(f"{base_url}/api/matches/{match_id}/predictions")
        assert list_response.status_code == 200
        predictions = list_response.json()
        assert len(predictions) >= 1
        assert any(item["participant_name"] == "TEST_Alice" for item in predictions)

    def test_finalize_and_results_leaderboard_closest_prediction_logic(self, api_client, base_url):
        match_name = f"TEST_Finalize_{uuid.uuid4().hex[:8]}"
        create_response = api_client.post(f"{base_url}/api/matches", json={"name": match_name})
        match_id = create_response.json()["id"]

        player_a = {
            "participant_name": "TEST_A",
            "answers": {
                "winner_team": "India",
                "top_performer": "Rohit",
                "max_runs": "100",
                "max_wickets": "4"
            }
        }
        player_b = {
            "participant_name": "TEST_B",
            "answers": {
                "winner_team": "Australia",
                "top_performer": "Warner",
                "max_runs": "90",
                "max_wickets": "3"
            }
        }
        assert api_client.post(f"{base_url}/api/matches/{match_id}/predictions", json=player_a).status_code == 200
        assert api_client.post(f"{base_url}/api/matches/{match_id}/predictions", json=player_b).status_code == 200

        finalize_payload = {
            "actual_stats": {
                "winner_team": "India",
                "top_performer": "Kohli",
                "max_runs": "101",
                "max_wickets": "4"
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
        assert finalized["leaderboard"][0]["points"] == 4

        results_response = api_client.get(f"{base_url}/api/matches/{match_id}/results")
        assert results_response.status_code == 200
        results = results_response.json()
        assert results["match_id"] == match_id
        assert results["winners"] == ["TEST_A"]

    def test_whitespace_only_participant_name_should_be_rejected(self, api_client, base_url):
        match_name = f"TEST_Whitespace_{uuid.uuid4().hex[:8]}"
        create_response = api_client.post(f"{base_url}/api/matches", json={"name": match_name})
        match_id = create_response.json()["id"]

        payload = {
            "participant_name": "   ",
            "answers": {
                "winner_team": "India",
                "top_performer": "Kohli",
                "max_runs": "80",
                "max_wickets": "3"
            }
        }

        response = api_client.post(f"{base_url}/api/matches/{match_id}/predictions", json=payload)
        assert response.status_code in [400, 422]

    def test_whitespace_only_match_name_should_be_rejected(self, api_client, base_url):
        response = api_client.post(f"{base_url}/api/matches", json={"name": "    "})
        assert response.status_code in [400, 422]

