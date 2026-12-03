from datetime import date

import pytest

from carcass import schedule as sc


def test_sequential_tasks_skip_the_weekend():
    # Thu 2026-12-03 start: 1.5 days, then 1 day
    s = sc.build_schedule([sc.Task("Strip and strap", 1.5), sc.Task("Panels and trim", 1)], date(2026, 12, 3))
    a, b = s["tasks"]
    assert (a["start"], a["finish"], a["finish_half"]) == ("2026-12-03", "2026-12-04", "AM")
    assert (b["start"], b["start_half"]) == ("2026-12-04", "PM")
    assert (b["finish"], b["finish_half"]) == ("2026-12-07", "AM")  # Monday, weekend skipped
    assert s["working_days"] == 2.5


def test_buffer_holidays_and_saturdays():
    tasks = [sc.Task("Roof", 2)]
    s = sc.build_schedule(tasks, date(2026, 12, 4), buffer_pct=25)  # Fri; 2.5 days
    assert s["finish"] == "2026-12-08"
    s = sc.build_schedule(tasks, date(2026, 12, 4), work_saturdays=True, holidays=[date(2026, 12, 5)])
    assert s["finish"] == "2026-12-07"  # holiday Saturday skipped, Sunday off


def test_parallel_task_waits_only_for_what_it_names():
    s = sc.build_schedule([sc.Task("Order steel", 1), sc.Task("Frame shed", 3, after=[]),
                           sc.Task("Roof", 1, after=["Order steel", "Frame shed"])], date(2026, 12, 7))
    assert s["tasks"][1]["start"] == "2026-12-07"  # framing starts day one, alongside ordering
    assert s["tasks"][2]["start"] == "2026-12-10"  # roof waits for both: framing ends Wed


def test_crew_days_rounds_up_to_half_days():
    assert sc.crew_days(5.76, 3) == 2.0
    assert sc.crew_days(5.76, 4) == 1.5


def test_bad_schedules_are_refused():
    with pytest.raises(ValueError):
        sc.build_schedule([], date(2026, 12, 7))
    with pytest.raises(ValueError):
        sc.build_schedule([sc.Task("A", 1, after=["B"])], date(2026, 12, 7))
    with pytest.raises(ValueError):
        sc.Task("A", 0)
