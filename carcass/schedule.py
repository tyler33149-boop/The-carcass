"""Job schedules: task lengths from the owner's production rates, laid onto working days.

A task takes whole or half days. Tasks run one after another unless a task names the tasks it
waits for (an empty list starts it on the first day, alongside the others). Weekends are off unless Saturdays are worked; the owner's holidays are skipped. A
weather or slack buffer (percent) is added to each task's length, rounded up to the half day.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, timedelta


@dataclass
class Task:
    name: str
    days: float  # crew-days of work, before any buffer
    after: list[str] | None = None  # names it waits for; None = the task before it; [] = job start

    def __post_init__(self):
        if self.days <= 0:
            raise ValueError(f"{self.name}: days must be more than 0")


def crew_days(quantity: float, per_crew_day: float) -> float:
    """How long a quantity takes at the crew's daily rate, rounded up to the half day."""
    if per_crew_day <= 0:
        raise ValueError("per_crew_day must be more than 0")
    return math.ceil(quantity / per_crew_day * 2) / 2


def _is_workday(d: date, saturdays: bool, holidays: set[date]) -> bool:
    if d in holidays:
        return False
    return d.weekday() < 5 or (saturdays and d.weekday() == 5)


def _next_workday(d: date, saturdays: bool, holidays: set[date]) -> date:
    while not _is_workday(d, saturdays, holidays):
        d += timedelta(days=1)
    return d


def build_schedule(tasks: list[Task], start: date, buffer_pct: float = 0, work_saturdays: bool = False,
                   holidays: list[date] | None = None) -> dict:
    if not tasks:
        raise ValueError("a schedule needs at least one task")
    names = [t.name for t in tasks]
    if len(set(names)) != len(names):
        raise ValueError("task names must be different")
    hol = set(holidays or [])
    # time is counted in half-day slots on working days: slot 0 = morning of the first workday
    workdays: list[date] = []

    def day_of(slot: int) -> date:
        while len(workdays) <= slot // 2:
            d = workdays[-1] + timedelta(days=1) if workdays else start
            workdays.append(_next_workday(d, work_saturdays, hol))
        return workdays[slot // 2]

    ends: dict[str, int] = {}
    rows = []
    for i, t in enumerate(tasks):
        for a in t.after or []:
            if a not in ends:
                raise ValueError(f"{t.name} waits for {a!r}, which isn't an earlier task")
        waits = t.after if t.after is not None else ([tasks[i - 1].name] if i else [])
        begin = max((ends[a] for a in waits), default=0)
        length = math.ceil(t.days * (1 + buffer_pct / 100) * 2)  # half-day slots
        end = begin + length
        ends[t.name] = end
        rows.append({"task": t.name, "work_days": t.days, "with_buffer_days": length / 2,
                     "start": day_of(begin).isoformat(), "start_half": "AM" if begin % 2 == 0 else "PM",
                     "finish": day_of(end - 1).isoformat(), "finish_half": "AM" if (end - 1) % 2 == 0 else "PM",
                     "waits_for": waits})
    total_slots = max(ends.values())
    return {"start": day_of(0).isoformat(), "finish": day_of(total_slots - 1).isoformat(),
            "working_days": total_slots / 2, "buffer_pct": buffer_pct,
            "work_saturdays": work_saturdays, "tasks": rows}


def to_text(s: dict) -> str:
    out = [f"Schedule: {s['start']} to {s['finish']}, {s['working_days']:g} working days "
           f"(incl. {s['buffer_pct']:g}% buffer{', Saturdays worked' if s['work_saturdays'] else ''})", ""]
    for r in s["tasks"]:
        out.append(f"- {r['task']}: {r['start']} {r['start_half']} to {r['finish']} {r['finish_half']} "
                   f"({r['work_days']:g} days of work, {r['with_buffer_days']:g} with buffer)")
    out.append("")
    out.append("Weather, deliveries and inspections can move this. The owner confirms dates with the customer.")
    return "\n".join(out)
