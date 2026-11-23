"""Run engineering Python (physics, CAD, BOM) in a separate, limited process (Module D, hardened).

The AI writes the script; this runs it with:
- a clean environment: no API keys, tokens or other secrets from the server's environment
- Python's isolated mode (-I), so files planted in the job folder can't hijack imports
- limits on CPU time, memory and file size (on Linux and macOS), and a wall-clock timeout that
  kills the whole process group
- a folder per workspace and job, and only plain result files listed as artifacts

This is containment, not a security boundary: the script can still use the network and anything
the server's user can read. That is why the tool is off unless CARCASS_ENGINEERING=1 and then
only runs for the owner's workspace.
"""

import os
import re
import signal
import subprocess
import sys
import time
from pathlib import Path

from . import config

JOB_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\Z")  # \Z: no trailing newline
ARTIFACT_EXT = {".dxf", ".step", ".stp", ".stl", ".csv", ".pdf", ".json", ".svg", ".png", ".txt"}
MAX_CODE_CHARS = 60_000
MEMORY_BYTES = 3 * 1024 ** 3      # CAD kernels need headroom
MAX_FILE_BYTES = 64 * 1024 ** 2

# Runs first inside the child: apply the limits, then run the script as __main__.
_LAUNCHER = """
import runpy, sys
try:
    import resource
    for key, value in ((resource.RLIMIT_CPU, {cpu}), (resource.RLIMIT_AS, {mem}),
                       (resource.RLIMIT_FSIZE, {fsize}), (resource.RLIMIT_CORE, 0)):
        try:
            resource.setrlimit(key, (value, value))
        except (ValueError, OSError):
            pass
except ImportError:
    pass
script = sys.argv[1]
sys.argv = [script]
runpy.run_path(script, run_name="__main__")
"""


def job_dir(ws_id: int, job_id: str) -> Path:
    if not JOB_ID.match(job_id or ""):
        raise ValueError("Job ids use letters, digits, - and _ (up to 64), e.g. CAB-711.")
    return config.ARTIFACTS_DIR / str(int(ws_id)) / job_id


def list_artifacts(folder: Path) -> list[str]:
    if not folder.is_dir():
        return []
    return sorted(f.name for f in folder.iterdir()
                  if f.is_file() and not f.is_symlink() and f.suffix.lower() in ARTIFACT_EXT)


def artifact_path(ws_id: int, job_id: str, filename: str) -> Path | None:
    """The file to serve, or None when it doesn't exist or would escape the job folder."""
    try:
        folder = job_dir(ws_id, job_id).resolve()
    except ValueError:
        return None
    target = (folder / filename).resolve()
    if target.parent != folder or not target.is_file() or target.suffix.lower() not in ARTIFACT_EXT:
        return None
    return target


def run_engineering_script(python_code: str, ws_id: int, job_id: str, timeout_sec: int | None = None) -> dict:
    timeout = max(1, min(int(timeout_sec or config.ENGINEERING_TIMEOUT), 300))
    if len(python_code or "") > MAX_CODE_CHARS:
        return {"success": False, "stdout": "", "stderr": f"Script too long (max {MAX_CODE_CHARS} characters).",
                "artifacts": [], "output_dir": ""}
    folder = job_dir(ws_id, job_id)
    folder.mkdir(parents=True, exist_ok=True)
    script = folder / f"run_{int(time.time() * 1000)}.py"
    script.write_text(python_code, encoding="utf-8")
    env = {"PATH": os.defpath, "HOME": str(folder), "PYTHONDONTWRITEBYTECODE": "1", "PYTHONIOENCODING": "utf-8",
           "MPLBACKEND": "Agg", "OMP_NUM_THREADS": "1", "OPENBLAS_NUM_THREADS": "1"}
    if os.name == "nt":
        env["SYSTEMROOT"] = os.environ.get("SYSTEMROOT", "")
    launcher = _LAUNCHER.format(cpu=timeout + 1, mem=MEMORY_BYTES, fsize=MAX_FILE_BYTES)
    proc = subprocess.Popen([sys.executable, "-I", "-c", launcher, str(script)], cwd=str(folder), env=env,
                            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                            start_new_session=(os.name == "posix"))
    timed_out = False
    try:
        out, err = proc.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        timed_out = True
        try:
            if os.name == "posix":
                os.killpg(proc.pid, signal.SIGKILL)
            else:
                proc.kill()
        except (ProcessLookupError, PermissionError):
            pass
        out, err = proc.communicate()
    return {
        "success": proc.returncode == 0 and not timed_out,
        "stdout": (out or "")[-3000:],
        "stderr": (f"Execution timed out ({timeout}s limit).\n" if timed_out else "") + (err or "")[-2000:],
        "artifacts": list_artifacts(folder),
        "output_dir": str(folder),
    }
