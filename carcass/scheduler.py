"""Background workers that let agents run side by side, plus the clock for scheduled runs."""

import asyncio
import logging
import os

import anthropic

from . import config, db, evolution_worker
from .runtime import run_post_mortem, run_task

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
    try:
        run_post_mortem(agent, task, status, result, cost)
    except Exception:  # learning must never break the worker
        log.exception("post-mortem for task %s failed", task["id"])
    hand_back_to_lead(agent, task)
    db.post(
        agent["workspace_id"],
        agent["name"],
        f"Task #{task['id']} {status} (${cost:.3f}).\n{result[:4000]}",
        "results",
    )
    return True


def hand_back_to_lead(agent: dict, task: dict) -> int | None:
    """When the last of a lead's workers finishes its brief, give the lead everyone's results.

    Only for briefs a lead gave its own team, and only once per batch, so leads and workers
    can't ping-pong. Returns the new task id, if one was queued.
    """
    if not task["source"].startswith("agent:"):
        return None
    lead = db.get_agent_by_name(agent["workspace_id"], task["source"][6:])
    if not lead or agent.get("parent_id") != lead["id"]:
        return None
    still_open = db.row(
        """SELECT COUNT(*) n FROM tasks t JOIN agents a ON a.id = t.agent_id
           WHERE t.workspace_id = ? AND t.source = ? AND t.status IN ('queued','running') AND a.parent_id = ?""",
        (agent["workspace_id"], task["source"], lead["id"]),
    )["n"]
    if still_open:
        return None
    since = db.row(
        "SELECT MAX(created_at) m FROM tasks WHERE agent_id = ? AND source NOT LIKE 'team:%'", (lead["id"],),
    )["m"] or ""
    batch = db.rows(
        """SELECT a.name, t.status, t.result FROM tasks t JOIN agents a ON a.id = t.agent_id
           WHERE t.workspace_id = ? AND t.source = ? AND a.parent_id = ? AND t.created_at >= ?
           ORDER BY t.id""",
        (agent["workspace_id"], task["source"], lead["id"], since),
    )
    if not batch:
        return None
    report = "\n\n".join(f"--- {b['name']} ({b['status']}) ---\n{(b['result'] or '')[:3000]}" for b in batch)
    prompt = (f"Your team finished the briefs you handed out. Their work:\n\n{report}\n\n"
              "Combine it into your department's finished deliverable: fix gaps, keep the best, post the "
              "result to the board, and report the outcome to your boss in one short post. "
              "Don't delegate again for this batch unless something essential is missing.")
    try:
        return db.add_task(lead["id"], prompt, source=f"team:{lead['name']}", depth=task["depth"])
    except db.QueueFull:
        log.warning("queue full; %s's team results were posted to the board only", lead["name"])
        return None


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
    return _LiveClient()


class _LiveClient:
    """The Claude client, rebuilt when ANTHROPIC_API_KEY changes (a key pasted at /setup works at once)."""

    def __init__(self):
        self._client, self._key = None, None

    def __getattr__(self, name):
        key = os.environ.get("ANTHROPIC_API_KEY", "")
        if self._client is None or key != self._key:
            self._client, self._key = anthropic.AsyncAnthropic(), key
        return getattr(self._client, name)


def start(concurrency: int = 2) -> list[asyncio.Task]:
    db.requeue_stuck()
    client = make_client()
    tasks = [asyncio.create_task(worker(client)) for _ in range(concurrency)]
    if client is not None:  # weekly skill upgrades (they wait for approval unless CARCASS_AUTO_EVOLVE=1)
        tasks.append(asyncio.create_task(evolution_worker.evolution_loop(client)))
    return tasks
