"""Daily job limits in the live page (live/carcass-live.html, the block between budget:start and budget:end)."""
import json
import pathlib
import re
import shutil
import subprocess

import pytest

PAGE = pathlib.Path(__file__).resolve().parent.parent / "live" / "carcass-live.html"
NODE = shutil.which("node")


def run(expr: str):
    block = re.search(r"/\* budget:start.*?\*/(.*?)/\* budget:end \*/", PAGE.read_text(), re.S).group(1)
    js = block + f"\nprocess.stdout.write(JSON.stringify({expr}, (k, v) => v === Infinity ? 'inf' : v));"
    out = subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout
    return json.loads(out)


pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")


def test_no_limit_means_unlimited():
    assert run("capState(0, 99, 0)") == {"limited": False, "limit": 0, "left": "inf"}


def test_limit_counts_down_and_stops_at_zero():
    assert run("capState(5, 3, 0)")["left"] == 2
    assert run("capState(5, 7, 0)")["left"] == 0


def test_owner_can_allow_more_today():
    assert run("capState(5, 5, 5)") == {"limited": True, "limit": 10, "left": 5}


def test_only_started_jobs_since_the_day_began_count():
    tasks = [
        {"agentId": "a", "startedAt": 50, "status": "done"},      # yesterday
        {"agentId": "a", "startedAt": 150, "status": "done"},
        {"agentId": "a", "startedAt": 160, "status": "failed"},
        {"agentId": "a", "startedAt": 170, "status": "running"},
        {"agentId": "a", "startedAt": 180, "status": "skipped"},  # skipped costs no run
        {"agentId": "a", "status": "queued"},
        {"agentId": "b", "startedAt": 150, "status": "done"},     # someone else
    ]
    assert run(f"jobsSince({json.dumps(tasks)}, 'a', 100)") == 3


def test_every_recipe_opens_departments_that_exist():
    page = PAGE.read_text()
    staffed = set(re.findall(r"(\w+): \[\"[\w-]+\", \"[\w-]+\"\]", re.search(r"const DEPT_STAFF = \{(.*?)\};", page, re.S).group(1)))
    recipes = re.search(r"const RECIPES = \[(.*?)\n\];", page, re.S).group(1)
    depts = [d for group in re.findall(r"depts: \[(.*?)\]", recipes) for d in re.findall(r'"(\w+)"', group)]
    assert len(re.findall(r'\{ id: "', recipes)) == 6
    assert depts and set(depts) <= staffed, set(depts) - staffed


def test_new_stations_start_from_a_recipe_and_keep_the_mission():
    page = PAGE.read_text()
    assert page.count("${recipePicker()}") == 2          # the city and the station both offer the recipes
    assert 'mission: S.ops.mission || ""' in page        # saved with the other settings
    assert "COMPANY MISSION (set by the owner" in page   # and every agent sees it


def test_a_recipe_asks_the_owner_instead_of_starting_stock_work():
    page = PAGE.read_text()
    recipes = re.search(r"const RECIPES = \[(.*?)\n\];", page, re.S).group(1)
    assert recipes.count("ask: ") == 6 and "mission:" not in recipes and "first:" not in recipes
    hire = page[page.index("async function startRecipe(id) {\n  const r = RECIPES"):]
    hire = hire[:hire.index("/* ---------- running an agent")]
    assert "CX.brief.open(" in hire and "addTask(" not in hire
