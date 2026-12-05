"""The work mix in the live page (live/carcass-live.html, the block between crewmix:start and crewmix:end).

Command (Atlas, the overseers, Clerk) mustn't eat the crew's runs with status and check-in jobs, the work should
spread over the crew's areas, and dead ends that look like a missing tool go to Wrench, the toolsmith.
"""
import json
import pathlib
import re
import shutil
import subprocess

import pytest

PAGE = pathlib.Path(__file__).resolve().parent.parent / "live" / "carcass-live.html"
NODE = shutil.which("node")
HOUR = 3_600_000
NOW = 1000 * HOUR

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")

AGENTS = [
    {"id": "atlas", "name": "Atlas", "tier": "apex", "department": "command"},
    {"id": "orion", "name": "Orion", "rank": "overseer", "department": "command"},
    {"id": "clerk", "name": "Clerk", "department": "command"},
    {"id": "floater", "name": "Floater", "department": "command", "support": "floater"},
    {"id": "forge", "name": "Forge", "department": "product", "area": "Product"},
    {"id": "spark", "name": "Spark", "department": "marketing", "area": "Marketing"},
    {"id": "harbor", "name": "Harbor", "department": "sales", "area": "Sales & customers"},
]
# The page passes its own lookups; the tests use these.
HELPERS = """
const areaOf = a => a.area || "";
const isCmd = a => isCommandAgent(a, a.department);
const AG = %s;
const isCmdId = id => isCmd(AG.find(a => a.id === id));
const stats = tasks => mixStats(tasks, AG, %d, areaOf, isCmd);
""" % (json.dumps(AGENTS), NOW)


def run(expr: str):
    block = re.search(r"/\* crewmix:start.*?\*/(.*?)/\* crewmix:end \*/", PAGE.read_text(), re.S).group(1)
    js = block + HELPERS + f"\nprocess.stdout.write(JSON.stringify({expr}));"
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


def done(i, agent, prompt="Write pricing-page.md for the template kit", hours_ago=1):
    return {"id": f"d{i}", "agentId": agent, "agent": agent.title(), "prompt": prompt, "status": "done",
            "createdAt": NOW - hours_ago * HOUR - 1000, "finishedAt": NOW - hours_ago * HOUR}


def queued(agent, prompt, source="agent:Atlas"):
    return {"id": "q", "agentId": agent, "agent": agent.title(), "prompt": prompt, "source": source, "status": "queued", "createdAt": NOW}


def test_command_is_atlas_overseers_and_command_department_but_not_support_crew():
    assert run('AG.map(isCmd)') == [True, True, True, False, False, False, False]


def test_busywork_is_status_and_check_ins_with_nothing_to_make():
    assert run('isBusywork("Brief from Atlas:\\nGive me a status summary of the division and check in with each manager.")') is True
    assert run('isBusywork("Review progress across the team and update the tracker.")') is True
    assert run('isBusywork("Write the launch email sequence and save it as launch-emails.md.")') is False
    assert run('isBusywork("Draft three pricing options for the art prints and compare them with Etsy.")') is False


def test_mix_counts_command_share_and_finds_areas_with_no_work():
    tasks = [done(i, "atlas") for i in range(4)] + [done(10 + i, "forge") for i in range(4)] + [done(20, "orion", hours_ago=30)]
    st = run(f"stats({json.dumps(tasks)})")
    assert st["total"] == 8 and st["command"] == 4 and st["share"] == 0.5
    assert st["byArea"] == {"Product": 4}
    assert st["neglected"] == ["Marketing", "Sales & customers"]


def test_command_over_its_share_is_held_except_for_owner_and_engine_jobs():
    tasks = [done(i, "orion") for i in range(5)] + [done(10 + i, "forge") for i in range(4)]
    for src, held in [("agent:Atlas", True), ("owner", False), ("autopilot", False), ("team:Atlas", False), ("stuck:Forge", False)]:
        q = queued("clerk", "Draft the weekly plan for the owner as plan.md", source=src)
        got = run(f"commandHold({json.dumps(tasks)}, {json.dumps(q)}, stats({json.dumps(tasks)}), isCmdId, {NOW})")
        assert (got is not None) is held, src
    # the teams' own jobs are never held by the work mix
    q = queued("forge", "Give me a status summary")
    assert run(f"commandHold({json.dumps(tasks)}, {json.dumps(q)}, stats({json.dumps(tasks)}), isCmdId, {NOW})") is None


def test_a_second_status_job_for_command_within_three_hours_is_held():
    status = "Give me a status summary of the division and check in with each manager."
    tasks = [done(1, "orion", status, hours_ago=1)] + [done(10 + i, "forge") for i in range(3)]
    q = queued("orion", "Brief from Atlas:\nCheck in with your managers and summarise progress.")
    got = run(f"commandHold({json.dumps(tasks)}, {json.dumps(q)}, stats({json.dumps(tasks)}), isCmdId, {NOW})")
    assert got and "status" in got["why"]
    older = [done(1, "orion", status, hours_ago=5)] + [done(10 + i, "forge") for i in range(3)]
    assert run(f"commandHold({json.dumps(older)}, {json.dumps(q)}, stats({json.dumps(older)}), isCmdId, {NOW})") is None
    real = queued("orion", "Brief from Atlas:\nWrite the Growth division plan for the art prints as growth-plan.md.")
    assert run(f"commandHold({json.dumps(tasks)}, {json.dumps(real)}, stats({json.dumps(tasks)}), isCmdId, {NOW})") is None


def test_mix_note_names_untouched_areas_and_warns_when_command_is_heavy():
    tasks = [done(i, "atlas") for i in range(5)] + [done(10 + i, "forge") for i in range(4)]
    note = run(f'mixNote(stats({json.dumps(tasks)}), areas => " (leads: " + areas.join("/") + ")")')
    assert "Command 5 (56%)" in note and "Product 4" in note
    assert "No work at all in: Marketing, Sales & customers (leads: Marketing/Sales & customers)" in note
    assert "COMMAND IS OVER ITS SHARE" in note and "DIFFERENT area" in note
    assert "nothing finished" in run('mixNote(stats([]))')


def test_missing_tool_dead_ends_are_told_apart_from_bad_inputs():
    assert run('["Tool make_deck is not available for this agent", "403 Forbidden", "The vidIQ connector is not connected", "Needs an API key"].map(missingTool)') == [True, True, True, True]
    assert run('["No file named plan.md", "Price must be 1-50 CR.", "Say what is broken"].map(missingTool)') == [False, False, False]
