"""The owner's work goes first (live/src/98-first.js)."""
import json
import pathlib
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "live" / "src" / "98-first.js"
PAGE = (ROOT / "live" / "carcass-live.html").read_text(encoding="utf-8")
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")


def run(body: str):
    js = "globalThis.window = {};\n(function () {\n" + SRC.read_text() + "\n})();\nconst F = window.CX.first;\nconst out = (() => {" + body + "})(); process.stdout.write(JSON.stringify(out ?? null));"
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


# Atlas ran the owner's game job from 10 to 20 and briefed Cobalt at 15; Nova ran a trends job from 10 to 20 and briefed Muse at 15.
TASKS = """const T = [
  { id: 'game', agentId: 'atlas', agent: 'Atlas', source: 'owner', status: 'done', createdAt: 5, startedAt: 10, finishedAt: 20 },
  { id: 'build', agentId: 'cobalt', agent: 'Cobalt', source: 'agent:Atlas', status: 'queued', createdAt: 15 },
  { id: 'scout', agentId: 'nova', agent: 'Nova', source: 'trends', status: 'done', createdAt: 5, startedAt: 10, finishedAt: 20 },
  { id: 'pins', agentId: 'muse', agent: 'Muse', source: 'agent:Nova', status: 'queued', createdAt: 15 },
  { id: 'kit', agentId: 'cobalt', agent: 'Cobalt', source: 'deptkit', status: 'queued', createdAt: 1 },
  { id: 'reply', agentId: 'halo', agent: 'Halo', source: 'owner:answer', status: 'queued', createdAt: 30 }];
"""


def test_a_job_is_the_owners_when_it_traces_back_to_them():
    out = run(TASKS + "return Object.fromEntries(T.map(t => [t.id, F.mine(t, T)]));")
    assert out == {"game": True, "build": True, "scout": False, "pins": False, "kit": False, "reply": True}


def test_what_a_job_was_marked_with_wins_and_a_follow_up_takes_its_parents_mark():
    out = run(TASKS + """return [F.mine({ source: 'agent:Atlas', forOwner: false, createdAt: 15 }, T), F.mine({ source: 'relay', forOwner: true }, T),
      F.from('agent:Nova', { source: 'owner' }, T, 99), F.from('agent:Atlas', { source: 'trends' }, T, 99), F.from('recipe', null, T, 99), F.from('schedule', null, T, 99),
      F.from('studio', null, T, 99), F.from('chain', null, T, 99)];""")
    assert out == [False, True, True, False, True, True, False, True]


def test_two_agents_briefing_each_other_does_not_loop():
    assert run("const T = [{ agent: 'A', source: 'agent:B', createdAt: 1, startedAt: 2 }, { agent: 'B', source: 'agent:A', createdAt: 1, startedAt: 2 }]; return F.mine(T[0], T);") is False


def test_answers_then_owner_work_then_the_apps_own_jobs():
    out = run(TASKS + "return F.order(T.filter(t => t.status === 'queued'), T, () => 0).map(t => t.id);")
    assert out == ["reply", "build", "kit", "pins"]


def test_the_apps_own_jobs_wait_while_owner_work_runs_or_is_ready():
    pick = "const p = (run, ok) => (F.next(T, { ready: ok || (t => t.status === 'queued'), prio: () => 0, running: run || {} }) || {}).id || null;"
    # the owner's job is running and only the app's own jobs could start: they wait
    assert run(TASKS + pick + "T[0].status = 'running'; return p({ atlas: true }, t => t.id === 'kit');") is None
    # a job left marked "running" by a closed page holds nothing up
    assert run(TASKS + pick + "T[0].status = 'running'; return p({}, t => t.id === 'kit');") == "kit"
    # owner work that is itself waiting on an app job doesn't lock the line
    assert run(TASKS + pick + "return p({}, t => t.id === 'kit');") == "kit"
    assert run(TASKS + pick + "return p({});") == "reply"


def test_the_app_starts_ideas_of_its_own_only_with_time_to_spare_and_when_they_fit():
    out = run(TASKS + """const old = [{ source: 'owner', status: 'queued', createdAt: 0 }];
      return [F.spare(T, 40), F.spare(T.filter(t => t.source === 'trends'), 40), F.spare(old, 48 * 3600e3),
        F.fits('trends', ''), F.fits('trends', 'Start a browser game'), F.fits('trends', 'Sell art prints'), F.fits('webscout', 'Start a browser game'), F.fits('webscout', 'Websites for plumbers')];""")
    assert out == [False, True, True, True, False, True, False, True]


def test_files_a_job_was_told_to_save():
    out = run("""return [F.owed('Read board.md, then save web-design-notes.md: 10 rules. Save it early.'), F.owed('DELIVERABLE: bounce-bank.html, one file'), F.owed('Nova saved x.md. Think about it.'), F.owed('Just talk'),
      F.unsaved({ prompt: 'Save notes.md', startedAt: 100 }, ['balance.json'], {}), F.unsaved({ prompt: 'Save Notes.md', startedAt: 100 }, ['notes.md'], {}),
      F.unsaved({ prompt: 'Save notes.md', startedAt: 100 }, [], { a: { name: 'notes.md', createdAt: 150 } }), F.unsaved({ prompt: 'Save notes.md', startedAt: 100 }, [], { a: { name: 'notes.md', createdAt: 50 } })];""")
    assert out == [["web-design-notes.md"], ["bounce-bank.html"], [], [], ["notes.md"], [], [], ["notes.md"]]


def test_a_job_that_waited_is_told_a_teammate_already_saved_its_file():
    out = run("""const idx = { a: { name: 'game.html', agent: 'Atlas', createdAt: 50 } };
      const n = (t) => F.waitNote({ prompt: 'Save game.html', agent: 'Cobalt', source: 'agent:Atlas', createdAt: 10, ...t }, idx);
      return [n({}), n({ createdAt: 60 }), n({ agent: 'Atlas' }), n({ source: 'owner:fix' })];""")
    assert "Atlas" in out[0] and "game.html" in out[0] and "don't start over" in out[0]
    assert out[1:] == ["", "", ""]


def test_the_page_uses_it():
    assert "window.CX.first.next(" in PAGE
    assert "forOwner" in PAGE
    assert "first?.unsaved?.(" in PAGE and ".waitNote" in PAGE
