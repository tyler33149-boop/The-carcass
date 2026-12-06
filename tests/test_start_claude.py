"""start-claude.sh: Linux, macOS and ChromeOS starter with Claude as the brain (the owner's API key)."""
import os
import stat
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "start-claude.sh"
KEY = "sk-ant-api03-test-key-0123456789"


def _run(tmp_path: Path, stdin: str | None = None, *args: str, **env):
    bin_dir, log = tmp_path / "bin", tmp_path / "log"
    bin_dir.mkdir(exist_ok=True)
    uv = bin_dir / "uv"
    uv.write_text(f"#!/usr/bin/env bash\necho \"uv $*\" >> {log}\nenv | grep -E '^(CARCASS|ANTHROPIC)_' | sort >> {log}\n")
    uv.chmod(uv.stat().st_mode | stat.S_IXUSR)
    clean = {k: v for k, v in os.environ.items() if not k.startswith(("CARCASS_", "ANTHROPIC_"))}
    clean.update(PATH=f"{bin_dir}:{clean['PATH']}", XDG_CONFIG_HOME=str(tmp_path / "cfg"), CARCASS_DATA_DIR=str(tmp_path / "data"),
                 CARCASS_NO_BROWSER="1", **env)
    r = subprocess.run(["bash", str(SCRIPT), *args], input=stdin, stdin=None if stdin is not None else subprocess.DEVNULL,
                       capture_output=True, text=True, env=clean, timeout=60)
    out = log.read_text() if log.exists() else ""
    log.unlink(missing_ok=True)
    return r, out


def test_script_is_valid_bash():
    assert subprocess.run(["bash", "-n", str(SCRIPT)]).returncode == 0


def test_asks_once_saves_the_key_privately_and_starts_on_claude(tmp_path):
    r, log = _run(tmp_path, KEY + "\n", CARCASS_AI_MODEL="leftover-local-model")
    assert r.returncode == 0, r.stderr
    keyfile = tmp_path / "cfg" / "carcass" / "anthropic-key"
    assert keyfile.read_text().strip() == KEY and stat.S_IMODE(keyfile.stat().st_mode) == 0o600
    lines = log.splitlines()
    assert "uv run uvicorn carcass.app:app --host 127.0.0.1 --port 8787" in lines
    for line in (f"ANTHROPIC_API_KEY={KEY}", "CARCASS_PROVIDER=anthropic", "CARCASS_ALLOW_ANONYMOUS_OWNER=1",
                 "CARCASS_DAILY_CAP_USD=2", "CARCASS_DAILY_API_CAP_USD=2", "CARCASS_PLATFORM_CAP_USD=2"):
        assert line in lines
    assert "CARCASS_AI_MODEL" not in log  # local-model leftovers are cleared
    assert KEY not in r.stdout + r.stderr  # the key is never printed

    r, log = _run(tmp_path)  # second start: no prompt, the saved key is used
    assert r.returncode == 0 and f"ANTHROPIC_API_KEY={KEY}" in log.splitlines()


def test_refuses_something_that_is_not_a_key(tmp_path):
    r, log = _run(tmp_path, "my password\n")
    assert r.returncode == 1 and "sk-ant-" in r.stderr and "uv run" not in log
    assert not (tmp_path / "cfg" / "carcass" / "anthropic-key").exists()


def test_new_key_replaces_the_saved_one_and_the_cap_can_be_raised(tmp_path):
    _run(tmp_path, KEY + "\n")
    r, log = _run(tmp_path, "sk-ant-api03-second-key\n", "--new-key", CARCASS_DAILY_CAP_USD="5")
    assert r.returncode == 0, r.stderr
    assert "ANTHROPIC_API_KEY=sk-ant-api03-second-key" in log.splitlines() and "CARCASS_DAILY_CAP_USD=5" in log.splitlines()
