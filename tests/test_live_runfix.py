"""Two run fixes in the live page (live/carcass-live.html).

webstate: a web connector problem pauses lookups for a few minutes, not until the page is reloaded.
turns: a run that used up its tool turns has its summary filed as the report instead of a wasted follow-up run.
"""
import json
import pathlib
import re
import shutil
import subprocess

import pytest

PAGE = pathlib.Path(__file__).resolve().parent.parent / "live" / "carcass-live.html"
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")


def run(block: str, expr: str):
    page = PAGE.read_text()
    code = re.search(rf"/\* {block}:start.*?\*/(.*?)/\* {block}:end \*/", page, re.S).group(1)
    js = code + f"\nprocess.stdout.write(JSON.stringify({expr}));"
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


def test_web_problem_clears_after_the_retry_window():
    assert run("webstate", '(setWebProblem("needs OK", 0), [webProblemNow(1000), webProblemNow(WEB_RETRY_MS)])') == ["needs OK", ""]


def test_a_working_lookup_clears_the_problem_at_once():
    assert run("webstate", '(setWebProblem("hiccup", 0), webWorked(), webProblemNow(1))') == ""


def test_no_problem_by_default():
    assert run("webstate", "webProblemNow()") == ""


def test_out_of_turns_files_the_report_instead_of_a_rerun():
    assert run("turns", 'needsFollowUp("done", "I saved the file. Not done: the board post.", 0)') is False


def test_cut_short_or_timeout_still_gets_one_follow_up():
    assert run("turns", 'needsFollowUp("done", "text\\n\\n[Cut short. Ask for less at a time.]", 0)') is True
    assert run("turns", 'needsFollowUp("timeout", "", 1)') is True


def test_follow_ups_stop_after_two():
    assert run("turns", 'needsFollowUp("timeout", "", 2)') is False


def test_page_uses_the_helpers():
    page = PAGE.read_text()
    assert "let mcp = null, webProblem" not in page
    assert "const unfinished = needsFollowUp(status, result, t.contN);" in page
    assert page.count("webWorked();") >= 2
