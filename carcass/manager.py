"""Management authority: runs the divisions, enforces budget, talks to you."""

from __future__ import annotations

import shutil
import time
import traceback
from datetime import datetime

import httpx

from .config import Settings
from .divisions import intake, qa, workers
from .llm import LLM, BudgetExceeded
from .store import Store


class Manager:
    def __init__(self, s: Settings):
        self.s = s
        s.ensure_dirs()
        self.store = Store(s.db_path)
        self.llm = LLM(s, spend_today=self.store.spend_today())
        self.paused_for_budget = False

    # ---------- talking to you ----------

    def notify(self, title: str, message: str, priority: str = "default") -> None:
        self.store.log(None, "manager", f"NOTIFY: {title} - {message}")
        if not self.s.ntfy_topic:
            return
        try:
            httpx.post(f"{self.s.ntfy_server}/{self.s.ntfy_topic}", content=message.encode(),
                       headers={"Title": title, "Priority": priority, "Tags": "robot"}, timeout=15)
        except httpx.HTTPError as e:
            print(f"[manager] ntfy failed: {e}")

    # ---------- one pass over all divisions ----------

    def _guard(self, job, step) -> None:
        try:
            if job["cost_usd"] > self.s.max_job_cost_usd:
                raise RuntimeError(f"job cost ${job['cost_usd']:.2f} exceeds MAX_JOB_COST_USD")
            step(self.s, self.store, self.llm, job)
        except BudgetExceeded:
            raise
        except Exception as e:  # one bad job must never stop the shop
            self.store.update(job["id"], status="failed", error=str(e)[:2000])
            self.store.log(job["id"], "manager", f"FAILED: {e}")
            traceback.print_exc()
            self.notify(f"Job {job['id']} failed", f"{job['source']}: {str(e)[:200]}", "high")

    def tick(self) -> int:
        """Run every division once. Returns number of jobs that became ready for review."""
        before = {r["id"] for r in self.store.by_status("review")}
        try:
            intake.scan(self.s, self.store)
            for job in self.store.by_status("new"):
                self._guard(job, intake.triage)
            for job in self.store.by_status("triaged"):
                self._guard(self.store.get(job["id"]), workers.work)
            for job in self.store.by_status("qa"):
                self._guard(self.store.get(job["id"]), qa.review)
            self.paused_for_budget = False
        except BudgetExceeded as e:
            if not self.paused_for_budget:
                self.notify("Budget cap hit", f"{e}. Pausing until tomorrow or until you raise DAILY_BUDGET_USD.", "high")
            self.paused_for_budget = True
        ready = [r for r in self.store.by_status("review") if r["id"] not in before]
        if ready:
            lines = [f"#{r['id']} {r['source']} QA {r['qa_score']}/10" for r in ready]
            self.notify(f"{len(ready)} job(s) ready for review", "\n".join(lines))
        self.write_report()
        return len(ready)

    def run_forever(self) -> None:
        self.notify("Carcass online", f"Watching {self.s.inbox}. Budget ${self.s.daily_budget_usd:.2f}/day.")
        last_day = datetime.now().date()
        while True:
            self.tick()
            if datetime.now().date() != last_day:  # midnight rollover: daily summary + reset budget
                self.notify("Daily summary", self.summary())
                self.llm.spent = 0.0
                last_day = datetime.now().date()
            time.sleep(self.s.poll_seconds)

    # ---------- your controls ----------

    def approve(self, job_id: int) -> str:
        job = self.store.get(job_id)
        dest = self.s.data_dir / "done" / f"{job_id:04d}_{job['source']}{_ext(job['output_path'])}"
        shutil.copy(job["output_path"], dest)
        self.store.update(job_id, status="approved")
        self.store.log(job_id, "manager", f"approved by you -> {dest}")
        return str(dest)

    def reject(self, job_id: int, feedback: str) -> None:
        """Send back to workers with your feedback (they revise with the heavy model)."""
        job = self.store.get(job_id)
        self.store.update(job_id, status="triaged", qa_notes=f"CLIENT/OWNER FEEDBACK: {feedback}",
                          revisions=max(job["revisions"], 1))
        self.store.log(job_id, "manager", f"rejected by you: {feedback}")

    def retry(self, job_id: int) -> None:
        self.store.update(job_id, status="new", error=None, cost_usd=0)
        self.store.log(job_id, "manager", "retry requested")

    # ---------- reporting ----------

    def summary(self) -> str:
        rows = self.store.all()
        counts: dict[str, int] = {}
        for r in rows:
            counts[r["status"]] = counts.get(r["status"], 0) + 1
        revenue = sum(r["price_usd"] for r in rows if r["status"] == "approved")
        cost = sum(r["cost_usd"] for r in rows)
        status = ", ".join(f"{k}: {v}" for k, v in sorted(counts.items())) or "no jobs yet"
        return (f"{status}\nAI spend today ${self.store.spend_today():.2f} / ${self.s.daily_budget_usd:.2f}\n"
                f"All-time AI cost ${cost:.2f} | approved revenue ${revenue:.2f}")

    def write_report(self) -> None:
        lines = [f"# Carcass report — {datetime.now():%Y-%m-%d %H:%M}", "", "```", self.summary(), "```", "",
                 "| # | file | kind | status | QA | revs | cost | price |", "|---|---|---|---|---|---|---|---|"]
        for r in self.store.all():
            lines.append(f"| {r['id']} | {r['source']} | {r['kind']} | {r['status']} | {r['qa_score'] or ''} "
                         f"| {r['revisions']} | ${r['cost_usd']:.3f} | ${r['price_usd']:.2f} |")
        review = self.store.by_status("review")
        if review:
            lines += ["", "## Waiting on you"]
            for r in review:
                lines += [f"### #{r['id']} {r['source']} — QA {r['qa_score']}/10",
                          f"Output: `{r['output_path']}`", "", r["qa_notes"] or "", ""]
        (self.s.data_dir / "REPORT.md").write_text("\n".join(lines) + "\n")

    def ask(self, question: str) -> str:
        """Chat with the manager about the operation."""
        context = self.summary() + "\n\nRecent events:\n" + "\n".join(
            f"{e['at']} [{e['division']}] job {e['job_id']}: {e['message']}"
            for e in self.store.events_since(datetime.now().date().isoformat())[-80:])
        system = ("You are the operations manager of a small AI document-services shop. You oversee the "
                  "intake, worker and QA divisions. Answer the owner briefly and concretely from the data. "
                  "Recommend actions (raise budget, retry job N, change model tier) when useful.")
        return self.llm.chat(self.s.mid_model, system, f"{context}\n\nOwner asks: {question}", 1500).text


def _ext(path: str) -> str:
    return "." + path.rsplit(".", 1)[-1] if path and "." in path else ""
