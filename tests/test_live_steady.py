"""Steady runs (live/src/94-steady.js): waiting jobs survive a closed page, cut-off jobs continue, connections retry."""
import json
import pathlib
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "live" / "src" / "94-steady.js"
PAGE = (ROOT / "live" / "carcass-live.html").read_text(encoding="utf-8")
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")


def run(expr: str):
    js = ("globalThis.window = {}; globalThis.document = { readyState: 'loading', addEventListener() {} };\n(function () {\n"
          + SRC.read_text() + "\n})();\nconst K = window.CX.steady, NOW = 1.8e12, M = 60e3;\n"
          + f"process.stdout.write(JSON.stringify({expr}));")
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


def test_a_waiting_job_survives_a_closed_page_but_timely_jobs_expire():
    assert run("K.staleWhy({ source: 'recipe' }, 100)") is None
    assert run("K.staleWhy({ source: 'agent:Nova' }, 100)") is None
    assert "100 hours" in run("K.staleWhy({ source: 'trends' }, 100)")
    assert run("K.staleWhy({ source: 'trends' }, 5)") is None
    assert "15 days" in run("K.staleWhy({ source: 'agent:Nova' }, 15 * 24)")


def test_connection_retries_back_off_then_stop():
    assert run("[{}, { retries: 1 }, { retries: 2 }, { retries: 3 }, { retried: true }].map(K.retryIn)") == [60000, 180000, 480000, None, 180000]


def test_an_orphan_is_a_running_job_with_no_heartbeat():
    out = run("""[
      { status: 'running', startedAt: NOW - 9 * M, beatAt: NOW - 5 * M }, { status: 'running', startedAt: NOW - 9 * M, beatAt: NOW - 1 * M },
      { status: 'running', startedAt: NOW - 9 * M }, { status: 'running', startedAt: NOW - 16 * M }, { status: 'queued', startedAt: NOW - 90 * M },
      { status: 'running', startedAt: NOW - 1 * M, beatAt: NOW - 90 * M }].map(t => K.orphan(t, NOW))""")
    assert out == [True, False, False, True, False, False]


def test_a_cut_off_job_is_requeued_with_its_count_and_stops_after_four():
    one = run("K.requeue(Object.freeze({ id: 'a', status: 'running' }), 'the page closed', NOW)")
    assert one["status"] == "queued" and one["resumeN"] == 1 and "page closed" in one["note"] and "prompt" not in one
    last = run("K.requeue({ resumeN: 3 }, 'the page closed', NOW)")
    assert last["status"] == "error" and "4 times" in last["result"] and last["finishedAt"] == 1.8e12


def test_a_cut_after_new_saved_work_starts_the_count_again_up_to_a_limit():
    out = run("[K.requeue({ resumeN: 3, cuts: 3, saves: 2, cutSaves: 1 }, 'x', NOW), K.requeue({ resumeN: 3, cuts: 3, saves: 1, cutSaves: 1 }, 'x', NOW), K.requeue({ resumeN: 1, cuts: 11, saves: 9, cutSaves: 1 }, 'x', NOW)]")
    assert [x["status"] for x in out] == ["queued", "error", "error"] and out[0]["resumeN"] == 1 and out[0]["cutSaves"] == 2


def test_a_long_build_is_told_to_save_a_rough_version_first():
    out = run("""[K.draftNote({ source: 'agent:Atlas', prompt: 'Build it' }, ['notes.md', 'game.html']), K.draftNote({ source: 'owner', prompt: 'Make me a small quiz game' }, []),
      K.draftNote({ source: 'owner', prompt: 'Write a price sheet' }, ['prices.md']), K.draftNote({ source: 'qa:Forge', prompt: 'x' }, ['game.html']), K.draftNote({ source: 'owner:fix', fixOf: 'a', prompt: 'x' }, ['game.html'])]""")
    assert "small version of game.html" in out[0] and "edit_file" in out[0] and out[1] and out[2:] == ["", "", ""]
    assert "steady?.draftNote?.(" in PAGE


def test_resume_note_lists_what_was_done_and_is_empty_on_a_first_run():
    assert run("K.resumeNote({ trail: ['saved a.md'] })") == ""
    note = run("K.resumeNote({ resumeN: 1, trail: ['read b.md', 'saved a.md'], partial: 'Half the guide' })")
    assert "saved a.md" in note and "Half the guide" in note and "Don't start over" in note


def test_a_job_paused_by_the_usage_limit_also_continues():
    assert "saved a.md" in run("K.resumeNote({ paused: true, trail: ['saved a.md'] })")
    assert run("K.resumeNote({ paused: true, trail: [] })") == ""
    assert 'note: "paused by usage limit", paused: true' in PAGE


def test_trail_drops_repeats_and_keeps_the_newest():
    out = run("K.addStep(Array.from({ length: 30 }, (_, i) => 's' + i), 's30')")
    assert len(out) == 20 and out[-1] == "s30"
    assert run("K.addStep(['a'], 'a')") == ["a"]


def test_sweep_requeues_lost_jobs_but_never_ones_the_cloud_or_another_page_has():
    js = ("globalThis.window = { CX: { cloud: { cloudHeld: t => t.id === 'cloud' } } }; globalThis.document = { readyState: 'loading', addEventListener() {} };\n(function () {\n"
          + SRC.read_text() + """\n})();
      const old = { status: 'running', startedAt: 1, createdAt: 1 }, wrote = {};
      const store = { lost: old, cloud: old, taken: { status: 'running', startedAt: Date.now(), beatAt: Date.now() }, gone: { status: 'done' } };
      globalThis.S = { loaded: true, canWrite: true, tasks: Object.keys(store).map(id => ({ id, ...old })) };
      globalThis.db = { doc: p => { const id = p.split('/')[1]; return { get: async () => ({ exists: true, data: () => store[id] }), update: async d => { wrote[id] = d; } }; } };
      window.CX.steady.sweep().then(async n => { S.canWrite = false; const m = await window.CX.steady.sweep(); process.stdout.write(JSON.stringify([n, m, Object.keys(wrote), wrote.lost.status])); });""")
    assert json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout) == [1, 0, ["lost"], "queued"]


def test_the_page_uses_it():
    for hook in ("K.staleWhy(t, a.hrs)", "steady?.resumeNote", "steady?.retryIn", "steady?.start", "steady?.beat"):
        assert hook in PAGE, hook
