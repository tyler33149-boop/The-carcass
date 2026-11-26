"""First-visit setup (no owner token) and keyless backups through the Cloudflare Worker."""
import importlib
import os

import pytest
from fastapi.testclient import TestClient


def boot(tmp_path, monkeypatch, **env):
    monkeypatch.setenv("CARCASS_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CARCASS_NO_WORKER", "1")
    monkeypatch.setenv("CARCASS_BOOTSTRAP", "0")
    for k in ("CARCASS_OWNER_TOKEN", "CARCASS_ALLOW_ANONYMOUS_OWNER", "ANTHROPIC_API_KEY", "CARCASS_BACKUP_URL", "CARCASS_BACKUP_TOKEN"):
        monkeypatch.delenv(k, raising=False)
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    from carcass import app as app_mod, backup, config, db, runtime, scheduler, setup_web, station
    for m in (config, db, backup, runtime, scheduler, station, setup_web, app_mod):
        importlib.reload(m)
    return app_mod, db


def test_first_visitor_claims_once_and_key_is_kept(tmp_path, monkeypatch):
    app_mod, db = boot(tmp_path, monkeypatch, CARCASS_SETUP="1")
    with TestClient(app_mod.app) as c:
        assert c.get("/station", follow_redirects=False).headers["location"] == "/setup"
        assert "Set up your Carcass" in c.get("/setup").text
        assert c.get("/api/station/info", headers={"X-Token": "x"}).status_code == 401
        assert c.post("/api/setup", json={"password": "short"}).status_code == 400
        r = c.post("/api/setup", json={"password": "a-long-password-1", "anthropic_key": "sk-ant-test-0123456789abcdef"})
        assert r.status_code == 200 and r.json()["ai"]
        assert os.environ["ANTHROPIC_API_KEY"] == "sk-ant-test-0123456789abcdef"
        # closed for good: a second visitor can't take over
        assert c.post("/api/setup", json={"password": "attacker-password-2"}).status_code == 409
        assert c.get("/setup", follow_redirects=False).headers["location"] == "/station"
        assert c.get("/api/station/info", headers={"X-Token": "a-long-password-1"}).json()["owner"] is True
        assert c.get("/api/station/info", headers={"X-Token": "attacker-password-2"}).status_code == 401
        assert c.get("/station").status_code == 200
    # a restart without the env key keeps both the password and the AI key
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    app_mod, db = boot(tmp_path, monkeypatch, CARCASS_SETUP="1")
    with TestClient(app_mod.app) as c:
        assert c.get("/api/station/info", headers={"X-Token": "a-long-password-1"}).json()["sample"] is True
        assert c.post("/api/setup", json={"password": "attacker-password-2"}).status_code == 409


def test_existing_owner_is_never_claimable(tmp_path, monkeypatch):
    app_mod, _ = boot(tmp_path, monkeypatch, CARCASS_OWNER_TOKEN="old-owner-token")
    with TestClient(app_mod.app):
        pass
    app_mod, _ = boot(tmp_path, monkeypatch, CARCASS_SETUP="1")   # the secret was removed later
    with TestClient(app_mod.app) as c:
        assert c.post("/api/setup", json={"password": "attacker-password-2"}).status_code == 409
        assert c.get("/api/station/info", headers={"X-Token": "old-owner-token"}).json()["owner"] is True


def test_env_token_resets_a_claimed_station(tmp_path, monkeypatch):
    app_mod, _ = boot(tmp_path, monkeypatch, CARCASS_SETUP="1")
    with TestClient(app_mod.app) as c:
        c.post("/api/setup", json={"password": "forgotten-password"})
    app_mod, _ = boot(tmp_path, monkeypatch, CARCASS_SETUP="1", CARCASS_OWNER_TOKEN="new-owner-token")
    with TestClient(app_mod.app) as c:
        assert c.get("/api/station/info", headers={"X-Token": "new-owner-token"}).json()["owner"] is True
        assert c.get("/api/station/info", headers={"X-Token": "forgotten-password"}).status_code == 401


class FakeBridge:
    def __init__(self): self.blob, self.fail = None, False
    def get(self, url, headers, timeout):
        assert headers["X-Carcass-Backup"] == "tok"
        if self.fail: raise ConnectionError("down")
        return R(404 if self.blob is None else 200, self.blob or b"")
    def put(self, url, content, headers, timeout):
        assert headers["X-Carcass-Backup"] == "tok"; self.blob = content; return R(200, b"")


class R:
    def __init__(self, code, body): self.status_code, self.content = code, body
    def raise_for_status(self):
        if self.status_code >= 400: raise RuntimeError(self.status_code)


def test_backup_round_trip_through_the_worker(tmp_path, monkeypatch):
    import httpx, time
    fake = FakeBridge(); monkeypatch.setattr(httpx, "get", fake.get); monkeypatch.setattr(httpx, "put", fake.put)
    monkeypatch.setattr(time, "sleep", lambda s: None)
    env = dict(CARCASS_SETUP="1", CARCASS_BACKUP_URL="https://x.example/__carcass/backup", CARCASS_BACKUP_TOKEN="tok")
    app_mod, _ = boot(tmp_path / "a", monkeypatch, **env)
    with TestClient(app_mod.app) as c:      # first start: nothing to restore
        c.post("/api/setup", json={"password": "a-long-password-1"})
    assert fake.blob and len(fake.blob) > 1024   # saved at shutdown
    app_mod, _ = boot(tmp_path / "b", monkeypatch, **env)   # a fresh disk restores it
    with TestClient(app_mod.app) as c:
        assert c.get("/api/station/info", headers={"X-Token": "a-long-password-1"}).status_code == 200
    fake.fail = True
    app_mod, _ = boot(tmp_path / "c", monkeypatch, **env)   # backup unreachable: refuse to start empty
    with pytest.raises(RuntimeError):
        with TestClient(app_mod.app):
            pass
