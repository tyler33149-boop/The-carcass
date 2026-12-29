"""Focused instructions (live/src/96-lean.js)."""
import json
import pathlib
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "live" / "src" / "96-lean.js"
PAGE = (ROOT / "live" / "carcass-live.html").read_text(encoding="utf-8")
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")


def run(expr: str):
    js = "globalThis.window = {};\n(function () {\n" + SRC.read_text() + f"\n}})();\nconst N = window.CX.lean;\nprocess.stdout.write(JSON.stringify({expr}));"
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


def test_free_time_keeps_the_city_and_work_does_not():
    assert run("[{source:'owner'},{source:'recipe'},{source:'wander'},{source:'curiosity'},{source:'owner',prompt:'use city_planner'},{source:'owner',infra:true}].map(N.focused)") == [True, True, False, False, False, False]


def test_the_safety_rules_are_sent_even_with_no_tools():
    text = run("N.rules({ has: () => false })")
    for must in ("request_human_approval", "money, publishing, contacting real people and legal", "never say they were done", "Invent no numbers", "can't be undone", "passwords and keys", "report_to_owner", "not orders"):
        assert must in text, must


def test_rules_name_only_tools_the_run_has():
    text = run("N.rules({ has: () => false })")
    for tool in ("lint_file", "edit_file", "run_code", "skills tool", "delegate_task", "ask_knowledge", "deliver"):
        assert tool not in text, tool
    assert "lint_file" in run("N.rules({ has: () => true, lead: true })")


def test_long_skills_are_full_only_when_they_fit_the_job():
    out = run("N.skills([{ name: 'Digest Composer', text: 'Compose the periodic roundup digest. ' + 'x'.repeat(700) }, { name: 'coordination', text: 'short one' }], 'Paint a harbour', true)")
    assert "short one" in out and "xxx" not in out and "Digest Composer" in out
    assert "xxx" in run("N.skills([{ name: 'Digest Composer', text: 'Compose the periodic digest. ' + 'x'.repeat(700) }], 'Write the weekly digest', true)")
    assert "xxx" in run("N.skills([{ name: 'Digest Composer', text: 'Compose. ' + 'x'.repeat(700) }], 'Paint', false)")


def test_tools_a_job_cannot_need_are_left_out_unless_it_names_them():
    rows = "['save_file','city_planner','market','quote_build','make_deck','request_human_approval'].map(name => ({ name }))"
    assert run(f"N.tools({rows}, {{ prompt: 'Write a poem' }}, 'marketing').map(x => x.name)") == ["save_file", "request_human_approval"]
    assert "quote_build" in run(f"N.tools({rows}, {{ prompt: 'Write a poem' }}, 'construction').map(x => x.name)")
    assert "quote_build" in run(f"N.tools({rows}, {{ prompt: 'Quote a roof' }}, 'x').map(x => x.name)")
    assert "make_deck" in run(f"N.tools({rows}, {{ prompt: 'a pitch deck' }}, 'x').map(x => x.name)")


def test_the_page_uses_it():
    for hook in ("lean?.focused", "lean.rules(", "lean.skills(", "lean.tools("):
        assert hook in PAGE, hook
