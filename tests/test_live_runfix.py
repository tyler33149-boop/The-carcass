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
    assert "const unfinished = needsFollowUp(status, result, t.contN) || (unsaved.length > 0 && (t.contN || 0) < 1);" in page
    assert page.count("webWorked();") >= 2


# labfiles: run_code can read saved station files the agent names as inputs, and nothing else.
def test_input_names_are_cleaned_and_capped():
    assert run("labfiles", "labInputNames([' a.csv ', 'a.csv', '', 'b.json'])") == ["a.csv", "b.json"]
    assert run("labfiles", "labInputNames('one.txt')") == ["one.txt"]
    assert run("labfiles", "labInputNames(undefined)") == []
    assert "At most 8" in run("labfiles", "(() => { try { labInputNames([...Array(9).keys()].map(i => i + '.csv')) } catch (e) { return e.message } })()")
    assert run("labfiles", "labBase('../../etc/pa$$wd.txt')") == "pa_wd.txt"


def test_files_script_defines_read_file_and_cannot_break_out_of_its_script_tag():
    js = run("labfiles", """labFilesScript({'x.html': '</script><script>alert(1)</script>'})""")
    # the only closing tag is the script's own: file content can't end the script early
    assert js.count("</script>") == 1 and js.endswith("</script>")
    # run the script body: readFile returns the content, and an unknown name says what was passed
    body = js[len("<script>"):-len("</script>")]
    got = run("labfiles", "(() => { const window = globalThis; " + body.replace("window.", "globalThis.") +
              "; let miss; try { readFile('nope.csv') } catch (e) { miss = e.message } return [readFile('x.html'), miss] })()")
    assert got[0] == "</script><script>alert(1)</script>" and "Inputs: x.html" in got[1]


def test_run_code_passes_inputs_to_every_kind_of_run():
    page = PAGE.read_text()
    tool = re.search(r'name: "run_code".*?\n      } },', page, re.S).group(0)
    assert "inputs: { type: \"array\"" in tool and "labInputNames(inputs)" in tool and "LAB_INPUT_BYTES" in tool
    assert "runLab({ kind, src, test" in tool and "files })" in tool
    doc = re.search(r"function labDoc.*?\n}\n", page, re.S).group(0)
    assert doc.count("labFilesScript(files)") == 3 and "py.FS.writeFile(n,c)" in doc


# botwall: a site that blocks automated reading is read through search results and not fetched again for a day.
def test_bot_walls_are_spotted_and_held_for_a_day():
    got = run("botwall", """[isBotCheck("Just a moment...", null), isBotCheck("", {code: "bot_blocked"}), isBotCheck("", {message: "HTTP 403 Forbidden"}),
        isBotCheck("A long real page ".repeat(40), null), isBotCheck("", {message: "timeout"})]""")
    assert got == [True, True, True, False, False]
    assert run("botwall", "(markBotWall('www.etsy.com', 0), [botWalled('www.etsy.com', 1000), botWalled('www.etsy.com', BOT_HOLD_MS), botWalled('www.etsy.com', 1)])") == [True, False, False]


def test_blocked_pages_become_a_site_search():
    assert run("botwall", "botQuery('https://www.etsy.com/listing/123456/valentine-printable-card-set')") == "site:etsy.com valentine printable card set"
    assert run("botwall", "botQuery('https://www.etsy.com/search?q=wedding+planner+pdf')") == "site:etsy.com wedding planner pdf"


def test_web_fetch_uses_the_fallback_instead_of_failing():
    page = PAGE.read_text()
    fetch = re.search(r"async function webFetch.*?\n}\n", page, re.S).group(0)
    assert "botWalled(hostOf(href))" in fetch and fetch.count("botFallback(agent, href)") == 3 and "markBotWall" in fetch
