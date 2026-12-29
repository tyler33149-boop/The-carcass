"""The Jobs list (live/src/97-jobs.js)."""
import json
import pathlib
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "live" / "src" / "97-jobs.js"
PAGE = (ROOT / "live" / "carcass-live.html").read_text(encoding="utf-8")
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")


def run(body: str):
    js = ("globalThis.window = {}; globalThis.document = { readyState: 'loading', addEventListener() {} };\n(function () {\n" + SRC.read_text()
          + "\n})();\nconst J = window.CX.jobs;\n(async () => process.stdout.write(JSON.stringify(await (async () => {" + body + "})())))();")
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


def test_working_first_then_waiting_then_the_newest():
    out = run("""const T = [{ id: 'old', status: 'done', finishedAt: 1 }, { id: 'q', status: 'queued', createdAt: 2 }, { id: 'new', status: 'error', finishedAt: 9 }, { id: 'r', status: 'running', startedAt: 3 }];
      return [J.list(T, 'all', 9).rows.map(t => t.id), J.list(T, 'stopped', 9).rows.map(t => t.id), J.list(T, 'all', 1).total, T[0].id];""")
    assert out == [["r", "q", "new", "old"], ["new"], 4, "old"]


def test_only_stopped_jobs_can_be_tried_again():
    out = run("""const w = []; globalThis.S = { tasks: [{ id: 'e', status: 'error', trail: ['x'] }, { id: 'd', status: 'done' }, { id: 'r', status: 'running' }] };
      globalThis.db = { doc: p => ({ update: async d => w.push([p, d.status, d.resumeN]) }) };
      return [await J.retry('e'), await J.retry('d'), await J.retry('r'), await J.retry('nope'), w];""")
    assert out == [True, False, False, False, [["tasks/e", "queued", 1]]]


def test_the_page_has_the_section():
    assert '<section id="jobs" hidden></section>' in PAGE and "/* 97-jobs.js */" in PAGE and "files: [...made].slice(0, 8)" in PAGE
