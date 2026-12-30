"""The shop floor shows real work only (live/team/50-floor.js)."""
import re

import pytest

from tests.team_js import NODE, SRC, run

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")


def floor(jobs="[]", rest=""):
    return run(f"const s = CX.floor.state({{ jobs: {jobs}, {rest} }}); return {{ ...s, mood: Object.fromEntries(Object.values(s.bots).map(b => [b.id, b.mood])) }};")


def busy(o):
    return [k for k, v in o["mood"].items() if v == "work"]


def test_an_empty_floor_stands_still():
    o = floor()
    assert busy(o) == [] and o["moving"] is False and "Tell Atlas" in o["words"]


@pytest.mark.parametrize("who, status, at", [("builder", "working", "builder"), ("researcher", "working", "researcher"), ("trader", "working", "trader"), ("builder", "checking", "checker")])
def test_only_the_one_really_working_moves(who, status, at):
    o = floor(f"[{{ id: 'a', who: '{who}', title: 'Flyer', status: '{status}', note: 'Drawing it', beatAt: Date.now() }}, {{ id: 'b', who: 'builder', title: 'Next', status: 'waiting' }}]")
    assert busy(o) == [at] and o["at"] == at and o["bots"][at]["says"] == "Drawing it" and len(o["ready"]) == 1


def test_a_job_whose_page_was_closed_is_not_shown_as_working():
    o = floor("[{ id: 'a', who: 'builder', title: 'Flyer', status: 'working', beatAt: Date.now() - 3600e3 }]")
    assert busy(o) == [] and o["moving"] is False and len(o["ready"]) == 1


def test_atlas_moves_only_while_reading_or_planning():
    assert busy(floor("[]", "busy: 'Atlas is reading what you wrote'")) == ["atlas"]


def test_questions_and_trouble_are_shown_not_hidden():
    o = floor("[{ id: 'a', who: 'builder', title: 'Flyer', status: 'asking', question: 'Which colour?' }, { id: 'b', who: 'researcher', title: 'Facts', status: 'stuck', problem: 'x' }]")
    assert o["mood"]["builder"] == "ask" and o["mood"]["researcher"] == "stuck" and "waiting for your answer" in o["words"]


def test_a_paused_team_and_a_later_day_are_told_apart():
    assert "You paused it." in floor("[{ id: 'a', who: 'builder', title: 'F', status: 'waiting' }]", "team: { paused: true, why: 'You paused it.' }")["words"]
    o = floor("[{ id: 'a', who: 'builder', title: 'F', status: 'waiting', due: Date.now() + 864e5 }]")
    assert o["ready"] == [] and len(o["later"]) == 1 and "opens" in o["words"]


def test_movement_stops_for_people_who_ask_for_less_and_only_belongs_to_work():
    css = (SRC / "12-floor.css").read_text(encoding="utf-8")
    inside = css[css.index("@media(prefers-reduced-motion:no-preference)"):]
    assert "animation:" not in css[:css.index("@media(prefers-reduced-motion:no-preference)")]
    for sel in re.findall(r"([^{}]+)\{animation:", inside):
        assert ".work" in sel or ".run.on" in sel, sel
