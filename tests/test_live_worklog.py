"""The work log in the live page (live/carcass-live.html, the block between worklog:start and worklog:end).

A job the crew already finished isn't run again without the owner's say-so, and autopilot stops every few rounds
to check in with the owner.
"""
import json
import pathlib
import re
import shutil
import subprocess

import pytest

PAGE = pathlib.Path(__file__).resolve().parent.parent / "live" / "carcass-live.html"
NODE = shutil.which("node")
DAY = 86_400_000
NOW = 100 * DAY

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")


def run(expr: str):
    page = PAGE.read_text()
    words = re.search(r"(const STOPW = .*?\n)const sameQuestion", page, re.S).group(1)  # kwords and kwMatch
    block = re.search(r"/\* worklog:start.*?\*/(.*?)/\* worklog:end \*/", page, re.S).group(1)
    js = words + block + f"\nprocess.stdout.write(JSON.stringify({expr}));"
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


BRIEF = "Brief from Atlas:\nWrite the landing page copy for the budgeting template kit: headline, three benefits and a call to action."


def done(i, prompt=BRIEF, agent="forge", hours_ago=2, source="agent:Atlas"):
    return {"id": f"d{i}", "agentId": agent, "agent": "Forge", "prompt": prompt, "source": source,
            "status": "done", "finishedAt": NOW - hours_ago * 3_600_000, "createdAt": NOW - hours_ago * 3_600_000 - 1000,
            "result": f"Saved landing-copy.md (run {i})"}


def queued(prompt=BRIEF, agent="forge", source="agent:Atlas", **extra):
    return {"id": "q", "agentId": agent, "agent": "Forge", "prompt": prompt, "source": source, "status": "queued",
            "createdAt": NOW, **extra}


def test_same_job_ignores_who_briefed_it_and_small_rewording():
    other = "Brief from Scribe:\nWrite landing page copy for the budgeting template kit: a headline, 3 benefits and a call to action."
    assert run(f"sameJob({json.dumps(BRIEF)}, {json.dumps(other.replace('3 benefits', 'three benefits'))})") is True


def test_different_numbers_or_files_are_different_jobs():
    a = "Write video script 1 for the budgeting template kit: hook, problem, demo and call to action."
    b = "Write video script 2 for the budgeting template kit: hook, problem, demo and call to action."
    assert run(f"sameJob({json.dumps(a)}, {json.dumps(b)})") is False
    c = "Review guide.md for the budgeting template kit and fix every error the checker flagged."
    d = "Review faq.md for the budgeting template kit and fix every error the checker flagged."
    assert run(f"sameJob({json.dumps(c)}, {json.dumps(d)})") is False


def test_unrelated_jobs_do_not_match():
    other = "Brief from Atlas:\nFind five subreddits where freelancers ask about budgeting, with links and member counts."
    assert run(f"sameJob({json.dumps(BRIEF)}, {json.dumps(other)})") is False


def test_a_job_done_twice_today_is_held_the_third_time():
    tasks = [done(1), done(2, hours_ago=5)]
    r = run(f"repeatCheck({json.dumps(tasks + [queued()])}, {json.dumps(queued())}, {NOW})")
    assert r["count"] == 2 and "2 times" in r["why"] and r["earlier"]["id"] == "d1"


def test_once_is_fine_and_old_runs_do_not_count():
    assert run(f"repeatCheck({json.dumps([done(1)])}, {json.dumps(queued())}, {NOW})") is None
    tasks = [done(1, hours_ago=30), done(2, hours_ago=40)]
    assert run(f"repeatCheck({json.dumps(tasks)}, {json.dumps(queued())}, {NOW})") is None


def test_twenty_repeats_stop_at_the_third():
    """The bug the owner saw: one agent ran the same job 20 times."""
    tasks, ran = [], 0
    for i in range(20):
        t = queued(source="factory") | {"id": f"t{i}"}
        if run(f"repeatCheck({json.dumps(tasks)}, {json.dumps(t)}, {NOW})"):
            break
        tasks.append(done(i, hours_ago=1, source="factory"))
        ran += 1
    assert ran == 2


def test_the_owner_schedules_and_approved_redos_are_never_held():
    tasks = json.dumps([done(1), done(2), done(3)])
    for t in (queued(source="owner"), queued(source="owner:approval"), queued(source="schedule"),
              queued(source="autopilot"), queued(redoOk=True), queued(cont=True)):
        assert run(f"repeatCheck({tasks}, {json.dumps(t)}, {NOW})") is None, t


def test_the_same_job_already_running_is_dropped():
    running = done(9) | {"status": "running"}
    r = run(f"repeatCheck({json.dumps([running])}, {json.dumps(queued())}, {NOW})")
    assert r["drop"] is True


def test_done_before_finds_the_newest_match_for_that_agent_only():
    tasks = [done(1, hours_ago=48), done(2, hours_ago=3), done(3, agent="spark")]
    r = run(f"doneBefore({json.dumps(tasks)}, 'forge', {json.dumps(BRIEF)}, {NOW - 7 * DAY})")
    assert [x["id"] for x in r] == ["d2", "d1"]


def test_checkpoint_after_three_autopilot_rounds_without_the_owner():
    owner_job = {"id": "o", "source": "owner", "createdAt": NOW - 10_000, "status": "done"}
    rounds = [{"id": f"a{i}", "source": "autopilot", "createdAt": NOW - 9_000 + i, "status": "done"} for i in range(3)]
    st = run(f"checkpointState({json.dumps([owner_job] + rounds[:2])}, [], [], 3)")
    assert st["rounds"] == 2 and st["due"] is False
    st = run(f"checkpointState({json.dumps([owner_job] + rounds)}, [], [], 3)")
    assert st["rounds"] == 3 and st["due"] is True


def test_any_owner_decision_resets_the_count_and_zero_means_never():
    rounds = [{"id": f"a{i}", "source": "autopilot", "createdAt": NOW - 9_000 + i} for i in range(5)]
    decided = [{"status": "approved", "decidedAt": NOW - 8_998}]  # after the first three rounds
    assert run(f"checkpointState({json.dumps(rounds)}, {json.dumps(decided)}, [], 3)")["rounds"] == 2
    answered = [{"createdAt": NOW}]
    assert run(f"checkpointState({json.dumps(rounds)}, [], {json.dumps(answered)}, 3)")["due"] is False
    assert run(f"checkpointState({json.dumps(rounds)}, [], [], 0)")["due"] is False


def test_the_page_wires_the_work_log_in():
    page = PAGE.read_text()
    assert "repeatCheck(S.tasks, t, now())" in page  # the runner checks before every job
    assert "doneBefore(S.tasks, target.id, full" in page  # delegate_task refuses finished work
    assert "await checkpointIfDue(atlas)" in page  # autopilot stops to check in
    assert 'p.kind === "repeat" && d.d === "approved"' in page  # approving a repeat runs it once more
    assert "checkEvery: checkEvery()" in page  # the Check-ins setting is saved
