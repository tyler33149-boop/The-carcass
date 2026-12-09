"""The station as a desktop app (live/src/86-desktop.js, inlined into live/carcass-live.html)."""
import json
import pathlib
import re
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = ROOT / "live" / "carcass-live.html"
MOD = ROOT / "live" / "src" / "86-desktop.js"
NODE = shutil.which("node")


def run(expr: str):
    js = "globalThis.window = {};\n" + MOD.read_text() + f"\nprocess.stdout.write(JSON.stringify({expr}));"
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


@pytest.mark.skipif(NODE is None, reason="needs node")
def test_counts_only_pending_approvals():
    assert run('CX.desktop.pendingCount([{status: "pending"}, {status: "approved"}, {status: "pending"}, null])') == 2


@pytest.mark.skipif(NODE is None, reason="needs node")
def test_tray_label():
    assert run("[0, 1, 3].map(CX.desktop.trayLabel)") == ["No approvals waiting", "1 approval waiting", "3 approvals waiting"]


def test_page_declares_only_what_it_uses_and_starts_the_module():
    page = PAGE.read_text()
    manifest = re.search(r'<script type="application/json" id="claude-artifacts-manifest">(.*?)</script>', page).group(1)
    assert json.loads(manifest) == {"permissions": ["menu-bar", "notifications"]}
    assert "window.CX?.desktop?.start?.(use)" in page
    assert "/* 86-desktop.js */" in page   # built into the page
    src = MOD.read_text()
    assert "fs." not in src and "childProcess" not in src   # no file or command access
