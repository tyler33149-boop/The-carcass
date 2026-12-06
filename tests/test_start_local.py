"""start-local.sh: Linux, macOS and ChromeOS starter with Ollama as the brain."""
import os
import stat
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "start-local.sh"


def _stub(path: Path, body: str) -> None:
    path.write_text("#!/usr/bin/env bash\n" + body)
    path.chmod(path.stat().st_mode | stat.S_IXUSR)


def _run(tmp_path: Path, ollama_running: bool = True, **env):
    bin_dir, log = tmp_path / "bin", tmp_path / "log"
    bin_dir.mkdir(exist_ok=True)
    _stub(bin_dir / "ollama", f"""echo "ollama $*" >> {log}
case "$1" in
  list) exit {0 if ollama_running else 1} ;;
  show) [[ "$2" == carcass-* ]] && exit 1; exit 0 ;;
esac
exit 0
""")
    _stub(bin_dir / "uv", f"""echo "uv $*" >> {log}
env | grep -E '^(CARCASS|ANTHROPIC)_' | sort >> {log}
""")
    clean = {k: v for k, v in os.environ.items() if not k.startswith("CARCASS_")}
    clean.update(PATH=f"{bin_dir}:{clean['PATH']}", CARCASS_DATA_DIR=str(tmp_path / "data"), CARCASS_NO_BROWSER="1", **env)
    r = subprocess.run(["bash", str(SCRIPT)], capture_output=True, text=True, env=clean, timeout=60)
    return r, (log.read_text() if log.exists() else "")


def test_script_is_valid_bash():
    assert subprocess.run(["bash", "-n", str(SCRIPT)]).returncode == 0


def test_starts_the_server_on_a_roomier_copy_of_the_local_model(tmp_path):
    r, log = _run(tmp_path, ANTHROPIC_API_KEY="sk-ant-stale")
    assert r.returncode == 0, r.stderr
    assert f"ollama create carcass-llama3.1-8b-16384 -f {tmp_path}/data/Modelfile" in log
    assert (tmp_path / "data" / "Modelfile").read_text() == "FROM llama3.1:8b\nPARAMETER num_ctx 16384\n"
    assert "uv run uvicorn carcass.app:app --host 127.0.0.1 --port 8787" in log
    for line in ("CARCASS_PROVIDER=local", "CARCASS_AI_MODEL=carcass-llama3.1-8b-16384",
                 "CARCASS_ALLOW_ANONYMOUS_OWNER=1", "CARCASS_LOCAL_TIMEOUT=900"):
        assert line in log.splitlines()
    assert "http://localhost:8787/station" in r.stdout
    assert "ANTHROPIC_API_KEY" not in log  # a stale Claude key never reaches the local server


def test_model_and_context_can_be_changed_and_a_token_turns_off_tokenless_sign_in(tmp_path):
    r, log = _run(tmp_path, CARCASS_LOCAL_MODEL="qwen3.5:2b", CARCASS_LOCAL_CONTEXT="8192", CARCASS_OWNER_TOKEN="t")
    assert r.returncode == 0, r.stderr
    assert "CARCASS_AI_MODEL=carcass-qwen3.5-2b-8192" in log.splitlines()
    assert "CARCASS_ALLOW_ANONYMOUS_OWNER" not in log


def test_says_so_when_ollama_is_not_running(tmp_path):
    r, log = _run(tmp_path, ollama_running=False)
    assert r.returncode == 1 and "ollama serve" in r.stderr and "uv run" not in log


def test_local_model_errors_say_what_went_wrong():
    from carcass.local_llm import LocalModelError
    from carcass.station import _api_error

    e = _api_error(LocalModelError("No AI server answered at http://127.0.0.1:11434/v1/chat/completions (timed out)."))
    assert e.status_code == 502 and e.detail["code"] == "upstream_error"
    assert "timed out" in e.detail["message"] and "API key" not in e.detail["message"]
