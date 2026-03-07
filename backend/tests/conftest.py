import os
from pathlib import Path

import pytest
import requests


# Shared API client and external base URL resolution for backend endpoint tests

def _read_backend_url_from_frontend_env() -> str | None:
    env_path = Path("/app/frontend/.env")
    if not env_path.exists():
        return None

    for line in env_path.read_text().splitlines():
        if line.startswith("REACT_APP_BACKEND_URL="):
            value = line.split("=", 1)[1].strip()
            return value or None
    return None


@pytest.fixture(scope="session")
def base_url() -> str:
    url = os.environ.get("REACT_APP_BACKEND_URL") or _read_backend_url_from_frontend_env()
    if not url:
        pytest.skip("REACT_APP_BACKEND_URL is not configured")
    return url.rstrip("/")


@pytest.fixture()
def api_client() -> requests.Session:
    session = requests.Session()
    session.headers.update({"Content-Type": "application/json"})
    return session
