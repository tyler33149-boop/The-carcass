"""Matching each job to the brain it needs (live/carcass-live.html, the block between jobroute:start and jobroute:end).

Cheap work (hand-offs, status, tidying, short lookups) runs on the quick brain (Haiku), regular work on Standard
(Sonnet), and only hard work (strategy, code, money, law, diagnosing failures) on the deepest brain (Opus).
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


def run(expr: str):
    block = re.search(r"/\* jobroute:start.*?\*/(.*?)/\* jobroute:end \*/", PAGE.read_text(), re.S).group(1)
    js = block + f"\nprocess.stdout.write(JSON.stringify({expr}));"
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


def brain(source, prompt, **extra):
    return run(f"jobBrain({json.dumps({'source': source, 'prompt': prompt, **extra})}).brain")


def route(task, **opts):
    return run(f"routeBrain({json.dumps(task)}, {json.dumps(opts)})")


@pytest.mark.parametrize("source,prompt", [
    ("owner:approval", "The owner approved your shop listing. Don't propose it again."),
    ("lead:answer", "Nova answered your question.\nQuestion: which niche?\nAnswer: planners. Carry on."),
    ("wander", "Walk the city and note one thing worth building."),
    ("trends", "Scan what's trending this week and post three ideas."),
    ("agent:Atlas", "Brief from Atlas:\nGive me a status summary of the division and check in with each manager."),
    ("owner", "Proofread the product description and fix the typos."),
    ("owner", "Translate the product title into Spanish."),
])
def test_cheap_jobs_get_the_quick_brain(source, prompt):
    assert brain(source, prompt) == "quick"


@pytest.mark.parametrize("source,prompt", [
    ("owner", "Write a 20-page ebook on budgeting for students and save it as budget-ebook.md"),
    ("agent:Nova", "Research the top 10 sellers of printable planners on Etsy and save their prices to planners.csv"),
    ("schedule", "SCHEDULED JOB (daily): draft three new product ideas for the shop."),
    # planning and combining stay on Standard even when the brief says check-in
    ("autopilot", "AUTOPILOT CHECK-IN. The team's queue is empty, so it's your turn to plan the next steps."),
    ("team:Forge", "Your team finished the briefs you handed out. Combine it into your department's finished deliverable."),
    ("tooling:sweep", "TOOL SWEEP: since your last run, 2 dead ends looked like a missing tool."),
])
def test_regular_jobs_get_standard(source, prompt):
    assert brain(source, prompt) == "default"


@pytest.mark.parametrize("source,prompt", [
    ("owner", "Build a website for the shop with a product page and checkout."),
    ("agent:Atlas", "Brief from Atlas:\nWrite the go-to-market strategy for the planner line."),
    ("owner", "Debug why the game crashes on level 2 and find the root cause."),
    ("agent:Ledger", "Make a financial model with cash flow for the next 6 months."),
    ("owner", "Draft the terms of sale and privacy policy for the store."),
    ("stuck:Nova", "STUCK: Nova hit 3 walls on this job."),
    ("issue:sys-web", "SYSTEM PROBLEM: three agents hit the same error."),
    ("avenues", "NEW AVENUES. Things have gone stale."),
])
def test_hard_jobs_get_the_deepest_brain(source, prompt):
    assert brain(source, prompt) == "complex"


def test_hard_beats_light_in_the_same_brief():
    assert brain("owner", "Summarize the board, then write the pricing strategy for the bundle.") == "complex"


def test_a_brief_that_makes_something_is_not_light_because_of_its_last_line():
    assert brain("owner", "Read kit-map.md. Fix the next item QC flagged, or finish the next missing file. Save it, lint it, and post one line to #products.") == "default"


def test_long_brief_with_a_light_word_is_not_quick():
    assert brain("owner", "Look up " + "the competitor's catalogue and write the full comparison. " * 20) == "default"


def test_survey_builds_are_quick_and_follow_ups_step_up_to_standard():
    assert brain("city", "Build the company's infrastructure", infra=True) == "quick"
    assert brain("owner", "Finish your last job: summarize the board", cont=True) == "default"


def test_the_owners_pick_always_wins():
    assert route({"source": "owner", "prompt": "Build a website"}, owner="quick")["brain"] == "quick"
    assert route({"source": "wander", "prompt": "Walk the city"}, owner="complex")["brain"] == "complex"


def test_workers_get_standard_at_most():
    r = route({"source": "agent:Forge", "prompt": "Code the game menu for the planner app."}, worker=True)
    assert r["brain"] == "default" and "workers" in r["why"]


def test_signal_tower_moves_short_worker_jobs_to_quick():
    t = {"source": "agent:Forge", "prompt": "Draft three taglines for the planner."}
    assert route(t, worker=True)["brain"] == "default"
    r = route(t, worker=True, beacon=True)
    assert r["brain"] == "quick" and r["stepDown"] is True
    assert route(t, beacon=True)["brain"] == "default"           # only workers
    assert route({**t, "cont": True}, worker=True, beacon=True)["brain"] == "default"   # follow-ups keep the step up


def test_survival_and_lean_cap_the_brain():
    hard = {"source": "owner", "prompt": "Write the business plan."}
    assert route(hard, mode="survival", apex=True)["brain"] == "default"
    assert route(hard, mode="survival")["brain"] == "quick"
    assert route(hard, mode="momentum", lean=True)["brain"] == "quick"
    assert route(hard, mode="momentum")["brain"] == "complex"


def test_dominion_lifts_leads_regular_work_but_not_light_work():
    regular = {"source": "owner", "prompt": "Draft three product ideas."}
    assert route(regular, mode="dominion", lead=True)["brain"] == "complex"
    assert route(regular, mode="dominion")["brain"] == "default"
    assert route({"source": "wander", "prompt": "Walk the city"}, mode="dominion", apex=True)["brain"] == "quick"


def test_effort_follows_the_brain_unless_the_owner_set_it():
    assert run('[routeEffort("quick", "high", false), routeEffort("complex", "low", false), routeEffort("default", "medium", false), routeEffort("quick", "high", true)]') \
        == ["low", "medium", "medium", "high"]


def test_brain_mix_counts_the_last_day_and_prices_it():
    tasks = [{"brain": "quick", "startedAt": NOW - HOUR}] * 8 + [{"brain": "default", "startedAt": NOW - HOUR}] * 2 \
        + [{"brain": "complex", "startedAt": NOW - HOUR}] + [{"brain": "default", "startedAt": NOW - 30 * HOUR}]
    m = run(f"brainMix({json.dumps(tasks)}, {NOW})")
    assert m["n"] == {"quick": 8, "default": 2, "complex": 1} and m["runs"] == 11
    # 40K in / 4K out per run: quick $0.006, Standard $0.12, Advanced $0.24
    assert m["spent"] == pytest.approx(8 * 0.006 + 2 * 0.12 + 0.24, abs=0.01)
    assert m["ifStandard"] == pytest.approx(11 * 0.12, abs=0.01)
