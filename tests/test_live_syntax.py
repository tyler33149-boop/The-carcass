"""Every inline script in the built station page parses (a stray comment or brace breaks the whole page)."""
import re
import shutil
import subprocess
from pathlib import Path

import pytest

PAGE = Path(__file__).resolve().parent.parent / "live" / "carcass-live.html"


@pytest.mark.skipif(not shutil.which("node"), reason="node is not installed")
def test_every_inline_script_parses(tmp_path):
    blocks = re.findall(r"<script(?![^>]*\bsrc=)([^>]*)>(.*?)</script>", PAGE.read_text(encoding="utf-8"), re.S)
    checked = 0
    for i, (attrs, body) in enumerate(blocks):
        if "json" in attrs or not body.strip():
            continue
        f = tmp_path / f"block{i}.js"
        f.write_text(body, encoding="utf-8")
        r = subprocess.run(["node", "--check", str(f)], capture_output=True, text=True, timeout=120)
        assert r.returncode == 0, f"script {i} does not parse:\n{r.stderr[:800]}"
        checked += 1
    assert checked >= 2  # the modules block and the main script
