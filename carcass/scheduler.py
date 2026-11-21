"""Background workers that let agents run side by side, plus the clock for scheduled runs."""

import asyncio
import logging

import anthropic

from . import config, db
from .runtime import run_task

log = logging.getLogger("carcass.scheduler")


async def work_once(client) -> bool:
    """Queue any due schedules, then run the next runnable task. Returns True if one ran."""
    db.enqueue_due_schedules()
    if db.spent_today() >= config.PLATFORM_DAILY_CAP_USD:
        return False
    task = db.claim_task()
    if not task:
        return False
    agent = db.get_agent(task["agent_id"])
    db.set_agent_status(agent["id"], "working")
    try:
        if config.DRY_RUN:
            status, result, cost = "done", f"[dry run] {agent['name']} would work on: {task['prompt'][:200]}", 0.0
        else:
            status, result, cost = await run_task(task, client)
    except Exception as e:  # keep the worker alive whatever one run does
        log.exception("task %s crashed", task["id"])
        status, result, cost = "error", f"Crashed: {e}", 0.0
    db.finish_task(task["id"], status, result, cost)
    db.set_agent_status(agent["id"], "idle")
    db.post(
        agent["workspace_id"],
        agent["name"],
        f"Task #{task['id']} {status} (${cost:.3f}).\n{result[:4000]}",
        "results",
    )
    return True


async def worker(client, poll_seconds: float = 2.0) -> None:
    while True:
        try:
            handled = await work_once(client)
        except Exception:
            log.exception("worker loop error")
            handled = False
        if not handled:
            await asyncio.sleep(poll_seconds)


def make_client():
    if config.DRY_RUN:
        return None
    if config.PROVIDER == "local":
        from .local_llm import LocalClient

        return LocalClient()
    return anthropic.AsyncAnthropic()


def start(concurrency: int = 2) -> list[asyncio.Task]:
    db.requeue_stuck()
    client = make_client()
    return [asyncio.create_task(worker(client)) for _ in range(concurrency)]
