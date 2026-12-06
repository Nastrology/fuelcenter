"""Shared loader for test-only credentials.

TEST_USER_PASSWORD is the password for TEST users created by the suites.
TEST_NEW_PASSWORD is the "new" password used in change-password checks.
Both come from the environment first, then from ../../.env (KEY=VALUE lines,
i.e. the project-root .env next to docker-compose.yml).
They are TEST-only values, never production passwords. If neither source
provides a value, the suite stops with a clear message naming the variable.
"""
import os
import sys


def _load_dotenv():
    env_path = os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "..", "..", ".env"
    )
    if not os.path.isfile(env_path):
        return
    with open(env_path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def pw(name):
    value = os.environ.get(name)
    if value:
        return value
    _load_dotenv()
    value = os.environ.get(name)
    if value:
        return value
    sys.exit(f"{name} belum di-set (env atau ../../.env)")


TEST_USER_PASSWORD = pw("TEST_USER_PASSWORD")
TEST_NEW_PASSWORD = pw("TEST_NEW_PASSWORD")
